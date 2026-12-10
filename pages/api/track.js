import crypto from "crypto";
import { getPool } from "../../lib/db";
import { classificarOrigem, limparReferrer, hostsDoDominio, normalizarHost } from "../../lib/origem";
import { corpoDoGtm, duplicaOTracker } from "../../lib/gtm";

// Rate limit bem simples em memória (protege contra flood básico).
// Em produção com mais de 1 instância rodando, trocar por Redis.
// Só se aplica ao tráfego do navegador — chamadas autenticadas do GTM
// (ver mais abaixo) não passam por aqui, pois já são confiáveis.
const hits = new Map();
const LIMIT_JANELA_MS = 10_000; // 10s
const LIMIT_MAX = 20; // no máximo 20 eventos por IP a cada 10s

function estaAcimaDoLimite(ip) {
  const agora = Date.now();
  const registro = hits.get(ip) || { inicio: agora, contagem: 0 };

  if (agora - registro.inicio > LIMIT_JANELA_MS) {
    hits.set(ip, { inicio: agora, contagem: 1 });
    return false;
  }

  registro.contagem += 1;
  hits.set(ip, registro);
  return registro.contagem > LIMIT_MAX;
}

// --- Integração com o GTM server-side ---
// A tag "Solicitação HTTP" criada no container server (vinculada ao
// trigger "Todos os Eventos - GA4" já existente) manda TODOS os eventos
// GA4 pra cá, autenticados por um header com um segredo compartilhado.
// Isso é proposital: o filtro de "quais eventos interessam" fica aqui no
// código (allowlist), não dentro do próprio GTM — assim ajustar o que
// entra no tracker nunca exige mexer na configuração do GTM de novo, e
// não corremos risco de interferir na tag que já manda dados pra Meta.
const HEADER_SECRET_GTM = "x-gtm-secret";

function listaDoEnv(nomeVar) {
  return (process.env[nomeVar] || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function requisicaoAutenticadaPeloGtm(req) {
  const secretEsperado = process.env.GTM_SERVER_SECRET;
  const secretRecebido = req.headers[HEADER_SECRET_GTM];

  // Sem GTM_SERVER_SECRET configurado no ambiente, esse caminho fica
  // sempre fechado (fail closed) — nunca aceita nada como vindo do GTM.
  if (!secretEsperado || !secretRecebido) return false;

  const bufferEsperado = Buffer.from(secretEsperado);
  const bufferRecebido = Buffer.from(String(secretRecebido));

  // Comparação em tempo constante, pra não vazar o tamanho/conteúdo do
  // secret através do tempo de resposta.
  if (bufferEsperado.length !== bufferRecebido.length) return false;
  return crypto.timingSafeEqual(bufferEsperado, bufferRecebido);
}

// --- Localização aproximada ---
// A Vercel informa país, estado e cidade de quem fez a requisição nos
// cabeçalhos abaixo. Guardamos SÓ esses três campos: o IP nunca é gravado.
// Chamadas do GTM server-side não entram: o IP delas é o do servidor do GTM,
// então a localização seria a errada.
function localizacaoDaRequisicao(req) {
  const pais = String(req.headers["x-vercel-ip-country"] || "").toUpperCase();
  const regiao = String(req.headers["x-vercel-ip-country-region"] || "");
  const cidadeBruta = String(req.headers["x-vercel-ip-city"] || "");

  let cidade = null;
  try {
    // A cidade vem codificada (ex: "S%C3%A3o%20Paulo").
    cidade =
      decodeURIComponent(cidadeBruta)
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .trim()
        .slice(0, 100) || null;
  } catch (e) {
    cidade = null;
  }

  return {
    pais: /^[A-Z]{2}$/.test(pais) ? pais : null,
    estado: /^[A-Za-z0-9-]{1,10}$/.test(regiao) ? regiao.toUpperCase() : null,
    cidade,
  };
}

// Colunas opcionais da tabela events: pais/estado/cidade (migration-5) e a
// origem da visita (migration-10). Enquanto a migration não rodar, o tracker
// segue gravando sem elas (nunca deixa de coletar por causa disso).
const COLUNAS_GEO = ["pais", "estado", "cidade"];
const COLUNAS_ORIGEM = ["origem_canal", "origem_fonte", "referrer", "click_id_tipo", "click_id"];
const COLUNAS_OPCIONAIS = COLUNAS_GEO.concat(COLUNAS_ORIGEM);

let colunasCache = { campos: new Set(), ate: 0 };

async function colunasOpcionais(pool) {
  const agora = Date.now();
  if (agora < colunasCache.ate) return colunasCache.campos;
  try {
    const [linhas] = await pool.query(
      "SHOW COLUMNS FROM events WHERE Field IN (" + COLUNAS_OPCIONAIS.map(() => "?").join(",") + ")",
      COLUNAS_OPCIONAIS
    );
    const campos = new Set(linhas.map((l) => l.Field));
    const todas = campos.size === COLUNAS_OPCIONAIS.length;
    // Tudo lá: confere de novo em 1 h. Faltando: tenta de novo em 1 min (logo após rodar a migration).
    colunasCache = { campos, ate: agora + (todas ? 3600000 : 60000) };
  } catch (e) {
    colunasCache = { campos: new Set(), ate: agora + 60000 };
  }
  return colunasCache.campos;
}

function temTodas(campos, lista) {
  return lista.every((c) => campos.has(c));
}

// Sites cadastrados (slug, nome, domínio), pra reconhecer quando a visita veio
// de outro site nosso. Cache curto: cadastrar um site novo já vale em 1 min.
let sitesCache = { lista: [], ate: 0 };

async function sitesNossos(pool) {
  const agora = Date.now();
  if (agora < sitesCache.ate) return sitesCache.lista;
  try {
    const [linhas] = await pool.query("SELECT slug, nome, dominio FROM sites");
    sitesCache = { lista: linhas, ate: agora + 60000 };
  } catch (e) {
    sitesCache = { lista: [], ate: agora + 10000 };
  }
  return sitesCache.lista;
}

// --- Mesma pessoa no tracker.js e no GTM ---
// O tracker.js manda, junto dos eventos, o Client ID do GA4 lido do cookie
// _ga (ga_client_id). Guardamos o par em "visitante_ga" (migration-12) e,
// quando um evento do GTM chega com esse Client ID no visitor_id, gravamos
// com o visitor_id do tracker: o lead/compra entra na jornada de quem
// visitou. Sem a migration (ou sem o par ainda), fica com o Client ID.
function gaClientIdValido(valor) {
  const texto = String(valor || "");
  return texto.length <= 64 && /^\d+\.\d+$/.test(texto) ? texto : null;
}

async function guardarVinculoGa(pool, gaClientId, visitorId) {
  try {
    await pool.query(
      `INSERT INTO visitante_ga (ga_client_id, visitor_id) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE visitor_id = VALUES(visitor_id), atualizado_em = CURRENT_TIMESTAMP`,
      [gaClientId, visitorId]
    );
  } catch (erro) {
    if (!erro || erro.code !== "ER_NO_SUCH_TABLE") console.error("Erro ao gravar vínculo GA:", erro);
  }
}

async function visitorDoGa(pool, gaClientId) {
  try {
    const [linhas] = await pool.query(
      "SELECT visitor_id FROM visitante_ga WHERE ga_client_id = ? LIMIT 1",
      [gaClientId]
    );
    return linhas.length ? linhas[0].visitor_id : null;
  } catch (erro) {
    return null; // tabela ainda não existe (migration-12): segue com o Client ID
  }
}

// Evento do GTM vindo de uma página cujo domínio é EXATAMENTE o de outra LP
// cadastrada (ex: o funil da InLead em form.relinqsales.com.br, cadastrado
// como LP própria) vai pra essa LP, não pro "site" fixo da tag. Assim o lead
// cai no mesmo funil (e no mesmo visitante) que o tracker.js registrou lá.
// Só domínio idêntico: relinqsales.com.br não "pega" form.relinqsales.com.br.
function siteDoHost(lista, host) {
  const alvo = normalizarHost(host);
  if (!alvo) return null;
  const achado = lista.find((s) => s.dominio && hostsDoDominio(s.dominio).includes(alvo));
  return achado ? achado.slug : null;
}

function textoCurto(valor, max) {
  if (valor === undefined || valor === null || valor === "") return null;
  return String(valor).slice(0, max);
}

export default async function handler(req, res) {
  const vemDoGtm = requisicaoAutenticadaPeloGtm(req);

  // Mandou o header do GTM, mas o segredo não bate (ou GTM_SERVER_SECRET não
  // está configurado): recusa. Sem isso, a requisição seguiria como se fosse
  // do navegador, caminho que não tem allowlist, e TODO evento GA4 do GTM
  // (page_view, scroll, user_engagement...) entraria no painel.
  if (!vemDoGtm && req.headers[HEADER_SECRET_GTM] !== undefined) {
    return res.status(401).json({ erro: "Segredo do GTM inválido" });
  }

  // O CORS abaixo só existe pro tracker.js rodando no navegador (sendBeacon
  // sempre manda credenciais, então o navegador exige a origem exata, não
  // curinga). Chamada autenticada do GTM é servidor-a-servidor: não passa
  // por navegador, então não precisa (nem deve) ganhar esses headers.
  if (!vemDoGtm) {
    const origem = req.headers.origin || "*";
    res.setHeader("Access-Control-Allow-Origin", origem);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ erro: "Método não permitido" });
  }

  if (!vemDoGtm) {
    const ip =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket.remoteAddress;

    if (estaAcimaDoLimite(ip)) {
      return res.status(429).json({ erro: "Muitas requisições, tente novamente em instantes" });
    }
  }

  const {
    site,           // slug do site, ex: "relinq-beauty"
    evento,         // tipo do evento, ex: "visita", "clique_whatsapp", "video_progress"
    rotulo,         // identifica qual botão específico gerou o evento (ex: "Essential - anual"),
                     // sem afetar a contagem agregada por "evento"
    pagina,
    video_id,       // identifica o video, se houver mais de um na LP
    valor,          // uso livre: percentual (video_progress/scroll_profundidade) ou segundos (tempo_pagina, etc.)
    visitor_id,     // ID anônimo do visitante (localStorage), pra visitantes únicos e bounce rate
    dispositivo,    // 'mobile', 'tablet', 'desktop' (o tracker.js já resolve pra web) ou
                     // 'app_ios' / 'app_android' (apps nativos, que chamam esse endpoint direto)
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    utm_term,
    respostas,      // opcional: conteúdo estruturado de uma etapa de onboarding (relinqTrackPasso),
                     // guardado à parte em "onboarding_respostas" — não afeta a contagem do funil
    // De onde a pessoa veio (só na "visita" — ver pegarOrigem no tracker.js):
    referrer,       // document.referrer
    host,           // domínio da página (pra separar navegação interna)
    click_id_tipo,  // gclid, fbclid, ttclid...
    click_id,
    app_navegador,  // navegador interno de app: instagram, facebook, tiktok...
    origem_site,    // slug do site nosso que mandou a pessoa (?relinq_origem=)
    evento_ga4,     // só no GTM: nome original do evento GA4, antes da tradução (ver lib/gtm.js)
    ga_client_id,   // só no tracker.js: Client ID do GA4 (cookie _ga), pra ligar com os eventos do GTM
  } = vemDoGtm ? corpoDoGtm(req.body) : req.body || {};

  if (!site || !evento) {
    return res.status(400).json({ erro: "Campos 'site' e 'evento' são obrigatórios" });
  }

  // Allowlist do que aceitamos vindo do GTM: como a tag manda TODOS os
  // eventos GA4 (o trigger não filtra nada), aqui a gente descarta
  // silenciosamente (204, sem gravar) qualquer evento ou site fora da
  // lista — hoje só a Relinq Sales usa essa integração. "Silencioso" é
  // proposital: um evento fora da lista não é um erro, é só ruído
  // esperado do "Todos os Eventos - GA4", e não queremos que o GTM
  // registre isso como falha de tag.
  if (vemDoGtm) {
    const eventosPermitidos = listaDoEnv("GTM_EVENTOS_PERMITIDOS");

    // Fail closed: sem a lista configurada no ambiente, nada passa —
    // assim, esquecer de configurar a variável nunca vira "aceita tudo"
    // por padrão. A allowlist usa o nome ORIGINAL do GA4 (ex: "page_view"),
    // que é o que se vê no GTM; a tradução pro nome do painel vem depois.
    // (A de sites é conferida mais abaixo, depois de saber a LP pelo domínio.)
    const eventoOk = eventosPermitidos.includes(String(evento_ga4).toLowerCase());

    if (!eventoOk) {
      return res.status(204).end();
    }

    // O tracker.js também roda nesses sites e já mede a navegação (visita,
    // rolagem, cliques...): o mesmo evento vindo do GTM seria contado duas
    // vezes. Mesmo que alguém ponha "page_view" na allowlist, não entra.
    if (duplicaOTracker(evento_ga4, evento)) {
      return res.status(204).end();
    }
  }

  try {
    const pool = getPool();

    let siteEfetivo = site;
    if (vemDoGtm) {
      siteEfetivo = siteDoHost(await sitesNossos(pool), host) || site;
      // Fail closed, igual aos eventos: a LP final (a da tag ou a do domínio)
      // precisa estar em GTM_SITES_PERMITIDOS.
      const sitesPermitidos = listaDoEnv("GTM_SITES_PERMITIDOS");
      if (!sitesPermitidos.includes(String(siteEfetivo).toLowerCase())) {
        return res.status(204).end();
      }
    }

    const [siteRows] = await pool.query(
      "SELECT id FROM sites WHERE slug = ? LIMIT 1",
      [siteEfetivo]
    );

    if (siteRows.length === 0) {
      return res.status(404).json({ erro: `Site '${siteEfetivo}' não cadastrado` });
    }

    const siteId = siteRows[0].id;

    let visitorFinal = visitor_id || null;
    if (vemDoGtm && gaClientIdValido(visitor_id)) {
      visitorFinal = (await visitorDoGa(pool, visitor_id)) || visitorFinal;
    } else if (!vemDoGtm && visitor_id && gaClientIdValido(ga_client_id)) {
      await guardarVinculoGa(pool, gaClientIdValido(ga_client_id), String(visitor_id).slice(0, 64));
    }

    const linha = {
      site_id: siteId,
      tipo_evento: evento,
      rotulo: rotulo || null,
      pagina: pagina || null,
      video_id: video_id || null,
      valor: valor === undefined || valor === null ? null : Number(valor),
      visitor_id: visitorFinal,
      dispositivo: dispositivo || null,
      utm_source: utm_source || null,
      utm_medium: utm_medium || null,
      utm_campaign: utm_campaign || null,
      utm_content: utm_content || null,
      utm_term: utm_term || null,
    };

    const opcionais = await colunasOpcionais(pool);

    if (!vemDoGtm && temTodas(opcionais, COLUNAS_GEO)) {
      const geo = localizacaoDaRequisicao(req);
      linha.pais = geo.pais;
      linha.estado = geo.estado;
      linha.cidade = geo.cidade;
    }

    // Origem: só na visita, e só quando veio alguma pista (o tracker.js sempre
    // manda o host; uma "visita" disparada à mão sem nada fica em branco).
    const temPistaDeOrigem = host || referrer || utm_source || click_id_tipo || origem_site || app_navegador;
    // Vale também pro GTM: lib/gtm.js já tirou host, UTMs, ID de clique e app
    // da URL e do user-agent, e o referrer vem do {{Page Referrer}} da tag.
    if (evento === "visita" && temPistaDeOrigem && temTodas(opcionais, COLUNAS_ORIGEM)) {
      const referrerLimpo = limparReferrer(referrer);
      const origem = classificarOrigem(
        {
          referrer: referrerLimpo,
          host,
          utm_source,
          utm_medium,
          click_id_tipo,
          app_navegador,
          origem_site,
        },
        await sitesNossos(pool)
      );
      linha.origem_canal = origem.canal;
      linha.origem_fonte = textoCurto(origem.fonte, 100);
      linha.referrer = referrerLimpo;
      linha.click_id_tipo = textoCurto(click_id_tipo && String(click_id_tipo).toLowerCase(), 20);
      linha.click_id = textoCurto(click_id, 255);
    }

    const colunas = Object.keys(linha);
    await pool.query(
      `INSERT INTO events (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")})`,
      colunas.map((c) => linha[c])
    );

    // Conteúdo estruturado de uma etapa de onboarding (respostas de múltipla
    // seleção, preço/duração, horário por dia da semana etc.) — guardado à
    // parte, sem afetar a contagem do funil acima. Precisa de visitor_id pra
    // ser possível cruzar com a jornada/funil depois.
    if (respostas && visitorFinal) {
      try {
        await pool.query(
          `INSERT INTO onboarding_respostas (visitor_id, site_id, passo, respostas_json)
           VALUES (?, ?, ?, ?)`,
          [visitorFinal, siteId, evento, JSON.stringify(respostas)]
        );
      } catch (erroRespostas) {
        // Tabela ainda não existe (migration-8 não rodou) -> não falha o
        // evento principal por causa disso, só avisa no log.
        if (erroRespostas && erroRespostas.code === "ER_NO_SUCH_TABLE") {
          console.error("Tabela 'onboarding_respostas' não existe — rode db/migration-8.sql no banco.");
        } else {
          console.error("Erro ao gravar respostas de onboarding:", erroRespostas);
        }
      }
    }

    return res.status(201).json({ ok: true });
  } catch (erro) {
    console.error("Erro ao gravar evento:", erro);
    return res.status(500).json({ erro: "Erro interno ao gravar evento" });
  }
}
