import { NextResponse } from "next/server";
import { tokenValidoEdge } from "./lib/auth-edge";

const COOKIE_NAME_SESSAO = "relinq_session";

export async function middleware(req) {
  const token = req.cookies.get(COOKIE_NAME_SESSAO)?.value;
  const valido = await tokenValidoEdge(token, process.env.SESSION_SECRET);

  if (valido) {
    return NextResponse.next();
  }

  // Rotas de API do painel (não a /api/track, que é usada pelas LPs) ->
  // responde 401 em JSON, sem redirecionar.
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ erro: "Não autenticado" }, { status: 401 });
  }

  // Páginas do painel -> redireciona pro login, guardando pra onde ia.
  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("redirect", req.nextUrl.pathname);
  return NextResponse.redirect(loginUrl);
}

// Só essas rotas passam pelo middleware — /api/track, /api/lead-checkout,
// /api/clarity-coletar, /api/anuncios-coletar, /api/resumo-diario-externo,
// /tracker.js e /login ficam de fora da lista, então continuam acessíveis sem
// sessão (/api/lead-checkout, /api/clarity-coletar, /api/anuncios-coletar e
// /api/resumo-diario-externo têm cada uma seu próprio segredo, ver os arquivos
// em pages/api/). Atenção: "/api/resumo-diario" na lista não cobre
// "/api/resumo-diario-externo", nem "/api/anuncios" cobre
// "/api/anuncios-coletar" (o matcher compara o caminho inteiro).
export const config = {
  matcher: [
    "/",
    "/sites",
    "/visao-geral",
    "/jornada",
    "/clientes",
    "/onboarding",
    "/api/sites",
    "/api/sites/:path*",
    "/api/stats",
    "/api/stats/:path*",
    "/api/visao-geral",
    "/api/visao-geral/:path*",
    "/api/jornada",
    "/api/jornada/:path*",
    "/api/clientes",
    "/api/clientes/:path*",
    "/api/onboarding",
    "/api/onboarding/:path*",
    "/relatorios",
    "/api/relatorios",
    "/api/relatorios/:path*",
    "/tv",
    "/saude",
    "/api/saude",
    "/api/cards-novos",
    "/clarity",
    "/api/clarity",
    "/vsl",
    "/api/vsl",
    "/resumo",
    "/api/resumo-diario",
    "/anuncios",
    "/api/anuncios",
  ],
};
