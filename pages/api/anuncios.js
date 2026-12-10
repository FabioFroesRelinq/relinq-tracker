import { getPool } from "../../lib/db";
import { coletar, metaConfigurado } from "../../lib/meta";
import { lerPainel } from "../../lib/anuncios";
import { comLogin } from "../../lib/auth";
import { escritaConfigurada, lerMudancas } from "../../lib/metaEscrita";

// Aba /anuncios do painel.
//   GET  ?inicio&fim[&conta&conversao] -> números dos anúncios no período,
//        cruzados com as visitas e conversões do tracker (lib/anuncios.js),
//        mais as últimas mudanças feitas pelo painel e se quem pede pode
//        fazer mudanças (admin + META_WRITE_TOKEN; ver /api/anuncios-mudar)
//   POST { origem?: "auto", rapida?: true } -> coleta agora na Meta
//        (lib/meta.js): completa (7 dias) no máximo a cada 3 minutos; rápida
//        (ontem e hoje, a página pede a cada 2 minutos) a cada 1,5 minuto
// A coleta diária automática fica em /api/anuncios-coletar (cron da Vercel).

export const config = { maxDuration: 60 };

async function handler(req, res) {
  var pool = getPool();

  try {
    if (req.method === "GET") {
      var painel = await lerPainel(pool, req.query);
      var mudancas = [];
      try {
        mudancas = await lerMudancas(pool, 20);
      } catch (e) {
        if (!(e && e.code === "ER_NO_SUCH_TABLE")) throw e;
      }
      return res.status(200).json(
        Object.assign(painel, {
          mudancas: mudancas,
          escritaConfigurada: escritaConfigurada(),
          podeMudar: escritaConfigurada() && req.usuario.papel === "admin",
          admin: req.usuario.papel === "admin",
        })
      );
    }

    if (req.method === "POST") {
      var origem = req.body && req.body.origem === "auto" ? "auto" : "manual";
      var resultados = await coletar(pool, origem, { rapida: !!(req.body && req.body.rapida) });
      return res.status(200).json({ resultados: resultados });
    }

    return res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    if (erro && erro.code === "ER_NO_SUCH_TABLE") {
      if (req.method === "GET") return res.status(200).json({ configurado: metaConfigurado(), tabelaOk: false });
      return res.status(400).json({ erro: "Rode o db/migration-15.sql no banco antes de coletar" });
    }
    if (erro && erro.status) {
      return res.status(erro.status).json({ erro: erro.message, esperarSeg: erro.esperarSeg || null });
    }
    console.error("Erro na aba Anúncios:", erro);
    return res.status(500).json({ erro: "Erro interno ao ler os anúncios" });
  }
}

// Só com login (sessão conferida no banco, ver lib/auth.js).
export default comLogin(handler);
