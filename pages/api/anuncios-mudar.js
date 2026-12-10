import { getPool } from "../../lib/db";
import { comLogin } from "../../lib/auth";
import { lerObjeto, listarPausadas, mudar } from "../../lib/metaEscrita";

// Mudanças nas campanhas da Meta pela aba /anuncios (só administradores).
//   GET  ?nivel=campanha|conjunto|anuncio&id=  -> estado atual lido na Meta
//        agora, pra tela de confirmação (status, orçamento, limites, avisos)
//   GET  ?lista=pausadas -> campanhas pausadas (lidas na Meta agora), pra
//        poder reativar as que não aparecem na tabela do período
//   POST { nivel, id, acao: "pausar"|"reativar"|"orcamento", valor?,
//          esperado: { status, orcDiario }, motivo? } -> faz a mudança
// Todas as regras e proteções ficam em lib/metaEscrita.js.

export const config = { maxDuration: 60 };

async function handler(req, res) {
  var pool = getPool();
  try {
    if (req.method === "GET" && req.query.lista === "pausadas") {
      return res.status(200).json({ campanhas: await listarPausadas(pool) });
    }
    if (req.method === "GET") {
      return res.status(200).json({ objeto: await lerObjeto(pool, String(req.query.nivel || ""), String(req.query.id || "")) });
    }
    if (req.method === "POST") {
      // Só JSON: um formulário de outro site não consegue mandar este tipo
      // sem o navegador perguntar antes (o middleware também confere a origem).
      if (!/^application\/json/i.test(String(req.headers["content-type"] || ""))) {
        return res.status(415).json({ erro: "Envie JSON" });
      }
      return res.status(200).json(await mudar(pool, req, req.usuario, req.body));
    }
    return res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    if (erro && erro.status) {
      return res.status(erro.status).json({ erro: erro.message, atual: erro.atual || null });
    }
    throw erro; // comLogin responde 500/503 e registra no log
  }
}

export default comLogin(handler, { papel: "admin" });
