// Sai do painel: encerra a sessão no banco (o cookie deixa de valer mesmo
// que alguém tenha copiado) e apaga o cookie.
import { getPool } from "../../lib/db";
import { encerrarSessao, limparCookie, lerSessao, auditar } from "../../lib/auth";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ erro: "Método não permitido" });
  }
  var pool = getPool();
  try {
    var sessao = await lerSessao(pool, req);
    await encerrarSessao(pool, req);
    if (sessao) await auditar(pool, req, sessao.usuario, "logout", null, null);
  } catch (e) {
    console.error("logout:", e.message);
  }
  limparCookie(res);
  return res.status(200).json({ ok: true });
}
