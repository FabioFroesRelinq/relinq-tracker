import { NextResponse } from "next/server";
import { cookieValidoEdge } from "./lib/auth-edge";

const COOKIE_SESSAO = "relinq_sessao";

// Protegido por padrão: TODA página e API passa por aqui e exige sessão,
// menos as rotas abaixo. Página ou API nova já nasce protegida — pra deixar
// algo público é preciso pôr aqui de propósito.
//
// Isto é só a primeira barreira (confere o cookie, sem banco). As API routes
// protegidas são exportadas com comLogin() (lib/auth.js), que confere a
// sessão no banco: sessão encerrada ou usuário desativado param ali.
const PUBLICAS = new Set([
  "/login",
  "/api/login",
  "/api/logout",
  "/api/primeiro-acesso",
  // Chamadas pelas LPs, pela Vercel ou pela tarefa agendada, cada uma com
  // seu próprio segredo/regra (ver os arquivos em pages/api/):
  "/api/track",
  "/api/lead-checkout",
  "/api/clarity-coletar",
  "/api/anuncios-coletar",
  "/api/resumo-diario-externo",
]);

// Dessas, as que recebem chamadas de outros domínios (LPs, Vercel, Claude):
// não passam pela checagem de origem abaixo.
const DE_FORA = new Set([
  "/api/track",
  "/api/lead-checkout",
  "/api/clarity-coletar",
  "/api/anuncios-coletar",
  "/api/resumo-diario-externo",
]);

const LEITURA = new Set(["GET", "HEAD", "OPTIONS"]);

// Ação (POST/PUT/PATCH/DELETE) só vale se vier de uma página do próprio
// painel. Barra outro site de disparar ações com o cookie de quem está
// logado (CSRF), além do SameSite=Lax do cookie.
function origemOk(req) {
  if (LEITURA.has(req.method)) return true;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origem = req.headers.get("origin");
  if (!origem) return true;
  try {
    return new URL(origem).host === req.nextUrl.host;
  } catch (e) {
    return false;
  }
}

export async function middleware(req) {
  const caminho = req.nextUrl.pathname;
  const ehApi = caminho.startsWith("/api/");

  if (!DE_FORA.has(caminho) && !origemOk(req)) {
    return NextResponse.json({ erro: "Origem não permitida" }, { status: 403 });
  }

  if (PUBLICAS.has(caminho)) return NextResponse.next();

  const valido = await cookieValidoEdge(req.cookies.get(COOKIE_SESSAO)?.value, process.env.SESSION_SECRET);
  if (valido) return NextResponse.next();

  if (ehApi) {
    return NextResponse.json({ erro: "Não autenticado" }, { status: 401 });
  }

  // Páginas -> login, guardando pra onde ia.
  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("redirect", caminho + req.nextUrl.search);
  return NextResponse.redirect(loginUrl);
}

// Tudo, menos os arquivos do próprio Next e o script público do tracker.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|tracker\\.js).*)"],
};
