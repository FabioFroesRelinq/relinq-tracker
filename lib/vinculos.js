// Campanhas da Meta vinculadas a uma LP ou a uma VSL (db/migration-17.sql).
// A aba VSL e o Painel por LP usam isto pra puxar o investimento e os
// cliques das campanhas no período (tabelas da aba Anúncios, migration-15),
// sem ninguém digitar nada.
//
// Regra: a VSL usa as próprias campanhas; sem nenhuma, usa as da LP dela.

const RE_ID = /^\d{3,30}$/;
export const MAX_CAMPANHAS = 50;

function n(v) {
  var x = Number(v);
  return isFinite(x) ? x : 0;
}

function semTabela(e) {
  return e && e.code === "ER_NO_SUCH_TABLE";
}

export async function siteDoSlug(pool, slug) {
  var [[s]] = await pool.query("SELECT id, slug, nome FROM sites WHERE slug = ?", [String(slug || "")]);
  return s || null;
}

async function linhasDe(pool, siteId, videoId) {
  var [l] = await pool.query(
    `SELECT v.campanha_id, v.conta_id, v.campanha_nome,
            (SELECT a.campanha_nome FROM meta_anuncios a WHERE a.campanha_id = v.campanha_id LIMIT 1) AS nome_atual,
            (SELECT a.campanha_status FROM meta_anuncios a WHERE a.campanha_id = v.campanha_id LIMIT 1) AS status
       FROM campanhas_vinculadas v
      WHERE v.site_id = ? AND v.video_id = ?
      ORDER BY v.criado_em, v.campanha_id`,
    [siteId, videoId || ""]
  );
  return l.map(function (x) {
    return {
      id: x.campanha_id,
      conta: x.conta_id,
      nome: x.nome_atual || x.campanha_nome || x.campanha_id,
      status: x.status || null,
    };
  });
}

// { proprias, daLp, efetivas, origem: "vsl" | "lp" | null }
// videoId vazio = pedido da LP (proprias = as da LP).
export async function lerVinculos(pool, siteId, videoId) {
  var proprias = await linhasDe(pool, siteId, videoId || "");
  if (!videoId) {
    return { proprias: proprias, daLp: proprias, efetivas: proprias, origem: proprias.length ? "lp" : null };
  }
  var daLp = await linhasDe(pool, siteId, "");
  var efetivas = proprias.length ? proprias : daLp;
  return { proprias: proprias, daLp: daLp, efetivas: efetivas, origem: proprias.length ? "vsl" : daLp.length ? "lp" : null };
}

// Soma dos números das campanhas no período (dias no fuso da conta de anúncios).
export async function metricasDasCampanhas(pool, ids, inicio, fim) {
  if (!ids.length) return null;
  var [[t]] = await pool.query(
    `SELECT SUM(gasto) AS gasto, SUM(impressoes) AS impressoes, SUM(cliques) AS cliques,
            SUM(cliques_link) AS cliques_link, SUM(lp_views) AS lp_views, SUM(leads) AS leads,
            SUM(cadastros) AS cadastros, SUM(compras) AS compras, SUM(valor_compras) AS valor_compras,
            SUM(conversas) AS conversas, COUNT(DISTINCT anuncio_id) AS anuncios
       FROM meta_anuncios_diario
      WHERE campanha_id IN (?) AND dia BETWEEN ? AND ?`,
    [ids, inicio, fim]
  );
  var [dias] = await pool.query(
    `SELECT DATE_FORMAT(dia, '%Y-%m-%d') AS dia, SUM(gasto) AS gasto, SUM(cliques_link) AS cliques_link
       FROM meta_anuncios_diario
      WHERE campanha_id IN (?) AND dia BETWEEN ? AND ?
      GROUP BY dia ORDER BY dia`,
    [ids, inicio, fim]
  );
  var [contas] = await pool.query(
    `SELECT DISTINCT c.moeda FROM meta_contas c
       JOIN meta_anuncios_diario d ON d.conta_id = c.conta_id
      WHERE d.campanha_id IN (?)`,
    [ids]
  );
  var [[col]] = await pool.query(
    "SELECT DATE_FORMAT(MAX(coletado_em), '%Y-%m-%dT%H:%i:%sZ') AS em FROM meta_coletas WHERE ok = 1"
  );
  var gasto = Math.round(n(t.gasto) * 100) / 100;
  var impressoes = n(t.impressoes);
  var cliquesLink = n(t.cliques_link);
  return {
    investimento: gasto,
    impressoes: impressoes,
    cliques: n(t.cliques),
    cliquesLink: cliquesLink,
    cpc: cliquesLink > 0 ? gasto / cliquesLink : null,
    ctr: impressoes > 0 ? (cliquesLink / impressoes) * 100 : null,
    cpm: impressoes > 0 ? (gasto / impressoes) * 1000 : null,
    resultadosMeta: {
      leads: n(t.leads),
      cadastros: n(t.cadastros),
      compras: n(t.compras),
      valorCompras: n(t.valor_compras),
      conversas: n(t.conversas),
    },
    anuncios: n(t.anuncios),
    moeda: contas.length === 1 ? contas[0].moeda : contas.length ? null : "BRL",
    moedasDiferentes: contas.length > 1,
    porDia: dias.map(function (d) {
      return { dia: d.dia, gasto: n(d.gasto), cliquesLink: n(d.cliques_link) };
    }),
    ultimaColeta: col && col.em ? col.em : null,
  };
}

// Campanhas que dá pra vincular: as que a aba Anúncios já conhece (no ar ou
// com gasto coletado). As no ar e as que gastaram por último vêm primeiro.
export async function opcoesDeCampanha(pool) {
  var [l] = await pool.query(
    `SELECT x.campanha_id, x.conta_id,
            MAX(x.nome) AS nome, MAX(x.status) AS status,
            SUM(x.gasto30) AS gasto30, MAX(x.ultimo_dia) AS ultimo_dia
       FROM (
         SELECT campanha_id, conta_id, campanha_nome AS nome, campanha_status AS status,
                0 AS gasto30, NULL AS ultimo_dia
           FROM meta_anuncios WHERE campanha_id IS NOT NULL
         UNION ALL
         SELECT campanha_id, conta_id, campanha_nome AS nome, NULL AS status,
                SUM(CASE WHEN dia >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN gasto ELSE 0 END) AS gasto30,
                DATE_FORMAT(MAX(CASE WHEN gasto > 0 THEN dia END), '%Y-%m-%d') AS ultimo_dia
           FROM meta_anuncios_diario WHERE campanha_id IS NOT NULL
          GROUP BY campanha_id, conta_id, campanha_nome
       ) x
      GROUP BY x.campanha_id, x.conta_id`
  );
  return l
    .map(function (c) {
      return {
        id: c.campanha_id,
        conta: c.conta_id,
        nome: c.nome || c.campanha_id,
        status: c.status || null,
        gasto30: Math.round(n(c.gasto30) * 100) / 100,
        ultimoDia: c.ultimo_dia || null,
      };
    })
    .sort(function (a, b) {
      var aAr = a.status === "ACTIVE" ? 1 : 0;
      var bAr = b.status === "ACTIVE" ? 1 : 0;
      return bAr - aAr || String(b.ultimoDia || "").localeCompare(String(a.ultimoDia || "")) || a.nome.localeCompare(b.nome, "pt-BR");
    });
}

// Troca as campanhas vinculadas (LP: videoId vazio). Só aceita campanhas que
// a aba Anúncios conhece. Devolve { de: [ids], para: [ids] }.
export async function salvarVinculos(pool, siteId, videoId, ids, usuarioId) {
  if (!Array.isArray(ids)) throw Object.assign(new Error("Lista de campanhas inválida"), { status: 400 });
  var limpos = Array.from(
    new Set(
      ids.map(function (x) {
        return String(x || "").trim();
      })
    )
  ).filter(function (x) {
    return RE_ID.test(x);
  });
  if (limpos.length !== ids.length) throw Object.assign(new Error("ID de campanha inválido"), { status: 400 });
  if (limpos.length > MAX_CAMPANHAS) throw Object.assign(new Error("No máximo " + MAX_CAMPANHAS + " campanhas"), { status: 400 });
  var video = String(videoId || "").slice(0, 100);

  var conhecidas = new Map();
  (await opcoesDeCampanha(pool)).forEach(function (c) {
    conhecidas.set(c.id, c);
  });
  var desconhecida = limpos.filter(function (id) {
    return !conhecidas.has(id);
  })[0];
  if (desconhecida) {
    throw Object.assign(new Error("Campanha " + desconhecida + " não está entre as coletadas da Meta"), { status: 400 });
  }

  var antes = (await linhasDe(pool, siteId, video)).map(function (c) {
    return c.id;
  });
  var con = await pool.getConnection();
  try {
    await con.beginTransaction();
    await con.query("DELETE FROM campanhas_vinculadas WHERE site_id = ? AND video_id = ?", [siteId, video]);
    for (var i = 0; i < limpos.length; i++) {
      var c = conhecidas.get(limpos[i]);
      await con.query(
        `INSERT INTO campanhas_vinculadas (site_id, video_id, campanha_id, conta_id, campanha_nome, criado_em, criado_por)
         VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)`,
        [siteId, video, c.id, c.conta || null, String(c.nome || "").slice(0, 255), usuarioId || null]
      );
    }
    await con.commit();
  } catch (e) {
    await con.rollback();
    throw e;
  } finally {
    con.release();
  }
  return { de: antes, para: limpos };
}

export { semTabela };
