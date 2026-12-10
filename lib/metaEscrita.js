// Mudanças nas campanhas da Meta pela aba /anuncios: pausar, reativar e
// mudar o orçamento diário de campanhas, conjuntos e anúncios.
//
// Proteções (todas aqui no servidor; a tela só repete o que vem daqui):
// - Token próprio, META_WRITE_TOKEN (permissão ads_management), separado do
//   de leitura. Sem ele a aba continua só de leitura.
// - Só administradores (a API usa comLogin com papel "admin").
// - Só objetos das contas em META_AD_ACCOUNT_IDS.
// - Antes de mudar, lê o estado na Meta na hora e compara com o que a pessoa
//   viu na tela de confirmação: se alguém mexeu no meio tempo, recusa (409).
// - Nunca exclui nem arquiva: só ACTIVE <-> PAUSED e orçamento diário.
// - Orçamento: no máximo +50% por mudança e, se META_ORCAMENTO_DIARIO_MAX
//   existir, nunca acima dele. Orçamento total (vitalício) fica pro Gerenciador.
// - No máximo 20 mudanças por pessoa por hora.
// - Cada pedido é registrado na auditoria ANTES de chamar a Meta (sem conseguir
//   registrar, não muda nada) e o registro é completado com o resultado e a
//   conferência feita depois (a Meta é lida de novo pra confirmar).

import { auditar } from "./auth";
import {
  anunciosPorId,
  chamar,
  contasConfiguradas,
  erroComStatus,
  gravarAnuncios,
  orcamento,
  urlGraph,
  CAMPOS_ANUNCIO,
} from "./meta";

export const NIVEIS = ["campanha", "conjunto", "anuncio"];
export const ACOES = ["pausar", "reativar", "orcamento"];
export const ACOES_AUDITORIA = ACOES.map(function (a) {
  return "meta_" + a;
});

export const AUMENTO_MAX_PCT = 50;
export const MUDANCAS_POR_HORA = 20;

const CAMPOS = {
  campanha: "id,name,account_id,status,effective_status,daily_budget,lifetime_budget",
  conjunto:
    "id,name,account_id,status,effective_status,daily_budget,lifetime_budget," +
    "campaign{id,name,status,daily_budget,lifetime_budget}",
  anuncio: "id,name,account_id,status,effective_status,campaign{id,name,status},adset{id,name,status}",
};

const NOME_NIVEL = { campanha: "a campanha", conjunto: "o conjunto", anuncio: "o anúncio" };

export function escritaConfigurada() {
  return !!process.env.META_WRITE_TOKEN && contasConfiguradas().length > 0;
}

// Teto opcional do orçamento diário (na moeda da conta).
export function orcamentoMaximo() {
  var v = Number(String(process.env.META_ORCAMENTO_DIARIO_MAX || "").replace(",", "."));
  return isFinite(v) && v > 0 ? v : null;
}

function tokenEscrita() {
  var token = process.env.META_WRITE_TOKEN;
  if (!token) {
    throw erroComStatus(
      "Mudanças desligadas: falta META_WRITE_TOKEN (token com ads_management) no servidor",
      400
    );
  }
  return token;
}

function validarAlvo(nivel, id) {
  if (NIVEIS.indexOf(nivel) < 0) throw erroComStatus("Nível inválido", 400);
  if (!/^\d{5,30}$/.test(String(id || ""))) throw erroComStatus("ID inválido", 400);
}

function centavos(v) {
  return Math.round(Number(v) * 100) / 100;
}

// Estado atual de uma campanha/conjunto/anúncio, lido na Meta agora.
export async function lerObjeto(pool, nivel, id) {
  validarAlvo(nivel, id);
  var token = tokenEscrita();
  var o = await chamar(urlGraph(String(id), { fields: CAMPOS[nivel] }), token, null, { escrita: true });
  var conta = String(o.account_id || "").replace(/^act_/i, "");
  if (contasConfiguradas().indexOf(conta) < 0) {
    throw erroComStatus("Este item é de uma conta de anúncios que não está em META_AD_ACCOUNT_IDS", 403);
  }

  var [[c]] = await pool.query("SELECT moeda FROM meta_contas WHERE conta_id = ?", [conta]);
  var camp = o.campaign || null;
  var conj = o.adset || null;
  var r = {
    nivel: nivel,
    id: String(o.id),
    nome: o.name || String(o.id),
    conta: conta,
    moeda: (c && c.moeda) || "BRL",
    status: o.status || null, // o que foi configurado: ACTIVE, PAUSED, ARCHIVED...
    statusEfetivo: o.effective_status || null, // o que está valendo (ex.: CAMPAIGN_PAUSED)
    orcDiario: nivel === "anuncio" ? null : orcamento(o.daily_budget),
    orcTotal: nivel === "anuncio" ? null : orcamento(o.lifetime_budget),
    campanha: camp ? { id: String(camp.id), nome: camp.name, status: camp.status } : null,
    conjunto: conj ? { id: String(conj.id), nome: conj.name, status: conj.status } : null,
    orcNaCampanha: !!(nivel === "conjunto" && camp && (orcamento(camp.daily_budget) || orcamento(camp.lifetime_budget))),
  };
  r.podeStatus = r.status === "ACTIVE" || r.status === "PAUSED";
  r.podeOrcamento = r.orcDiario != null;
  r.limites = {
    aumentoMaxPct: AUMENTO_MAX_PCT,
    maximo: orcamentoMaximo(),
    ateValor: r.orcDiario != null ? limiteAumento(r.orcDiario) : null,
  };

  // O que vai acontecer de verdade depois de reativar.
  var avisos = [];
  if (camp && camp.status === "PAUSED" && nivel !== "campanha") {
    avisos.push("A campanha está pausada: mesmo reativado, isto só volta a rodar quando ela for reativada.");
  }
  if (conj && conj.status === "PAUSED" && nivel === "anuncio") {
    avisos.push("O conjunto está pausado: mesmo reativado, o anúncio só volta a rodar quando ele for reativado.");
  }
  if (r.orcTotal) avisos.push("Orçamento total (vitalício): pra mudar, use o Gerenciador de Anúncios.");
  if (nivel === "campanha" && r.orcDiario == null && r.orcTotal == null) {
    avisos.push("O orçamento desta campanha fica nos conjuntos: mude na linha de cada conjunto (aba Conjuntos).");
  }
  if (r.orcNaCampanha) avisos.push("O orçamento deste conjunto é definido na campanha (Advantage+): mude na linha da campanha.");
  r.avisos = avisos;
  return r;
}

function limiteAumento(atual) {
  var teto = Math.floor(atual * (1 + AUMENTO_MAX_PCT / 100) * 100) / 100;
  var max = orcamentoMaximo();
  return max != null ? Math.min(teto, max) : teto;
}

async function conferirRitmo(pool, usuarioId) {
  var [[r]] = await pool.query(
    `SELECT COUNT(*) AS n FROM auditoria
      WHERE usuario_id = ? AND acao IN (?) AND em > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 HOUR)`,
    [usuarioId, ACOES_AUDITORIA]
  );
  if (Number(r.n) >= MUDANCAS_POR_HORA) {
    throw erroComStatus(
      "Limite de " + MUDANCAS_POR_HORA + " mudanças por hora atingido. Espere um pouco ou use o Gerenciador de Anúncios.",
      429
    );
  }
}

// Atualiza no banco do painel os anúncios afetados, pra tela mostrar o
// estado novo sem esperar a próxima coleta.
async function atualizarLocal(pool, nivel, id, conta) {
  var ids;
  if (nivel === "anuncio") {
    ids = [id];
  } else {
    var [linhas] = await pool.query(
      "SELECT anuncio_id FROM meta_anuncios WHERE " + (nivel === "campanha" ? "campanha_id" : "conjunto_id") + " = ?",
      [id]
    );
    ids = linhas.map(function (l) {
      return l.anuncio_id;
    });
  }
  if (!ids.length) return;
  var token = process.env.META_ACCESS_TOKEN || tokenEscrita();
  var achados = await anunciosPorId(ids, token, conta);
  if (achados.length) await gravarAnuncios(pool, conta, achados);
}

// Faz uma mudança. pedido: { nivel, id, acao, valor?, esperado, motivo? }
// esperado = { status, orcDiario } que a pessoa viu na confirmação.
export async function mudar(pool, req, usuario, pedido) {
  pedido = pedido || {};
  var nivel = pedido.nivel;
  var id = String(pedido.id || "");
  var acao = pedido.acao;
  validarAlvo(nivel, id);
  if (ACOES.indexOf(acao) < 0) throw erroComStatus("Ação inválida", 400);
  var esperado = pedido.esperado && typeof pedido.esperado === "object" ? pedido.esperado : null;
  if (!esperado) throw erroComStatus("Falta o estado conferido na confirmação", 400);
  var motivo = pedido.motivo ? String(pedido.motivo).trim().slice(0, 200) : null;
  var token = tokenEscrita();

  await conferirRitmo(pool, usuario.id);

  var antes = await lerObjeto(pool, nivel, id);

  function mudouNoMeioTempo() {
    var e = erroComStatus(
      "Isto mudou na Meta depois que você abriu a confirmação (alguém mexeu pelo Gerenciador?). Confira o estado atual e tente de novo.",
      409
    );
    e.atual = antes;
    return e;
  }

  var campos;
  var de;
  var para;
  if (acao === "pausar" || acao === "reativar") {
    if (esperado.status !== antes.status) throw mudouNoMeioTempo();
    if (!antes.podeStatus) throw erroComStatus("Só dá pra pausar ou reativar o que está ativo ou pausado (este está " + antes.status + ")", 400);
    if (acao === "pausar" && antes.status !== "ACTIVE") throw erroComStatus(cap(NOME_NIVEL[nivel]) + " já está pausado", 400);
    if (acao === "reativar" && antes.status !== "PAUSED") throw erroComStatus(cap(NOME_NIVEL[nivel]) + " já está ativo", 400);
    de = antes.status;
    para = acao === "pausar" ? "PAUSED" : "ACTIVE";
    campos = { status: para };
  } else {
    if (nivel === "anuncio") throw erroComStatus("Anúncio não tem orçamento: mude no conjunto ou na campanha", 400);
    if (!antes.podeOrcamento) {
      throw erroComStatus(
        antes.orcNaCampanha
          ? "O orçamento deste conjunto é definido na campanha"
          : antes.orcTotal
          ? "Orçamento total (vitalício) só pelo Gerenciador de Anúncios"
          : "Este item não tem orçamento diário próprio",
        400
      );
    }
    if (centavos(esperado.orcDiario) !== antes.orcDiario) throw mudouNoMeioTempo();
    var valor = centavos(String(pedido.valor == null ? "" : pedido.valor).replace(",", "."));
    if (!isFinite(valor) || valor <= 0) throw erroComStatus("Valor de orçamento inválido", 400);
    if (valor === antes.orcDiario) throw erroComStatus("O orçamento novo é igual ao atual", 400);
    var max = orcamentoMaximo();
    if (max != null && valor > max) {
      throw erroComStatus("Acima do teto de orçamento diário do painel (META_ORCAMENTO_DIARIO_MAX = " + max + ")", 400);
    }
    if (valor > limiteAumento(antes.orcDiario) + 0.001) {
      throw erroComStatus(
        "Aumento acima de " + AUMENTO_MAX_PCT + "% de uma vez. Pra subir mais, faça em etapas (e dê tempo pra Meta reaprender).",
        400
      );
    }
    de = antes.orcDiario;
    para = valor;
    campos = { daily_budget: String(Math.round(valor * 100)) };
  }

  var detalhe = {
    id: id,
    nivel: nivel,
    conta: antes.conta,
    moeda: antes.moeda,
    de: de,
    para: para,
    motivo: motivo,
    ok: null, // null = pedido registrado, ainda sem resposta da Meta
  };
  var registro = await auditar(pool, req, usuario, "meta_" + acao, antes.nome, detalhe);
  if (!registro) {
    throw erroComStatus("Não foi possível registrar a mudança na auditoria, então nada foi alterado. Tente de novo.", 503);
  }
  async function completar(extra) {
    try {
      await pool.query("UPDATE auditoria SET detalhe = ? WHERE id = ?", [
        JSON.stringify(Object.assign(detalhe, extra)),
        registro,
      ]);
    } catch (e) {
      console.error("auditoria (completar):", e.message);
    }
  }

  try {
    await chamar(urlGraph(id), token, antes.conta, { campos: campos, escrita: true });
  } catch (e) {
    await completar({ ok: false, erro: String((e && e.message) || "erro").slice(0, 300) });
    throw e;
  }

  // Confere lendo de novo (a Meta às vezes aceita e ajusta, ex.: arredonda).
  var depois = null;
  try {
    depois = await lerObjeto(pool, nivel, id);
  } catch (e) {}
  var confirmado = !!depois && (acao === "orcamento" ? depois.orcDiario === para : depois.status === para);
  await completar({ ok: true, confirmado: confirmado, statusEfetivo: depois ? depois.statusEfetivo : null });

  try {
    await atualizarLocal(pool, nivel, id, antes.conta);
  } catch (e) {
    console.error("Mudança feita, mas não atualizou o banco local:", e.message);
  }

  return { antes: antes, depois: depois, confirmado: confirmado };
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Campanhas pausadas das contas configuradas, lidas na Meta agora. A tabela
// da aba só tem o que gastou no período ou está no ar; sem esta lista não
// daria pra reativar uma campanha parada há tempo. Mais recentes primeiro.
export const MAX_PAUSADAS = 100;

export async function listarPausadas(pool) {
  var token = tokenEscrita();
  var [moedas] = await pool.query("SELECT conta_id, moeda FROM meta_contas");
  var moedaDe = {};
  moedas.forEach(function (m) {
    moedaDe[m.conta_id] = m.moeda;
  });
  var lista = [];
  var contas = contasConfiguradas();
  for (var i = 0; i < contas.length; i++) {
    var conta = contas[i];
    var r = await chamar(
      urlGraph("act_" + conta + "/campaigns", {
        fields: "id,name,status,daily_budget,lifetime_budget,updated_time",
        effective_status: JSON.stringify(["PAUSED"]),
        limit: String(MAX_PAUSADAS),
      }),
      token,
      conta,
      { escrita: true }
    );
    (r.data || []).forEach(function (c) {
      lista.push({
        id: String(c.id),
        nome: c.name || String(c.id),
        conta: conta,
        moeda: moedaDe[conta] || "BRL",
        orcDiario: orcamento(c.daily_budget),
        orcTotal: orcamento(c.lifetime_budget),
        alteradaEm: c.updated_time ? new Date(String(c.updated_time).replace(/([+-]\d{2})(\d{2})$/, "$1:$2")).toISOString() : null,
      });
    });
  }
  lista.sort(function (a, b) {
    return String(b.alteradaEm || "").localeCompare(String(a.alteradaEm || ""));
  });
  return lista.slice(0, MAX_PAUSADAS);
}

// Últimas mudanças feitas pelo painel (pra todo mundo logado ver).
export async function lerMudancas(pool, limite) {
  var [linhas] = await pool.query(
    `SELECT a.id, DATE_FORMAT(a.em, '%Y-%m-%dT%H:%i:%sZ') AS em, a.usuario_email, u.nome AS usuario_nome,
            a.acao, a.alvo, a.detalhe
       FROM auditoria a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
      WHERE a.acao IN (?)
      ORDER BY a.id DESC
      LIMIT ?`,
    [ACOES_AUDITORIA, limite || 20]
  );
  return linhas.map(function (a) {
    var d = {};
    try {
      d = a.detalhe ? JSON.parse(a.detalhe) : {};
    } catch (e) {}
    return {
      id: a.id,
      em: a.em,
      quem: a.usuario_nome || a.usuario_email || null,
      acao: a.acao.replace(/^meta_/, ""),
      alvo: a.alvo,
      nivel: d.nivel || null,
      objetoId: d.id || null,
      conta: d.conta || null,
      moeda: d.moeda || null,
      de: d.de,
      para: d.para,
      motivo: d.motivo || null,
      ok: d.ok === undefined ? null : d.ok,
      confirmado: !!d.confirmado,
      erro: d.erro || null,
    };
  });
}
