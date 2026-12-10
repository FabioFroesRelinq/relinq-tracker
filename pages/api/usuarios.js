// Gestão de usuários (só admin): listar, criar, mudar papel, resetar senha,
// desativar/reativar e encerrar sessões. Tudo vai pra auditoria.
//
// Senha temporária: aparece UMA vez na resposta (o admin passa pra pessoa)
// e a pessoa é obrigada a trocar no primeiro login. O banco só guarda o hash.
import { getPool } from "../../lib/db";
import { gerarHash, gerarSenhaTemporaria } from "../../lib/senha";
import { comLogin, auditar, encerrarSessoesDo } from "../../lib/auth";
import { PAPEIS, emailValido, listarUsuarios, lerAuditoria, contarAdminsAtivos } from "../../lib/usuarios";

async function lerUsuario(pool, id) {
  var [[u]] = await pool.query("SELECT id, email, nome, papel, ativo FROM usuarios WHERE id = ?", [id]);
  return u || null;
}

async function handler(req, res) {
  var pool = getPool();
  var eu = req.usuario;

  if (req.method === "GET") {
    var [usuarios, auditoria] = await Promise.all([listarUsuarios(pool), lerAuditoria(pool, 100)]);
    return res.status(200).json({ usuarios: usuarios, auditoria: auditoria, eu: eu.id });
  }

  if (req.method === "POST") {
    var c = req.body || {};
    var nome = String(c.nome || "").trim().slice(0, 120);
    var email = String(c.email || "").trim().toLowerCase();
    var papel = PAPEIS.indexOf(c.papel) >= 0 ? c.papel : "membro";
    if (!nome) return res.status(400).json({ erro: "Informe o nome" });
    if (!emailValido(email)) return res.status(400).json({ erro: "E-mail inválido" });

    var temporaria = gerarSenhaTemporaria();
    var hash = await gerarHash(temporaria);
    try {
      var [r] = await pool.query(
        `INSERT INTO usuarios (email, nome, papel, senha_hash, trocar_senha, ativo, criado_em, criado_por)
         VALUES (?, ?, ?, ?, 1, 1, UTC_TIMESTAMP(), ?)`,
        [email, nome, papel, hash, eu.id]
      );
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Já existe um usuário com esse e-mail" });
      throw e;
    }
    await auditar(pool, req, eu, "usuario_criado", email, { nome: nome, papel: papel });
    return res.status(200).json({ ok: true, id: r.insertId, senhaTemporaria: temporaria });
  }

  if (req.method === "PATCH") {
    var p = req.body || {};
    var id = Number(p.id);
    var alvo = id ? await lerUsuario(pool, id) : null;
    if (!alvo) return res.status(404).json({ erro: "Usuário não encontrado" });
    var proprio = alvo.id === eu.id;

    if (p.acao === "papel") {
      if (PAPEIS.indexOf(p.papel) < 0) return res.status(400).json({ erro: "Papel inválido" });
      if (proprio) return res.status(400).json({ erro: "Você não pode mudar o seu próprio papel" });
      if (alvo.papel === p.papel) return res.status(200).json({ ok: true });
      await pool.query("UPDATE usuarios SET papel = ? WHERE id = ?", [p.papel, alvo.id]);
      await auditar(pool, req, eu, "papel_alterado", alvo.email, { de: alvo.papel, para: p.papel });
      return res.status(200).json({ ok: true });
    }

    if (p.acao === "desativar") {
      if (proprio) return res.status(400).json({ erro: "Você não pode desativar a sua própria conta" });
      if (alvo.papel === "admin" && alvo.ativo && (await contarAdminsAtivos(pool)) <= 1) {
        return res.status(400).json({ erro: "Precisa sobrar pelo menos um admin ativo" });
      }
      await pool.query("UPDATE usuarios SET ativo = 0 WHERE id = ?", [alvo.id]);
      var n = await encerrarSessoesDo(pool, alvo.id, null);
      await auditar(pool, req, eu, "usuario_desativado", alvo.email, { sessoesEncerradas: n });
      return res.status(200).json({ ok: true });
    }

    if (p.acao === "reativar") {
      await pool.query("UPDATE usuarios SET ativo = 1 WHERE id = ?", [alvo.id]);
      await auditar(pool, req, eu, "usuario_reativado", alvo.email, null);
      return res.status(200).json({ ok: true });
    }

    if (p.acao === "resetar_senha") {
      if (proprio) return res.status(400).json({ erro: "Pra trocar a sua senha, use Minha conta" });
      var nova = gerarSenhaTemporaria();
      await pool.query(
        "UPDATE usuarios SET senha_hash = ?, trocar_senha = 1, senha_alterada_em = UTC_TIMESTAMP() WHERE id = ?",
        [await gerarHash(nova), alvo.id]
      );
      var encerradas = await encerrarSessoesDo(pool, alvo.id, null);
      await auditar(pool, req, eu, "senha_resetada", alvo.email, { sessoesEncerradas: encerradas });
      return res.status(200).json({ ok: true, senhaTemporaria: nova });
    }

    if (p.acao === "encerrar_sessoes") {
      if (proprio) return res.status(400).json({ erro: "Pra sair dos seus outros aparelhos, use Minha conta" });
      var q = await encerrarSessoesDo(pool, alvo.id, null);
      await auditar(pool, req, eu, "sessoes_encerradas", alvo.email, { quantas: q });
      return res.status(200).json({ ok: true, encerradas: q });
    }

    return res.status(400).json({ erro: "Ação desconhecida" });
  }

  res.setHeader("Allow", "GET, POST, PATCH");
  return res.status(405).json({ erro: "Método não permitido" });
}

export default comLogin(handler, { papel: "admin" });
