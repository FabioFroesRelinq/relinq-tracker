// Leitura da aba /anuncios: junta o que a coleta da Meta gravou (lib/meta.js,
// db/migration-15.sql) com as visitas e conversões do tracker.
//
// Como uma visita vira "deste anúncio" (primeira regra que casar):
//   1. utm_content = ID do anúncio ({{ad.id}} nos parâmetros de URL)
//   2. utm_content = nome do anúncio ({{ad.name}}), desempatando por
//      campanha (utm_campaign) e conjunto (utm_term) quando há nomes repetidos
//   3. utm_term = ID ou nome do conjunto -> conta só no conjunto
//   4. utm_campaign = ID ou nome da campanha -> conta só na campanha
// Casamentos por NOME só valem pra visitas que parecem vir da Meta
// (utm_source facebook/instagram/fb/ig..., ou com fbclid), pra uma campanha do
// Google com o mesmo nome não entrar na conta. Por ID valem sempre.
//
// Cada visitante conta uma vez: vale a primeira visita dele no período que
// casou com algum anúncio. Conversão = o visitante disparou o evento escolhido
// (em qualquer LP) depois dessa visita, dentro do período.

import { infoFuso } from "./fuso";
import { contasConfiguradas, metaConfigurado, IDADE_MAXIMA_MIN, STATUS_VIVOS } from "./meta";

// Eventos que nunca são "conversão" (a lista de opções ignora).
const FORA_DAS_OPCOES = new Set(["visita", "scroll_profundidade", "tempo_pagina", "whatsapp_nao_abriu"]);
// Sem evento escolhido, usa o primeiro destes que existir.
const PREFERENCIA_CONVERSAO = ["conversao", "lead_capturado", "card_criado", "quiz_finalizado", "whatsapp_aberto"];
// Meta principal da LP (migration-6) -> evento que a representa.
const EVENTO_DA_META = {
  conversao: "conversao",
  card_criado: "card_criado",
  whatsapp: "whatsapp_aberto",
  cadastro: "quiz_finalizado",
};

const RE_EVENTO = /^[a-z0-9_]{1,50}$/;
const RE_FONTE_META = /^(fb|facebook|ig|instagram|meta|an|audience_network|messenger|msg|threads|whatsapp)$|facebook|instagram/i;

function norm(s) {
  return String(s == null ? "" : s)
    .trim()
    .toLowerCase();
}

function semTabela(erro) {
  return erro && (erro.code === "ER_NO_SUCH_TABLE" || erro.code === "ER_BAD_FIELD_ERROR");
}

export function periodo(query) {
  const hoje = new Date();
  const padraoInicio = new Date(hoje.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const inicio = /^\d{4}-\d{2}-\d{2}$/.test(query.inicio || "") ? query.inicio : padraoInicio;
  const fim = /^\d{4}-\d{2}-\d{2}$/.test(query.fim || "") ? query.fim : hoje.toISOString().slice(0, 10);
  return { inicio, fim };
}

function diasEntre(inicio, fim) {
  var dias = [];
  var d = new Date(inicio + "T12:00:00Z");
  var f = new Date(fim + "T12:00:00Z");
  for (var i = 0; d <= f && i < 400; i++) {
    dias.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return dias;
}

async function lerColetas(pool) {
  var [contas] = await pool.query("SELECT conta_id, nome, moeda, fuso FROM meta_contas");
  var [ultimas] = await pool.query(
    `SELECT c.conta_id, c.ok, c.erro, c.origem, c.desde, c.ate,
            DATE_FORMAT(c.coletado_em, '%Y-%m-%dT%H:%i:%sZ') AS em,
            TIMESTAMPDIFF(MINUTE, c.coletado_em, UTC_TIMESTAMP()) AS idade_min
       FROM meta_coletas c
       JOIN (SELECT conta_id, MAX(id) AS id FROM meta_coletas GROUP BY conta_id) u ON u.id = c.id`
  );
  var [ultimasOk] = await pool.query(
    `SELECT conta_id, DATE_FORMAT(MAX(coletado_em), '%Y-%m-%dT%H:%i:%sZ') AS em,
            TIMESTAMPDIFF(MINUTE, MAX(coletado_em), UTC_TIMESTAMP()) AS idade_min
       FROM meta_coletas WHERE ok = 1 GROUP BY conta_id`
  );
  return { contas: contas, ultimas: ultimas, ultimasOk: ultimasOk };
}

// Números da Meta no período, por anúncio, + estado atual dos anúncios no ar.
async function lerAnuncios(pool, contas, p) {
  var [porAnuncio] = await pool.query(
    `SELECT d.anuncio_id, d.conta_id,
            SUBSTRING_INDEX(GROUP_CONCAT(d.anuncio_nome ORDER BY d.dia DESC SEPARATOR '\\n'), '\\n', 1) AS anuncio_nome,
            SUBSTRING_INDEX(GROUP_CONCAT(d.campanha_id ORDER BY d.dia DESC), ',', 1) AS campanha_id,
            SUBSTRING_INDEX(GROUP_CONCAT(d.campanha_nome ORDER BY d.dia DESC SEPARATOR '\\n'), '\\n', 1) AS campanha_nome,
            SUBSTRING_INDEX(GROUP_CONCAT(d.conjunto_id ORDER BY d.dia DESC), ',', 1) AS conjunto_id,
            SUBSTRING_INDEX(GROUP_CONCAT(d.conjunto_nome ORDER BY d.dia DESC SEPARATOR '\\n'), '\\n', 1) AS conjunto_nome,
            SUM(d.gasto) AS gasto, SUM(d.impressoes) AS impressoes, SUM(d.cliques) AS cliques,
            SUM(d.cliques_link) AS cliques_link, SUM(d.lp_views) AS lp_views, SUM(d.leads) AS leads,
            SUM(d.cadastros) AS cadastros, SUM(d.compras) AS compras, SUM(d.valor_compras) AS valor_compras,
            SUM(d.conversas) AS conversas
       FROM meta_anuncios_diario d
      WHERE d.conta_id IN (?) AND d.dia BETWEEN ? AND ?
      GROUP BY d.anuncio_id, d.conta_id`,
    [contas, p.inicio, p.fim]
  );

  var [estado] = await pool.query(
    `SELECT anuncio_id, conta_id, nome, status_efetivo, campanha_id, campanha_nome, campanha_status, campanha_objetivo,
            campanha_orcamento_diario, campanha_orcamento_total, conjunto_id, conjunto_nome, conjunto_status,
            conjunto_orcamento_diario, conjunto_orcamento_total, url_tags, miniatura
       FROM meta_anuncios
      WHERE conta_id IN (?)`,
    [contas]
  );
  var porId = new Map();
  estado.forEach(function (e) {
    porId.set(e.anuncio_id, e);
  });

  function n(v) {
    return Number(v) || 0;
  }
  function dinheiro(v) {
    return v == null ? null : Number(v);
  }

  // A Meta às vezes deixa o anúncio "WITH_ISSUES" mesmo com a campanha
  // pausada; pra quem lê o painel, o que vale é que ele não está rodando.
  var PARADO = ["PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "ARCHIVED", "DELETED"];
  function statusReal(e) {
    if (!e) return null;
    if (PARADO.indexOf(e.campanha_status) >= 0) return "CAMPAIGN_PAUSED";
    if (PARADO.indexOf(e.conjunto_status) >= 0 && e.status_efetivo !== "PAUSED") return "ADSET_PAUSED";
    return e.status_efetivo;
  }

  var lista = [];
  var vistos = new Set();
  function montar(id, d, e) {
    vistos.add(id);
    var status = statusReal(e);
    var ativo = status === "ACTIVE";
    lista.push({
      id: id,
      conta: (e && e.conta_id) || (d && d.conta_id),
      nome: (e && e.nome) || (d && d.anuncio_nome) || id,
      status: status,
      ativo: !!ativo,
      campanhaId: (e && e.campanha_id) || (d && d.campanha_id) || null,
      campanhaNome: (e && e.campanha_nome) || (d && d.campanha_nome) || null,
      campanhaStatus: e ? e.campanha_status : null,
      objetivo: e ? e.campanha_objetivo : null,
      campanhaOrcDiario: e ? dinheiro(e.campanha_orcamento_diario) : null,
      campanhaOrcTotal: e ? dinheiro(e.campanha_orcamento_total) : null,
      conjuntoId: (e && e.conjunto_id) || (d && d.conjunto_id) || null,
      conjuntoNome: (e && e.conjunto_nome) || (d && d.conjunto_nome) || null,
      conjuntoStatus: e ? e.conjunto_status : null,
      conjuntoOrcDiario: e ? dinheiro(e.conjunto_orcamento_diario) : null,
      conjuntoOrcTotal: e ? dinheiro(e.conjunto_orcamento_total) : null,
      urlTags: e ? e.url_tags : null,
      miniatura: e ? e.miniatura : null,
      gasto: d ? n(d.gasto) : 0,
      impressoes: d ? n(d.impressoes) : 0,
      cliques: d ? n(d.cliques) : 0,
      cliquesLink: d ? n(d.cliques_link) : 0,
      lpViews: d ? n(d.lp_views) : 0,
      leads: d ? n(d.leads) : 0,
      cadastros: d ? n(d.cadastros) : 0,
      compras: d ? n(d.compras) : 0,
      valorCompras: d ? n(d.valor_compras) : 0,
      conversas: d ? n(d.conversas) : 0,
      visitantes: 0,
      conversoes: 0,
      lps: {},
    });
  }
  porAnuncio.forEach(function (d) {
    montar(d.anuncio_id, d, porId.get(d.anuncio_id));
  });
  // Anúncios no ar (ou tentando entrar) sem nenhum número no período também
  // aparecem: acabou de subir, travado em análise, reprovado...
  estado.forEach(function (e) {
    if (!vistos.has(e.anuncio_id) && STATUS_VIVOS.indexOf(statusReal(e)) >= 0) montar(e.anuncio_id, null, e);
  });
  return lista;
}

async function lerDiario(pool, contas, p) {
  var [linhas] = await pool.query(
    `SELECT DATE_FORMAT(dia, '%Y-%m-%d') AS dia, SUM(gasto) AS gasto, SUM(impressoes) AS impressoes,
            SUM(cliques_link) AS cliques_link
       FROM meta_anuncios_diario
      WHERE conta_id IN (?) AND dia BETWEEN ? AND ?
      GROUP BY dia`,
    [contas, p.inicio, p.fim]
  );
  var porDia = {};
  linhas.forEach(function (l) {
    porDia[l.dia] = l;
  });
  return diasEntre(p.inicio, p.fim).map(function (dia) {
    var l = porDia[dia];
    return {
      dia: dia,
      gasto: l ? Number(l.gasto) || 0 : 0,
      impressoes: l ? Number(l.impressoes) || 0 : 0,
      cliquesLink: l ? Number(l.cliques_link) || 0 : 0,
    };
  });
}

async function lerSites(pool) {
  try {
    var [s] = await pool.query("SELECT id, slug, nome, meta_principal FROM sites");
    return s;
  } catch (erro) {
    if (!(erro && erro.code === "ER_BAD_FIELD_ERROR")) throw erro;
    var [s2] = await pool.query("SELECT id, slug, nome, NULL AS meta_principal FROM sites");
    return s2;
  }
}

// Visitas com alguma UTM (ou fbclid) no período, em ordem de chegada.
async function lerVisitas(pool, siteIds, de, ate, desl) {
  var sql = function (comClick) {
    return `SELECT visitor_id, site_id, utm_source, utm_campaign, utm_content, utm_term,
                   ${comClick ? "click_id_tipo" : "NULL AS click_id_tipo"},
                   DATE_FORMAT(criado_em, '%Y-%m-%d %H:%i:%s') AS em
              FROM events
             WHERE site_id IN (?) AND tipo_evento = 'visita' AND visitor_id IS NOT NULL
               AND criado_em BETWEEN DATE_SUB(?, INTERVAL ${desl} MINUTE) AND DATE_SUB(?, INTERVAL ${desl} MINUTE)
               AND (utm_content IS NOT NULL OR utm_campaign IS NOT NULL OR utm_term IS NOT NULL
                    ${comClick ? "OR click_id_tipo = 'fbclid'" : ""})
             ORDER BY criado_em, id`;
  };
  var params = [siteIds, de, ate];
  try {
    var [l] = await pool.query(sql(true), params);
    return l;
  } catch (erro) {
    if (!(erro && erro.code === "ER_BAD_FIELD_ERROR")) throw erro;
    var [l2] = await pool.query(sql(false), params);
    return l2;
  }
}

// Índices pra achar anúncio / conjunto / campanha por ID ou nome.
function montarIndices(anuncios) {
  var ix = {
    anuncioId: new Map(),
    anuncioNome: new Map(),
    conjuntoId: new Map(),
    conjuntoNome: new Map(),
    campanhaId: new Map(),
    campanhaNome: new Map(),
  };
  function add(mapa, chave, valor) {
    var k = norm(chave);
    if (!k) return;
    if (!mapa.has(k)) mapa.set(k, []);
    if (mapa.get(k).indexOf(valor) < 0) mapa.get(k).push(valor);
  }
  anuncios.forEach(function (a) {
    add(ix.anuncioId, a.id, a);
    add(ix.anuncioNome, a.nome, a);
    if (a.conjuntoId) {
      add(ix.conjuntoId, a.conjuntoId, a.conjuntoId);
      add(ix.conjuntoNome, a.conjuntoNome, a.conjuntoId);
    }
    if (a.campanhaId) {
      add(ix.campanhaId, a.campanhaId, a.campanhaId);
      add(ix.campanhaNome, a.campanhaNome, a.campanhaId);
    }
  });
  ix.campanhaDoConjunto = new Map();
  anuncios.forEach(function (a) {
    if (a.conjuntoId && a.campanhaId) ix.campanhaDoConjunto.set(a.conjuntoId, a.campanhaId);
  });
  return ix;
}

function pareceMeta(v) {
  return RE_FONTE_META.test(String(v.utm_source || "")) || v.click_id_tipo === "fbclid";
}

// Devolve { nivel: 'anuncio'|'conjunto'|'campanha', anuncio?, conjuntoId?, campanhaId? }
// ou { nivel: null, motivo } quando não casou.
function casar(v, ix) {
  var meta = pareceMeta(v);
  var c = norm(v.utm_content);
  var cp = norm(v.utm_campaign);
  var t = norm(v.utm_term);

  var porId = c && ix.anuncioId.get(c);
  if (porId && porId.length) return { nivel: "anuncio", anuncio: porId[0] };

  var campanhas = [];
  if (cp) campanhas = (ix.campanhaId.get(cp) || []).concat(meta ? ix.campanhaNome.get(cp) || [] : []);
  var conjuntos = [];
  if (t) conjuntos = (ix.conjuntoId.get(t) || []).concat(meta ? ix.conjuntoNome.get(t) || [] : []);

  if (c && meta && ix.anuncioNome.has(c)) {
    var cands = ix.anuncioNome.get(c);
    if (cands.length > 1 && campanhas.length) {
      var f1 = cands.filter(function (a) {
        return campanhas.indexOf(a.campanhaId) >= 0;
      });
      if (f1.length) cands = f1;
    }
    if (cands.length > 1 && conjuntos.length) {
      var f2 = cands.filter(function (a) {
        return conjuntos.indexOf(a.conjuntoId) >= 0;
      });
      if (f2.length) cands = f2;
    }
    if (cands.length === 1) return { nivel: "anuncio", anuncio: cands[0] };
    // Nome repetido em vários anúncios: sobe pro conjunto ou campanha, se
    // todos forem do mesmo.
    var conjs = unicos(cands.map(function (a) {
      return a.conjuntoId;
    }));
    if (conjs.length === 1 && conjs[0]) return { nivel: "conjunto", conjuntoId: conjs[0], campanhaId: cands[0].campanhaId };
    var camps = unicos(cands.map(function (a) {
      return a.campanhaId;
    }));
    if (camps.length === 1 && camps[0]) return { nivel: "campanha", campanhaId: camps[0] };
    if (cp && !campanhas.length) {
      return { nivel: null, motivo: "Campanha da UTM não está entre as coletadas da Meta (e o nome do anúncio existe em várias)" };
    }
    return { nivel: null, motivo: "Nome de anúncio repetido em campanhas diferentes" };
  }

  conjuntos = unicos(conjuntos);
  if (conjuntos.length === 1) {
    return { nivel: "conjunto", conjuntoId: conjuntos[0], campanhaId: ix.campanhaDoConjunto.get(conjuntos[0]) || null };
  }
  campanhas = unicos(campanhas);
  if (campanhas.length === 1) return { nivel: "campanha", campanhaId: campanhas[0] };
  if (campanhas.length > 1) return { nivel: null, motivo: "Nome de campanha repetido" };

  if (!meta) return { nivel: null, motivo: null }; // não é da Meta: não entra em lugar nenhum
  if (c === "{{ad.id}}" || c === "{{ad.name}}") return { nivel: null, motivo: "UTM sem substituir (visita de pré-visualização)" };
  return { nivel: null, motivo: c || cp ? "UTM não bate com nenhum anúncio coletado" : "Veio da Meta sem UTM de anúncio" };
}

function unicos(lista) {
  var r = [];
  lista.forEach(function (x) {
    if (r.indexOf(x) < 0) r.push(x);
  });
  return r;
}

// Por visitante atribuído: eventos (fora os de ruído) depois da visita do anúncio.
async function lerEventosDosVisitantes(pool, visitantes, siteIds, de, ate, desl) {
  var ids = Array.from(visitantes.keys());
  var porVisitante = new Map();
  for (var i = 0; i < ids.length; i += 1000) {
    var lote = ids.slice(i, i + 1000);
    var [linhas] = await pool.query(
      `SELECT visitor_id, tipo_evento, DATE_FORMAT(MAX(criado_em), '%Y-%m-%d %H:%i:%s') AS ultimo
         FROM events
        WHERE visitor_id IN (?) AND site_id IN (?)
          AND criado_em BETWEEN DATE_SUB(?, INTERVAL ${desl} MINUTE) AND DATE_SUB(?, INTERVAL ${desl} MINUTE)
          AND tipo_evento NOT IN ('visita', 'scroll_profundidade', 'tempo_pagina', 'whatsapp_nao_abriu')
          AND tipo_evento NOT LIKE 'video\\_%'
        GROUP BY visitor_id, tipo_evento`,
      [lote, siteIds, de, ate]
    );
    linhas.forEach(function (l) {
      var v = visitantes.get(l.visitor_id);
      if (!v || l.ultimo < v.em || FORA_DAS_OPCOES.has(l.tipo_evento)) return;
      if (!porVisitante.has(l.visitor_id)) porVisitante.set(l.visitor_id, new Set());
      porVisitante.get(l.visitor_id).add(l.tipo_evento);
    });
  }
  return porVisitante;
}

export async function lerPainel(pool, query) {
  var configurado = metaConfigurado();
  var base = { configurado: configurado, tabelaOk: true, contasConfiguradas: contasConfiguradas() };

  var coletas;
  try {
    coletas = await lerColetas(pool);
  } catch (erro) {
    if (semTabela(erro)) return Object.assign(base, { tabelaOk: false });
    throw erro;
  }

  var p = periodo(query);
  var configuradas = contasConfiguradas();
  var conhecidas = coletas.contas.map(function (c) {
    return c.conta_id;
  });
  // Só mostra contas que ainda estão configuradas (tirar uma do .env esconde ela).
  var disponiveis = configuradas.length
    ? conhecidas.filter(function (c) {
        return configuradas.indexOf(c) >= 0;
      })
    : conhecidas;
  var contaPedida = String(query.conta || "").replace(/^act_/i, "");
  var contas = disponiveis.indexOf(contaPedida) >= 0 ? [contaPedida] : disponiveis;

  // Falhas: última tentativa de cada conta configurada (ou da escolhida), mesmo
  // as que nunca deram certo e por isso nem aparecem no filtro.
  var contasDasFalhas = contas.length === 1 && disponiveis.length > 1 ? contas : configuradas;
  var falhas = coletas.ultimas.filter(function (u) {
    return !Number(u.ok) && contasDasFalhas.indexOf(u.conta_id) >= 0;
  });
  var ok = coletas.ultimasOk.filter(function (u) {
    return contas.indexOf(u.conta_id) >= 0;
  });
  var ultimaOk = ok.reduce(function (m, u) {
    return !m || u.em < m.em ? u : m; // a mais antiga entre as contas: é ela que limita
  }, null);
  // Pede coleta nova quando alguma conta configurada nunca foi tentada ou a
  // última tentativa dela (deu certo ou não) passou da idade máxima. Conta com
  // erro não vira tentativa a cada abertura: espera a mesma idade máxima.
  var desatualizado = configuradas.some(function (c) {
    var u = coletas.ultimas.filter(function (x) {
      return x.conta_id === c;
    })[0];
    return !u || Number(u.idade_min) >= IDADE_MAXIMA_MIN;
  });

  var resultado = Object.assign(base, {
    periodo: p,
    contas: coletas.contas
      .filter(function (c) {
        return disponiveis.indexOf(c.conta_id) >= 0;
      })
      .map(function (c) {
        return { id: c.conta_id, nome: c.nome, moeda: c.moeda, fuso: c.fuso };
      }),
    contaSelecionada: contas.length === 1 && disponiveis.length > 1 ? contas[0] : "",
    ultimaColeta: ultimaOk ? ultimaOk.em : null,
    desatualizado: configurado && desatualizado,
    falhas: falhas.map(function (f) {
      return { conta: f.conta_id, em: f.em, erro: f.erro };
    }),
  });

  if (contas.length === 0) {
    return Object.assign(resultado, { anuncios: [], diario: [], semAnuncio: [], naoIdentificados: [], eventos: [] });
  }

  var anuncios = await lerAnuncios(pool, contas, p);
  resultado.diario = await lerDiario(pool, contas, p);

  // --- Cruzamento com o tracker ---
  var sites = await lerSites(pool);
  var siteIds = sites.map(function (s) {
    return s.id;
  });
  var nomeSite = {};
  sites.forEach(function (s) {
    nomeSite[s.id] = s;
  });
  var fuso = await infoFuso(pool);
  var desl = Math.trunc(fuso.deslocamentoMin);
  var de = p.inicio + " 00:00:00";
  var ate = p.fim + " 23:59:59";

  var ix = montarIndices(anuncios);
  var atribuidos = new Map(); // visitor_id -> { em, site_id, alvo }
  var naoCasados = new Map(); // visitor_id -> visita + motivo (só se nunca casar)
  if (siteIds.length) {
    var visitas = await lerVisitas(pool, siteIds, de, ate, desl);
    visitas.forEach(function (v) {
      if (atribuidos.has(v.visitor_id)) return;
      var r = casar(v, ix);
      if (r.nivel) {
        atribuidos.set(v.visitor_id, { em: v.em, site_id: v.site_id, alvo: r });
        naoCasados.delete(v.visitor_id);
      } else if (r.motivo && !naoCasados.has(v.visitor_id)) {
        naoCasados.set(v.visitor_id, { v: v, motivo: r.motivo });
      }
    });
  }

  var eventos = atribuidos.size
    ? await lerEventosDosVisitantes(pool, atribuidos, siteIds, de, ate, desl)
    : new Map();

  // Opções de evento de conversão: quantos visitantes atribuídos dispararam cada um.
  var contagemEventos = {};
  eventos.forEach(function (set) {
    set.forEach(function (ev) {
      contagemEventos[ev] = (contagemEventos[ev] || 0) + 1;
    });
  });
  var opcoes = Object.keys(contagemEventos)
    .map(function (ev) {
      return { evento: ev, visitantes: contagemEventos[ev] };
    })
    .sort(function (a, b) {
      return b.visitantes - a.visitantes;
    });

  // Evento padrão: a meta da LP que mais recebeu visitantes dos anúncios,
  // depois a lista de preferência.
  var visitantesPorSite = {};
  atribuidos.forEach(function (a) {
    visitantesPorSite[a.site_id] = (visitantesPorSite[a.site_id] || 0) + 1;
  });
  var siteTop = Object.keys(visitantesPorSite).sort(function (a, b) {
    return visitantesPorSite[b] - visitantesPorSite[a];
  })[0];
  var preferencia = PREFERENCIA_CONVERSAO.slice();
  var metaTop = siteTop && nomeSite[siteTop] ? EVENTO_DA_META[nomeSite[siteTop].meta_principal] : null;
  if (metaTop) preferencia.unshift(metaTop);

  var pedido = RE_EVENTO.test(String(query.conversao || "")) ? String(query.conversao) : "";
  var eventoConversao =
    pedido ||
    preferencia.filter(function (ev) {
      return contagemEventos[ev];
    })[0] ||
    null;

  // Soma nos anúncios; o que casou só no conjunto/campanha vai pra "semAnuncio".
  var porAnuncio = new Map();
  anuncios.forEach(function (a) {
    porAnuncio.set(a.id, a);
  });
  var semAnuncio = new Map(); // "conjunto:ID" ou "campanha:ID" -> { visitantes, conversoes }
  atribuidos.forEach(function (a, visitor) {
    var converteu = !!(eventoConversao && eventos.has(visitor) && eventos.get(visitor).has(eventoConversao));
    var alvo = a.alvo;
    if (alvo.nivel === "anuncio") {
      var an = porAnuncio.get(alvo.anuncio.id);
      an.visitantes += 1;
      if (converteu) an.conversoes += 1;
      var s = nomeSite[a.site_id];
      if (s) an.lps[s.nome] = (an.lps[s.nome] || 0) + 1;
    } else {
      var chave = alvo.nivel === "conjunto" ? "conjunto:" + alvo.conjuntoId : "campanha:" + alvo.campanhaId;
      if (!semAnuncio.has(chave)) {
        semAnuncio.set(chave, {
          nivel: alvo.nivel,
          conjuntoId: alvo.conjuntoId || null,
          campanhaId: alvo.campanhaId || null,
          visitantes: 0,
          conversoes: 0,
        });
      }
      var sa = semAnuncio.get(chave);
      sa.visitantes += 1;
      if (converteu) sa.conversoes += 1;
    }
  });

  // LP principal de cada anúncio (a que recebeu mais visitantes dele).
  anuncios.forEach(function (a) {
    var nomes = Object.keys(a.lps).sort(function (x, y) {
      return a.lps[y] - a.lps[x];
    });
    a.lp = nomes[0] || null;
    a.outrasLps = Math.max(0, nomes.length - 1);
    delete a.lps;
    a.utmOk = /\{\{\s*ad\.(id|name)\s*\}\}/i.test(a.urlTags || "") || a.visitantes > 0;
  });

  // Visitas com cara de Meta que não casaram com nada, agrupadas por UTM.
  var grupos = new Map();
  naoCasados.forEach(function (x) {
    var v = x.v;
    var chave = [v.utm_source || "", v.utm_campaign || "", v.utm_content || "", x.motivo].join("\u0000");
    if (!grupos.has(chave)) {
      grupos.set(chave, {
        fonte: v.utm_source || (v.click_id_tipo === "fbclid" ? "(fbclid, sem utm_source)" : null),
        campanha: v.utm_campaign || null,
        conteudo: v.utm_content || null,
        motivo: x.motivo,
        visitantes: 0,
      });
    }
    grupos.get(chave).visitantes += 1;
  });

  return Object.assign(resultado, {
    anuncios: anuncios,
    semAnuncio: Array.from(semAnuncio.values()),
    naoIdentificados: Array.from(grupos.values())
      .sort(function (a, b) {
        return b.visitantes - a.visitantes;
      })
      .slice(0, 10),
    eventos: opcoes,
    eventoConversao: eventoConversao,
    visitantesAtribuidos: atribuidos.size,
  });
}
