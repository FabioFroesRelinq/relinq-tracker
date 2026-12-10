// Integração com a Marketing API da Meta (Gerenciador de Anúncios). Aqui é
// a leitura: gasto, impressões, cliques e resultados de cada anúncio, dia a
// dia, e o estado atual (status, orçamento) dos anúncios no ar. Alimenta a
// aba /anuncios.
//
// Como o Clarity (lib/clarity.js), o painel nunca consulta a Meta na hora de
// mostrar: coletar() busca e grava nas tabelas da db/migration-15.sql, e a
// aba lê do banco. Uma coleta por conta faz poucas chamadas (dados da conta,
// insights paginados, anúncios no ar), bem abaixo do limite da API.
//
// Configuração (ver .env.example):
//   META_ACCESS_TOKEN     token de um Usuário do sistema com ads_read
//   META_AD_ACCOUNT_IDS   contas separadas por vírgula (com ou sem "act_")
//   META_APP_SECRET       opcional: assina as chamadas (appsecret_proof)
//   META_API_VERSION      opcional: versão da Graph API (padrão abaixo)
//
// O token nunca sai do servidor: não vai pro navegador, pros logs nem pro
// banco (os links de paginação que a Meta devolve o contêm; não são gravados).
//
// Mudanças (pausar, reativar, orçamento) ficam em lib/metaEscrita.js, com
// outro token (META_WRITE_TOKEN); este arquivo só empresta as funções de
// chamada e de gravação.

import crypto from "crypto";

const VERSAO_PADRAO = "v27.0";

// Primeira coleta de uma conta (sem nada no banco): traz 30 dias. Depois,
// cada coleta regrava os últimos 7, porque a Meta ainda ajusta gasto e
// conversões atribuídas nesse intervalo.
export const DIAS_PRIMEIRA_COLETA = 30;
export const DIAS_COLETA = 7;

// Coleta manual: no máximo uma a cada 3 minutos (o botão e a atualização
// automática da página dividem esse limite).
export const INTERVALO_MINIMO_MIN = 3;

// A página pede uma coleta sozinha quando a última tem mais que isso.
export const IDADE_MAXIMA_MIN = 60;

// Atualização rápida: enquanto alguém está com a aba aberta num período que
// inclui hoje, a página pede a cada 2 minutos uma coleta só de ontem e hoje
// (3 a 4 chamadas na Meta). Ontem entra porque a Meta ainda conta cliques do
// dia anterior por algumas horas. O intervalo mínimo vale pro painel todo
// (várias abas abertas não multiplicam as chamadas).
export const DIAS_RAPIDA = 2;
export const INTERVALO_RAPIDA_MIN = 1.5;

// Registro de coletas: as rápidas geram centenas por dia, então o histórico
// guarda só as últimas 2 semanas.
const DIAS_HISTORICO_COLETAS = 14;

const TIMEOUT_MS = 25000;
const MAX_PAGINAS = 40;

// Anúncios que contam como "no ar ou quase" (a lista de anúncios da conta
// pode ter milhares de pausados antigos; esses só entram se gastaram na janela).
export const STATUS_VIVOS = [
  "ACTIVE",
  "PENDING_REVIEW",
  "DISAPPROVED",
  "PREAPPROVED",
  "PENDING_BILLING_INFO",
  "IN_PROCESS",
  "WITH_ISSUES",
];

// Tipos de "action" da Meta pra cada resultado. Vale o primeiro presente
// (a Meta manda o agregado "lead" junto dos específicos; somar contaria dobrado).
const ACOES = {
  lp_views: ["landing_page_view", "omni_landing_page_view"],
  leads: ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"],
  cadastros: [
    "omni_complete_registration",
    "complete_registration",
    "offsite_conversion.fb_pixel_complete_registration",
  ],
  compras: ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"],
  conversas: ["onsite_conversion.messaging_conversation_started_7d"],
};

const CAMPOS_INSIGHTS = [
  "date_start",
  "campaign_id",
  "campaign_name",
  "adset_id",
  "adset_name",
  "ad_id",
  "ad_name",
  "spend",
  "impressions",
  "clicks",
  "inline_link_clicks",
  "actions",
  "action_values",
].join(",");

export const CAMPOS_ANUNCIO = [
  "id",
  "name",
  "effective_status",
  "created_time",
  "campaign{id,name,effective_status,objective,daily_budget,lifetime_budget}",
  "adset{id,name,effective_status,daily_budget,lifetime_budget}",
  "creative{thumbnail_url,url_tags}",
].join(",");

export function versaoApi() {
  var v = String(process.env.META_API_VERSION || "").trim();
  return /^v\d+\.\d+$/.test(v) ? v : VERSAO_PADRAO;
}

// "act_123, 456" -> ["123", "456"]
export function contasConfiguradas() {
  return String(process.env.META_AD_ACCOUNT_IDS || "")
    .split(",")
    .map(function (s) {
      return s.trim().replace(/^act_/i, "");
    })
    .filter(function (s) {
      return /^\d{3,30}$/.test(s);
    });
}

export function metaConfigurado() {
  return !!process.env.META_ACCESS_TOKEN && contasConfiguradas().length > 0;
}

export function erroComStatus(mensagem, status) {
  var e = new Error(mensagem);
  e.status = status;
  return e;
}

// Explica em português o erro que a Graph API devolveu. escrita: o erro veio
// de uma mudança (token de escrita), não da coleta.
function descreverErro(status, corpo, contaId, escrita) {
  var err = corpo && corpo.error ? corpo.error : {};
  var codigo = Number(err.code);
  var sub = Number(err.error_subcode);
  var conta = contaId ? "a conta act_" + contaId : "esta conta";
  if (codigo === 190) {
    return (
      (escrita ? "Token de escrita (META_WRITE_TOKEN)" : "Token") +
      " recusado pela Meta (expirado, revogado ou inválido): gere outro no Business Manager"
    );
  }
  if (codigo === 2635 || sub === 2635) {
    return "Versão " + versaoApi() + " da API da Meta foi descontinuada: atualize META_API_VERSION";
  }
  if ([4, 17, 32, 613].indexOf(codigo) >= 0 || (codigo >= 80000 && codigo <= 80014)) {
    return "Limite de chamadas da API da Meta atingido; tente de novo em alguns minutos";
  }
  if (codigo === 10 || (codigo >= 200 && codigo <= 299)) {
    return escrita
      ? "O token de escrita não tem permissão pra mudar " + conta + " (precisa de ads_management e da tarefa \"Gerenciar campanhas\" na conta)"
      : "O token não tem permissão pra ler " + conta + " (precisa de ads_read e acesso à conta)";
  }
  if (codigo === 100 && /does not exist|cannot be loaded|missing permissions/i.test(err.message || "")) {
    return escrita ? "Item não encontrado na Meta ou sem acesso pelo token de escrita" : "Conta act_" + contaId + " não encontrada ou sem acesso por este token";
  }
  // Recusas de regra de negócio (orçamento abaixo do mínimo, campanha
  // arquivada...): a Meta explica em error_user_msg.
  if (escrita && err.error_user_msg) {
    return "A Meta recusou: " + String(err.error_user_msg).slice(0, 250);
  }
  var msg = err.message ? String(err.message).slice(0, 150) : "";
  return "A Meta respondeu HTTP " + status + (msg ? ": " + msg : "");
}

function provaSegredo(token) {
  var segredo = process.env.META_APP_SECRET;
  if (!segredo) return null;
  return crypto.createHmac("sha256", segredo).update(token).digest("hex");
}

// Chamada na Graph API. Põe o token (e a prova do segredo do app, se houver)
// e devolve o JSON; erro vira exceção com mensagem já explicada.
// opcoes.campos: faz um POST com esses campos no corpo (token também vai no
// corpo, não na URL). opcoes.escrita: mensagens de erro de mudança.
export async function chamar(url, token, contaId, opcoes) {
  opcoes = opcoes || {};
  var u = new URL(url);
  var prova = provaSegredo(token);
  var init = { signal: null };
  if (opcoes.campos) {
    var corpo = new URLSearchParams(opcoes.campos);
    corpo.set("access_token", token);
    if (prova) corpo.set("appsecret_proof", prova);
    init.method = "POST";
    init.headers = { "Content-Type": "application/x-www-form-urlencoded" };
    init.body = corpo.toString();
  } else {
    u.searchParams.set("access_token", token);
    if (prova) u.searchParams.set("appsecret_proof", prova);
  }

  var ctrl = new AbortController();
  var timer = setTimeout(function () {
    ctrl.abort();
  }, TIMEOUT_MS);
  var r;
  var texto;
  init.signal = ctrl.signal;
  try {
    r = await fetch(u.toString(), init);
    texto = await r.text();
  } catch (e) {
    throw erroComStatus(
      e && e.name === "AbortError" ? "A Meta não respondeu em " + TIMEOUT_MS / 1000 + "s" : "Falha de rede ao chamar a Meta",
      502
    );
  } finally {
    clearTimeout(timer);
  }

  var resposta = null;
  try {
    resposta = JSON.parse(texto);
  } catch (e) {}
  if (!r.ok || !resposta || resposta.error) {
    throw erroComStatus(descreverErro(r.status, resposta, contaId, opcoes.escrita), 502);
  }
  return resposta;
}

// Segue a paginação ("paging.next") juntando todos os "data".
async function chamarPaginado(url, token, contaId) {
  var dados = [];
  var proxima = url;
  for (var i = 0; proxima && i < MAX_PAGINAS; i++) {
    var corpo = await chamar(proxima, token, contaId);
    if (Array.isArray(corpo.data)) dados = dados.concat(corpo.data);
    proxima = corpo.paging && corpo.paging.next ? corpo.paging.next : null;
  }
  return dados;
}

export function urlGraph(caminho, params) {
  var u = new URL("https://graph.facebook.com/" + versaoApi() + "/" + caminho);
  Object.keys(params || {}).forEach(function (k) {
    u.searchParams.set(k, params[k]);
  });
  return u.toString();
}

function num(v) {
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

// Orçamento vem em centavos (unidade mínima da moeda), como texto.
export function orcamento(v) {
  if (v === undefined || v === null || v === "" || Number(v) <= 0) return null;
  return Math.round(Number(v)) / 100;
}

function valorAcao(lista, tipos) {
  if (!Array.isArray(lista)) return 0;
  for (var i = 0; i < tipos.length; i++) {
    for (var j = 0; j < lista.length; j++) {
      if (lista[j] && lista[j].action_type === tipos[i]) return num(lista[j].value);
    }
  }
  return 0;
}

// "2026-12-10T14:03:11-0300" -> "2026-12-10 17:03:11" (UTC, pro DATETIME)
function paraUtc(iso) {
  var t = Date.parse(String(iso || "").replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return isFinite(t) ? new Date(t).toISOString().slice(0, 19).replace("T", " ") : null;
}

// Data de hoje (AAAA-MM-DD) num fuso.
function hojeNoFuso(fuso) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: fuso || "America/Sao_Paulo" }).format(new Date());
  } catch (e) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  }
}

function somarDias(dia, n) {
  var d = new Date(dia + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function corta(s, max) {
  return s == null ? null : String(s).slice(0, max);
}

function linhaDiaria(contaId, l) {
  return [
    String(l.ad_id),
    l.date_start,
    contaId,
    corta(l.ad_name, 255),
    l.campaign_id ? String(l.campaign_id) : null,
    corta(l.campaign_name, 255),
    l.adset_id ? String(l.adset_id) : null,
    corta(l.adset_name, 255),
    Math.round(num(l.spend) * 100) / 100,
    Math.round(num(l.impressions)),
    Math.round(num(l.clicks)),
    Math.round(num(l.inline_link_clicks)),
    Math.round(valorAcao(l.actions, ACOES.lp_views)),
    Math.round(valorAcao(l.actions, ACOES.leads)),
    Math.round(valorAcao(l.actions, ACOES.cadastros)),
    Math.round(valorAcao(l.actions, ACOES.compras)),
    Math.round(valorAcao(l.action_values, ACOES.compras) * 100) / 100,
    Math.round(valorAcao(l.actions, ACOES.conversas)),
    Array.isArray(l.actions) ? JSON.stringify(l.actions).slice(0, 60000) : null,
  ];
}

function linhaAnuncio(contaId, a) {
  var c = a.campaign || {};
  var s = a.adset || {};
  var cr = a.creative || {};
  return [
    String(a.id),
    contaId,
    corta(a.name, 255),
    corta(a.effective_status, 40),
    c.id ? String(c.id) : null,
    corta(c.name, 255),
    corta(c.effective_status, 40),
    corta(c.objective, 40),
    orcamento(c.daily_budget),
    orcamento(c.lifetime_budget),
    s.id ? String(s.id) : null,
    corta(s.name, 255),
    corta(s.effective_status, 40),
    orcamento(s.daily_budget),
    orcamento(s.lifetime_budget),
    corta(cr.url_tags, 1000),
    corta(cr.thumbnail_url, 1000),
    paraUtc(a.created_time),
  ];
}

// Busca o estado atual de anúncios pelo ID (os que gastaram na janela mas
// não estão mais no ar, ou que estavam no ar na coleta anterior). Em lotes de
// 50; um lote que falhar (ex: anúncio apagado) é ignorado.
export async function anunciosPorId(ids, token, contaId) {
  var achados = [];
  for (var i = 0; i < ids.length; i += 50) {
    var lote = ids.slice(i, i + 50);
    try {
      var corpo = await chamar(urlGraph("", { ids: lote.join(","), fields: CAMPOS_ANUNCIO }), token, contaId);
      Object.keys(corpo).forEach(function (id) {
        if (corpo[id] && corpo[id].id) achados.push(corpo[id]);
      });
    } catch (e) {}
  }
  return achados;
}

// Grava (insere ou atualiza) o estado atual de anúncios em meta_anuncios.
// con: o pool ou uma conexão dentro de transação.
export async function gravarAnuncios(con, contaId, anuncios) {
  var linhasAnuncio = anuncios.map(function (a) {
    return linhaAnuncio(contaId, a);
  });
  for (var j = 0; j < linhasAnuncio.length; j += 200) {
    await con.query(
      `INSERT INTO meta_anuncios
         (anuncio_id, conta_id, nome, status_efetivo, campanha_id, campanha_nome, campanha_status, campanha_objetivo,
          campanha_orcamento_diario, campanha_orcamento_total, conjunto_id, conjunto_nome, conjunto_status,
          conjunto_orcamento_diario, conjunto_orcamento_total, url_tags, miniatura, criado_em_meta, atualizado_em)
       VALUES ${linhasAnuncio
         .slice(j, j + 200)
         .map(function () {
           return "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())";
         })
         .join(", ")}
       ON DUPLICATE KEY UPDATE
         conta_id = VALUES(conta_id), nome = VALUES(nome), status_efetivo = VALUES(status_efetivo),
         campanha_id = VALUES(campanha_id), campanha_nome = VALUES(campanha_nome),
         campanha_status = VALUES(campanha_status), campanha_objetivo = VALUES(campanha_objetivo),
         campanha_orcamento_diario = VALUES(campanha_orcamento_diario),
         campanha_orcamento_total = VALUES(campanha_orcamento_total),
         conjunto_id = VALUES(conjunto_id), conjunto_nome = VALUES(conjunto_nome),
         conjunto_status = VALUES(conjunto_status),
         conjunto_orcamento_diario = VALUES(conjunto_orcamento_diario),
         conjunto_orcamento_total = VALUES(conjunto_orcamento_total),
         url_tags = VALUES(url_tags), miniatura = VALUES(miniatura),
         criado_em_meta = VALUES(criado_em_meta), atualizado_em = VALUES(atualizado_em)`,
      [].concat.apply([], linhasAnuncio.slice(j, j + 200))
    );
  }
}

async function coletarConta(pool, contaId, token, diasPedidos) {
  var conta = await chamar(
    urlGraph("act_" + contaId, { fields: "name,currency,timezone_name,account_status" }),
    token,
    contaId
  );
  var fuso = conta.timezone_name || "America/Sao_Paulo";
  await pool.query(
    `INSERT INTO meta_contas (conta_id, nome, moeda, fuso, atualizado_em)
     VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE nome = VALUES(nome), moeda = VALUES(moeda), fuso = VALUES(fuso), atualizado_em = VALUES(atualizado_em)`,
    [contaId, corta(conta.name, 255), corta(conta.currency, 10), corta(fuso, 60)]
  );

  var [[jaTem]] = await pool.query("SELECT COUNT(*) AS n FROM meta_anuncios_diario WHERE conta_id = ?", [contaId]);
  var dias = Number(jaTem.n) > 0 ? diasPedidos || DIAS_COLETA : DIAS_PRIMEIRA_COLETA;
  var ate = hojeNoFuso(fuso);
  var desde = somarDias(ate, -(dias - 1));

  var insights = await chamarPaginado(
    urlGraph("act_" + contaId + "/insights", {
      level: "ad",
      time_increment: "1",
      time_range: JSON.stringify({ since: desde, until: ate }),
      fields: CAMPOS_INSIGHTS,
      limit: "500",
    }),
    token,
    contaId
  );

  var vivos = await chamarPaginado(
    urlGraph("act_" + contaId + "/ads", {
      fields: CAMPOS_ANUNCIO,
      effective_status: JSON.stringify(STATUS_VIVOS),
      limit: "200",
    }),
    token,
    contaId
  );

  // Anúncios que precisam do estado atual e não vieram na lista dos vivos:
  // os que tiveram números na janela e os que a coleta anterior viu no ar.
  var conhecidos = new Set(
    vivos.map(function (a) {
      return String(a.id);
    })
  );
  var faltam = new Set();
  insights.forEach(function (l) {
    if (l.ad_id && !conhecidos.has(String(l.ad_id))) faltam.add(String(l.ad_id));
  });
  // (os que já estavam pausados na coleta anterior e não gastaram na janela
  // continuam como estavam: nada mudou neles.)
  var [antes] = await pool.query(
    "SELECT anuncio_id FROM meta_anuncios WHERE conta_id = ? AND status_efetivo IN (?)",
    [contaId, STATUS_VIVOS]
  );
  antes.forEach(function (l) {
    if (!conhecidos.has(l.anuncio_id)) faltam.add(l.anuncio_id);
  });
  var extras = await anunciosPorId(Array.from(faltam), token, contaId);
  var anuncios = vivos.concat(extras);

  var linhas = insights
    .filter(function (l) {
      return l.ad_id && l.date_start;
    })
    .map(function (l) {
      return linhaDiaria(contaId, l);
    });

  var con = await pool.getConnection();
  try {
    await con.beginTransaction();
    await con.query("DELETE FROM meta_anuncios_diario WHERE conta_id = ? AND dia BETWEEN ? AND ?", [contaId, desde, ate]);
    for (var i = 0; i < linhas.length; i += 200) {
      await con.query(
        `INSERT INTO meta_anuncios_diario
           (anuncio_id, dia, conta_id, anuncio_nome, campanha_id, campanha_nome, conjunto_id, conjunto_nome,
            gasto, impressoes, cliques, cliques_link, lp_views, leads, cadastros, compras, valor_compras, conversas, acoes_json)
         VALUES ?
         ON DUPLICATE KEY UPDATE gasto = VALUES(gasto)`,
        [linhas.slice(i, i + 200)]
      );
    }
    await gravarAnuncios(con, contaId, anuncios);
    await con.commit();
  } catch (e) {
    await con.rollback();
    throw e;
  } finally {
    con.release();
  }

  var comNumeros = new Set(
    linhas.map(function (l) {
      return l[0];
    })
  ).size;
  return { desde: desde, ate: ate, anuncios: comNumeros, noAr: vivos.length };
}

// Minutos desde a última coleta (deu certo ou não). soCompletas: ignora as
// rápidas (o botão "Atualizar agora" não fica bloqueado por elas).
export async function minutosDesdeUltimaColeta(pool, soCompletas) {
  var [[l]] = await pool.query(
    "SELECT TIMESTAMPDIFF(SECOND, MAX(coletado_em), UTC_TIMESTAMP()) AS seg FROM meta_coletas" +
      (soCompletas ? " WHERE origem <> 'rapida'" : "")
  );
  return l && l.seg != null ? Number(l.seg) / 60 : null;
}

// Coleta todas as contas configuradas. origem: 'cron', 'manual' ou 'auto'.
// opcoes.rapida: só ontem e hoje, no máximo a cada INTERVALO_RAPIDA_MIN
// (gravada com origem 'rapida').
// Lança erro com .status quando não dá pra coletar (sem configuração, cedo
// demais desde a última, outra coleta em andamento); o erro de uma conta não
// impede as outras.
export async function coletar(pool, origem, opcoes) {
  var rapida = !!(opcoes && opcoes.rapida);
  var token = process.env.META_ACCESS_TOKEN;
  var contas = contasConfiguradas();
  if (!token || contas.length === 0) {
    throw erroComStatus("META_ACCESS_TOKEN e META_AD_ACCOUNT_IDS precisam estar configurados no servidor", 400);
  }

  if (origem !== "cron") {
    var intervalo = rapida ? INTERVALO_RAPIDA_MIN : INTERVALO_MINIMO_MIN;
    var min = await minutosDesdeUltimaColeta(pool, !rapida);
    if (min !== null && min < intervalo) {
      var e = erroComStatus(
        "A última atualização foi há menos de " + intervalo + " minutos; espere um pouco antes de pedir outra",
        429
      );
      e.esperarSeg = Math.ceil((intervalo - min) * 60);
      throw e;
    }
  }

  // Uma coleta por vez no painel todo (várias abas abertas, cron junto com a
  // página...). GET_LOCK vale enquanto a conexão que pegou estiver aberta.
  var trava = await pool.getConnection();
  try {
    var [[l]] = await trava.query("SELECT GET_LOCK('relinq_meta_coleta', 0) AS ok");
    if (!l || Number(l.ok) !== 1) {
      var ocupado = erroComStatus("Já tem uma atualização com a Meta em andamento; os números chegam em instantes", 429);
      ocupado.esperarSeg = 20;
      throw ocupado;
    }
    try {
      return await coletarContas(pool, contas, token, rapida ? "rapida" : origem, rapida ? DIAS_RAPIDA : null);
    } finally {
      await trava.query("SELECT RELEASE_LOCK('relinq_meta_coleta')");
    }
  } finally {
    trava.release();
  }
}

async function coletarContas(pool, contas, token, origem, dias) {
  var resultados = [];
  for (var i = 0; i < contas.length; i++) {
    var contaId = contas[i];
    try {
      var r = await coletarConta(pool, contaId, token, dias);
      await pool.query(
        `INSERT INTO meta_coletas (coletado_em, conta_id, origem, desde, ate, ok, anuncios, erro)
         VALUES (UTC_TIMESTAMP(), ?, ?, ?, ?, 1, ?, NULL)`,
        [contaId, origem, r.desde, r.ate, r.anuncios]
      );
      resultados.push({ conta: contaId, ok: true, desde: r.desde, ate: r.ate, anuncios: r.anuncios, noAr: r.noAr });
    } catch (erro) {
      // Tabela que falta é problema de instalação, não da conta: sobe.
      if (erro && erro.code === "ER_NO_SUCH_TABLE") throw erro;
      var msg = erro && erro.status ? erro.message : "Erro interno ao gravar a coleta";
      if (!(erro && erro.status)) console.error("Erro na coleta da Meta (act_" + contaId + "):", erro);
      await pool.query(
        `INSERT INTO meta_coletas (coletado_em, conta_id, origem, ok, erro) VALUES (UTC_TIMESTAMP(), ?, ?, 0, ?)`,
        [contaId, origem, msg.slice(0, 255)]
      );
      resultados.push({ conta: contaId, ok: false, erro: msg });
    }
  }
  await pool.query("DELETE FROM meta_coletas WHERE coletado_em < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)", [
    DIAS_HISTORICO_COLETAS,
  ]);
  return resultados;
}
