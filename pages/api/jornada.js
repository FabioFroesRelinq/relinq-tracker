import { getPool } from "../../lib/db";
import { infoFuso } from "../../lib/fuso";
import { origemDoEvento, ehEntradaExterna } from "../../lib/origem";
import { comLogin } from "../../lib/auth";

// Passo especial: dados de quem se cadastra dentro do onboarding, lidos da
// própria tela pelo tracker.js (negócio, e-mail, celular, nome). Não é uma
// etapa do funil — ver "capturarCadastroDoOnboarding" em public/tracker.js.
const PASSO_CADASTRO = "dados_cadastro";
// Desfecho do fluxo (free ou pago, plano, ciclo, forma de pagamento): vem
// anexado ao "quiz_finalizado" pelo tracker.js. Também é mostrado à parte.
const PASSO_FIM = "quiz_finalizado";

// Colunas de origem (migration-10). Sem elas a busca cai pra consulta antiga e
// a origem sai só das UTMs.
const SELECT_ORIGEM = ", e.origem_canal, e.origem_fonte, e.referrer, e.click_id_tipo";

async function consultarComOrigem(pool, sqlComOrigem, sqlSemOrigem, params) {
  try {
    const [linhas] = await pool.query(sqlComOrigem, params);
    return linhas;
  } catch (erro) {
    if (erro && erro.code === "ER_BAD_FIELD_ERROR") {
      const [linhas] = await pool.query(sqlSemOrigem, params);
      return linhas;
    }
    throw erro;
  }
}

// Entradas de fora (cada vez que a pessoa chegou de algum lugar), em ordem.
// Recarregar a página repete o mesmo referrer: entradas seguidas iguais na
// mesma LP viram uma só.
function entradasDaJornada(eventos) {
  const entradas = [];
  eventos.forEach(function (ev) {
    if (!ehEntradaExterna(ev.origem)) return;
    const anterior = entradas[entradas.length - 1];
    if (
      anterior &&
      anterior.canal === ev.origem.canal &&
      anterior.fonte === ev.origem.fonte &&
      anterior.site_nome === ev.site_nome &&
      anterior.campanha === ev.origem.campanha
    ) {
      return;
    }
    entradas.push(Object.assign({}, ev.origem, { site_nome: ev.site_nome, pagina: ev.pagina, criado_em: ev.criado_em }));
  });
  return entradas;
}

function escaparLike(texto) {
  return String(texto).replace(/[\\%_]/g, "\\$&");
}

function lerJson(texto) {
  try {
    return JSON.parse(texto);
  } catch (e) {
    return null;
  }
}

// Junta todas as linhas de "dados_cadastro" de um visitante: o tracker manda
// o cadastro aos poucos (cada campo preenchido), então vale o valor mais
// recente de cada chave.
function juntarCadastro(linhas) {
  const dados = {};
  linhas.forEach(function (l) {
    const r = lerJson(l.respostas_json);
    if (r && typeof r === "object" && !Array.isArray(r)) Object.assign(dados, r);
  });
  return dados;
}

// Lista de pessoas que já têm pelo menos NOME e CELULAR, sem precisar buscar.
//
// Une duas fontes por visitante (o que faltar numa vem da outra):
//   - o cadastro lido da tela do onboarding ("dados_cadastro": negócio, nome de
//     quem atende, e-mail, celular);
//   - a aba Clientes (/api/lead-checkout: nome, e-mail, celular, empresa...).
// "Nome" é o do negócio, o de quem atende ou o da aba Clientes; "celular" tem
// que ter pelo menos 8 dígitos. Ambas as tabelas são opcionais.
const LIMITE_MAXIMO_LISTA = 200;
const LIMITE_LINHAS_LEITURA = 50000;

function somenteDigitos(texto) {
  return String(texto || "").replace(/\D+/g, "");
}

async function listarPessoas(pool, desl, { q, limite, offset }) {
  const pessoas = new Map();

  function pessoa(visitorId) {
    if (!pessoas.has(visitorId)) {
      pessoas.set(visitorId, { visitor_id: visitorId, dados: {}, atualizado_em: "", site_nome: null });
    }
    return pessoas.get(visitorId);
  }

  function atualizar(p, quando) {
    if (quando && quando > p.atualizado_em) p.atualizado_em = quando;
  }

  try {
    const [linhas] = await pool.query(
      `SELECT r.visitor_id, r.respostas_json, s.nome AS site_nome,
              DATE_FORMAT(DATE_ADD(r.criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
       FROM onboarding_respostas r
       LEFT JOIN sites s ON s.id = r.site_id
       WHERE r.passo = ?
       ORDER BY r.criado_em ASC, r.id ASC
       LIMIT ${LIMITE_LINHAS_LEITURA}`,
      [PASSO_CADASTRO]
    );
    linhas.forEach(function (l) {
      const dados = lerJson(l.respostas_json);
      if (!dados || typeof dados !== "object" || Array.isArray(dados)) return;
      const p = pessoa(l.visitor_id);
      // Mais recente por último: o valor novo de cada campo vence.
      Object.assign(p.dados, dados);
      if (l.site_nome) p.site_nome = l.site_nome;
      atualizar(p, l.criado_em);
    });
  } catch (erro) {
    if (!(erro && erro.code === "ER_NO_SUCH_TABLE")) {
      console.error("Erro ao listar cadastros do onboarding:", erro);
    }
  }

  try {
    const [clientes] = await pool.query(
      `SELECT c.visitor_id, c.nome, c.email, c.celular, c.empresa, c.cupom, c.plano, c.ciclo, s.nome AS site_nome,
              DATE_FORMAT(DATE_ADD(c.criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
       FROM clientes c
       LEFT JOIN sites s ON s.id = c.site_id
       LIMIT ${LIMITE_LINHAS_LEITURA}`
    );
    clientes.forEach(function (c) {
      const p = pessoa(c.visitor_id);
      const doCliente = {
        negocio: c.empresa,
        nome_responsavel: c.nome,
        email: c.email,
        celular: c.celular,
        cupom: c.cupom,
        plano: c.plano,
        ciclo: c.ciclo,
      };
      // O que o onboarding já leu da tela tem prioridade; a aba Clientes só completa.
      Object.keys(doCliente).forEach(function (chave) {
        if (doCliente[chave] && !p.dados[chave]) p.dados[chave] = doCliente[chave];
      });
      if (!p.site_nome && c.site_nome) p.site_nome = c.site_nome;
      atualizar(p, c.criado_em);
    });
  } catch (erro) {
    if (!(erro && erro.code === "ER_NO_SUCH_TABLE")) {
      console.error("Erro ao listar clientes:", erro);
    }
  }

  const termo = String(q || "").trim().toLowerCase();
  const termoDigitos = somenteDigitos(termo);

  const completas = Array.from(pessoas.values())
    .map(function (p) {
      const d = p.dados;
      return {
        visitor_id: p.visitor_id,
        nome: d.negocio || d.nome_responsavel || null,
        negocio: d.negocio || null,
        nome_responsavel: d.nome_responsavel || null,
        email: d.email || null,
        celular: d.celular || null,
        plano: d.plano || null,
        site_nome: p.site_nome,
        atualizado_em: p.atualizado_em,
      };
    })
    .filter(function (p) {
      if (!p.nome || somenteDigitos(p.celular).length < 8) return false;
      if (!termo) return true;
      const texto = [p.negocio, p.nome_responsavel, p.email].filter(Boolean).join(" ").toLowerCase();
      return texto.indexOf(termo) !== -1 || (termoDigitos.length > 0 && somenteDigitos(p.celular).indexOf(termoDigitos) !== -1);
    })
    .sort(function (a, b) {
      return a.atualizado_em < b.atualizado_em ? 1 : a.atualizado_em > b.atualizado_em ? -1 : 0;
    });

  const itens = completas.slice(offset, offset + limite);

  // Como cada um terminou a tela de planos (free / pago), só pra quem aparece
  // nesta página da lista.
  if (itens.length > 0) {
    try {
      const [fins] = await pool.query(
        `SELECT visitor_id, respostas_json FROM onboarding_respostas
         WHERE passo = ? AND visitor_id IN (${itens.map(function () { return "?"; }).join(",")})
         ORDER BY criado_em ASC, id ASC`,
        [PASSO_FIM].concat(itens.map(function (i) { return i.visitor_id; }))
      );
      const porVisitante = {};
      fins.forEach(function (f) {
        const dados = lerJson(f.respostas_json);
        if (dados && typeof dados === "object") porVisitante[f.visitor_id] = dados;
      });
      itens.forEach(function (i) {
        i.desfecho = porVisitante[i.visitor_id] || null;
      });
    } catch (erro) {
      if (!(erro && erro.code === "ER_NO_SUCH_TABLE")) {
        console.error("Erro ao buscar desfechos da lista:", erro);
      }
    }

    // De onde cada um veio: a primeira entrada de fora (primeiro toque) e a
    // última antes do cadastro (último toque), só pra quem está nesta página.
    await anexarOrigens(pool, itens);
  }

  return { total: completas.length, itens };
}

// De onde cada visitante da lista veio: a primeira entrada de fora (primeiro
// toque) e a mais recente (último toque). Só pros itens da página atual.
async function anexarOrigens(pool, itens) {
  if (itens.length === 0) return;
  try {
    const marcadores = itens.map(function () { return "?"; }).join(",");
    const sqlVisitas = function (extra) {
      return `SELECT e.visitor_id, e.tipo_evento, e.utm_source, e.utm_medium, e.utm_campaign${extra}
       FROM events e
       WHERE e.tipo_evento = 'visita' AND e.visitor_id IN (${marcadores})
       ORDER BY e.criado_em ASC, e.id ASC`;
    };
    const visitas = await consultarComOrigem(
      pool,
      sqlVisitas(SELECT_ORIGEM),
      sqlVisitas(""),
      itens.map(function (i) { return i.visitor_id; })
    );
    const primeira = {};
    const ultima = {};
    visitas.forEach(function (v) {
      const origem = origemDoEvento(v);
      if (!ehEntradaExterna(origem)) return;
      if (!primeira[v.visitor_id]) primeira[v.visitor_id] = origem;
      ultima[v.visitor_id] = origem;
    });
    itens.forEach(function (i) {
      i.origem = primeira[i.visitor_id] || null;
      i.origem_ultima = ultima[i.visitor_id] || null;
    });
  } catch (erro) {
    console.error("Erro ao buscar origem da lista:", erro);
  }
}

// Todos os visitantes (com ou sem cadastro), identificados só pelo ID, com
// atividade no período. Serve pra achar alguém e abrir a jornada ou a
// gravação no Clarity. Sempre limitado a um período (até 90 dias) porque
// agrupa a tabela de eventos inteira daquele intervalo.
const DIAS_PERMITIDOS = [1, 7, 30, 90];

async function listarVisitantes(pool, desl, { dias, site, q, limite, offset }) {
  const filtros = ["e.criado_em >= NOW() - INTERVAL ? DAY", "e.visitor_id IS NOT NULL", "e.visitor_id <> ''"];
  const params = [dias];
  if (site) {
    filtros.push("s.slug = ?");
    params.push(site);
  }
  const termo = String(q || "").trim();
  if (termo) {
    filtros.push("e.visitor_id LIKE ?");
    params.push("%" + escaparLike(termo) + "%");
  }
  const where = filtros.join(" AND ");

  const [[contagem]] = await pool.query(
    `SELECT COUNT(DISTINCT e.visitor_id) AS total
     FROM events e
     JOIN sites s ON s.id = e.site_id
     WHERE ${where}`,
    params
  );

  const [linhas] = await pool.query(
    `SELECT e.visitor_id,
            DATE_FORMAT(DATE_ADD(MIN(e.criado_em), INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS primeira_atividade,
            DATE_FORMAT(DATE_ADD(MAX(e.criado_em), INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS atualizado_em,
            SUM(e.tipo_evento = 'visita') AS visitas,
            SUM(e.tipo_evento LIKE 'clique\\_%') AS cliques,
            SUM(e.tipo_evento = 'whatsapp_aberto') AS whatsapp,
            SUM(e.tipo_evento = 'conversao') AS conversoes,
            MAX(e.dispositivo) AS dispositivo,
            GROUP_CONCAT(DISTINCT s.nome ORDER BY s.nome SEPARATOR ', ') AS lps
     FROM events e
     JOIN sites s ON s.id = e.site_id
     WHERE ${where}
     GROUP BY e.visitor_id
     ORDER BY MAX(e.criado_em) DESC
     LIMIT ? OFFSET ?`,
    params.concat([limite, offset])
  );

  const itens = linhas.map(function (l) {
    return {
      visitor_id: l.visitor_id,
      primeira_atividade: l.primeira_atividade,
      atualizado_em: l.atualizado_em,
      visitas: Number(l.visitas) || 0,
      cliques: Number(l.cliques) || 0,
      whatsapp: Number(l.whatsapp) || 0,
      conversoes: Number(l.conversoes) || 0,
      dispositivo: l.dispositivo || null,
      lps: l.lps || null,
    };
  });

  await anexarOrigens(pool, itens);
  return { total: Number(contagem.total) || 0, itens };
}

async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ erro: "Método não permitido" });
  }

  const { visitor_id, busca, lista } = req.query;

  try {
    const pool = getPool();
    const desl = Math.trunc((await infoFuso(pool)).deslocamentoMin);

    // Todos os visitantes do período, por ID (aba "Todos os visitantes").
    if (req.query.visitantes) {
      const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || 50, 1), LIMITE_MAXIMO_LISTA);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
      const diasPedidos = parseInt(req.query.dias, 10);
      const dias = DIAS_PERMITIDOS.indexOf(diasPedidos) !== -1 ? diasPedidos : 7;
      const site = req.query.site && req.query.site !== "todas" ? String(req.query.site) : null;
      const resultado = await listarVisitantes(pool, desl, { dias, site, q: req.query.q, limite, offset });
      return res.status(200).json(resultado);
    }

    // Lista de pessoas com nome e celular (a tela abre com ela, sem busca).
    if (lista) {
      const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || 50, 1), LIMITE_MAXIMO_LISTA);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
      const resultado = await listarPessoas(pool, desl, { q: req.query.q, limite, offset });
      return res.status(200).json(resultado);
    }

    // Busca o histórico completo de um visitante específico, em qualquer LP
    if (visitor_id) {
      const sqlEventos = function (extra) {
        return `SELECT e.tipo_evento, e.rotulo, e.pagina, e.video_id, e.valor,
                e.utm_source, e.utm_medium, e.utm_campaign${extra},
                DATE_FORMAT(DATE_ADD(e.criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em,
                s.nome AS site_nome, s.slug AS site_slug
         FROM events e
         JOIN sites s ON s.id = e.site_id
         WHERE e.visitor_id = ?
         ORDER BY e.criado_em ASC, e.id ASC`;
      };
      const linhasEventos = await consultarComOrigem(pool, sqlEventos(SELECT_ORIGEM), sqlEventos(""), [visitor_id]);

      // Cada evento leva só o que a tela usa; a origem já vem classificada
      // (null em tudo que não é visita).
      const eventos = linhasEventos.map(function (ev) {
        return {
          tipo_evento: ev.tipo_evento,
          rotulo: ev.rotulo,
          pagina: ev.pagina,
          video_id: ev.video_id,
          valor: ev.valor,
          criado_em: ev.criado_em,
          site_nome: ev.site_nome,
          site_slug: ev.site_slug,
          origem: origemDoEvento(ev),
        };
      });
      const entradas = entradasDaJornada(eventos);

      // Conteúdo detalhado das respostas de onboarding desse visitante
      // (migration-8, opcional) — mostrado à parte da linha do tempo acima,
      // já que é uma etapa "onboard_*" com o JSON completo da resposta.
      let respostasOnboarding = [];
      try {
        const [linhas] = await pool.query(
          `SELECT passo, respostas_json,
                  DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
           FROM onboarding_respostas
           WHERE visitor_id = ? AND passo NOT IN (?, ?)
           ORDER BY criado_em ASC, id ASC`,
          [visitor_id, PASSO_CADASTRO, PASSO_FIM]
        );
        respostasOnboarding = linhas.map(function (l) {
          let respostas = null;
          try {
            respostas = JSON.parse(l.respostas_json);
          } catch (e) {}
          return { passo: l.passo, respostas, criado_em: l.criado_em };
        });
      } catch (erroRespostas) {
        if (!(erroRespostas && erroRespostas.code === "ER_NO_SUCH_TABLE")) {
          console.error("Erro ao buscar respostas de onboarding na jornada:", erroRespostas);
        }
      }

      // Cadastro da pessoa (quem ela é): primeiro o que o tracker leu da tela
      // do onboarding; o que faltar vem da aba Clientes (migration-7), se
      // esse visitante também caiu lá. Ambas as tabelas são opcionais.
      let cadastro = null;
      try {
        const [linhasCadastro] = await pool.query(
          `SELECT respostas_json,
                  DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
           FROM onboarding_respostas
           WHERE visitor_id = ? AND passo = ?
           ORDER BY criado_em ASC, id ASC`,
          [visitor_id, PASSO_CADASTRO]
        );
        if (linhasCadastro.length > 0) {
          cadastro = juntarCadastro(linhasCadastro);
          cadastro.atualizado_em = linhasCadastro[linhasCadastro.length - 1].criado_em;
        }
      } catch (erroCadastro) {
        if (!(erroCadastro && erroCadastro.code === "ER_NO_SUCH_TABLE")) {
          console.error("Erro ao buscar cadastro do onboarding na jornada:", erroCadastro);
        }
      }

      try {
        const [clientes] = await pool.query(
          `SELECT nome, email, celular, empresa, cupom, plano, ciclo
           FROM clientes WHERE visitor_id = ? LIMIT 1`,
          [visitor_id]
        );
        if (clientes.length > 0) {
          const c = clientes[0];
          const doCliente = {
            negocio: c.empresa,
            email: c.email,
            celular: c.celular,
            nome_responsavel: c.nome,
            cupom: c.cupom,
            plano: c.plano,
            ciclo: c.ciclo,
          };
          cadastro = cadastro || {};
          Object.keys(doCliente).forEach(function (chave) {
            if (doCliente[chave] && !cadastro[chave]) cadastro[chave] = doCliente[chave];
          });
        }
      } catch (erroClientes) {
        if (!(erroClientes && erroClientes.code === "ER_NO_SUCH_TABLE")) {
          console.error("Erro ao buscar cliente na jornada:", erroClientes);
        }
      }

      // Desfecho da tela de planos: o mais recente "quiz_finalizado" desse visitante.
      let desfecho = null;
      try {
        const [linhasFim] = await pool.query(
          `SELECT respostas_json,
                  DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
           FROM onboarding_respostas
           WHERE visitor_id = ? AND passo = ?
           ORDER BY criado_em DESC, id DESC
           LIMIT 1`,
          [visitor_id, PASSO_FIM]
        );
        if (linhasFim.length > 0) {
          const dados = lerJson(linhasFim[0].respostas_json);
          if (dados && typeof dados === "object") {
            desfecho = Object.assign({}, dados, { criado_em: linhasFim[0].criado_em });
          }
        }
      } catch (erroFim) {
        if (!(erroFim && erroFim.code === "ER_NO_SUCH_TABLE")) {
          console.error("Erro ao buscar desfecho do onboarding na jornada:", erroFim);
        }
      }

      return res.status(200).json({ visitor_id, eventos, entradas, respostasOnboarding, cadastro, desfecho });
    }

    // Busca candidatos por um pedaço de texto no rótulo (ex: e-mail
    // capturado como relinq_rotulo em algum evento de conversão/lead)
    if (busca) {
      const [candidatos] = await pool.query(
        `SELECT visitor_id, rotulo, tipo_evento,
                DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
         FROM events
         WHERE rotulo LIKE ? AND visitor_id IS NOT NULL
         ORDER BY criado_em DESC
         LIMIT 20`,
        ["%" + busca + "%"]
      );
      // Também procura no cadastro de quem passou pelo onboarding (e-mail,
      // negócio, nome, celular) e na aba Clientes — assim dá pra achar a
      // pessoa sem ter o ID do visitante. Tabelas opcionais.
      const jaListados = new Set(candidatos.map((c) => c.visitor_id));
      const doCadastro = [];
      const termoLike = "%" + escaparLike(busca) + "%";

      try {
        const [linhas] = await pool.query(
          `SELECT visitor_id, respostas_json,
                  DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
           FROM onboarding_respostas
           WHERE passo = ? AND respostas_json LIKE ?
           ORDER BY criado_em DESC, id DESC
           LIMIT 50`,
          [PASSO_CADASTRO, termoLike]
        );
        linhas.forEach(function (l) {
          if (jaListados.has(l.visitor_id)) return;
          jaListados.add(l.visitor_id);
          const dados = lerJson(l.respostas_json) || {};
          doCadastro.push({
            visitor_id: l.visitor_id,
            rotulo: [dados.email, dados.negocio, dados.celular].filter(Boolean).join(" · "),
            tipo_evento: PASSO_CADASTRO,
            criado_em: l.criado_em,
          });
        });
      } catch (erroBuscaCadastro) {
        if (!(erroBuscaCadastro && erroBuscaCadastro.code === "ER_NO_SUCH_TABLE")) {
          console.error("Erro ao buscar no cadastro do onboarding:", erroBuscaCadastro);
        }
      }

      try {
        const [clientes] = await pool.query(
          `SELECT visitor_id, nome, email, celular, empresa,
                  DATE_FORMAT(DATE_ADD(criado_em, INTERVAL ${desl} MINUTE), '%Y-%m-%d %H:%i:%s') AS criado_em
           FROM clientes
           WHERE nome LIKE ? OR email LIKE ? OR celular LIKE ? OR empresa LIKE ?
           ORDER BY criado_em DESC
           LIMIT 20`,
          [termoLike, termoLike, termoLike, termoLike]
        );
        clientes.forEach(function (c) {
          if (jaListados.has(c.visitor_id)) return;
          jaListados.add(c.visitor_id);
          doCadastro.push({
            visitor_id: c.visitor_id,
            rotulo: [c.email, c.empresa || c.nome, c.celular].filter(Boolean).join(" · "),
            tipo_evento: PASSO_CADASTRO,
            criado_em: c.criado_em,
          });
        });
      } catch (erroBuscaClientes) {
        if (!(erroBuscaClientes && erroBuscaClientes.code === "ER_NO_SUCH_TABLE")) {
          console.error("Erro ao buscar em clientes:", erroBuscaClientes);
        }
      }

      return res.status(200).json({ candidatos: candidatos.concat(doCadastro).slice(0, 20) });
    }

    return res.status(400).json({ erro: "Informe visitor_id ou busca" });
  } catch (erro) {
    console.error("Erro ao buscar jornada:", erro);
    return res.status(500).json({ erro: "Erro interno ao buscar jornada" });
  }
}

// Só com login (sessão conferida no banco, ver lib/auth.js).
export default comLogin(handler);
