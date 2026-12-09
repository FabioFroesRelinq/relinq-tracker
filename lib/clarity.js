// Integração com a API de exportação do Microsoft Clarity ("Data Export API").
//
// O Clarity grava as sessões nas LPs (o tracker.js carrega o script dele,
// ver public/tracker.js). Este arquivo busca os números agregados que o
// Clarity calcula — sessões, rolagem, tempo engajado, sinais de frustração
// (rage click, dead click...) — pra mostrar na aba /clarity do painel.
//
// Limites da API (documentação da Microsoft):
//   - só as últimas 24h, 48h ou 72h (numOfDays = 1, 2 ou 3);
//   - 10 chamadas por dia por projeto (a 11ª volta HTTP 429);
//   - até 3 dimensões por chamada, até 1.000 linhas, sem paginação.
// Por isso cada coleta faz 3 chamadas (geral, por URL e por canal) e grava a
// resposta bruta em clarity_coletas (db/migration-11.sql); o painel lê do
// banco, nunca do Clarity direto. No máximo 3 coletas a cada 24h (9 chamadas),
// deixando uma chamada de folga.
//
// A documentação só mostra o formato da métrica "Traffic"; os nomes dos
// campos das outras métricas são lidos de forma tolerante (sem diferenciar
// maiúsculas, com alternativas), e a resposta bruta fica visível no painel
// pra conferir.

export const CLARITY_PROJETO_PADRAO = "zqir98b6vc";

export function projetoClarity() {
  return process.env.CLARITY_PROJECT_ID || CLARITY_PROJETO_PADRAO;
}

export function clarityConfigurado() {
  return !!process.env.CLARITY_API_TOKEN;
}

const URL_API = "https://www.clarity.ms/export-data/api/v1/project-live-insights";

// Janela de cada coleta: últimas 24h. Uma coleta diária à meia-noite de
// Brasília cobre exatamente o dia anterior, e vira um ponto do histórico.
export const DIAS_COLETA = 1;

// Uma chamada por item. dimensao null = números gerais do projeto (que já
// vêm com listas de navegador, dispositivo, país, páginas populares...).
export const COLETAS = [
  { dimensao: "geral", parametro: null },
  { dimensao: "URL", parametro: "URL" },
  { dimensao: "Channel", parametro: "Channel" },
];

const LIMITE_DIARIO_API = 10;
export const MAX_CHAMADAS_24H = LIMITE_DIARIO_API - 1;

// Sinais de frustração que o Clarity mede como "% das sessões com o sinal".
export const FRUSTRACOES = [
  { chave: "rage", nomes: ["RageClickCount", "RageClicks", "RageClick"] },
  { chave: "dead", nomes: ["DeadClickCount", "DeadClicks", "DeadClick"] },
  { chave: "quickback", nomes: ["QuickbackClick", "QuickbackClicks", "Quickbacks", "Quickback"] },
  { chave: "scrollExcessivo", nomes: ["ExcessiveScroll", "ExcessiveScrolling"] },
  { chave: "erroScript", nomes: ["ScriptErrorCount", "ScriptErrors", "ScriptError"] },
  { chave: "cliqueErro", nomes: ["ErrorClickCount", "ErrorClicks", "ErrorClick"] },
];

// Listas "top N" que vêm na resposta geral.
const LISTAS = [
  { chave: "dispositivo", nomes: ["Device"] },
  { chave: "navegador", nomes: ["Browser"] },
  { chave: "sistema", nomes: ["OS", "OperatingSystem"] },
  { chave: "pais", nomes: ["Country", "CountryRegion", "Country/Region"] },
  { chave: "paginasPopulares", nomes: ["PopularPages", "PopularPage"] },
  { chave: "referencias", nomes: ["ReferrerUrl", "ReferrerUrls", "Referrer"] },
  { chave: "titulos", nomes: ["PageTitle", "PageTitles"] },
];

function norm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// Lê o primeiro campo presente entre os nomes dados, sem diferenciar
// maiúsculas nem pontuação ("averageScrollDepth" == "AverageScrollDepth").
function campo(obj, nomes) {
  if (!obj || typeof obj !== "object") return undefined;
  var mapa = {};
  Object.keys(obj).forEach(function (k) {
    mapa[norm(k)] = obj[k];
  });
  for (var i = 0; i < nomes.length; i++) {
    var v = mapa[norm(nomes[i])];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function num(v) {
  if (v === undefined || v === null || v === "") return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}

function nomeBate(metricName, nomes) {
  var m = norm(metricName);
  return nomes.some(function (n) {
    return norm(n) === m;
  });
}

function linhaVazia() {
  return {
    sessoes: null,
    bots: null,
    usuarios: null,
    paginasPorSessao: null,
    scroll: null,
    tempoTotal: null,
    tempoAtivo: null,
    frustracoes: {},
  };
}

// Item de uma lista "top N": rótulo (texto) + valor (sessões/visitas).
function itemDeLista(info) {
  var rotulo = campo(info, ["name", "url", "title", "pageTitle", "referrerUrl", "value"]);
  var valor = num(campo(info, ["sessionsCount", "visitsCount", "totalSessionCount", "count", "sessions", "visits"]));
  if (rotulo === undefined || valor === null) {
    Object.keys(info).forEach(function (k) {
      var v = info[k];
      if (rotulo === undefined && typeof v === "string" && num(v) === null) rotulo = v;
      if (valor === null && num(v) !== null) valor = num(v);
    });
  }
  return { rotulo: rotulo === undefined ? "(sem nome)" : String(rotulo), valor: valor || 0 };
}

// Transforma a resposta do Clarity (lista de { metricName, information[] })
// em linhas por valor da dimensão. Sem dimensão, tudo cai na linha "_total".
export function interpretarResposta(json, dimensao) {
  var linhas = {};
  var listas = {};
  if (!Array.isArray(json)) return { linhas: linhas, listas: listas };

  function linha(info) {
    var chave = "_total";
    if (dimensao) {
      var v = campo(info, [dimensao]);
      if (v === undefined) return null;
      chave = String(v);
    }
    if (!linhas[chave]) linhas[chave] = linhaVazia();
    return linhas[chave];
  }

  json.forEach(function (metrica) {
    var nome = metrica && metrica.metricName;
    var infos = metrica && Array.isArray(metrica.information) ? metrica.information : [];

    if (!dimensao) {
      var lista = LISTAS.find(function (l) {
        return nomeBate(nome, l.nomes);
      });
      if (lista) {
        listas[lista.chave] = infos
          .map(itemDeLista)
          .sort(function (a, b) {
            return b.valor - a.valor;
          });
        return;
      }
    }

    var frustracao = FRUSTRACOES.find(function (f) {
      return nomeBate(nome, f.nomes);
    });

    infos.forEach(function (info) {
      var l = linha(info);
      if (!l) return;
      if (nomeBate(nome, ["Traffic"])) {
        l.sessoes = num(campo(info, ["totalSessionCount", "sessionsCount"]));
        l.bots = num(campo(info, ["totalBotSessionCount", "botSessionCount"]));
        l.usuarios = num(campo(info, ["distantUserCount", "distinctUserCount", "userCount"]));
        l.paginasPorSessao = num(campo(info, ["PagesPerSessionPercentage", "pagesPerSession"]));
      } else if (nomeBate(nome, ["ScrollDepth"])) {
        l.scroll = num(campo(info, ["averageScrollDepth", "scrollDepth", "average"]));
      } else if (nomeBate(nome, ["EngagementTime"])) {
        l.tempoTotal = num(campo(info, ["totalTime", "averageTotalTime"]));
        l.tempoAtivo = num(campo(info, ["activeTime", "averageActiveTime"]));
      } else if (frustracao) {
        l.frustracoes[frustracao.chave] = {
          pct: num(campo(info, ["sessionsWithMetricPercentage", "percentage", "sessionsPercentage"])),
          ocorrencias: num(campo(info, ["subTotal", "count", "totalCount"])),
        };
      }
    });
  });

  return { linhas: linhas, listas: listas };
}

// Resumo de uma resposta "geral" (sem dimensão), usado nos cards e no histórico.
export function resumoGeral(json) {
  var r = interpretarResposta(json, null);
  return { total: r.linhas._total || linhaVazia(), listas: r.listas };
}

async function chamarApi(token, dias, parametro) {
  var params = new URLSearchParams({ numOfDays: String(dias) });
  if (parametro) params.set("dimension1", parametro);
  var ctrl = new AbortController();
  var timer = setTimeout(function () {
    ctrl.abort();
  }, 20000);
  try {
    var r = await fetch(URL_API + "?" + params.toString(), {
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      signal: ctrl.signal,
    });
    var texto = await r.text();
    return { status: r.status, texto: texto };
  } catch (e) {
    return {
      status: null,
      texto: null,
      erro: e && e.name === "AbortError" ? "O Clarity não respondeu em 20s" : "Falha de rede ao chamar o Clarity",
    };
  } finally {
    clearTimeout(timer);
  }
}

function descreverErro(status, texto) {
  if (status === 401) return "Token recusado pelo Clarity (inválido ou expirado): gere outro em Settings > Data Export";
  if (status === 403) return "O token não tem permissão para exportar dados deste projeto";
  if (status === 429) return "Limite diário de 10 chamadas da API do Clarity atingido";
  if (status === 400) return "O Clarity recusou os parâmetros da consulta" + (texto ? ": " + texto.slice(0, 150) : "");
  return "O Clarity respondeu HTTP " + status;
}

// Quantas chamadas à API foram feitas nas últimas 24h e quando dá pra
// coletar de novo. Conta toda tentativa, deu certo ou não.
export async function lerCota(pool) {
  var [linhas] = await pool.query(
    `SELECT DATE_FORMAT(coletado_em, '%Y-%m-%dT%H:%i:%sZ') AS em
       FROM clarity_coletas
      WHERE coletado_em >= UTC_TIMESTAMP() - INTERVAL 24 HOUR
      ORDER BY coletado_em ASC`
  );
  var usadas = linhas.length;
  var porColeta = COLETAS.length;
  var podeColetar = usadas + porColeta <= MAX_CHAMADAS_24H;
  var liberaEm = null;
  if (!podeColetar) {
    // Precisa "vencer" (sair da janela de 24h) esta quantidade de chamadas.
    var precisaVencer = usadas + porColeta - MAX_CHAMADAS_24H;
    var referencia = linhas[Math.min(precisaVencer, usadas) - 1];
    if (referencia) liberaEm = new Date(new Date(referencia.em).getTime() + 24 * 60 * 60 * 1000).toISOString();
  }
  return { usadas: usadas, max: MAX_CHAMADAS_24H, porColeta: porColeta, podeColetar: podeColetar, liberaEm: liberaEm };
}

// Faz as 3 chamadas e grava cada resposta. Lança erro com .status se não
// der pra coletar (token ausente, cota esgotada).
export async function coletar(pool, origem) {
  var token = process.env.CLARITY_API_TOKEN;
  if (!token) {
    var e1 = new Error("CLARITY_API_TOKEN não configurado no servidor");
    e1.status = 400;
    throw e1;
  }

  var cota = await lerCota(pool);
  if (!cota.podeColetar) {
    var e2 = new Error(
      "Limite de coletas atingido (a API do Clarity aceita só 10 chamadas por dia). Tente de novo mais tarde."
    );
    e2.status = 429;
    e2.liberaEm = cota.liberaEm;
    throw e2;
  }

  var resultados = await Promise.all(
    COLETAS.map(async function (c) {
      var r = await chamarApi(token, DIAS_COLETA, c.parametro);
      var resposta = null;
      var erro = r.erro || null;
      if (r.status === 200) {
        try {
          JSON.parse(r.texto);
          resposta = r.texto;
        } catch (e) {
          erro = "Resposta do Clarity não é JSON válido";
        }
      } else if (r.status) {
        erro = descreverErro(r.status, r.texto);
      }
      await pool.query(
        `INSERT INTO clarity_coletas (coletado_em, dias, dimensao, origem, status_http, erro, resposta)
         VALUES (UTC_TIMESTAMP(), ?, ?, ?, ?, ?, ?)`,
        [DIAS_COLETA, c.dimensao, origem, r.status, erro ? erro.slice(0, 255) : null, resposta]
      );
      return { dimensao: c.dimensao, status: r.status, ok: !!resposta, erro: erro };
    })
  );

  return resultados;
}

// "https://www.relinqbeauty.com.br/planos?x=1" -> { host: "relinqbeauty.com.br", caminho: "/planos" }
export function separarUrl(url) {
  try {
    var u = new URL(url);
    return { host: u.hostname.replace(/^www\./, ""), caminho: u.pathname || "/" };
  } catch (e) {
    return { host: "", caminho: String(url || "") };
  }
}

function hostDoDominio(dominio) {
  return String(dominio || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}

// Acha a LP cadastrada (pelo campo "dominio") que corresponde a um host.
export function siteDoHost(host, sites) {
  var h = String(host || "").toLowerCase();
  if (!h) return null;
  var melhor = null;
  sites.forEach(function (s) {
    var d = hostDoDominio(s.dominio);
    if (!d) return;
    if (h === d || h.endsWith("." + d)) {
      if (!melhor || d.length > hostDoDominio(melhor.dominio).length) melhor = s;
    }
  });
  return melhor;
}
