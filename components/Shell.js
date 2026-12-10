import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import Icone from "./Icones";
import AvisosCards from "./AvisosCards";
import MenuAvisos from "./MenuAvisos";
import useAvisoCards from "./useAvisoCards";
import { montarQueryFiltro } from "../lib/filtroUrl";
import useEu, { esquecerEu } from "../lib/useEu";
import estilos from "../styles/shell.module.css";

const LOGO =
  "https://lightblue-monkey-580531.hostingersite.com/wp-content/uploads/2026/09/logo-removebg-preview.png";

const GRUPOS = [
  {
    titulo: "Análise",
    itens: [
      { href: "/resumo", rotulo: "Resumo do dia", icone: "brilho" },
      { href: "/", rotulo: "Painel por LP", icone: "painel" },
      { href: "/visao-geral", rotulo: "Visão geral", icone: "comparar" },
      { href: "/vsl", rotulo: "VSL", icone: "play" },
      { href: "/anuncios", rotulo: "Anúncios", icone: "megafone" },
      { href: "/relatorios", rotulo: "Relatórios", icone: "relatorios" },
      { href: "/clarity", rotulo: "Clarity", icone: "olho" },
    ],
  },
  {
    titulo: "Clientes",
    itens: [
      { href: "/clientes", rotulo: "Clientes", icone: "usuarios" },
      { href: "/onboarding", rotulo: "Onboarding", icone: "funil" },
      { href: "/jornada", rotulo: "Jornada", icone: "jornada" },
    ],
  },
  {
    titulo: "Operação",
    itens: [
      { href: "/saude", rotulo: "Saúde do tracking", icone: "pulso" },
      { href: "/sites", rotulo: "Cadastrar LP", icone: "mais" },
      { href: "/tv", rotulo: "Modo TV", icone: "tv" },
      { href: "/usuarios", rotulo: "Usuários", icone: "escudo", soAdmin: true },
    ],
  },
];

// Estrutura comum das telas logadas: menu lateral fixo (gaveta no celular),
// cabeçalho da página e alternância de tema claro/escuro.
export default function Shell({ titulo, subtitulo, acoes, children, filtro }) {
  const router = useRouter();
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [tema, setTema] = useState("claro");
  const avisosCard = useAvisoCards();
  const eu = useEu();
  // Sufixo com o filtro (LP/período) da página atual, pra quem navegar
  // pelo menu lateral continuar vendo o mesmo recorte na página seguinte.
  const sufixoFiltro = montarQueryFiltro(filtro);

  useEffect(function () {
    setTema(document.documentElement.getAttribute("data-tema") === "escuro" ? "escuro" : "claro");
  }, []);

  useEffect(
    function () {
      function fechar() {
        setGavetaAberta(false);
      }
      router.events.on("routeChangeComplete", fechar);
      return function () {
        router.events.off("routeChangeComplete", fechar);
      };
    },
    [router.events]
  );

  function alternarTema() {
    var novo = tema === "claro" ? "escuro" : "claro";
    document.documentElement.setAttribute("data-tema", novo);
    try {
      localStorage.setItem("relinq_tema_v2", novo);
    } catch (e) {}
    setTema(novo);
  }

  // Senha temporária: enquanto a pessoa não cria a dela, só Minha conta abre.
  useEffect(
    function () {
      if (eu && eu.trocarSenha && router.pathname !== "/conta") {
        router.replace("/conta?trocar=1&redirect=" + encodeURIComponent(router.asPath));
      }
    },
    [eu, router]
  );

  function sair() {
    fetch("/api/logout", { method: "POST" }).finally(function () {
      esquecerEu();
      router.push("/login");
    });
  }

  var iniciais = eu
    ? String(eu.nome || eu.email)
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(function (p) {
          return p[0];
        })
        .join("")
        .toUpperCase()
    : "";

  function ativo(href) {
    return href === "/" ? router.pathname === "/" : router.pathname.indexOf(href) === 0;
  }

  var grupoAtual = null;
  GRUPOS.forEach(function (g) {
    g.itens.forEach(function (item) {
      if (!grupoAtual && ativo(item.href)) grupoAtual = g.titulo;
    });
  });

  return (
    <div className={estilos.app}>
      <AvisosCards avisos={avisosCard.avisos} aoFechar={avisosCard.dispensar} />

      <header className={estilos.topoMobile}>
        <button
          type="button"
          className={estilos.botaoIcone}
          aria-label="Abrir menu"
          onClick={function () {
            setGavetaAberta(true);
          }}
        >
          <Icone nome="menu" tamanho={22} />
        </button>
        <img src={LOGO} alt="Relinq" className={"logo-relinq " + estilos.logoMobile} />
        <button
          type="button"
          className={estilos.botaoIcone}
          aria-label={tema === "claro" ? "Usar tema escuro" : "Usar tema claro"}
          onClick={alternarTema}
        >
          <Icone nome={tema === "claro" ? "lua" : "sol"} tamanho={20} />
        </button>
      </header>

      {gavetaAberta && (
        <div
          className={estilos.fundoGaveta}
          onClick={function () {
            setGavetaAberta(false);
          }}
        />
      )}

      <aside className={estilos.lateral + (gavetaAberta ? " " + estilos.lateralAberta : "")} aria-label="Menu principal">
        <div className={estilos.marca}>
          <img src={LOGO} alt="Relinq" className={"logo-relinq " + estilos.logo} />
          <span className={estilos.produto}>Tracker</span>
          <button
            type="button"
            className={estilos.fechar + " " + estilos.botaoIcone}
            aria-label="Fechar menu"
            onClick={function () {
              setGavetaAberta(false);
            }}
          >
            <Icone nome="fechar" tamanho={20} />
          </button>
        </div>

        <nav className={estilos.nav}>
          {GRUPOS.map(function (grupo) {
            return (
              <div key={grupo.titulo} className={estilos.grupo}>
                <span className={estilos.grupoTitulo}>{grupo.titulo}</span>
                {grupo.itens
                  .filter(function (item) {
                    return !item.soAdmin || (eu && eu.papel === "admin");
                  })
                  .map(function (item) {
                  var on = ativo(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href + sufixoFiltro}
                      className={estilos.item + (on ? " " + estilos.itemAtivo : "")}
                      aria-current={on ? "page" : undefined}
                    >
                      <Icone nome={item.icone} tamanho={16} />
                      {item.rotulo}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className={estilos.rodape}>
          <MenuAvisos
            prefs={avisosCard.prefs}
            atualizarPrefs={avisosCard.atualizarPrefs}
            permissao={avisosCard.permissao}
            pedirPermissao={avisosCard.pedirPermissao}
            classeItem={estilos.item}
          />
          <Link
            href="/conta"
            className={estilos.item + (ativo("/conta") ? " " + estilos.itemAtivo : "")}
            aria-current={ativo("/conta") ? "page" : undefined}
          >
            <Icone nome="chave" tamanho={16} />
            Minha conta
          </Link>
          <button type="button" className={estilos.item} onClick={sair}>
            <Icone nome="sair" tamanho={16} />
            Sair
          </button>
        </div>
      </aside>

      <main className={estilos.principal}>
        <header className={estilos.barraTopo}>
          <nav className={estilos.migalha} aria-label="Você está em">
            <span>Tracker</span>
            {grupoAtual && grupoAtual !== titulo && (
              <>
                <Icone nome="chevron" tamanho={14} className={estilos.migalhaSeta} />
                <span>{grupoAtual}</span>
              </>
            )}
            <Icone nome="chevron" tamanho={14} className={estilos.migalhaSeta} />
            <span className={estilos.migalhaAtual}>{titulo}</span>
          </nav>
          <div className={estilos.barraTopoAcoes}>
            <button
              type="button"
              className={estilos.botaoTopo}
              onClick={alternarTema}
              aria-label={tema === "claro" ? "Usar tema escuro" : "Usar tema claro"}
              title={tema === "claro" ? "Tema escuro" : "Tema claro"}
            >
              <Icone nome={tema === "claro" ? "lua" : "sol"} tamanho={16} />
            </button>
            <Link
              href="/conta"
              className={estilos.avatar}
              title={eu ? eu.nome + " (" + eu.email + ")" + (eu.papel === "admin" ? " · admin" : "") : "Minha conta"}
              aria-label="Minha conta"
            >
              {iniciais || "·"}
            </Link>
          </div>
        </header>
        <div className={estilos.conteudo}>
          <div className="pagina-topo">
            <div>
              <h1>{titulo}</h1>
              {subtitulo && <p className="pagina-sub">{subtitulo}</p>}
            </div>
            {acoes && <div className="pagina-acoes">{acoes}</div>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
