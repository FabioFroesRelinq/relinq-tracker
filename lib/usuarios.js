// Leitura e regras dos usuários do painel (tabela usuarios, migration-16),
// usadas por /api/usuarios (admin) e /api/eu (a própria conta).

export const PAPEIS = ["admin", "membro"];

export function emailValido(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "")) && String(email).length <= 190;
}

export async function listarUsuarios(pool) {
  var [linhas] = await pool.query(
    `SELECT u.id, u.email, u.nome, u.papel, u.ativo, u.trocar_senha,
            DATE_FORMAT(u.criado_em, '%Y-%m-%dT%H:%i:%sZ') AS criado_em,
            DATE_FORMAT(u.ultimo_login_em, '%Y-%m-%dT%H:%i:%sZ') AS ultimo_login_em,
            DATE_FORMAT(u.senha_alterada_em, '%Y-%m-%dT%H:%i:%sZ') AS senha_alterada_em,
            (SELECT COUNT(*) FROM sessoes s
              WHERE s.usuario_id = u.id AND s.revogada_em IS NULL AND s.expira_em > UTC_TIMESTAMP()) AS sessoes
       FROM usuarios u
      ORDER BY u.ativo DESC, u.nome`
  );
  return linhas.map(function (u) {
    return {
      id: u.id,
      email: u.email,
      nome: u.nome,
      papel: u.papel === "admin" ? "admin" : "membro",
      ativo: !!u.ativo,
      trocarSenha: !!u.trocar_senha,
      criadoEm: u.criado_em,
      ultimoLogin: u.ultimo_login_em,
      senhaAlterada: u.senha_alterada_em,
      sessoes: Number(u.sessoes) || 0,
    };
  });
}

export async function lerAuditoria(pool, limite, usuarioId) {
  var [linhas] = await pool.query(
    `SELECT a.id, DATE_FORMAT(a.em, '%Y-%m-%dT%H:%i:%sZ') AS em, a.usuario_id, a.usuario_email,
            u.nome AS usuario_nome, a.acao, a.alvo, a.detalhe, a.ip
       FROM auditoria a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
      ${usuarioId ? "WHERE a.usuario_id = ?" : ""}
      ORDER BY a.id DESC
      LIMIT ?`,
    usuarioId ? [usuarioId, limite] : [limite]
  );
  return linhas.map(function (a) {
    var detalhe = null;
    try {
      detalhe = a.detalhe ? JSON.parse(a.detalhe) : null;
    } catch (e) {}
    return {
      id: a.id,
      em: a.em,
      quem: a.usuario_nome || a.usuario_email || null,
      email: a.usuario_email,
      acao: a.acao,
      alvo: a.alvo,
      detalhe: detalhe,
      ip: a.ip,
    };
  });
}

export async function sessoesDo(pool, usuarioId) {
  var [linhas] = await pool.query(
    `SELECT id, DATE_FORMAT(criada_em, '%Y-%m-%dT%H:%i:%sZ') AS criada_em,
            DATE_FORMAT(ultimo_uso_em, '%Y-%m-%dT%H:%i:%sZ') AS ultimo_uso_em,
            ip, navegador
       FROM sessoes
      WHERE usuario_id = ? AND revogada_em IS NULL AND expira_em > UTC_TIMESTAMP()
      ORDER BY ultimo_uso_em DESC`,
    [usuarioId]
  );
  return linhas;
}

export async function contarAdminsAtivos(pool) {
  var [[r]] = await pool.query("SELECT COUNT(*) AS n FROM usuarios WHERE papel = 'admin' AND ativo = 1");
  return Number(r.n) || 0;
}
