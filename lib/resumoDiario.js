// Resumo diário de cada LP, escrito pelo Claude (aba "Resumo do dia",
// pages/resumo.js).
//
// Quem escreve é uma tarefa agendada do Claude Code na nuvem, na conta
// Claude do time (sem chave de API): todo dia às 07:30 de Brasília ela
//   1. busca GET /api/resumo-diario-externo, que devolve as instruções, o
//      formato da resposta e, pra cada LP com pelo menos MIN_VISITANTES
//      visitantes no dia anterior, os números do dia (tracker: funil, origem,
//      dispositivo, rolagem, cliques, vídeo, horários, comparação com os 7
//      dias antes; Clarity: rolagem, tempo ativo e sinais de frustração da
//      coleta da meia-noite) e alguns visitantes "que valem a gravação";
//   2. escreve o resumo de cada LP (manchete, destaques, o que melhorar,
//      até 3 gravações pra assistir);
//   3. manda de volta em POST /api/resumo-diario-externo, que confere o
//      formato e guarda em resumos_diarios (db/migration-14.sql).
// As duas chamadas usam o segredo RESUMO_IA_SECRET (variável da Vercel).
//
// O Clarity não deixa exportar o conteúdo das gravações: o que o Claude lê
// são os números agregados (nossos e do Clarity) e o perfil de cada
// visitante candidato, identificado só por um código (V1, V2...). O ID real
// nunca sai do servidor: ao gravar, o código vira o visitante de novo, e o
// painel monta o link pra gravação dele no Clarity (tag relinq_visitor).

import { infoFuso } from "./fuso";
import { origemDoEvento, rotuloDaOrigem } from "./origem";
import { agruparPorPagina, combinarPaginas, linhasPorDimensao } from "./clarity";
import { CLARITY_INSTALADO_EM } from "./clarityPainel";
import { METAS, metaValida } from "./perfil";

// Abaixo disso o dia não tem amostra pra conclusão nenhuma: a LP não entra.
export const MIN_VISITANTES = 5;

// Segredo que a tarefa agendada manda no header Authorization.
export function segredoConfigurado() {
  return !!process.env.RESUMO_IA_SECRET;
}

// ---------------------------------------------------------------------------
// Datas. "dia" é sempre um dia do calendário de Brasília (fuso de exibição,
// lib/fuso.js); o banco guarda criado_em no relógio dele (geralmente UTC).
// ---------------------------------------------------------------------------

function doisDigitos(n) {
  return String(n).padStart(2, "0");
}

// Date (lida em UTC) -> "YYYY-MM-DD HH:MM:SS"
function fmtSql(d) {
  return (
    d.getUTCFullYear() +
    "-" +
    doisDigitos(d.getUTCMonth() + 1) +
    "-" +
    doisDigitos(d.getUTCDate()) +
    " " +
    doisDigitos(d.getUTCHours()) +
    ":" +
    doisDigitos(d.getUTCMinutes()) +
    ":" +
    doisDigitos(d.getUTCSeconds())
  );
}

export function diaValido(dia) {
  return typeof dia === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dia) && !isNaN(Date.parse(dia + "T00:00:00Z"));
}

function somarDias(dia, n) {
  return new Date(Date.parse(dia + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}

// Ontem, no calendário de Brasília.
export function diaDeOntem(fuso) {
  var agoraLocal = new Date(Date.now() + fuso.exibicaoMin * 60000);
  return somarDias(agoraLocal.toISOString().slice(0, 10), -1);
}

// Início e fim de um dia de Brasília, no relógio do banco e em UTC.
function intervalo(dia, fuso, dias) {
  var inicioUtc = Date.parse(dia + "T00:00:00Z") - fuso.exibicaoMin * 60000;
  var fimUtc = inicioUtc + (dias || 1) * 86400000 - 1000;
  return {
    banco: [fmtSql(new Date(inicioUtc + fuso.bancoMin * 60000)), fmtSql(new Date(fimUtc + fuso.bancoMin * 60000))],
    utc: [fmtSql(new Date(inicioUtc)), fmtSql(new Date(fimUtc))],
  };
}

// ---------------------------------------------------------------------------
// Coleta dos números do dia
// ---------------------------------------------------------------------------

function n(v) {
  var x = Number(v);
  return isFinite(x) ? x : 0;
}

function pct(parte, todo) {
  return todo > 0 ? Math.round((parte / todo) * 1000) / 10 : null;
}

// O que conta como "resultado" da LP, pela meta do cadastro. Sem meta:
// qualquer conversão, lead ou card.
function resultadoDoVisitante(v, meta) {
  if (meta === "card_criado") return v.cards > 0;
  if (meta === "conversao") return v.conversoes > 0;
  if (meta === "cadastro") return v.quizzes > 0;
  if (meta === "whatsapp") return v.waAbertos > 0 || (v.waVerificados === 0 && v.waCliques > 0);
  return v.conversoes > 0 || v.leads > 0 || v.cards > 0;
}

function descricaoMeta(meta) {
  if (meta && METAS[meta]) return METAS[meta].resumo;
  return "Sem meta definida no cadastro: conta como resultado qualquer conversão, lead capturado ou card criado";
}

// Uma linha por visitante do dia, com tudo que ele fez.
async function lerVisitantes(pool, siteId, faixa) {
  var [linhas] = await pool.query(
    `SELECT visitor_id,
            MAX(dispositivo) AS dispositivo,
            SUM(tipo_evento = 'visita') AS visitas,
            MIN(CASE WHEN tipo_evento = 'visita' THEN id END) AS primeira_visita,
            SUM(tipo_evento LIKE 'clique\\_%') AS cliques,
            SUBSTRING(GROUP_CONCAT(DISTINCT CASE WHEN tipo_evento LIKE 'clique\\_%'
                 THEN CONCAT(tipo_evento, IF(rotulo IS NULL, '', CONCAT(' (', rotulo, ')'))) END
                 SEPARATOR ' | '), 1, 400) AS cliques_desc,
            MAX(CASE WHEN tipo_evento = 'scroll_profundidade' THEN valor END) AS scroll,
            MAX(CASE WHEN tipo_evento = 'tempo_pagina' THEN valor END) AS tempo,
            SUM(tipo_evento = 'conversao') AS conversoes,
            SUM(tipo_evento = 'lead_capturado') AS leads,
            SUM(tipo_evento = 'card_criado') AS cards,
            SUM(tipo_evento = 'quiz_finalizado') AS quizzes,
            SUM(tipo_evento = 'clique_whatsapp') AS wa_cliques,
            SUM(tipo_evento = 'whatsapp_aberto') AS wa_abertos,
            SUM(tipo_evento IN ('whatsapp_aberto', 'whatsapp_nao_abriu')) AS wa_verificados,
            SUM(tipo_evento = 'video_play') AS video_plays,
            MAX(CASE WHEN tipo_evento = 'video_progress' THEN valor END) AS video_max
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND visitor_id IS NOT NULL
      GROUP BY visitor_id`,
    [siteId].concat(faixa)
  );

  var visitantes = linhas.map(function (l) {
    return {
      id: l.visitor_id,
      dispositivo: l.dispositivo || "desconhecido",
      visitas: n(l.visitas),
      primeiraVisita: l.primeira_visita,
      cliques: n(l.cliques),
      cliquesDesc: l.cliques_desc || "",
      scroll: l.scroll == null ? 0 : n(l.scroll),
      tempo: l.tempo == null ? null : n(l.tempo),
      conversoes: n(l.conversoes),
      leads: n(l.leads),
      cards: n(l.cards),
      quizzes: n(l.quizzes),
      waCliques: n(l.wa_cliques),
      waAbertos: n(l.wa_abertos),
      waVerificados: n(l.wa_verificados),
      videoPlays: n(l.video_plays),
      videoMax: l.video_max == null ? null : n(l.video_max),
      origem: "Direto / sem origem",
      campanha: null,
      criativo: null,
      paginaEntrada: null,
    };
  });

  // Origem de cada visitante = a da primeira visita do dia.
  var ids = visitantes
    .map(function (v) {
      return v.primeiraVisita;
    })
    .filter(Boolean);
  var porId = {};
  for (var i = 0; i < ids.length; i += 1000) {
    var lote = ids.slice(i, i + 1000);
    var visitas;
    try {
      [visitas] = await pool.query(
        `SELECT id, tipo_evento, pagina, origem_canal, origem_fonte, referrer, utm_source, utm_medium,
                utm_campaign, utm_content, click_id_tipo
           FROM events WHERE id IN (?)`,
        [lote]
      );
    } catch (erro) {
      // Sem a migration-10: só pelas UTMs.
      if (!(erro && erro.code === "ER_BAD_FIELD_ERROR")) throw erro;
      [visitas] = await pool.query(
        `SELECT id, tipo_evento, pagina, utm_source, utm_medium, utm_campaign, utm_content
           FROM events WHERE id IN (?)`,
        [lote]
      );
    }
    visitas.forEach(function (ev) {
      porId[ev.id] = ev;
    });
  }
  visitantes.forEach(function (v) {
    var ev = porId[v.primeiraVisita];
    if (!ev) return;
    var origem = origemDoEvento(ev);
    if (origem) v.origem = rotuloDaOrigem(origem);
    v.campanha = ev.utm_campaign || null;
    v.criativo = ev.utm_content || null;
    v.paginaEntrada = ev.pagina || null;
  });

  return visitantes;
}

// Agrupa visitantes por um campo e mede o funil de cada grupo.
function quebraPor(visitantes, campo, meta, limite) {
  var grupos = {};
  visitantes.forEach(function (v) {
    var chave = v[campo];
    if (chave == null || chave === "") return;
    var g = grupos[chave] || (grupos[chave] = { nome: chave, visitantes: 0, comClique: 0, resultados: 0, somaScroll: 0 });
    g.visitantes += 1;
    if (v.cliques > 0) g.comClique += 1;
    if (resultadoDoVisitante(v, meta)) g.resultados += 1;
    g.somaScroll += v.scroll;
  });
  return Object.keys(grupos)
    .map(function (k) {
      var g = grupos[k];
      return {
        nome: g.nome,
        visitantes: g.visitantes,
        taxa_clique_pct: pct(g.comClique, g.visitantes),
        resultados: g.resultados,
        taxa_resultado_pct: pct(g.resultados, g.visitantes),
        rolagem_media_pct: Math.round(g.somaScroll / g.visitantes),
      };
    })
    .sort(function (a, b) {
      return b.visitantes - a.visitantes;
    })
    .slice(0, limite || 10);
}

function resumirFunil(visitantes, meta) {
  var total = visitantes.length;
  function conta(f) {
    return visitantes.filter(f).length;
  }
  var comClique = conta(function (v) {
    return v.cliques > 0;
  });
  var comResultado = conta(function (v) {
    return resultadoDoVisitante(v, meta);
  });
  var tempos = visitantes
    .map(function (v) {
      return v.tempo;
    })
    .filter(function (t) {
      return t != null;
    })
    .sort(function (a, b) {
      return a - b;
    });
  return {
    visitantes: total,
    voltaram_mais_de_uma_vez: conta(function (v) {
      return v.visitas > 1;
    }),
    com_clique: comClique,
    taxa_clique_pct: pct(comClique, total),
    com_resultado: comResultado,
    taxa_resultado_pct: pct(comResultado, total),
    // Mesma regra da taxa de rejeição do painel: não clicou em nada nem teve resultado.
    rejeicao_pct: pct(conta(function (v) {
      return v.cliques === 0 && !resultadoDoVisitante(v, meta);
    }), total),
    tempo_mediano_seg: tempos.length ? tempos[Math.floor(tempos.length / 2)] : null,
    rolagem: {
      nao_passou_de_25_pct: pct(conta(function (v) {
        return v.scroll < 25;
      }), total),
      chegou_a_50_pct: pct(conta(function (v) {
        return v.scroll >= 50;
      }), total),
      chegou_a_75_pct: pct(conta(function (v) {
        return v.scroll >= 75;
      }), total),
      chegou_ao_fim_pct: pct(conta(function (v) {
        return v.scroll >= 100;
      }), total),
    },
    whatsapp:
      conta(function (v) {
        return v.waCliques > 0;
      }) > 0
        ? {
            clicaram: conta(function (v) {
              return v.waCliques > 0;
            }),
            abriram_verificado: conta(function (v) {
              return v.waAbertos > 0;
            }),
            verificados: conta(function (v) {
              return v.waVerificados > 0;
            }),
          }
        : null,
    eventos_de_resultado: {
      conversoes: visitantes.reduce(function (s, v) {
        return s + v.conversoes;
      }, 0),
      leads: visitantes.reduce(function (s, v) {
        return s + v.leads;
      }, 0),
      cards: visitantes.reduce(function (s, v) {
        return s + v.cards;
      }, 0),
      quizzes_finalizados: visitantes.reduce(function (s, v) {
        return s + v.quizzes;
      }, 0),
    },
  };
}

// Mesmo funil, por dia, nos 7 dias antes (pra comparar).
async function lerSemanaAnterior(pool, siteId, dia, fuso, meta) {
  var faixa = intervalo(somarDias(dia, -7), fuso, 7).banco;
  var desloc = Math.trunc(fuso.deslocamentoMin);
  var condResultado =
    meta === "card_criado"
      ? "tipo_evento = 'card_criado'"
      : meta === "conversao"
      ? "tipo_evento = 'conversao'"
      : meta === "cadastro"
      ? "tipo_evento = 'quiz_finalizado'"
      : meta === "whatsapp"
      ? "tipo_evento = 'whatsapp_aberto'"
      : "tipo_evento IN ('conversao', 'lead_capturado', 'card_criado')";
  var [linhas] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desloc} MINUTE), '%Y-%m-%d') AS dia,
            COUNT(DISTINCT CASE WHEN tipo_evento = 'visita' THEN visitor_id END) AS visitantes,
            COUNT(DISTINCT CASE WHEN tipo_evento LIKE 'clique\\_%' THEN visitor_id END) AS com_clique,
            COUNT(DISTINCT CASE WHEN ${condResultado} THEN visitor_id END) AS com_resultado,
            AVG(CASE WHEN tipo_evento = 'tempo_pagina' THEN valor END) AS tempo_medio
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND visitor_id IS NOT NULL
      GROUP BY dia
      ORDER BY dia`,
    [siteId].concat(faixa)
  );
  var porDia = linhas.map(function (l) {
    var vis = n(l.visitantes);
    return {
      dia: l.dia,
      visitantes: vis,
      com_clique: n(l.com_clique),
      com_resultado: n(l.com_resultado),
      taxa_resultado_pct: pct(n(l.com_resultado), vis),
      tempo_medio_seg: l.tempo_medio == null ? null : Math.round(n(l.tempo_medio)),
    };
  });
  var soma = porDia.reduce(
    function (s, d) {
      s.visitantes += d.visitantes;
      s.comClique += d.com_clique;
      s.comResultado += d.com_resultado;
      return s;
    },
    { visitantes: 0, comClique: 0, comResultado: 0 }
  );
  var mesmoDia = somarDias(dia, -7);
  return {
    media_por_dia: {
      visitantes: Math.round((soma.visitantes / 7) * 10) / 10,
      com_clique: Math.round((soma.comClique / 7) * 10) / 10,
      com_resultado: Math.round((soma.comResultado / 7) * 10) / 10,
      taxa_clique_pct: pct(soma.comClique, soma.visitantes),
      taxa_resultado_pct: pct(soma.comResultado, soma.visitantes),
    },
    mesmo_dia_semana_passada:
      porDia.find(function (d) {
        return d.dia === mesmoDia;
      }) || { dia: mesmoDia, visitantes: 0, com_clique: 0, com_resultado: 0 },
    por_dia: porDia,
  };
}

async function lerEventosDoDia(pool, siteId, faixa, fuso) {
  var params = [siteId].concat(faixa);

  var [cliques] = await pool.query(
    `SELECT tipo_evento, COALESCE(rotulo, '(sem rótulo)') AS rotulo, COUNT(*) AS cliques,
            COUNT(DISTINCT visitor_id) AS visitantes
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND tipo_evento LIKE 'clique\\_%'
      GROUP BY tipo_evento, rotulo
      ORDER BY cliques DESC
      LIMIT 15`,
    params
  );

  var [paginas] = await pool.query(
    `SELECT COALESCE(pagina, '/') AS pagina, COUNT(*) AS visitas
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND tipo_evento = 'visita'
      GROUP BY pagina
      ORDER BY visitas DESC
      LIMIT 8`,
    params
  );

  var [videos] = await pool.query(
    `SELECT COALESCE(video_id, '(vídeo)') AS video,
            SUM(tipo_evento = 'video_play') AS plays,
            COUNT(DISTINCT CASE WHEN tipo_evento = 'video_play' THEN visitor_id END) AS visitantes_play,
            COUNT(DISTINCT CASE WHEN tipo_evento = 'video_progress' AND valor >= 25 THEN visitor_id END) AS ate_25,
            COUNT(DISTINCT CASE WHEN tipo_evento = 'video_progress' AND valor >= 50 THEN visitor_id END) AS ate_50,
            COUNT(DISTINCT CASE WHEN tipo_evento = 'video_progress' AND valor >= 75 THEN visitor_id END) AS ate_75,
            COUNT(DISTINCT CASE WHEN tipo_evento = 'video_complete' THEN visitor_id END) AS completaram
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ?
        AND tipo_evento IN ('video_play', 'video_progress', 'video_complete')
      GROUP BY video_id
      ORDER BY plays DESC
      LIMIT 5`,
    params
  );

  var desloc = Math.trunc(fuso.deslocamentoMin);
  var [horas] = await pool.query(
    `SELECT HOUR(DATE_ADD(criado_em, INTERVAL ${desloc} MINUTE)) AS hora, COUNT(*) AS visitas
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ? AND tipo_evento = 'visita'
      GROUP BY hora
      ORDER BY hora`,
    params
  );

  // Eventos que não são do tracker básico (vêm do GTM ou de código da LP):
  // podem contar parte da história (ex: etapa de formulário, erro de checkout).
  var [outros] = await pool.query(
    `SELECT tipo_evento, COUNT(*) AS total, COUNT(DISTINCT visitor_id) AS visitantes
       FROM events
      WHERE site_id = ? AND criado_em BETWEEN ? AND ?
        AND tipo_evento NOT LIKE 'clique\\_%'
        AND tipo_evento NOT LIKE 'video\\_%'
        AND tipo_evento NOT IN ('visita', 'scroll_profundidade', 'tempo_pagina', 'conversao', 'lead_capturado',
                                'card_criado', 'quiz_finalizado', 'whatsapp_aberto', 'whatsapp_nao_abriu')
      GROUP BY tipo_evento
      ORDER BY total DESC
      LIMIT 20`,
    params
  );

  return {
    cliques_por_botao: cliques.map(function (c) {
      return { tipo: c.tipo_evento, rotulo: c.rotulo, cliques: n(c.cliques), visitantes: n(c.visitantes) };
    }),
    paginas_de_entrada: paginas.map(function (p) {
      return { pagina: p.pagina, visitas: n(p.visitas) };
    }),
    videos: videos.map(function (v) {
      var base = n(v.visitantes_play);
      return {
        video: v.video,
        visitantes_que_deram_play: base,
        retencao_pct: {
          ate_25: pct(n(v.ate_25), base),
          ate_50: pct(n(v.ate_50), base),
          ate_75: pct(n(v.ate_75), base),
          completaram: pct(n(v.completaram), base),
        },
      };
    }),
    visitas_por_hora: horas.map(function (h) {
      return { hora: n(h.hora), visitas: n(h.visitas) };
    }),
    outros_eventos: outros.map(function (o) {
      return { evento: o.tipo_evento, total: n(o.total), visitantes: n(o.visitantes) };
    }),
  };
}

// Números do Clarity da coleta automática que cobre o dia (a da meia-noite
// do dia seguinte pega as 24h anteriores). Só as páginas desta LP.
async function lerClarityDoDia(pool, site, dia, fuso) {
  if (dia < CLARITY_INSTALADO_EM) return { disponivel: false, motivo: "Clarity ainda não estava instalado nesse dia" };
  if (!site.dominio) {
    return { disponivel: false, motivo: "LP sem Domínio no cadastro: não dá pra separar as páginas dela no Clarity" };
  }
  // Coleta entre 22h do dia e 10h do dia seguinte (Brasília): a da meia-noite.
  var janela = intervalo(dia, fuso, 1).utc;
  var de = fmtSql(new Date(Date.parse(janela[1].replace(" ", "T") + "Z") - 2 * 3600000));
  var ate = fmtSql(new Date(Date.parse(janela[1].replace(" ", "T") + "Z") + 10 * 3600000));
  var linhas;
  try {
    [linhas] = await pool.query(
      `SELECT resposta, DATE_FORMAT(coletado_em, '%Y-%m-%dT%H:%i:%sZ') AS em
         FROM clarity_coletas
        WHERE dimensao = 'URL' AND status_http = 200 AND resposta IS NOT NULL
          AND coletado_em BETWEEN ? AND ?
        ORDER BY ABS(TIMESTAMPDIFF(MINUTE, coletado_em, ?)) ASC
        LIMIT 1`,
      [de, ate, janela[1]]
    );
  } catch (erro) {
    if (erro && erro.code === "ER_NO_SUCH_TABLE") return { disponivel: false, motivo: "Clarity não configurado no painel" };
    throw erro;
  }
  if (!linhas.length) return { disponivel: false, motivo: "Não houve coleta do Clarity cobrindo esse dia" };

  var json;
  try {
    json = JSON.parse(linhas[0].resposta);
  } catch (e) {
    return { disponivel: false, motivo: "Resposta do Clarity ilegível" };
  }
  var [sites] = await pool.query("SELECT id, slug, nome, dominio FROM sites");
  var daLP = agruparPorPagina(linhasPorDimensao(json, "URL"), sites).filter(function (p) {
    return p.slug === site.slug;
  });
  if (!daLP.length) return { disponivel: false, motivo: "O Clarity não registrou sessões dessa LP nas 24h da coleta" };

  function arred(v) {
    return v == null ? null : Math.round(v * 10) / 10;
  }
  function sinais(fr) {
    var s = {};
    Object.keys(fr).forEach(function (k) {
      if (fr[k] && fr[k].pct != null) s[k] = arred(fr[k].pct);
    });
    return s;
  }
  var total = combinarPaginas(daLP);
  return {
    disponivel: true,
    coletado_em: linhas[0].em,
    observacao: "Janela de 24h até a coleta, não exatamente o dia do calendário. Sinais de frustração = % das sessões com o sinal.",
    total: {
      sessoes: total.sessoes,
      rolagem_media_pct: arred(total.scroll),
      tempo_ativo_medio_seg: arred(total.tempoAtivo),
      tempo_total_medio_seg: arred(total.tempoTotal),
      sinais_de_frustracao_pct: sinais(total.frustracoes),
    },
    paginas: daLP
      .sort(function (a, b) {
        return (b.sessoes || 0) - (a.sessoes || 0);
      })
      .slice(0, 6)
      .map(function (p) {
        return {
          caminho: p.caminho,
          sessoes: p.sessoes,
          rolagem_media_pct: arred(p.scroll),
          tempo_ativo_medio_seg: arred(p.tempoAtivo),
          sinais_de_frustracao_pct: sinais(p.frustracoes),
        };
      }),
  };
}

// Visitantes que valem a gravação: quem teve resultado, quem clicou e não
// teve, e quem leu bastante e não clicou em nada. Recebem um código curto
// (V1, V2...) que o Claude usa pra recomendar; o ID real fica com a gente.
function candidatosAGravacao(visitantes, meta, dia) {
  if (dia < CLARITY_INSTALADO_EM) return { lista: [], mapa: {} };
  function porTempo(a, b) {
    return (b.tempo || 0) - (a.tempo || 0);
  }
  var converteram = visitantes
    .filter(function (v) {
      return resultadoDoVisitante(v, meta);
    })
    .sort(porTempo)
    .slice(0, 3);
  var clicaramSemResultado = visitantes
    .filter(function (v) {
      return v.cliques > 0 && !resultadoDoVisitante(v, meta);
    })
    .sort(function (a, b) {
      return b.cliques - a.cliques || porTempo(a, b);
    })
    .slice(0, 5);
  var engajaramSemClique = visitantes
    .filter(function (v) {
      return v.cliques === 0 && !resultadoDoVisitante(v, meta) && (v.scroll >= 75 || (v.tempo || 0) >= 60);
    })
    .sort(porTempo)
    .slice(0, 4);

  var lista = [];
  var mapa = {};
  [
    ["teve resultado", converteram],
    ["clicou e não teve resultado", clicaramSemResultado],
    ["leu bastante e não clicou", engajaramSemClique],
  ].forEach(function (grupo) {
    grupo[1].forEach(function (v) {
      var codigo = "V" + (lista.length + 1);
      mapa[codigo] = v;
      lista.push({
        codigo: codigo,
        grupo: grupo[0],
        dispositivo: v.dispositivo,
        origem: v.origem,
        campanha: v.campanha,
        criativo: v.criativo,
        pagina_entrada: v.paginaEntrada,
        visitas_no_dia: v.visitas,
        rolagem_max_pct: v.scroll,
        tempo_seg: v.tempo,
        cliques: v.cliquesDesc || null,
        video_max_pct: v.videoMax,
      });
    });
  });
  return { lista: lista, mapa: mapa };
}

// Tudo que vai pro Claude sobre um dia de uma LP. null = sem visitantes.
export async function coletarDados(pool, site, dia) {
  var fuso = await infoFuso(pool);
  var faixa = intervalo(dia, fuso, 1).banco;
  var meta = metaValida(site.meta_principal);

  var visitantes = await lerVisitantes(pool, site.id, faixa);
  if (!visitantes.length) return null;

  var semana = await lerSemanaAnterior(pool, site.id, dia, fuso, meta);
  var eventos = await lerEventosDoDia(pool, site.id, faixa, fuso);
  var clarity = await lerClarityDoDia(pool, site, dia, fuso);
  var candidatos = candidatosAGravacao(visitantes, meta, dia);

  var dados = {
    lp: { nome: site.nome, dominio: site.dominio || null, meta: descricaoMeta(meta) },
    dia: dia,
    dia_da_semana: ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][
      new Date(dia + "T12:00:00Z").getUTCDay()
    ],
    funil: resumirFunil(visitantes, meta),
    semana_anterior: semana,
    por_origem: quebraPor(visitantes, "origem", meta, 8),
    por_campanha: quebraPor(visitantes, "campanha", meta, 8),
    por_criativo: quebraPor(visitantes, "criativo", meta, 8),
    por_dispositivo: quebraPor(visitantes, "dispositivo", meta, 4),
    cliques_por_botao: eventos.cliques_por_botao,
    paginas_de_entrada: eventos.paginas_de_entrada,
    videos: eventos.videos,
    visitas_por_hora: eventos.visitas_por_hora,
    outros_eventos: eventos.outros_eventos,
    clarity: clarity,
    visitantes_candidatos_a_gravacao: candidatos.lista,
  };

  return { dados: dados, mapaVisitantes: candidatos.mapa, visitantes: visitantes.length };
}

// ---------------------------------------------------------------------------
// Instruções e formato da resposta (vão pra tarefa agendada no GET)
// ---------------------------------------------------------------------------

export const INSTRUCOES = `Você é analista de conversão (CRO) da Relinq e escreve, toda manhã, o resumo do dia anterior de uma landing page para o time de marketing. Quem lê não é técnico: quer saber em 1 minuto como a LP foi, o que chamou atenção e o que mudar.

Você recebe em JSON os números do dia, coletados por dois sistemas:
- o tracker da Relinq (visitantes, funil até o resultado, origem, campanha, criativo, dispositivo, rolagem, tempo, cliques por botão, vídeo, horários), com a média dos 7 dias anteriores e o mesmo dia da semana passada para comparar;
- o Microsoft Clarity (rolagem, tempo ativo e sinais de frustração por página: rage click = cliques repetidos de irritação, dead click = clique em algo que não responde, quickback = entrou e voltou logo, scroll excessivo, erros de JavaScript). A janela do Clarity é de 24h até a coleta, perto mas não igual ao dia do calendário.

Como escrever:
- Português do Brasil, direto, sem jargão. Use os números que recebeu (com o valor e a comparação) e não invente nenhum.
- Amostra pequena engana. Com poucos visitantes num grupo (menos de ~30), diga que é sinal fraco em vez de tirar conclusão. Variação de 1 ou 2 conversões não é tendência.
- Separe problema da página de problema de dado: evento que parou de chegar, Clarity sem dados, botão sem rótulo, WhatsApp sem verificação. Isso vai em "avisos", não em "melhorias".
- "melhorias" são mudanças concretas na LP, na oferta ou na campanha, cada uma apoiada numa evidência dos dados de hoje. Ordene pelo impacto esperado no resultado da LP. Prefira 2 a 4 boas a uma lista longa; se nada se sustenta nos dados, devolva poucas ou nenhuma.
- "destaques": até 5 fatos do dia que o time precisa saber (bons ou ruins), cada um com o número.
- "gravacoes": escolha até 3 visitantes da lista visitantes_candidatos_a_gravacao cuja gravação no Clarity mais ajuda a entender o problema ou o acerto principal do dia, e diga em uma frase o que observar nela. Use o código (V1, V2...). Se a lista estiver vazia, devolva [].
- "manchete": uma frase que resume o dia. "resumo": 2 a 4 frases.
- "tom": positivo se o dia foi melhor que o normal no resultado, atencao se piorou ou há problema sério, neutro no resto.`;

export const FORMATO = {
  type: "object",
  additionalProperties: false,
  required: ["manchete", "tom", "resumo", "destaques", "melhorias", "gravacoes", "avisos"],
  properties: {
    manchete: { type: "string" },
    tom: { type: "string", enum: ["positivo", "neutro", "atencao"] },
    resumo: { type: "string" },
    destaques: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["texto", "tipo"],
        properties: {
          texto: { type: "string" },
          tipo: { type: "string", enum: ["positivo", "negativo", "neutro"] },
        },
      },
    },
    melhorias: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["titulo", "evidencia", "acao", "impacto", "area"],
        properties: {
          titulo: { type: "string" },
          evidencia: { type: "string" },
          acao: { type: "string" },
          impacto: { type: "string", enum: ["alto", "medio", "baixo"] },
          area: { type: "string", enum: ["pagina", "oferta", "campanha", "formulario", "video"] },
        },
      },
    },
    gravacoes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["codigo", "motivo"],
        properties: {
          codigo: { type: "string" },
          motivo: { type: "string" },
        },
      },
    },
    avisos: { type: "array", items: { type: "string" } },
  },
};

function erroComStatus(mensagem, status) {
  var e = new Error(mensagem);
  e.status = status;
  return e;
}

function texto(v, max) {
  return String(v == null ? "" : v).slice(0, max);
}

// Confere e limita o que voltou, e troca os códigos V1, V2... pelos
// visitantes de verdade (com o perfil pra mostrar no painel).
function prepararResumo(bruto, mapaVisitantes) {
  var tons = ["positivo", "neutro", "atencao"];
  var impactos = ["alto", "medio", "baixo"];
  function lista(v) {
    return Array.isArray(v) ? v : [];
  }
  var vistos = {};
  return {
    manchete: texto(bruto.manchete, 300),
    tom: tons.indexOf(bruto.tom) >= 0 ? bruto.tom : "neutro",
    resumo: texto(bruto.resumo, 1500),
    destaques: lista(bruto.destaques)
      .slice(0, 6)
      .map(function (d) {
        return { texto: texto(d.texto, 400), tipo: ["positivo", "negativo"].indexOf(d.tipo) >= 0 ? d.tipo : "neutro" };
      }),
    melhorias: lista(bruto.melhorias)
      .slice(0, 6)
      .map(function (m) {
        return {
          titulo: texto(m.titulo, 200),
          evidencia: texto(m.evidencia, 600),
          acao: texto(m.acao, 600),
          impacto: impactos.indexOf(m.impacto) >= 0 ? m.impacto : "medio",
          area: texto(m.area, 20),
        };
      }),
    gravacoes: lista(bruto.gravacoes)
      .filter(function (g) {
        var ok = g && mapaVisitantes[g.codigo] && !vistos[g.codigo];
        if (ok) vistos[g.codigo] = true;
        return ok;
      })
      .slice(0, 3)
      .map(function (g) {
        var v = mapaVisitantes[g.codigo];
        return {
          visitante: v.id,
          motivo: texto(g.motivo, 400),
          perfil: [v.dispositivo, v.origem].filter(Boolean).join(" · "),
        };
      }),
    avisos: lista(bruto.avisos)
      .slice(0, 5)
      .map(function (a) {
        return texto(a, 400);
      }),
  };
}

// ---------------------------------------------------------------------------
// Gerar e guardar
// ---------------------------------------------------------------------------

async function lerSite(pool, filtro) {
  var [linhas] = await pool.query(
    "SELECT * FROM sites WHERE " + (filtro.id != null ? "id = ?" : "slug = ?") + " LIMIT 1",
    [filtro.id != null ? filtro.id : filtro.slug]
  );
  return linhas[0] || null;
}

async function gravar(pool, siteId, dia, campos) {
  await pool.query(
    `INSERT INTO resumos_diarios
       (site_id, dia, status, resumo_json, dados_json, modelo, tokens_entrada, tokens_saida, origem, erro, gerado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE
       status = VALUES(status), resumo_json = VALUES(resumo_json), dados_json = VALUES(dados_json),
       modelo = VALUES(modelo), tokens_entrada = VALUES(tokens_entrada), tokens_saida = VALUES(tokens_saida),
       origem = VALUES(origem), erro = VALUES(erro), gerado_em = VALUES(gerado_em)`,
    [
      siteId,
      dia,
      campos.status,
      campos.resumo_json || null,
      campos.dados_json || null,
      campos.modelo || null,
      campos.tokens_entrada == null ? null : campos.tokens_entrada,
      campos.tokens_saida == null ? null : campos.tokens_saida,
      campos.origem,
      campos.erro ? texto(campos.erro, 255) : null,
    ]
  );
}

// LPs que precisam de resumo no dia: pelo menos MIN_VISITANTES visitantes
// e (sem incluirProntos) ainda sem resumo pronto. Cada uma vem com os
// números que o Claude vai ler.
export async function listarPendentes(pool, dia, incluirProntos) {
  var fuso = await infoFuso(pool);
  var faixa = intervalo(dia, fuso, 1).banco;
  var [comVisitas] = await pool.query(
    `SELECT site_id, COUNT(DISTINCT visitor_id) AS visitantes
       FROM events
      WHERE criado_em BETWEEN ? AND ? AND tipo_evento = 'visita'
      GROUP BY site_id`,
    faixa
  );
  var [prontos] = await pool.query("SELECT site_id FROM resumos_diarios WHERE dia = ? AND status = 'ok'", [dia]);
  var jaFeitos = {};
  prontos.forEach(function (p) {
    jaFeitos[p.site_id] = true;
  });

  var lps = [];
  var ignoradas = [];
  for (var i = 0; i < comVisitas.length; i++) {
    var l = comVisitas[i];
    var site = await lerSite(pool, { id: l.site_id });
    if (!site) continue;
    if (n(l.visitantes) < MIN_VISITANTES) {
      ignoradas.push({ slug: site.slug, motivo: "poucos visitantes (" + n(l.visitantes) + ")" });
    } else if (jaFeitos[l.site_id] && !incluirProntos) {
      ignoradas.push({ slug: site.slug, motivo: "já tem resumo pronto" });
    } else {
      var coleta = await coletarDados(pool, site, dia);
      if (coleta) lps.push({ slug: site.slug, nome: site.nome, visitantes: coleta.visitantes, dados: coleta.dados });
    }
  }
  return { lps: lps, ignoradas: ignoradas };
}

// Guarda o resumo que a tarefa agendada escreveu. Recalcula os candidatos a
// gravação pra trocar os códigos (V1, V2...) pelos visitantes de verdade.
export async function salvarResumo(pool, slug, dia, bruto, modelo) {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    throw erroComStatus("'resumo' precisa ser um objeto JSON no formato pedido", 400);
  }
  var faltando = FORMATO.required.filter(function (c) {
    return bruto[c] === undefined;
  });
  if (faltando.length) throw erroComStatus("Faltam campos no resumo: " + faltando.join(", "), 400);
  if (typeof bruto.manchete !== "string" || !bruto.manchete.trim()) {
    throw erroComStatus("'manchete' vazia", 400);
  }

  var site = await lerSite(pool, { slug: slug });
  if (!site) throw erroComStatus("LP não encontrada: " + slug, 404);
  var coleta = await coletarDados(pool, site, dia);
  if (!coleta) throw erroComStatus("A LP não teve visitantes nesse dia", 404);

  var resumo = prepararResumo(bruto, coleta.mapaVisitantes);
  resumo.visitantes = coleta.visitantes;
  await gravar(pool, site.id, dia, {
    status: "ok",
    resumo_json: JSON.stringify(resumo),
    dados_json: JSON.stringify(coleta.dados),
    modelo: texto(modelo || "", 60) || null,
    origem: "rotina",
  });
  return {
    slug: site.slug,
    dia: dia,
    status: "ok",
    melhorias: resumo.melhorias.length,
    gravacoes: resumo.gravacoes.length,
  };
}

// ---------------------------------------------------------------------------
// Leitura pro painel
// ---------------------------------------------------------------------------

function lerJson(texto) {
  try {
    return texto ? JSON.parse(texto) : null;
  } catch (e) {
    return null;
  }
}

// Nome do "resultado" da LP na tela, pela meta do cadastro.
function rotuloDoResultado(meta) {
  if (meta === "card_criado") return { contagem: "Cards criados", taxa: "Taxa de cards", verbo: "viraram card" };
  if (meta === "conversao") return { contagem: "Conversões", taxa: "Taxa de conversão", verbo: "converteram" };
  if (meta === "cadastro") return { contagem: "Cadastros concluídos", taxa: "Taxa de cadastro", verbo: "concluíram o cadastro" };
  if (meta === "whatsapp") return { contagem: "Abriram o WhatsApp", taxa: "Taxa de WhatsApp", verbo: "abriram o WhatsApp" };
  return { contagem: "Resultados", taxa: "Taxa de resultado", verbo: "tiveram resultado" };
}

// Os números que a aba mostra ao lado do texto: tirados dos mesmos dados
// que o Claude leu (dados_json), pra tela e texto nunca divergirem.
// completo = false: só o básico (cartões da visão "Todas as LPs").
export function numerosParaPainel(dados, meta, completo) {
  if (!dados || !dados.funil) return null;
  var f = dados.funil;
  var semana = dados.semana_anterior || {};
  var media = semana.media_por_dia || {};
  var base = {
    resultado: Object.assign({ meta: meta || null, descricao: descricaoMeta(meta) }, rotuloDoResultado(meta)),
    visitantes: f.visitantes,
    comClique: f.com_clique,
    taxaClique: f.taxa_clique_pct,
    comResultado: f.com_resultado,
    taxaResultado: f.taxa_resultado_pct,
    rejeicao: f.rejeicao_pct,
    tempoMediano: f.tempo_mediano_seg,
    media7: {
      visitantes: media.visitantes == null ? null : media.visitantes,
      comResultado: media.com_resultado == null ? null : media.com_resultado,
      taxaClique: media.taxa_clique_pct == null ? null : media.taxa_clique_pct,
      taxaResultado: media.taxa_resultado_pct == null ? null : media.taxa_resultado_pct,
      temBase: (media.visitantes || 0) > 0,
    },
  };
  if (!completo) return base;

  // Série dos 8 dias (7 antes + o do resumo), sem buracos.
  var porDia = {};
  (semana.por_dia || []).forEach(function (d) {
    porDia[d.dia] = d;
  });
  var serie = [];
  for (var i = 7; i >= 1; i--) {
    var d = somarDias(dados.dia, -i);
    var linha = porDia[d];
    serie.push({
      dia: d,
      visitantes: linha ? linha.visitantes : 0,
      taxaResultado: linha ? linha.taxa_resultado_pct : null,
      taxaClique: linha && linha.visitantes ? pct(linha.com_clique, linha.visitantes) : null,
    });
  }
  serie.push({ dia: dados.dia, visitantes: f.visitantes, taxaResultado: f.taxa_resultado_pct, taxaClique: f.taxa_clique_pct });

  var horas = [];
  for (var h = 0; h < 24; h++) horas.push(0);
  (dados.visitas_por_hora || []).forEach(function (l) {
    if (l.hora >= 0 && l.hora < 24) horas[l.hora] = l.visitas;
  });

  function grupos(lista, limite) {
    return (lista || []).slice(0, limite).map(function (g) {
      return { nome: g.nome, visitantes: g.visitantes, resultados: g.resultados, taxaResultado: g.taxa_resultado_pct };
    });
  }

  var rol = f.rolagem || {};
  var video = (dados.videos || []).find(function (v) {
    return v.visitantes_que_deram_play > 0;
  });
  var clarity = dados.clarity && dados.clarity.disponivel ? dados.clarity.total : null;

  return Object.assign(base, {
    serie: serie,
    rolagem: {
      passou25: rol.nao_passou_de_25_pct == null ? null : Math.round((100 - rol.nao_passou_de_25_pct) * 10) / 10,
      chegou50: rol.chegou_a_50_pct,
      chegou75: rol.chegou_a_75_pct,
      chegouFim: rol.chegou_ao_fim_pct,
    },
    whatsapp: f.whatsapp || null,
    origens: grupos(dados.por_origem, 6),
    dispositivos: grupos(dados.por_dispositivo, 4),
    campanhas: grupos(dados.por_campanha, 5),
    horas: horas,
    botoes: (dados.cliques_por_botao || []).slice(0, 5).map(function (b) {
      return { rotulo: b.rotulo, visitantes: b.visitantes };
    }),
    video: video
      ? {
          plays: video.visitantes_que_deram_play,
          ate25: video.retencao_pct.ate_25,
          ate50: video.retencao_pct.ate_50,
          ate75: video.retencao_pct.ate_75,
          completaram: video.retencao_pct.completaram,
        }
      : null,
    clarity: clarity
      ? {
          sessoes: clarity.sessoes,
          tempoAtivo: clarity.tempo_ativo_medio_seg,
          frustracao: clarity.sinais_de_frustracao_pct || {},
        }
      : null,
  });
}

function linhaParaPainel(l) {
  var resumo = lerJson(l.resumo_json);
  return {
    dia: l.dia,
    status: l.status,
    erro: l.erro || null,
    origem: l.origem,
    modelo: l.modelo || null,
    geradoEm: l.gerado_em,
    resumo: resumo,
  };
}

// Uma LP: lista de dias com resumo + o resumo do dia pedido (ou o mais recente).
export async function lerResumoDaLP(pool, slug, dia) {
  var fuso = await infoFuso(pool);
  var site = await lerSite(pool, { slug: slug });
  if (!site) throw erroComStatus("LP não encontrada", 404);

  var [dias] = await pool.query(
    `SELECT DATE_FORMAT(dia, '%Y-%m-%d') AS dia, status
       FROM resumos_diarios WHERE site_id = ? ORDER BY dia DESC LIMIT 30`,
    [site.id]
  );
  var escolhido = dia && diaValido(dia) ? dia : dias.length ? dias[0].dia : null;
  var atual = null;
  if (escolhido) {
    var [linhas] = await pool.query(
      `SELECT DATE_FORMAT(dia, '%Y-%m-%d') AS dia, status, erro, origem, modelo, resumo_json, dados_json,
              DATE_FORMAT(gerado_em, '%Y-%m-%dT%H:%i:%sZ') AS gerado_em
         FROM resumos_diarios WHERE site_id = ? AND dia = ?`,
      [site.id, escolhido]
    );
    if (linhas.length) {
      atual = linhaParaPainel(linhas[0]);
      atual.numeros = numerosParaPainel(lerJson(linhas[0].dados_json), metaValida(site.meta_principal), true);
    }
  }
  return {
    lp: { slug: site.slug, nome: site.nome },
    ontem: diaDeOntem(fuso),
    dias: dias,
    diaEscolhido: escolhido,
    atual: atual,
  };
}

// Todas as LPs: a manchete de cada uma no dia mais recente que tem resumo.
export async function lerManchetes(pool, dia) {
  var fuso = await infoFuso(pool);
  var [dias] = await pool.query(
    `SELECT DISTINCT DATE_FORMAT(dia, '%Y-%m-%d') AS dia FROM resumos_diarios ORDER BY dia DESC LIMIT 30`
  );
  var escolhido = dia && diaValido(dia) ? dia : dias.length ? dias[0].dia : null;
  var lps = [];
  if (escolhido) {
    var [linhas] = await pool.query(
      `SELECT s.slug, s.nome, s.meta_principal, r.status, r.erro, r.resumo_json, r.dados_json,
              DATE_FORMAT(r.gerado_em, '%Y-%m-%dT%H:%i:%sZ') AS gerado_em
         FROM resumos_diarios r JOIN sites s ON s.id = r.site_id
        WHERE r.dia = ?
        ORDER BY s.nome`,
      [escolhido]
    );
    lps = linhas.map(function (l) {
      var p = linhaParaPainel(l);
      return {
        slug: l.slug,
        nome: l.nome,
        status: p.status,
        erro: p.erro,
        tom: p.resumo ? p.resumo.tom : null,
        manchete: p.resumo ? p.resumo.manchete : null,
        melhorias: p.resumo ? p.resumo.melhorias.length : 0,
        visitantes: p.resumo ? p.resumo.visitantes : null,
        numeros: numerosParaPainel(lerJson(l.dados_json), metaValida(l.meta_principal), false),
      };
    });
  }
  return {
    ontem: diaDeOntem(fuso),
    dias: dias.map(function (d) {
      return { dia: d.dia };
    }),
    diaEscolhido: escolhido,
    lps: lps,
  };
}
