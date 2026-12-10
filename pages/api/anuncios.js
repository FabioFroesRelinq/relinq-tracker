import { getPool } from "../../lib/db";
import { coletar, metaConfigurado } from "../../lib/meta";
import { lerPainel } from "../../lib/anuncios";
import { comLogin } from "../../lib/auth";

// Aba /anuncios do painel (só leitura na Meta).
//   GET  ?inicio&fim[&conta&conversao] -> números dos anúncios no período,
//        cruzados com as visitas e conversões do tracker (lib/anuncios.js)
//   POST { origem?: "auto" } -> coleta agora na Meta (lib/meta.js); no
//        máximo uma a cada 3 minutos
// A coleta diária automática fica em /api/anuncios-coletar (cron da Vercel).

export const config = { maxDuration: 60 };

async function handler(req, res) {
  var pool = getPool();

  try {
    if (req.method === "GET") {
      return res.status(200).json(await lerPainel(pool, req.query));
    }

    if (req.method === "POST") {
      var origem = req.body && req.body.origem === "auto" ? "auto" : "manual";
      var resultados = await coletar(pool, origem);
      return res.status(200).json({ resultados: resultados });
    }

    return res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    if (erro && erro.code === "ER_NO_SUCH_TABLE") {
      if (req.method === "GET") return res.status(200).json({ configurado: metaConfigurado(), tabelaOk: false });
      return res.status(400).json({ erro: "Rode o db/migration-15.sql no banco antes de coletar" });
    }
    if (erro && erro.status) {
      return res.status(erro.status).json({ erro: erro.message, esperarSeg: erro.esperarSeg || null });
    }
    console.error("Erro na aba Anúncios:", erro);
    return res.status(500).json({ erro: "Erro interno ao ler os anúncios" });
  }
}

// Só com login (sessão conferida no banco, ver lib/auth.js).
export default comLogin(handler);
