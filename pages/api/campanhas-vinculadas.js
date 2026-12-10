import { getPool } from "../../lib/db";
import { comLogin, auditar } from "../../lib/auth";
import { metaConfigurado } from "../../lib/meta";
import {
  lerVinculos,
  metricasDasCampanhas,
  opcoesDeCampanha,
  salvarVinculos,
  semTabela,
  siteDoSlug,
} from "../../lib/vinculos";

// Campanhas da Meta vinculadas a uma LP ou VSL (lib/vinculos.js).
//   GET ?site=slug[&video=id]&inicio&fim[&opcoes=1]
//       -> { disponivel, metaConfigurado, vinculo, metricas, opcoes? }
//          metricas: investimento, cliques, CPC... das campanhas no período
//   PUT { site, video?, campanhas: [ids] } -> troca o vínculo (vazio = desfaz)
// Qualquer pessoa logada pode vincular (é configuração, como a da VSL);
// cada troca vai pra auditoria.

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

async function handler(req, res) {
  var pool = getPool();
  var corpo = req.method === "PUT" ? req.body || {} : req.query;
  var site = await siteDoSlug(pool, corpo.site);
  if (!site) return res.status(400).json({ erro: "LP não encontrada" });
  var video = String(corpo.video || "").slice(0, 100);

  try {
    if (req.method === "GET") {
      var inicio = RE_DATA.test(req.query.inicio || "") ? req.query.inicio : null;
      var fim = RE_DATA.test(req.query.fim || "") ? req.query.fim : null;
      var vinculo = await lerVinculos(pool, site.id, video);
      var ids = vinculo.efetivas.map(function (c) {
        return c.id;
      });
      var resposta = {
        disponivel: true,
        metaConfigurado: metaConfigurado(),
        vinculo: vinculo,
        metricas: inicio && fim ? await metricasDasCampanhas(pool, ids, inicio, fim) : null,
      };
      if (req.query.opcoes) resposta.opcoes = await opcoesDeCampanha(pool);
      return res.status(200).json(resposta);
    }

    if (req.method === "PUT") {
      var r = await salvarVinculos(pool, site.id, video, corpo.campanhas, req.usuario.id);
      await auditar(pool, req, req.usuario, "campanhas_vinculadas", site.nome + (video ? " · VSL " + video : ""), {
        site: site.slug,
        video: video || null,
        de: r.de,
        para: r.para,
      });
      return res.status(200).json({ ok: true, vinculo: await lerVinculos(pool, site.id, video) });
    }

    return res.status(405).json({ erro: "Método não permitido" });
  } catch (e) {
    if (semTabela(e)) {
      if (req.method === "GET") return res.status(200).json({ disponivel: false, metaConfigurado: metaConfigurado() });
      return res.status(400).json({ erro: "Rode o db/migration-17.sql no banco antes de vincular campanhas" });
    }
    if (e && e.status) return res.status(e.status).json({ erro: e.message });
    throw e;
  }
}

export default comLogin(handler);
