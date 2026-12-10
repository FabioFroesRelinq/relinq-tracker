import { getPool } from "../../lib/db";
import { coletar } from "../../lib/meta";

// Coleta diária automática dos anúncios da Meta, chamada pelo cron da Vercel
// (ver vercel.json). Fica fora do login do painel (middleware.js), então exige
// o segredo CRON_SECRET: a Vercel manda sozinha "Authorization: Bearer
// <CRON_SECRET>" quando essa variável existe no projeto. Sem a variável
// definida, recusa tudo (fail closed).
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ erro: "Método não permitido" });
  }

  var segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.authorization !== "Bearer " + segredo) {
    return res.status(401).json({ erro: "Não autorizado" });
  }

  try {
    var resultados = await coletar(getPool(), "cron");
    return res.status(200).json({ resultados: resultados });
  } catch (erro) {
    if (erro && erro.status) {
      return res.status(erro.status).json({ erro: erro.message });
    }
    if (erro && erro.code === "ER_NO_SUCH_TABLE") {
      return res.status(400).json({ erro: "Rode o db/migration-15.sql no banco antes de coletar" });
    }
    console.error("Erro na coleta diária da Meta:", erro);
    return res.status(500).json({ erro: "Erro interno na coleta da Meta" });
  }
}
