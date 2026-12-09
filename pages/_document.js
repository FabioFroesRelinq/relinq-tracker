import { Html, Head, Main, NextScript } from "next/document";

// Aplica o tema salvo ANTES da página aparecer, pra não piscar o tema
// errado no carregamento. Padrão: claro. A chave é "_v2" porque o padrão
// mudou de escuro pra claro no redesenho: quem tinha a chave antiga começa
// no claro e escolhe de novo se quiser.
const SCRIPT_TEMA = `try{var t=localStorage.getItem("relinq_tema_v2");if(t==="claro"||t==="escuro"){document.documentElement.setAttribute("data-tema",t)}}catch(e){}`;

export default function Document() {
  return (
    <Html lang="pt-BR" data-tema="claro">
      <Head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
        />
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
