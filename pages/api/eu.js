// A própria conta: quem está logado, onde está logado, trocar a senha e
// sair dos outros aparelhos. Funciona mesmo com senha temporária (é aqui
// que ela é trocada).
import { getPool } from "../../lib/db";
import { conferirSenha, gerarHash, problemaNaSenha } from "../../lib/senha";
import { comLogin, auditar, encerrarSessoesDo, ipDe } from "../../lib/auth";
import { bloqueio, registrarTentativa, msgBloqueio } from "../../lib/limiteLogin";
import { sessoesDo } from "../../lib/usuarios";

async function handler(req, res) {
  var pool = getPool();
  var eu = req.usuario;

  if (req.method === "GET") {
    var sessoes = await sessoesDo(pool, eu.id);
    return res.status(200).json({
      usuario: eu,
      sessoes: sessoes.map(function (s) {
        return {
          atual: s.id === req.sessaoId,
          criada: s.criada_em,
          ultimoUso: s.ultimo_uso_em,
          ip: s.ip,
          navegador: s.navegador,
        };
      }),
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ erro: "Método não permitido" });
  }

  var c = req.body || {};

  if (c.acao === "encerrar_outras") {
    var n = await encerrarSessoesDo(pool, eu.id, req.sessaoId);
    await auditar(pool, req, eu, "sessoes_encerradas", eu.email, { quantas: n, propria: true });
    return res.status(200).json({ ok: true, encerradas: n });
  }

  if (c.acao === "senha") {
    var ip = ipDe(req);
    var espera = await bloqueio(pool, eu.email, ip);
    if (espera) return res.status(429).json({ erro: msgBloqueio(espera) });

    var [[linha]] = await pool.query("SELECT senha_hash FROM usuarios WHERE id = ?", [eu.id]);
    var atual = String(c.atual || "");
    var nova = String(c.nova || "");
    if (!(await conferirSenha(atual, linha && linha.senha_hash))) {
      await registrarTentativa(pool, eu.email, ip, false);
      return res.status(400).json({ erro: eu.trocarSenha ? "A senha temporária está incorreta" : "A senha atual está incorreta" });
    }
    var problema = problemaNaSenha(nova, eu.email);
    if (problema) return res.status(400).json({ erro: problema });
    if (nova === atual) return res.status(400).json({ erro: "A senha nova precisa ser diferente da atual" });

    var hash = await gerarHash(nova);
    await pool.query(
      "UPDATE usuarios SET senha_hash = ?, trocar_senha = 0, senha_alterada_em = UTC_TIMESTAMP() WHERE id = ?",
      [hash, eu.id]
    );
    // Quem tinha a senha antiga (ou um cookie copiado) sai de todo lugar,
    // menos deste navegador.
    var encerradas = await encerrarSessoesDo(pool, eu.id, req.sessaoId);
    await auditar(pool, req, eu, "senha_trocada", eu.email, { temporaria: eu.trocarSenha, sessoesEncerradas: encerradas });
    return res.status(200).json({ ok: true, sessoesEncerradas: encerradas });
  }

  return res.status(400).json({ erro: "Ação desconhecida" });
}

export default comLogin(handler, { permitirTrocaPendente: true });
