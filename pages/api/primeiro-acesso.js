// Cria o primeiro administrador, uma vez só: enquanto a tabela usuarios
// estiver vazia. Pra provar que é do time, pede o usuário e a senha do login
// antigo (PAINEL_USER/PAINEL_PASSWORD). Depois que existe um usuário, esta
// rota recusa tudo e o login antigo deixa de existir.
import crypto from "crypto";
import { getPool } from "../../lib/db";
import { gerarHash, problemaNaSenha } from "../../lib/senha";
import { criarSessao, ipDe, auditar, semTabelas, MSG_SEM_TABELAS } from "../../lib/auth";
import { bloqueio, registrarTentativa, msgBloqueio } from "../../lib/limiteLogin";
import { emailValido } from "../../lib/usuarios";

const CHAVE_LIMITE = "(primeiro-acesso)";

function confere(digitado, esperado) {
  if (!esperado) return false;
  var a = crypto.createHash("sha256").update(String(digitado || "")).digest();
  var b = crypto.createHash("sha256").update(String(esperado)).digest();
  return crypto.timingSafeEqual(a, b);
}

async function existeUsuario(pool) {
  var [[r]] = await pool.query("SELECT COUNT(*) AS n FROM usuarios");
  return Number(r.n) > 0;
}

export default async function handler(req, res) {
  var pool = getPool();
  var legado = !!(process.env.PAINEL_USER && process.env.PAINEL_PASSWORD);

  if (req.method === "GET") {
    try {
      return res.status(200).json({ necessario: !(await existeUsuario(pool)), legadoConfigurado: legado });
    } catch (e) {
      if (semTabelas(e)) return res.status(200).json({ necessario: false, tabelaOk: false, erro: MSG_SEM_TABELAS });
      return res.status(500).json({ erro: "Erro ao consultar o banco" });
    }
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ erro: "Método não permitido" });
  }

  var c = req.body || {};
  var nome = String(c.nome || "").trim().slice(0, 120);
  var email = String(c.email || "").trim().toLowerCase();
  var senha = String(c.senha || "");
  var ip = ipDe(req);

  try {
    if (await existeUsuario(pool)) {
      return res.status(409).json({ erro: "O primeiro acesso já foi feito. Entre com seu e-mail e senha." });
    }
    if (!legado) {
      return res.status(400).json({
        erro: "PAINEL_USER e PAINEL_PASSWORD não estão configurados na Vercel, então não há como confirmar o primeiro acesso.",
      });
    }
    var espera = await bloqueio(pool, CHAVE_LIMITE, ip);
    if (espera) return res.status(429).json({ erro: msgBloqueio(espera) });

    var usuarioOk = confere(c.usuarioAntigo, process.env.PAINEL_USER);
    var senhaOk = confere(c.senhaAntiga, process.env.PAINEL_PASSWORD);
    if (!usuarioOk || !senhaOk) {
      await registrarTentativa(pool, CHAVE_LIMITE, ip, false);
      return res.status(401).json({ erro: "Usuário ou senha do login antigo incorretos" });
    }
    if (!nome) return res.status(400).json({ erro: "Informe seu nome" });
    if (!emailValido(email)) return res.status(400).json({ erro: "E-mail inválido" });
    var problema = problemaNaSenha(senha, email);
    if (problema) return res.status(400).json({ erro: problema });
    if (confere(senha, process.env.PAINEL_PASSWORD)) {
      return res.status(400).json({ erro: "Escolha uma senha diferente da senha antiga do time." });
    }

    var hash = await gerarHash(senha);
    // Só insere se a tabela continua vazia (dois primeiros acessos ao mesmo
    // tempo: o segundo não cria outro admin).
    var [r] = await pool.query(
      `INSERT INTO usuarios (email, nome, papel, senha_hash, trocar_senha, ativo, criado_em, senha_alterada_em, ultimo_login_em)
       SELECT ?, ?, 'admin', ?, 0, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP() FROM DUAL
        WHERE NOT EXISTS (SELECT 1 FROM usuarios)`,
      [email, nome, hash]
    );
    if (!r.affectedRows) {
      return res.status(409).json({ erro: "O primeiro acesso já foi feito. Entre com seu e-mail e senha." });
    }
    var usuario = { id: r.insertId, email: email, nome: nome, papel: "admin" };
    await registrarTentativa(pool, CHAVE_LIMITE, ip, true);
    await criarSessao(pool, req, res, usuario.id);
    await auditar(pool, req, usuario, "primeiro_admin", email, null);
    return res.status(200).json({ ok: true, usuario: Object.assign({ trocarSenha: false }, usuario) });
  } catch (e) {
    if (semTabelas(e)) return res.status(503).json({ erro: MSG_SEM_TABELAS });
    console.error("primeiro acesso:", e.message);
    return res.status(500).json({ erro: "Não foi possível criar o administrador agora" });
  }
}
