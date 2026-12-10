// Login individual do painel: sessões, cookie e a proteção das API routes.
// Roda no Node (API routes). O middleware.js (Edge Runtime, sem banco) usa
// lib/auth-edge.js, que confere só a assinatura e a validade do cookie —
// a palavra final é sempre daqui, que olha a sessão no banco.
//
// Como funciona:
// - No login, nasce um token aleatório de 32 bytes. O cookie leva
//   "token.expira.assinatura" (HMAC-SHA256 com SESSION_SECRET), e o banco
//   guarda só o SHA-256 do token (tabela sessoes, migration-16).
// - Cada API protegida é exportada como comLogin(handler): sem sessão válida
//   no banco (expirada, encerrada, usuário desativado) responde 401.
// - Senha temporária (trocar_senha = 1): só /api/eu e /api/logout funcionam
//   até a pessoa criar a senha dela.
import crypto from "crypto";
import { getPool } from "./db";

export const COOKIE_SESSAO = "relinq_sessao";
export const DURACAO_SESSAO_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

var avisouSegredoCurto = false;
function getSegredo() {
  const segredo = process.env.SESSION_SECRET;
  if (!segredo) {
    throw new Error("SESSION_SECRET não definido — gere um com: openssl rand -hex 32");
  }
  if (segredo.length < 32 && !avisouSegredoCurto) {
    avisouSegredoCurto = true;
    console.warn("SESSION_SECRET curto: use pelo menos 32 caracteres (openssl rand -hex 32)");
  }
  return segredo;
}

function assinar(valor) {
  return crypto.createHmac("sha256", getSegredo()).update(valor).digest("hex");
}

function iguais(a, b) {
  var bufA = Buffer.from(String(a));
  var bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function idDaSessao(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// "token.expira.assinatura" -> { token, expira } se a assinatura bate e não
// venceu; senão null.
export function lerCookie(valor) {
  if (!valor || typeof valor !== "string" || valor.length > 300) return null;
  var partes = valor.split(".");
  if (partes.length !== 3) return null;
  var token = partes[0];
  var expira = Number(partes[1]);
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || !expira) return null;
  if (!iguais(partes[2], assinar(token + "." + partes[1]))) return null;
  if (Date.now() > expira) return null;
  return { token: token, expira: expira };
}

function cabecalhoCookie(valor, maxAgeSeg) {
  var seguro = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return COOKIE_SESSAO + "=" + valor + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAgeSeg + seguro;
}

export function limparCookie(res) {
  res.setHeader("Set-Cookie", cabecalhoCookie("", 0));
}

export function ipDe(req) {
  var h = req.headers || {};
  var ip = h["x-real-ip"] || String(h["x-forwarded-for"] || "").split(",")[0].trim() || (req.socket && req.socket.remoteAddress) || "";
  return String(ip).slice(0, 64) || null;
}

function navegadorDe(req) {
  var ua = (req.headers && req.headers["user-agent"]) || "";
  return String(ua).slice(0, 255) || null;
}

export function usuarioPublico(u) {
  return {
    id: u.id,
    email: u.email,
    nome: u.nome,
    papel: u.papel === "admin" ? "admin" : "membro",
    trocarSenha: !!u.trocar_senha,
  };
}

export async function criarSessao(pool, req, res, usuarioId) {
  var token = crypto.randomBytes(32).toString("base64url");
  var expira = Date.now() + DURACAO_SESSAO_MS;
  await pool.query(
    `INSERT INTO sessoes (id, usuario_id, criada_em, expira_em, ultimo_uso_em, ip, navegador)
     VALUES (?, ?, UTC_TIMESTAMP(), DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND), UTC_TIMESTAMP(), ?, ?)`,
    [idDaSessao(token), usuarioId, Math.floor(DURACAO_SESSAO_MS / 1000), ipDe(req), navegadorDe(req)]
  );
  // Faxina: sessões vencidas há mais de 30 dias não servem nem pro histórico.
  await pool.query("DELETE FROM sessoes WHERE expira_em < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)");
  var valor = token + "." + expira + "." + assinar(token + "." + expira);
  res.setHeader("Set-Cookie", cabecalhoCookie(valor, Math.floor(DURACAO_SESSAO_MS / 1000)));
  return idDaSessao(token);
}

// Sessão válida do pedido, ou null. Lança ER_NO_SUCH_TABLE se a
// migration-16 não rodou (quem chama decide a mensagem).
export async function lerSessao(pool, req) {
  var c = lerCookie(req.cookies && req.cookies[COOKIE_SESSAO]);
  if (!c) return null;
  var id = idDaSessao(c.token);
  var [linhas] = await pool.query(
    `SELECT u.id, u.email, u.nome, u.papel, u.trocar_senha,
            TIMESTAMPDIFF(SECOND, s.ultimo_uso_em, UTC_TIMESTAMP()) AS ocioso_seg
       FROM sessoes s
       JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.id = ? AND s.revogada_em IS NULL AND s.expira_em > UTC_TIMESTAMP() AND u.ativo = 1`,
    [id]
  );
  if (!linhas.length) return null;
  if (Number(linhas[0].ocioso_seg) > 300) {
    await pool.query("UPDATE sessoes SET ultimo_uso_em = UTC_TIMESTAMP(), ip = ? WHERE id = ?", [ipDe(req), id]);
  }
  return { sessaoId: id, usuario: usuarioPublico(linhas[0]) };
}

export async function encerrarSessao(pool, req) {
  var c = lerCookie(req.cookies && req.cookies[COOKIE_SESSAO]);
  if (!c) return;
  await pool.query("UPDATE sessoes SET revogada_em = UTC_TIMESTAMP() WHERE id = ? AND revogada_em IS NULL", [
    idDaSessao(c.token),
  ]);
}

// Encerra as sessões de um usuário (todas, ou todas menos a atual).
export async function encerrarSessoesDo(pool, usuarioId, excetoSessaoId) {
  var [r] = await pool.query(
    "UPDATE sessoes SET revogada_em = UTC_TIMESTAMP() WHERE usuario_id = ? AND revogada_em IS NULL AND id <> ?",
    [usuarioId, excetoSessaoId || ""]
  );
  return r.affectedRows || 0;
}

// Devolve o id do registro, ou null se não conseguiu gravar.
export async function auditar(pool, req, usuario, acao, alvo, detalhe) {
  try {
    var [r] = await pool.query(
      `INSERT INTO auditoria (em, usuario_id, usuario_email, acao, alvo, detalhe, ip)
       VALUES (UTC_TIMESTAMP(), ?, ?, ?, ?, ?, ?)`,
      [
        usuario ? usuario.id : null,
        usuario ? usuario.email : null,
        acao,
        alvo == null ? null : String(alvo).slice(0, 190),
        detalhe == null ? null : JSON.stringify(detalhe),
        ipDe(req),
      ]
    );
    return r.insertId || null;
  } catch (e) {
    // Falha no registro não derruba a ação, mas aparece no log da Vercel.
    console.error("auditoria:", e.message);
    return null;
  }
}

export function semTabelas(e) {
  return e && e.code === "ER_NO_SUCH_TABLE";
}

export const MSG_SEM_TABELAS =
  "O login novo ainda não foi instalado no banco: rode db/migration-16.sql (phpMyAdmin).";

// Protege uma API route. Opções:
//   papel: "admin"               só administradores
//   permitirTrocaPendente: true  funciona mesmo com senha temporária
// Dentro do handler: req.usuario ({ id, email, nome, papel }) e req.sessaoId.
export function comLogin(handler, opcoes) {
  opcoes = opcoes || {};
  return async function (req, res) {
    var sessao;
    try {
      sessao = await lerSessao(getPool(), req);
    } catch (e) {
      if (semTabelas(e)) return res.status(503).json({ erro: MSG_SEM_TABELAS });
      console.error("sessão:", e.message);
      return res.status(500).json({ erro: "Não foi possível conferir a sessão" });
    }
    if (!sessao) {
      limparCookie(res);
      return res.status(401).json({ erro: "Não autenticado" });
    }
    if (sessao.usuario.trocarSenha && !opcoes.permitirTrocaPendente) {
      return res.status(403).json({ erro: "Crie sua senha nova pra continuar", trocarSenha: true });
    }
    if (opcoes.papel === "admin" && sessao.usuario.papel !== "admin") {
      return res.status(403).json({ erro: "Só administradores podem fazer isso" });
    }
    req.usuario = sessao.usuario;
    req.sessaoId = sessao.sessaoId;
    try {
      return await handler(req, res);
    } catch (e) {
      console.error(req.url + ":", e.message);
      if (!res.headersSent) {
        return res.status(semTabelas(e) ? 503 : 500).json({
          erro: semTabelas(e) ? "Falta rodar uma migration no banco (" + e.message + ")" : "Erro no servidor",
        });
      }
    }
  };
}
