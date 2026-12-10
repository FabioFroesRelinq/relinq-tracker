// Login por e-mail e senha. Pública (é por ela que se entra), mas com limite
// de tentativas por e-mail e por IP (lib/limiteLogin.js) e a mesma resposta
// pra e-mail inexistente e senha errada.
import { getPool } from "../../lib/db";
import { conferirSenha } from "../../lib/senha";
import { criarSessao, ipDe, auditar, usuarioPublico, semTabelas, MSG_SEM_TABELAS } from "../../lib/auth";
import { bloqueio, registrarTentativa, msgBloqueio } from "../../lib/limiteLogin";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ erro: "Método não permitido" });
  }

  var corpo = req.body || {};
  var email = String(corpo.email || "").trim().toLowerCase().slice(0, 190);
  var senha = String(corpo.senha || "");
  if (!email || !senha) return res.status(400).json({ erro: "Informe e-mail e senha" });
  if (senha.length > 200) return res.status(401).json({ erro: "E-mail ou senha incorretos" });

  var pool = getPool();
  var ip = ipDe(req);
  try {
    var espera = await bloqueio(pool, email, ip);
    if (espera) return res.status(429).json({ erro: msgBloqueio(espera) });

    var [linhas] = await pool.query(
      "SELECT id, email, nome, papel, senha_hash, trocar_senha, ativo FROM usuarios WHERE email = ?",
      [email]
    );
    var u = linhas[0];
    // Confere a senha mesmo sem usuário (contra um hash qualquer), pra
    // resposta demorar igual e não revelar quais e-mails existem.
    var senhaOk = await conferirSenha(senha, u ? u.senha_hash : null);

    if (!u || !senhaOk || !u.ativo) {
      await registrarTentativa(pool, email, ip, false);
      if (u && senhaOk && !u.ativo) {
        await auditar(pool, req, { id: u.id, email: u.email }, "login_recusado", null, { motivo: "usuário desativado" });
      }
      return res.status(401).json({ erro: "E-mail ou senha incorretos" });
    }

    await registrarTentativa(pool, email, ip, true);
    await criarSessao(pool, req, res, u.id);
    await pool.query("UPDATE usuarios SET ultimo_login_em = UTC_TIMESTAMP() WHERE id = ?", [u.id]);
    await auditar(pool, req, u, "login", null, null);
    return res.status(200).json({ ok: true, usuario: usuarioPublico(u) });
  } catch (e) {
    if (semTabelas(e)) return res.status(503).json({ erro: MSG_SEM_TABELAS });
    console.error("login:", e.message);
    return res.status(500).json({ erro: "Não foi possível entrar agora. Tente de novo." });
  }
}
