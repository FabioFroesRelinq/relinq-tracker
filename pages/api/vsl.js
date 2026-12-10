import { getPool } from "../../lib/db";
import { origemDoEvento, rotuloDaOrigem } from "../../lib/origem";
import { lerMetas, gravarMetas } from "../../lib/vsl";
import { comLogin } from "../../lib/auth";

// Aba /vsl: tudo de uma VSL (um video_id dentro de uma LP) no período —
// funil visita → play → pitch → CTA → conversão, curva de retenção, quanto
// cada um assistiu e a quebra por origem do tráfego.
//
// GET  ?inicio&fim[&site&video]  -> lista de VSLs + números da escolhida
//                                   (sem site/video: a com mais plays)
// PUT  { site, video, nome, pitch_segundos, ... } -> salva a configuração
//
// Tudo é contado por VISITANTE (visitor_id), não por sessão: quem volta e
// assiste de novo conta uma vez, com o ponto mais longe que alcançou.

// Eventos que nunca são "conversão" (a lista de opções ignora).
const FORA_DAS_OPCOES = new Set(["visita", "scroll_profundidade", "tempo_pagina", "whatsapp_nao_abriu"]);
// Sem evento de conversão configurado, usa o primeiro destes que existir.
const PREFERENCIA_CONVERSAO = ["conversao", "lead_capturado", "card_criado", "quiz_finalizado", "whatsapp_aberto"];

const RE_EVENTO = /^[a-z0-9_]{1,50}$/;

function periodo(query) {
  const inicio = /^\d{4}-\d{2}-\d{2}$/.test(query.inicio || "")
    ? query.inicio
    : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const fim = /^\d{4}-\d{2}-\d{2}$/.test(query.fim || "") ? query.fim : new Date().toISOString().slice(0, 10);
  return { inicio, fim, de: `${inicio} 00:00:00`, ate: `${fim} 23:59:59` };
}

function semTabela(erro) {
  return erro && (erro.code === "ER_NO_SUCH_TABLE" || erro.code === "ER_BAD_FIELD_ERROR");
}

async function lerConfigs(pool) {
  try {
    const [linhas] = await pool.query(
      `SELECT s.slug, c.video_id, c.nome, c.pitch_segundos, c.duracao_segundos, c.evento_cta,
              c.evento_conversao, c.valor_conversao, c.metas_json
       FROM vsl_config c JOIN sites s ON s.id = c.site_id`
    );
    return { disponivel: true, linhas };
  } catch (erro) {
    if (semTabela(erro)) return { disponivel: false, linhas: [] };
    throw erro;
  }
}

// Primeira visita de cada visitante na LP dentro do período: é ela que diz
// de onde a pessoa veio (fonte, campanha, criativo) e em que dia entrou.
async function lerVisitantes(pool, siteId, p) {
  const sql = (comOrigem) => `
    SELECT v.visitor_id, v.utm_source, v.utm_medium, v.utm_campaign, v.utm_content, v.dispositivo,
           ${comOrigem ? "v.origem_canal, v.origem_fonte, v.click_id_tipo" : "NULL AS origem_canal, NULL AS origem_fonte, NULL AS click_id_tipo"},
           DATE_FORMAT(v.criado_em, '%Y-%m-%d') AS dia
    FROM (
      SELECT visitor_id, MIN(id) AS id
      FROM events
      WHERE site_id = ? AND tipo_evento = 'visita' AND visitor_id IS NOT NULL AND criado_em BETWEEN ? AND ?
      GROUP BY visitor_id
    ) p
    STRAIGHT_JOIN events v ON v.id = p.id`;
  const params = [siteId, p.de, p.ate];
  try {
    const [linhas] = await pool.query(sql(true), params);
    return linhas;
  } catch (erro) {
    if (!(erro && erro.code === "ER_BAD_FIELD_ERROR")) throw erro;
    const [linhas] = await pool.query(sql(false), params);
    return linhas;
  }
}

// Por visitante que deu play: maior marco de 10%, maior segundo alcançado
// (video_assistido ou pausa), se terminou e a duração que o player informou.
async function lerEspectadores(pool, siteId, videoId, p) {
  const [linhas] = await pool.query(
    `SELECT visitor_id,
            MAX(tipo_evento = 'video_play') AS deu_play,
            DATE_FORMAT(MIN(CASE WHEN tipo_evento = 'video_play' THEN criado_em END), '%Y-%m-%d') AS dia_play,
            MAX(CASE WHEN tipo_evento = 'video_progress' THEN valor END) AS max_marco,
            MAX(CASE WHEN tipo_evento IN ('video_assistido', 'video_pause') THEN valor END) AS max_seg,
            MAX(tipo_evento = 'video_assistido') AS tem_segundos,
            MAX(tipo_evento = 'video_complete') AS completou,
            MAX(CASE WHEN tipo_evento = 'video_play' AND valor > 0 THEN valor END) AS dur_play,
            MAX(CASE WHEN tipo_evento = 'video_complete' AND valor > 0 THEN valor END) AS dur_fim
     FROM events
     WHERE site_id = ? AND video_id = ? AND criado_em BETWEEN ? AND ?
       AND visitor_id IS NOT NULL AND tipo_evento LIKE 'video\\_%'
     GROUP BY visitor_id`,
    [siteId, videoId, p.de, p.ate]
  );
  return linhas.filter(function (l) {
    return Number(l.deu_play) === 1 || l.max_marco !== null;
  });
}

// Duração mais informada pelos players (moda): ignora um ou outro valor torto.
function duracaoDetectada(espectadores) {
  const contagem = new Map();
  espectadores.forEach(function (e) {
    const d = Number(e.dur_play) || Number(e.dur_fim) || 0;
    if (d > 0) contagem.set(d, (contagem.get(d) || 0) + 1);
  });
  let melhor = null;
  contagem.forEach(function (n, d) {
    if (!melhor || n > melhor.n || (n === melhor.n && d > melhor.d)) melhor = { d, n };
  });
  return melhor ? melhor.d : null;
}

function rotuloFonte(v) {
  const origem = origemDoEvento({
    tipo_evento: "visita",
    origem_canal: v.origem_canal,
    origem_fonte: v.origem_fonte,
    utm_source: v.utm_source,
    utm_medium: v.utm_medium,
    click_id_tipo: v.click_id_tipo,
  });
  return rotuloDaOrigem(origem || { canal: "direto" });
}

const NOME_DISPOSITIVO = { mobile: "Celular", tablet: "Tablet", desktop: "Computador" };

function novaLinha(chave) {
  return { chave, visitantes: 0, plays: 0, pitch: 0, cta: 0, conversoes: 0, segundos: 0, comSegundos: 0 };
}

function somar(mapa, chave, pessoa) {
  if (!mapa.has(chave)) mapa.set(chave, novaLinha(chave));
  const l = mapa.get(chave);
  l.visitantes += 1;
  if (pessoa.deuPlay) l.plays += 1;
  if (pessoa.viuPitch) l.pitch += 1;
  if (pessoa.clicou) l.cta += 1;
  if (pessoa.converteu) l.conversoes += 1;
  if (pessoa.segundos !== null) {
    l.segundos += pessoa.segundos;
    l.comSegundos += 1;
  }
}

function listar(mapa) {
  return Array.from(mapa.values())
    .map(function (l) {
      const { segundos, comSegundos, ...resto } = l;
      return Object.assign(resto, { tempoMedioAssistido: comSegundos ? Math.round(segundos / comSegundos) : null });
    })
    .sort(function (a, b) {
      return b.visitantes - a.visitantes || (a.chave < b.chave ? -1 : 1);
    });
}

async function responderGet(req, res, pool) {
  const p = periodo(req.query);

  const [vslsBrutas] = await pool.query(
    `SELECT s.slug, s.nome AS site_nome, e.video_id, COUNT(DISTINCT e.visitor_id) AS plays
     FROM events e JOIN sites s ON s.id = e.site_id
     WHERE e.tipo_evento = 'video_play' AND e.video_id IS NOT NULL AND e.criado_em BETWEEN ? AND ?
     GROUP BY s.slug, s.nome, e.video_id
     ORDER BY plays DESC`,
    [p.de, p.ate]
  );
  const configs = await lerConfigs(pool);

  // VSLs configuradas aparecem na lista mesmo sem play no período.
  const vsls = vslsBrutas.map(function (v) {
    return { site: v.slug, siteNome: v.site_nome, videoId: v.video_id, plays: Number(v.plays) || 0, nome: null };
  });
  const [sitesLinhas] = await pool.query("SELECT id, slug, nome FROM sites");
  const sitePorSlug = new Map(sitesLinhas.map((s) => [s.slug, s]));
  configs.linhas.forEach(function (c) {
    let v = vsls.find((x) => x.site === c.slug && x.videoId === c.video_id);
    if (!v) {
      const s = sitePorSlug.get(c.slug);
      v = { site: c.slug, siteNome: s ? s.nome : c.slug, videoId: c.video_id, plays: 0, nome: null };
      vsls.push(v);
    }
    v.nome = c.nome || null;
  });

  const base = { periodo: { inicio: p.inicio, fim: p.fim }, configDisponivel: configs.disponivel, vsls };
  if (vsls.length === 0) return res.status(200).json(Object.assign(base, { selecionada: null }));

  const escolhida =
    vsls.find((v) => v.site === req.query.site && v.videoId === req.query.video) ||
    vsls.find((v) => v.site === req.query.site) ||
    vsls[0];
  const site = sitePorSlug.get(escolhida.site);
  const cfgLinha = configs.linhas.find((c) => c.slug === escolhida.site && c.video_id === escolhida.videoId) || {};

  const [visitantes, espectadores] = await Promise.all([
    lerVisitantes(pool, site.id, p),
    lerEspectadores(pool, site.id, escolhida.videoId, p),
  ]);

  // Quem visitou a LP ou deu play nesse vídeo no período: é o universo de
  // pessoas da VSL. A conversão pode acontecer em outra LP nossa (ex: o
  // checkout), por isso é buscada em qualquer site, só pra essas pessoas.
  const universoSql = `SELECT DISTINCT visitor_id FROM events
     WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND visitor_id IS NOT NULL
       AND (tipo_evento = 'visita' OR (tipo_evento = 'video_play' AND video_id = ?))`;
  const universoParams = [site.id, p.de, p.ate, escolhida.videoId];

  const [opcoesConversaoBrutas] = await pool.query(
    `SELECT tipo_evento, COUNT(DISTINCT visitor_id) AS visitantes
     FROM events
     WHERE criado_em BETWEEN ? AND ? AND visitor_id IN (${universoSql})
       AND tipo_evento NOT LIKE 'video\\_%'
     GROUP BY tipo_evento
     ORDER BY visitantes DESC
     LIMIT 60`,
    [p.de, p.ate, ...universoParams]
  );
  const opcoesConversao = opcoesConversaoBrutas
    .filter((o) => !FORA_DAS_OPCOES.has(o.tipo_evento))
    .map((o) => ({ evento: o.tipo_evento, visitantes: Number(o.visitantes) || 0 }));

  const [opcoesCtaBrutas] = await pool.query(
    `SELECT tipo_evento, COUNT(DISTINCT visitor_id) AS visitantes
     FROM events
     WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND tipo_evento LIKE 'clique\\_%' AND visitor_id IS NOT NULL
     GROUP BY tipo_evento
     ORDER BY visitantes DESC`,
    [site.id, p.de, p.ate]
  );
  const opcoesCta = opcoesCtaBrutas.map((o) => ({ evento: o.tipo_evento, visitantes: Number(o.visitantes) || 0 }));

  const eventoCta = cfgLinha.evento_cta || null;
  let eventoConversao = cfgLinha.evento_conversao || null;
  let conversaoAutomatica = false;
  if (!eventoConversao) {
    conversaoAutomatica = true;
    eventoConversao = PREFERENCIA_CONVERSAO.find((ev) => opcoesConversao.some((o) => o.evento === ev)) || null;
  }

  const [cliquesLinhas] = await pool.query(
    `SELECT DISTINCT visitor_id FROM events
     WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND visitor_id IS NOT NULL
       AND ${eventoCta ? "tipo_evento = ?" : "tipo_evento LIKE 'clique\\_%'"}`,
    eventoCta ? [site.id, p.de, p.ate, eventoCta] : [site.id, p.de, p.ate]
  );
  const clicaram = new Set(cliquesLinhas.map((l) => l.visitor_id));

  let converteram = new Set();
  if (eventoConversao) {
    const [convLinhas] = await pool.query(
      `SELECT DISTINCT visitor_id FROM events
       WHERE tipo_evento = ? AND criado_em BETWEEN ? AND ? AND visitor_id IN (${universoSql})`,
      [eventoConversao, p.de, p.ate, ...universoParams]
    );
    converteram = new Set(convLinhas.map((l) => l.visitor_id));
  }

  // --- Quanto cada espectador assistiu ---
  const duracao = Number(cfgLinha.duracao_segundos) || duracaoDetectada(espectadores);
  const pitchSegundos = Number(cfgLinha.pitch_segundos) || null;
  const pitchPct = duracao && pitchSegundos ? Math.min(100, (pitchSegundos / duracao) * 100) : null;

  const assistido = new Map(); // visitor_id -> { pct, segundos, dia }
  let comSegundos = 0;
  espectadores.forEach(function (e) {
    let pctAlcancado = e.max_marco !== null ? Number(e.max_marco) : 0;
    if (Number(e.completou) === 1) pctAlcancado = 100;
    if (duracao && e.max_seg !== null) pctAlcancado = Math.max(pctAlcancado, (Number(e.max_seg) / duracao) * 100);
    pctAlcancado = Math.min(100, Math.max(0, pctAlcancado));
    if (Number(e.tem_segundos) === 1) comSegundos += 1;
    assistido.set(e.visitor_id, {
      pct: pctAlcancado,
      segundos: duracao ? (pctAlcancado / 100) * duracao : null,
      dia: e.dia_play,
      completou: Number(e.completou) === 1,
    });
  });

  // --- Pessoa a pessoa: visitantes da LP + quem deu play sem visita no período ---
  const pessoas = [];
  const vistos = new Set();
  function adicionar(visitorId, v) {
    vistos.add(visitorId);
    const a = assistido.get(visitorId) || null;
    pessoas.push({
      deuPlay: !!a,
      pct: a ? a.pct : null,
      segundos: a ? a.segundos : null,
      completou: !!(a && a.completou),
      viuPitch: !!(a && pitchPct !== null && a.pct >= pitchPct),
      clicou: clicaram.has(visitorId),
      converteu: converteram.has(visitorId),
      fonte: v ? rotuloFonte(v) : "Sem visita no período",
      campanha: (v && v.utm_campaign) || "(sem campanha)",
      criativo: (v && v.utm_content) || "(sem criativo)",
      dispositivo: v ? NOME_DISPOSITIVO[v.dispositivo] || "Desconhecido" : "Desconhecido",
      dia: v ? v.dia : a ? a.dia : null,
    });
  }
  visitantes.forEach((v) => adicionar(v.visitor_id, v));
  assistido.forEach(function (_, visitorId) {
    if (!vistos.has(visitorId)) adicionar(visitorId, null);
  });

  // --- KPIs ---
  const k = {
    visitantes: pessoas.length,
    plays: 0,
    chegaramPitch: 0,
    completaram: 0,
    ctaTotal: 0,
    ctaDeQuemDeuPlay: 0,
    ctaDeQuemViuPitch: 0,
    conversoes: 0,
    convDeQuemDeuPlay: 0,
    convDeQuemDeuPlayEClicou: 0,
    convDeQuemViuPitchEClicou: 0,
    tempoMedioAssistido: null,
    pctMedioAssistido: null,
  };
  let somaSeg = 0;
  let somaPct = 0;
  pessoas.forEach(function (x) {
    if (x.clicou) k.ctaTotal += 1;
    if (x.converteu) k.conversoes += 1;
    if (!x.deuPlay) return;
    k.plays += 1;
    somaPct += x.pct;
    if (x.segundos !== null) somaSeg += x.segundos;
    if (x.completou) k.completaram += 1;
    if (x.viuPitch) k.chegaramPitch += 1;
    if (x.clicou) k.ctaDeQuemDeuPlay += 1;
    if (x.converteu) k.convDeQuemDeuPlay += 1;
    if (x.clicou && x.converteu) k.convDeQuemDeuPlayEClicou += 1;
    if (x.viuPitch && x.clicou) k.ctaDeQuemViuPitch += 1;
    if (x.viuPitch && x.clicou && x.converteu) k.convDeQuemViuPitchEClicou += 1;
  });
  if (k.plays) {
    k.pctMedioAssistido = somaPct / k.plays;
    if (duracao) k.tempoMedioAssistido = Math.round(somaSeg / k.plays);
  }

  // --- Curva de retenção: retencao[i] = espectadores que chegaram a i% ---
  const histograma = new Array(101).fill(0);
  assistido.forEach((a) => (histograma[Math.floor(a.pct)] += 1));
  const retencao = new Array(101).fill(0);
  let acumulado = 0;
  for (let i = 100; i >= 0; i--) {
    acumulado += histograma[i];
    retencao[i] = acumulado;
  }

  // --- Conversão por quanto assistiu ---
  const faixas = pitchPct !== null
    ? [
        { chave: "sem_play", rotulo: "Não deu play", teste: (x) => !x.deuPlay },
        { chave: "antes_pitch", rotulo: "Saiu antes do pitch", teste: (x) => x.deuPlay && !x.viuPitch },
        { chave: "viu_pitch", rotulo: "Chegou no pitch", teste: (x) => x.viuPitch },
      ]
    : [
        { chave: "sem_play", rotulo: "Não deu play", teste: (x) => !x.deuPlay },
        { chave: "q1", rotulo: "Assistiu até 25%", teste: (x) => x.deuPlay && x.pct < 25 },
        { chave: "q2", rotulo: "De 25% a 50%", teste: (x) => x.deuPlay && x.pct >= 25 && x.pct < 50 },
        { chave: "q3", rotulo: "De 50% a 75%", teste: (x) => x.deuPlay && x.pct >= 50 && x.pct < 75 },
        { chave: "q4", rotulo: "75% ou mais", teste: (x) => x.deuPlay && x.pct >= 75 },
      ];
  const porAssistido = faixas.map(function (f) {
    const grupo = pessoas.filter(f.teste);
    return {
      chave: f.chave,
      rotulo: f.rotulo,
      pessoas: grupo.length,
      cta: grupo.filter((x) => x.clicou).length,
      conversoes: grupo.filter((x) => x.converteu).length,
    };
  });

  // --- Quebras por origem e por dia ---
  const dimensoes = { fonte: new Map(), campanha: new Map(), criativo: new Map(), dispositivo: new Map() };
  const porDia = new Map();
  pessoas.forEach(function (x) {
    Object.keys(dimensoes).forEach((d) => somar(dimensoes[d], x[d], x));
    if (x.dia) somar(porDia, x.dia, x);
  });
  const porOrigem = {};
  Object.keys(dimensoes).forEach((d) => (porOrigem[d] = listar(dimensoes[d])));
  const diario = listar(porDia).sort((a, b) => (a.chave < b.chave ? -1 : 1));

  return res.status(200).json(
    Object.assign(base, {
      selecionada: { site: escolhida.site, siteNome: escolhida.siteNome, videoId: escolhida.videoId },
      config: {
        nome: cfgLinha.nome || null,
        pitchSegundos,
        duracaoSegundos: Number(cfgLinha.duracao_segundos) || null,
        eventoCta,
        eventoConversao: cfgLinha.evento_conversao || null,
        valorConversao: cfgLinha.valor_conversao !== undefined && cfgLinha.valor_conversao !== null ? Number(cfgLinha.valor_conversao) : null,
        metas: lerMetas(cfgLinha.metas_json),
      },
      duracao,
      duracaoDetectada: duracaoDetectada(espectadores),
      pitchPct,
      eventoConversaoUsado: eventoConversao,
      conversaoAutomatica,
      opcoesCta,
      opcoesConversao,
      precisao: { espectadores: assistido.size, comSegundos },
      kpis: k,
      retencao,
      porAssistido,
      porOrigem,
      diario,
    })
  );
}

function inteiroOuNull(v, max) {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

async function responderPut(req, res, pool) {
  const corpo = req.body || {};
  if (!corpo.site || !corpo.video) {
    return res.status(400).json({ erro: "Campos 'site' e 'video' são obrigatórios" });
  }
  const [[site]] = await pool.query("SELECT id FROM sites WHERE slug = ? LIMIT 1", [corpo.site]);
  if (!site) return res.status(404).json({ erro: `Site '${corpo.site}' não encontrado` });

  const evento = (v) => (typeof v === "string" && RE_EVENTO.test(v) ? v : null);
  const valor = Number(corpo.valor_conversao);
  const linha = [
    site.id,
    String(corpo.video).slice(0, 100),
    typeof corpo.nome === "string" && corpo.nome.trim() ? corpo.nome.trim().slice(0, 150) : null,
    inteiroOuNull(corpo.pitch_segundos, 6 * 3600),
    inteiroOuNull(corpo.duracao_segundos, 6 * 3600),
    evento(corpo.evento_cta),
    evento(corpo.evento_conversao),
    corpo.valor_conversao !== "" && corpo.valor_conversao !== null && Number.isFinite(valor) && valor > 0 ? valor : null,
    gravarMetas(corpo.metas),
  ];

  try {
    await pool.query(
      `INSERT INTO vsl_config
         (site_id, video_id, nome, pitch_segundos, duracao_segundos, evento_cta, evento_conversao, valor_conversao, metas_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE nome = VALUES(nome), pitch_segundos = VALUES(pitch_segundos),
         duracao_segundos = VALUES(duracao_segundos), evento_cta = VALUES(evento_cta),
         evento_conversao = VALUES(evento_conversao), valor_conversao = VALUES(valor_conversao),
         metas_json = VALUES(metas_json)`,
      linha
    );
  } catch (erro) {
    if (semTabela(erro)) {
      return res.status(409).json({ erro: "Falta rodar a db/migration-13.sql no banco pra salvar a configuração da VSL" });
    }
    throw erro;
  }
  return res.status(200).json({ ok: true });
}

async function handler(req, res) {
  const pool = getPool();
  try {
    if (req.method === "GET") return await responderGet(req, res, pool);
    if (req.method === "PUT") return await responderPut(req, res, pool);
    return res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    console.error("Erro na aba VSL:", erro);
    return res.status(500).json({ erro: "Erro interno ao calcular a VSL" });
  }
}

// Só com login (sessão conferida no banco, ver lib/auth.js).
export default comLogin(handler);
