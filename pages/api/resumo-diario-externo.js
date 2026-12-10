import { getPool } from "../../lib/db";
import { infoFuso } from "../../lib/fuso";
import { diaDeOntem, diaValido, FORMATO, INSTRUCOES, listarPendentes, salvarResumo } from "../../lib/resumoDiario";

// Rota da tarefa agendada do Claude Code que escreve o resumo diário (ver
// lib/resumoDiario.js). Fica fora do login do painel (middleware.js), então
// exige o segredo RESUMO_IA_SECRET em "Authorization: Bearer <segredo>". Sem
// a variável definida, recusa tudo (fail closed). O segredo só dá acesso a
// esta rota: números agregados das LPs e gravação dos resumos.
//
//   GET  [?dia=AAAA-MM-DD][&refazer=1] -> instruções, formato da resposta e
//        os números de cada LP que precisa de resumo (padrão: ontem; com
//        refazer=1 inclui as que já têm resumo pronto)
//   POST { slug, dia, modelo, resumo } -> confere e guarda o resumo de uma LP
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  var segredo = process.env.RESUMO_IA_SECRET;
  if (!segredo || req.headers.authorization !== "Bearer " + segredo) {
    return res.status(401).json({ erro: "Não autorizado" });
  }

  var pool = getPool();
  try {
    if (req.method === "GET") {
      var dia = req.query.dia ? String(req.query.dia) : diaDeOntem(await infoFuso(pool));
      if (!diaValido(dia)) return res.status(400).json({ erro: "Dia inválido (use AAAA-MM-DD)" });
      var pendentes = await listarPendentes(pool, dia, req.query.refazer === "1");
      return res.status(200).json({
        dia: dia,
        instrucoes: INSTRUCOES,
        formato: FORMATO,
        lps: pendentes.lps,
        ignoradas: pendentes.ignoradas,
      });
    }

    if (req.method === "POST") {
      var corpo = req.body || {};
      if (!corpo.slug) return res.status(400).json({ erro: "Falta 'slug'" });
      if (!diaValido(corpo.dia)) return res.status(400).json({ erro: "Falta 'dia' (AAAA-MM-DD)" });
      var resultado = await salvarResumo(pool, String(corpo.slug), corpo.dia, corpo.resumo, corpo.modelo);
      return res.status(200).json(resultado);
    }

    return res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    if (erro && erro.code === "ER_NO_SUCH_TABLE") {
      return res.status(400).json({ erro: "Rode o db/migration-14.sql no banco antes" });
    }
    if (erro && erro.status) return res.status(erro.status).json({ erro: erro.message });
    console.error("Erro na rota do resumo diário:", erro);
    return res.status(500).json({ erro: "Erro interno no resumo diário" });
  }
}
