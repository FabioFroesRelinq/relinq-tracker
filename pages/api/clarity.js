import { getPool } from "../../lib/db";
import {
  clarityConfigurado,
  coletar,
  interpretarResposta,
  lerCota,
  projetoClarity,
  resumoGeral,
  separarUrl,
  siteDoHost,
  DIAS_COLETA,
} from "../../lib/clarity";

// Aba /clarity do painel.
//   GET  -> números da última coleta guardada no banco + histórico diário
//           (?bruto=1 devolve também o JSON exatamente como o Clarity mandou)
//   POST -> faz uma coleta agora (gasta 3 das 10 chamadas diárias da API)
// A coleta diária automática fica em /api/clarity-coletar (cron da Vercel).

function linhasPorDimensao(json, dimensao) {
  var r = interpretarResposta(json, dimensao);
  return Object.keys(r.linhas).map(function (chave) {
    return Object.assign({ chave: chave }, r.linhas[chave]);
  });
}

// A mesma página chega do Clarity em várias URLs (UTMs, fbclid, o
// relinq_visitor que o tracker põe nos links...). Junta por domínio +
// caminho: soma as sessões e faz a média das outras métricas ponderada
// pelas sessões de cada variação.
function agruparPorPagina(linhas, sites) {
  var grupos = {};
  linhas.forEach(function (l) {
    var partes = separarUrl(l.chave);
    var chave = partes.host + partes.caminho;
    var peso = l.sessoes || 1;
    var g = grupos[chave];
    if (!g) {
      var site = siteDoHost(partes.host, sites);
      g = grupos[chave] = {
        url: l.chave,
        host: partes.host,
        caminho: partes.caminho,
        slug: site ? site.slug : null,
        nomeLP: site ? site.nome : null,
        variacoes: 0,
        sessoes: null,
        somas: {},
        maiorPeso: 0,
      };
    }
    g.variacoes += 1;
    if (l.sessoes != null) g.sessoes = (g.sessoes || 0) + l.sessoes;
    // URL de exemplo: a variação com mais sessões (geralmente a "limpa").
    if (peso > g.maiorPeso) {
      g.maiorPeso = peso;
      g.url = l.chave;
    }

    function somar(nome, valor) {
      if (valor == null) return;
      var s = g.somas[nome] || (g.somas[nome] = { v: 0, p: 0 });
      s.v += valor * peso;
      s.p += peso;
    }
    somar("scroll", l.scroll);
    somar("tempoAtivo", l.tempoAtivo);
    somar("tempoTotal", l.tempoTotal);
    Object.keys(l.frustracoes).forEach(function (f) {
      somar("f:" + f, l.frustracoes[f].pct);
    });
  });

  return Object.keys(grupos).map(function (chave) {
    var g = grupos[chave];
    function media(nome) {
      var s = g.somas[nome];
      return s && s.p > 0 ? s.v / s.p : null;
    }
    var frustracoes = {};
    Object.keys(g.somas).forEach(function (nome) {
      if (nome.indexOf("f:") === 0) frustracoes[nome.slice(2)] = { pct: media(nome), ocorrencias: null };
    });
    return {
      url: g.url,
      host: g.host,
      caminho: g.caminho,
      slug: g.slug,
      nomeLP: g.nomeLP,
      variacoes: g.variacoes,
      sessoes: g.sessoes,
      scroll: media("scroll"),
      tempoAtivo: media("tempoAtivo"),
      tempoTotal: media("tempoTotal"),
      frustracoes: frustracoes,
    };
  });
}

function porSessoes(a, b) {
  return (b.sessoes || 0) - (a.sessoes || 0);
}

async function lerPainel(pool, incluirBruto) {
  var [ultimas] = await pool.query(
    `SELECT c.dimensao, c.origem, c.dias, DATE_FORMAT(c.coletado_em, '%Y-%m-%dT%H:%i:%sZ') AS em, c.resposta
       FROM clarity_coletas c
       JOIN (SELECT dimensao, MAX(id) AS id
               FROM clarity_coletas
              WHERE status_http = 200 AND resposta IS NOT NULL
              GROUP BY dimensao) u ON u.id = c.id`
  );

  var respostas = {};
  ultimas.forEach(function (l) {
    try {
      respostas[l.dimensao] = { em: l.em, origem: l.origem, dias: l.dias, json: JSON.parse(l.resposta) };
    } catch (e) {}
  });

  // Tentativas recentes que falharam (depois da última que deu certo).
  var [tentativas] = await pool.query(
    `SELECT dimensao, status_http, erro, DATE_FORMAT(coletado_em, '%Y-%m-%dT%H:%i:%sZ') AS em
       FROM clarity_coletas
      ORDER BY id DESC
      LIMIT 3`
  );
  var falha = tentativas.find(function (t) {
    return t.status_http !== 200;
  });

  // Histórico: só as coletas automáticas (uma por dia, sempre na mesma hora),
  // pra cada ponto cobrir um dia inteiro e os pontos serem comparáveis.
  var [historicoBruto] = await pool.query(
    `SELECT DATE_FORMAT(coletado_em, '%Y-%m-%dT%H:%i:%sZ') AS em, resposta
       FROM clarity_coletas
      WHERE dimensao = 'geral' AND origem = 'cron' AND status_http = 200 AND dias = ?
        AND coletado_em >= UTC_TIMESTAMP() - INTERVAL 90 DAY
      ORDER BY coletado_em ASC`,
    [DIAS_COLETA]
  );
  var historico = [];
  historicoBruto.forEach(function (h) {
    try {
      var t = resumoGeral(JSON.parse(h.resposta)).total;
      historico.push({
        em: h.em,
        sessoes: t.sessoes,
        usuarios: t.usuarios,
        scroll: t.scroll,
        tempoAtivo: t.tempoAtivo,
        rage: t.frustracoes.rage ? t.frustracoes.rage.pct : null,
        dead: t.frustracoes.dead ? t.frustracoes.dead.pct : null,
        quickback: t.frustracoes.quickback ? t.frustracoes.quickback.pct : null,
      });
    } catch (e) {}
  });

  var [sites] = await pool.query("SELECT id, slug, nome, dominio FROM sites");

  var geral = null;
  if (respostas.geral) {
    var r = resumoGeral(respostas.geral.json);
    geral = { em: respostas.geral.em, origem: respostas.geral.origem, total: r.total, listas: r.listas };
  }

  var paginas = null;
  if (respostas.URL) {
    var linhasUrl = linhasPorDimensao(respostas.URL.json, "URL");
    paginas = {
      em: respostas.URL.em,
      urls: linhasUrl.length,
      // A API corta em 1.000 linhas, sem paginação.
      cortado: linhasUrl.length >= 1000,
      linhas: agruparPorPagina(linhasUrl, sites).sort(porSessoes),
    };
  }

  var canais = null;
  if (respostas.Channel) {
    canais = { em: respostas.Channel.em, linhas: linhasPorDimensao(respostas.Channel.json, "Channel").sort(porSessoes) };
  }

  var resultado = {
    configurado: clarityConfigurado(),
    tabelaOk: true,
    projeto: projetoClarity(),
    dias: DIAS_COLETA,
    cota: await lerCota(pool),
    falha: falha || null,
    geral: geral,
    paginas: paginas,
    canais: canais,
    historico: historico,
  };

  if (incluirBruto) {
    resultado.bruto = {};
    Object.keys(respostas).forEach(function (d) {
      resultado.bruto[d] = { em: respostas[d].em, json: respostas[d].json };
    });
  }

  return resultado;
}

export default async function handler(req, res) {
  var pool = getPool();

  try {
    if (req.method === "GET") {
      return res.status(200).json(await lerPainel(pool, req.query.bruto === "1"));
    }

    if (req.method === "POST") {
      var resultados = await coletar(pool, "manual");
      return res.status(200).json({ resultados: resultados });
    }

    return res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    if (erro && erro.code === "ER_NO_SUCH_TABLE") {
      if (req.method === "GET") {
        return res.status(200).json({
          configurado: clarityConfigurado(),
          tabelaOk: false,
          projeto: projetoClarity(),
        });
      }
      return res.status(400).json({ erro: "Rode o db/migration-11.sql no banco antes de coletar" });
    }
    if (erro && erro.status) {
      return res.status(erro.status).json({ erro: erro.message, liberaEm: erro.liberaEm || null });
    }
    console.error("Erro na aba Clarity:", erro);
    return res.status(500).json({ erro: "Erro interno ao ler os dados do Clarity" });
  }
}
