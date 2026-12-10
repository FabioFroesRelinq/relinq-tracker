import { getPool } from "../../lib/db";
import { lerManchetes, lerResumoDaLP, segredoConfigurado } from "../../lib/resumoDiario";

// Seção "Resumo do dia" do Painel por LP (só leitura).
//   GET ?site=<slug>[&dia=AAAA-MM-DD] -> resumo da LP no dia (padrão: o mais
//       recente) e a lista de dias que têm resumo
//   GET ?site=todas[&dia=]            -> manchete de cada LP no dia
// Quem escreve os resumos é a tarefa agendada do Claude Code, pela rota
// /api/resumo-diario-externo.
export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ erro: "Método não permitido" });
  }
  var site = String(req.query.site || "");
  if (!site) return res.status(400).json({ erro: "Parâmetro 'site' é obrigatório" });
  var dia = req.query.dia ? String(req.query.dia) : null;

  try {
    var pool = getPool();
    var dados = site === "todas" ? await lerManchetes(pool, dia) : await lerResumoDaLP(pool, site, dia);
    return res.status(200).json(Object.assign({ tabelaOk: true, configurado: segredoConfigurado() }, dados));
  } catch (erro) {
    if (erro && erro.code === "ER_NO_SUCH_TABLE") {
      return res.status(200).json({ tabelaOk: false, configurado: segredoConfigurado() });
    }
    if (erro && erro.status) return res.status(erro.status).json({ erro: erro.message });
    console.error("Erro no resumo diário:", erro);
    return res.status(500).json({ erro: "Erro interno no resumo diário" });
  }
}
