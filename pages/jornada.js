import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Shell from "../components/Shell";
import { nomeDaTela } from "../lib/onboardingTelas";
import { buscarJson } from "../lib/buscarJson";
import { rotuloDaOrigem, nomeDoCanal } from "../lib/origem";
import BotaoClarity from "../components/BotaoClarity";
import { CLARITY_INSTALADO_EM, CLARITY_RETENCAO_DIAS } from "../lib/clarityPainel";

var EVENTOS_DE_CONCLUSAO = ["quiz_finalizado", "conversao"];

// Cada tela aberta do onboarding vira um "tela_onboarding" (rótulo = id da tela).
var EVENTO_TELA_VISTA = "tela_onboarding";

function ehEventoDeOnboarding(tipoEvento) {
  return tipoEvento.indexOf("onboard_") === 0 || tipoEvento === EVENTO_TELA_VISTA;
}

function nomeAmigavelEvento(tipoEvento) {
  var mapa = {
    visita: "Visita",
    conversao: "Conversão",
    clique_whatsapp: "Clique no WhatsApp",
    whatsapp_aberto: "WhatsApp aberto",
    whatsapp_nao_abriu: "WhatsApp não abriu",
    dados_cadastro: "Preencheu dados do cadastro",
    quiz_finalizado: "Onboarding finalizado",
    tela_onboarding: "Abriu a tela",
  };
  if (mapa[tipoEvento]) return mapa[tipoEvento];
  // "onboard_precos_duracao" -> "Precos duracao" (mesma convenção da tela /onboarding).
  var semPrefixo = tipoEvento.replace(/^onboard_/, "").replace(/_/g, " ");
  return semPrefixo.charAt(0).toUpperCase() + semPrefixo.slice(1);
}

function formatarChave(chave) {
  var s = String(chave).replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatarValorSimples(v) {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  return String(v);
}

// Lista curta (múltipla seleção, opções simples) -> chips, em vez de um array JSON cru.
function ListaChips({ itens }) {
  if (!itens || itens.length === 0) return <span className="vazio">—</span>;
  return (
    <div className="resposta-chips">
      {itens.map(function (item, i) {
        return (
          <span className="resposta-chip" key={i}>
            {formatarValorSimples(item)}
          </span>
        );
      })}
    </div>
  );
}

// Lista de objetos (ex: preço/duração por serviço) -> tabela, colunas tiradas
// dinamicamente das chaves que aparecerem (sem precisar cadastrar em lugar nenhum).
function TabelaDeObjetos({ linhas }) {
  var colunas = [];
  linhas.forEach(function (l) {
    Object.keys(l).forEach(function (k) {
      if (colunas.indexOf(k) === -1) colunas.push(k);
    });
  });
  return (
    <table className="tabela-mini">
      <thead>
        <tr>
          {colunas.map(function (c) {
            return <th key={c}>{formatarChave(c)}</th>;
          })}
        </tr>
      </thead>
      <tbody>
        {linhas.map(function (l, i) {
          return (
            <tr key={i}>
              {colunas.map(function (c) {
                return <td key={c}>{formatarValorSimples(l[c])}</td>;
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Objeto chave->valor (ex: horário de atendimento por dia da semana) -> tabela
// de duas colunas, com o valor de cada linha renderizado recursivamente.
function TabelaChaveValor({ objeto }) {
  var chaves = Object.keys(objeto);
  if (chaves.length === 0) return <span className="vazio">—</span>;
  return (
    <table className="tabela-mini">
      <tbody>
        {chaves.map(function (chave) {
          return (
            <tr key={chave}>
              <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{formatarChave(chave)}</td>
              <td>{renderizarResposta(objeto[chave])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Decide como mostrar a resposta estruturada de uma etapa, conforme o formato
// que relinqTrackPasso(..., { respostas }) mandou — sem precisar saber de
// antemão qual é o "tipo" de cada etapa.
function renderizarResposta(valor) {
  if (valor == null) return <span className="vazio">—</span>;

  // { selecionados: [...] } -> convenção de múltipla seleção do README.
  if (!Array.isArray(valor) && typeof valor === "object" && Array.isArray(valor.selecionados)) {
    return <ListaChips itens={valor.selecionados} />;
  }

  if (Array.isArray(valor)) {
    var todosObjetos =
      valor.length > 0 &&
      valor.every(function (v) {
        return v && typeof v === "object" && !Array.isArray(v);
      });
    return todosObjetos ? <TabelaDeObjetos linhas={valor} /> : <ListaChips itens={valor} />;
  }

  if (typeof valor === "object") {
    return <TabelaChaveValor objeto={valor} />;
  }

  return <span>{formatarValorSimples(valor)}</span>;
}

// Celular do Brasil em formato legível (+5511999999999 -> +55 (11) 99999-9999);
// qualquer outro formato aparece como veio.
function formatarCelular(valor) {
  var m = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(String(valor || ""));
  return m ? "+55 (" + m[1] + ") " + m[2] + "-" + m[3] : formatarValorSimples(valor);
}

var CICLOS_DO_PLANO = { MONTHLY: "Mensal", QUARTERLY: "Trimestral", SEMIANNUAL: "Semestral", ANNUAL: "Anual" };

// Desfecho da tela de planos, em uma frase: "Continuou no Free" ou
// "Pagou — PRO · Anual · PIX · 3 profissionais".
function descreverDesfecho(d) {
  if (d.resultado !== "pago") return "Continuou no plano Free";
  var partes = [d.plano || "Plano pago"];
  if (d.ciclo) partes.push(CICLOS_DO_PLANO[d.ciclo] || d.ciclo);
  if (d.forma_pagamento) partes.push(d.forma_pagamento);
  if (d.equipe) partes.push(d.equipe + (d.equipe === 1 ? " profissional" : " profissionais"));
  return "Pagou — " + partes.join(" · ");
}

var CAMPOS_DO_CADASTRO = [
  { chave: "negocio", rotulo: "Negócio" },
  { chave: "nome_responsavel", rotulo: "Nome de quem atende" },
  { chave: "email", rotulo: "E-mail" },
  { chave: "celular", rotulo: "Celular", formatar: formatarCelular },
  { chave: "cupom", rotulo: "Cupom" },
  { chave: "plano", rotulo: "Plano" },
  { chave: "ciclo", rotulo: "Ciclo" },
];

// A API já manda o horário pronto ("2026-09-21 13:45:00", em horário de Brasília).
// Lemos o texto direto: passar por new Date() aplicaria o fuso do navegador de novo.
function formatarData(texto) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(String(texto));
  if (m) return m[3] + "/" + m[2] + "/" + m[1] + ", " + m[4];
  return new Date(texto).toLocaleString("pt-BR");
}

// Se dá pra existir gravação do Clarity dessa pessoa, pela data do último
// evento: o Clarity só entrou em CLARITY_INSTALADO_EM e guarda as gravações
// por uns 30 dias. As datas da jornada vêm como "AAAA-MM-DD HH:MM:SS".
function situacaoGravacao(eventos) {
  if (!eventos || eventos.length === 0) return null;
  return situacaoPorData(eventos[eventos.length - 1].criado_em);
}

function situacaoPorData(quando) {
  if (!quando) return null;
  var ultimo = String(quando).slice(0, 10);
  if (ultimo < CLARITY_INSTALADO_EM) return "antes";
  var limite = new Date(Date.now() - CLARITY_RETENCAO_DIAS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (ultimo < limite) return "expirou";
  return "ok";
}

function GravacaoClarity({ visitorId, eventos }) {
  var situacao = situacaoGravacao(eventos);
  if (!situacao) return null;
  if (situacao === "ok") return <BotaoClarity tag="relinq_visitor" valor={visitorId} />;
  return (
    <span className="vazio" style={{ fontSize: "0.75rem" }}>
      {situacao === "antes"
        ? "Sem gravação no Clarity: a última visita foi antes de ele ser instalado (" + formatarData(CLARITY_INSTALADO_EM + " 00:00:00").slice(0, 10) + ")."
        : "As gravações dessa pessoa no Clarity já expiraram (ficam cerca de " + CLARITY_RETENCAO_DIAS + " dias)."}
    </span>
  );
}

var NOMES_DISPOSITIVO = { mobile: "Celular", desktop: "Computador", tablet: "Tablet" };

var PERIODOS_VISITANTES = [
  { dias: 1, rotulo: "24 h" },
  { dias: 7, rotulo: "7 dias" },
  { dias: 30, rotulo: "30 dias" },
  { dias: 90, rotulo: "90 dias" },
];

// Todos os visitantes do período, por ID — com ou sem cadastro. Serve
// principalmente pra achar a gravação de alguém no Clarity.
function ListaVisitantes({ aoAbrir }) {
  const [dias, setDias] = useState(7);
  const [site, setSite] = useState("");
  const [filtro, setFiltro] = useState("");
  const [sites, setSites] = useState([]);
  const [lista, setLista] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(function () {
    buscarJson("/api/sites")
      .then(function (d) {
        if (Array.isArray(d)) setSites(d);
      })
      .catch(function () {});
  }, []);

  function carregar(anteriores) {
    var offset = anteriores ? anteriores.itens.length : 0;
    setCarregando(true);
    setErro("");
    buscarJson(
      "/api/jornada?visitantes=1&limite=50&offset=" +
        offset +
        "&dias=" +
        dias +
        "&site=" +
        encodeURIComponent(site) +
        "&q=" +
        encodeURIComponent(filtro.trim())
    )
      .then(function (d) {
        var novos = d.itens || [];
        setLista({ total: d.total || 0, itens: anteriores ? anteriores.itens.concat(novos) : novos });
        setCarregando(false);
      })
      .catch(function (e) {
        setErro("Não foi possível carregar os visitantes (" + e.message + ").");
        setCarregando(false);
      });
  }

  // Recarrega do começo a cada mudança de filtro (com uma pequena espera no
  // campo de texto, pra não buscar a cada tecla).
  useEffect(
    function () {
      var espera = setTimeout(function () {
        carregar(null);
      }, filtro ? 300 : 0);
      return function () {
        clearTimeout(espera);
      };
    },
    [dias, site, filtro]
  );

  return (
    <div className="secao">
      <div className="secao-cabecalho">
        <h2>Visitantes{lista ? " (" + lista.total + ")" : ""}</h2>
        <span className="secao-extra-grupo">
          <input
            type="text"
            placeholder="Filtrar por ID..."
            value={filtro}
            onChange={function (e) {
              setFiltro(e.target.value);
            }}
            style={{ minWidth: 180 }}
          />
          <select
            className="select-secao"
            value={site}
            aria-label="Filtrar por LP"
            onChange={function (e) {
              setSite(e.target.value);
            }}
          >
            <option value="">Todas as LPs</option>
            {sites.map(function (s) {
              return (
                <option key={s.slug} value={s.slug}>
                  {s.nome}
                </option>
              );
            })}
          </select>
          <span className="atalhos">
            {PERIODOS_VISITANTES.map(function (p) {
              return (
                <button
                  key={p.dias}
                  type="button"
                  className="btn-atalho"
                  aria-pressed={dias === p.dias}
                  onClick={function () {
                    setDias(p.dias);
                  }}
                >
                  {p.rotulo}
                </button>
              );
            })}
          </span>
        </span>
      </div>
      <p className="vazio" style={{ marginBottom: 16 }}>
        Todo mundo que passou por alguma LP com o tracker no período, identificado pelo ID anônimo, com ou sem
        cadastro. Os mais recentes primeiro. Gravação no Clarity só existe para atividade a partir de{" "}
        {formatarData(CLARITY_INSTALADO_EM + " 00:00:00").slice(0, 10)}.
      </p>
      {!lista && carregando && <p className="vazio">Carregando...</p>}
      {erro && (
        <p className="login-erro" role="alert">
          {erro}
        </p>
      )}
      {lista && lista.itens.length === 0 && (
        <p className="vazio">{filtro ? "Nenhum visitante com esse ID no período." : "Nenhum visitante no período."}</p>
      )}
      {lista && lista.itens.length > 0 && (
        <>
          <table>
            <thead>
              <tr>
                <th>Visitante</th>
                <th>LP</th>
                <th>Origem</th>
                <th className="num">Visitas</th>
                <th className="num">Cliques</th>
                <th>Resultado</th>
                <th>Última atividade</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lista.itens.map(function (v) {
                var resultado = [];
                if (v.conversoes > 0) resultado.push("Converteu");
                if (v.whatsapp > 0) resultado.push("Abriu o WhatsApp");
                return (
                  <tr key={v.visitor_id}>
                    <td>
                      <code style={{ fontSize: "0.75rem" }}>{v.visitor_id}</code>
                      {v.dispositivo && (
                        <span className="funil-nome-original" style={{ display: "block" }}>
                          {NOMES_DISPOSITIVO[v.dispositivo] || v.dispositivo}
                        </span>
                      )}
                    </td>
                    <td>{v.lps || "—"}</td>
                    <td>
                      <Origem origem={v.origem} />
                    </td>
                    <td className="num">{v.visitas}</td>
                    <td className="num">{v.cliques}</td>
                    <td>{resultado.length ? resultado.join(" · ") : "—"}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{formatarData(v.atualizado_em)}</td>
                    <td>
                      <span style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
                        <button
                          className="link-acao"
                          onClick={function () {
                            aoAbrir(v.visitor_id);
                          }}
                        >
                          Ver jornada
                        </button>
                        {situacaoPorData(v.atualizado_em) === "ok" && (
                          <BotaoClarity tag="relinq_visitor" valor={v.visitor_id} rotulo="Ver gravação" />
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {lista.itens.length < lista.total && (
            <p style={{ marginTop: 12 }}>
              <button
                className="btn"
                disabled={carregando}
                onClick={function () {
                  carregar(lista);
                }}
              >
                {carregando ? "Carregando..." : "Carregar mais (" + (lista.total - lista.itens.length) + " restantes)"}
              </button>
            </p>
          )}
        </>
      )}
    </div>
  );
}

// Origem em uma linha, com o referrer completo no "title" (passar o mouse).
function Origem({ origem }) {
  if (!origem) return <span className="vazio">—</span>;
  var detalhe = [origem.referrer, origem.campanha ? "Campanha: " + origem.campanha : null, origem.click_id_tipo ? "Clique de anúncio: " + origem.click_id_tipo : null]
    .filter(Boolean)
    .join("\n");
  return (
    <span className="resposta-chip" title={detalhe || undefined}>
      {rotuloDaOrigem(origem)}
    </span>
  );
}

export default function Jornada() {
  const router = useRouter();
  const [busca, setBusca] = useState("");
  const [candidatos, setCandidatos] = useState(null);
  const [visitorAtual, setVisitorAtual] = useState(null);
  const [eventos, setEventos] = useState(null);
  const [entradas, setEntradas] = useState(null);
  const [respostasOnboarding, setRespostasOnboarding] = useState(null);
  const [cadastro, setCadastro] = useState(null);
  const [desfecho, setDesfecho] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");

  // Qual lista aparece antes de abrir uma jornada: só quem tem cadastro
  // ("clientes") ou todo mundo, por ID ("visitantes").
  const [modoLista, setModoLista] = useState("clientes");

  // Lista de quem já tem nome e celular: carrega sozinha, sem busca.
  const [pessoas, setPessoas] = useState(null);
  const [filtroPessoas, setFiltroPessoas] = useState("");
  const [carregandoPessoas, setCarregandoPessoas] = useState(false);
  const [erroPessoas, setErroPessoas] = useState("");

  // Abre direto a jornada de um visitante quando a página é acessada com
  // ?visitor_id=... na URL (ex: o link "Ver jornada" da tela /onboarding).
  useEffect(
    function () {
      if (!router.isReady) return;
      var id = router.query.visitor_id;
      if (id && !visitorAtual) abrirVisitante(String(id));
    },
    [router.isReady, router.query.visitor_id]
  );

  function carregarPessoas(filtro, anteriores) {
    var offset = anteriores ? anteriores.itens.length : 0;
    setCarregandoPessoas(true);
    setErroPessoas("");
    buscarJson("/api/jornada?lista=1&limite=50&offset=" + offset + "&q=" + encodeURIComponent(filtro))
      .then(function (dados) {
        var novos = dados.itens || [];
        setPessoas({
          total: dados.total || 0,
          itens: anteriores ? anteriores.itens.concat(novos) : novos,
        });
        setCarregandoPessoas(false);
      })
      .catch(function (e) {
        setErroPessoas("Não foi possível carregar a lista de clientes (" + e.message + ").");
        setCarregandoPessoas(false);
      });
  }

  // Abre já com a lista; ao digitar no filtro, recarrega do começo (com uma
  // pequena espera, pra não buscar a cada tecla).
  useEffect(
    function () {
      var espera = setTimeout(function () {
        carregarPessoas(filtroPessoas.trim(), null);
      }, filtroPessoas ? 300 : 0);
      return function () {
        clearTimeout(espera);
      };
    },
    [filtroPessoas]
  );

  // IDs gerados pelo tracker.js seguem o formato v_<timestamp>_<aleatório>
  // (ex: v_muabo0k8_pnm4p1q7). Se o texto colado já bate com esse formato,
  // pula a busca por rótulo e abre a jornada direto por esse ID.
  var PADRAO_VISITOR_ID = /^v_[a-z0-9]+_[a-z0-9]+$/i;

  function buscarCandidatos(e) {
    e.preventDefault();
    var termo = busca.trim();
    if (!termo) return;

    if (PADRAO_VISITOR_ID.test(termo)) {
      abrirVisitante(termo);
      return;
    }

    setErro("");
    setCarregando(true);
    setEventos(null);
    setVisitorAtual(null);

    buscarJson("/api/jornada?busca=" + encodeURIComponent(termo))
      .then(function (dados) {
        setCandidatos(dados.candidatos || []);
        setCarregando(false);
      })
      .catch(function (e) {
        setErro("Não foi possível buscar (" + e.message + ").");
        setCarregando(false);
      });
  }

  function abrirVisitante(id) {
    setErro("");
    setCarregando(true);
    setVisitorAtual(id);

    buscarJson("/api/jornada?visitor_id=" + encodeURIComponent(id))
      .then(function (dados) {
        setEventos(dados.eventos || []);
        setEntradas(dados.entradas || []);
        setRespostasOnboarding(dados.respostasOnboarding || []);
        setCadastro(dados.cadastro || null);
        setDesfecho(dados.desfecho || null);
        setCarregando(false);
      })
      .catch(function (e) {
        setErro("Não foi possível carregar a jornada (" + e.message + ").");
        setCarregando(false);
      });
  }

  function voltarBusca() {
    setErro("");
    setVisitorAtual(null);
    setEventos(null);
    setEntradas(null);
    setRespostasOnboarding(null);
    setCadastro(null);
    setDesfecho(null);
  }

  return (
    <Shell
      titulo="Jornada do visitante"
      subtitulo="Veja o caminho completo de uma pessoa entre as LPs e abra a gravação dela no Clarity"
    >

      {!visitorAtual && (
        <div className="atalhos" role="group" aria-label="Quem mostrar" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className="btn-atalho"
            aria-pressed={modoLista === "clientes"}
            onClick={function () {
              setModoLista("clientes");
            }}
          >
            Clientes (com cadastro)
          </button>
          <button
            type="button"
            className="btn-atalho"
            aria-pressed={modoLista === "visitantes"}
            onClick={function () {
              setModoLista("visitantes");
            }}
          >
            Todos os visitantes
          </button>
        </div>
      )}

      {/* Fica montada (só escondida) enquanto uma jornada está aberta, pra
          voltar com os mesmos filtros e a mesma lista carregada. */}
      {modoLista === "visitantes" && (
        <div hidden={!!visitorAtual}>
          <ListaVisitantes aoAbrir={abrirVisitante} />
        </div>
      )}

      {!visitorAtual && modoLista === "clientes" && (
        <div className="secao">
          <div className="secao-cabecalho">
            <h2>Clientes{pessoas ? " (" + pessoas.total + ")" : ""}</h2>
            <input
              type="text"
              placeholder="Filtrar por nome, celular ou e-mail..."
              value={filtroPessoas}
              onChange={function (e) {
                setFiltroPessoas(e.target.value);
              }}
              style={{ minWidth: 260 }}
            />
          </div>
          <p className="vazio" style={{ marginBottom: 16 }}>
            Todo mundo que já tem pelo menos nome e celular — do cadastro do onboarding ou da aba
            Clientes. Os mais recentes primeiro.
          </p>

          {!pessoas && carregandoPessoas && <p className="vazio">Carregando...</p>}
          {erroPessoas && <p className="login-erro" role="alert">{erroPessoas}</p>}

          {pessoas && pessoas.itens.length === 0 && (
            <p className="vazio">
              {filtroPessoas
                ? "Ninguém encontrado com esse filtro."
                : "Ainda não há ninguém com nome e celular."}
            </p>
          )}

          {pessoas && pessoas.itens.length > 0 && (
            <>
              <table>
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Celular</th>
                    <th>E-mail</th>
                    <th>LP</th>
                    <th>Origem</th>
                    <th>Plano</th>
                    <th>Última atividade</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {pessoas.itens.map(function (p) {
                    return (
                      <tr key={p.visitor_id}>
                        <td>
                          {p.nome}
                          {p.negocio && p.nome_responsavel && p.nome_responsavel !== p.negocio && (
                            <span className="funil-nome-original" style={{ display: "block" }}>
                              {p.nome_responsavel}
                            </span>
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatarCelular(p.celular)}</td>
                        <td>{p.email || "—"}</td>
                        <td>{p.site_nome || "—"}</td>
                        <td>
                          <Origem origem={p.origem} />
                          {p.origem_ultima && rotuloDaOrigem(p.origem_ultima) !== rotuloDaOrigem(p.origem) && (
                            <span className="funil-nome-original" style={{ display: "block" }}>
                              depois: {rotuloDaOrigem(p.origem_ultima)}
                            </span>
                          )}
                        </td>
                        <td>{p.desfecho ? descreverDesfecho(p.desfecho) : "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{p.atualizado_em ? formatarData(p.atualizado_em) : "—"}</td>
                        <td className="nowrap">
                          <button
                            className="link-acao"
                            onClick={function () {
                              abrirVisitante(p.visitor_id);
                            }}
                          >
                            Ver jornada
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {pessoas.itens.length < pessoas.total && (
                <p style={{ marginTop: 12 }}>
                  <button
                    className="btn"
                    disabled={carregandoPessoas}
                    onClick={function () {
                      carregarPessoas(filtroPessoas.trim(), pessoas);
                    }}
                  >
                    {carregandoPessoas ? "Carregando..." : "Carregar mais (" + (pessoas.total - pessoas.itens.length) + " restantes)"}
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      )}

      {!visitorAtual && (
        <div className="secao">
          <h2>Buscar visitante</h2>
          <p className="vazio" style={{ marginBottom: 16 }}>
            Busca por e-mail, nome ou celular de quem se cadastrou no onboarding,
            ou por um pedaço de texto salvo como rótulo em algum evento — por
            exemplo, um e-mail capturado na conversão (
            <code>?relinq_evento=conversao&relinq_rotulo=email@exemplo.com</code>
            ). Se você já tem o ID do visitante, pode colar ele direto aqui também.
          </p>
          <form className="filtros" onSubmit={buscarCandidatos}>
            <input
              type="text"
              placeholder="E-mail, nome ou ID do visitante..."
              value={busca}
              onChange={function (e) {
                setBusca(e.target.value);
              }}
              style={{ minWidth: 280 }}
            />
            <button className="btn" type="submit">
              Buscar
            </button>
          </form>

          {carregando && <p className="vazio">Buscando...</p>}
          {erro && <p className="login-erro">{erro}</p>}

          {candidatos && candidatos.length === 0 && (
            <p className="vazio">Nada encontrado com esse termo.</p>
          )}

          {candidatos && candidatos.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Rótulo encontrado</th>
                  <th>Evento</th>
                  <th>Quando</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {candidatos.map(function (c, i) {
                  return (
                    <tr key={c.visitor_id + "-" + i}>
                      <td>{c.rotulo}</td>
                      <td>{nomeAmigavelEvento(c.tipo_evento)}</td>
                      <td>{formatarData(c.criado_em)}</td>
                      <td>
                        <button
                          className="link-acao"
                          onClick={function () {
                            abrirVisitante(c.visitor_id);
                          }}
                        >
                          Ver jornada
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {visitorAtual && (
        <div className="secao">
          <div className="secao-cabecalho">
            <h2>Linha do tempo</h2>
            <span className="secao-extra-grupo" style={{ gap: 20, alignItems: "flex-start" }}>
              <GravacaoClarity visitorId={visitorAtual} eventos={eventos} />
              <button className="link-acao" onClick={voltarBusca}>
                Nova busca
              </button>
            </span>
          </div>

          {carregando && <p className="vazio">Carregando...</p>}
          {erro && <p className="login-erro" role="alert">{erro}</p>}

          {entradas && (
            <div style={{ marginBottom: 24 }}>
              <h2>Origem</h2>
              {entradas.length === 0 ? (
                <p className="vazio" style={{ marginBottom: 16 }}>
                  Sem origem registrada pra esse visitante (visitas anteriores à captura de origem, ou
                  só navegação interna).
                </p>
              ) : (
                <>
                  <p style={{ marginBottom: 4 }}>
                    <strong>Chegou por:</strong> {rotuloDaOrigem(entradas[0])}
                    <span className="vazio"> — {formatarData(entradas[0].criado_em)}, em {entradas[0].site_nome}</span>
                  </p>
                  {entradas.length > 1 && (
                    <p style={{ marginBottom: 4 }}>
                      <strong>Última entrada:</strong> {rotuloDaOrigem(entradas[entradas.length - 1])}
                      <span className="vazio">
                        {" "}— {formatarData(entradas[entradas.length - 1].criado_em)}, em {entradas[entradas.length - 1].site_nome}
                      </span>
                    </p>
                  )}
                  <table className="tabela-mini" style={{ marginTop: 12 }}>
                    <thead>
                      <tr>
                        <th>Quando</th>
                        <th>Canal</th>
                        <th>Fonte</th>
                        <th>Entrou em</th>
                        <th>Campanha</th>
                        <th>Veio da página</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entradas.map(function (en, i) {
                        return (
                          <tr key={i}>
                            <td style={{ whiteSpace: "nowrap" }}>{formatarData(en.criado_em)}</td>
                            <td style={{ whiteSpace: "nowrap" }}>{nomeDoCanal(en.canal)}</td>
                            <td>{en.fonte || "—"}</td>
                            <td>
                              {en.site_nome}
                              {en.pagina ? <span className="vazio"> {en.pagina}</span> : null}
                            </td>
                            <td>
                              {en.campanha || "—"}
                              {en.click_id_tipo && <span className="vazio"> ({en.click_id_tipo})</span>}
                            </td>
                            <td style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={en.referrer || undefined}>
                              {en.referrer || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          )}

          {cadastro && (function () {
            var linhas = CAMPOS_DO_CADASTRO.filter(function (campo) {
              return cadastro[campo.chave];
            });
            if (linhas.length === 0) return null;
            return (
              <div style={{ marginBottom: 24 }}>
                <h2>Cadastro</h2>
                <p className="vazio" style={{ marginBottom: 16 }}>
                  Dados que a pessoa preencheu no cadastro do onboarding
                  {cadastro.atualizado_em ? " (última atualização " + formatarData(cadastro.atualizado_em) + ")" : ""}.
                </p>
                <table className="tabela-mini">
                  <tbody>
                    {linhas.map(function (campo) {
                      var valor = cadastro[campo.chave];
                      return (
                        <tr key={campo.chave}>
                          <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{campo.rotulo}</td>
                          <td>{campo.formatar ? campo.formatar(valor) : formatarValorSimples(valor)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}

          {desfecho && (
            <div style={{ marginBottom: 24 }}>
              <h2>Plano</h2>
              <p className="vazio" style={{ marginBottom: 8 }}>
                Como a pessoa terminou a tela de planos ({formatarData(desfecho.criado_em)}).
              </p>
              <p style={{ fontWeight: 600 }}>{descreverDesfecho(desfecho)}</p>
            </div>
          )}

          {eventos && eventos.length === 0 && (
            <p className="vazio">Nenhum evento encontrado pra esse visitante.</p>
          )}

          {eventos && eventos.length > 0 && (function () {
            var teveOnboarding = eventos.some(function (ev) {
              return ehEventoDeOnboarding(ev.tipo_evento);
            });
            var concluiu = eventos.some(function (ev) {
              return EVENTOS_DE_CONCLUSAO.indexOf(ev.tipo_evento) !== -1;
            });
            // Onde parou: a última TELA ABERTA (o evento "onboard_*" marca tela
            // concluída, então ficaria uma tela atrás). Sem registro de telas
            // (dados antigos), cai no último passo concluído.
            var indiceUltimoOnboarding = -1;
            var indiceUltimaTela = -1;
            eventos.forEach(function (ev, i) {
              if (ev.tipo_evento === EVENTO_TELA_VISTA) indiceUltimaTela = i;
              if (ev.tipo_evento.indexOf("onboard_") === 0) indiceUltimoOnboarding = i;
            });
            if (indiceUltimaTela !== -1) indiceUltimoOnboarding = indiceUltimaTela;
            // "Parou aqui": só faz sentido marcar quando teve pelo menos um passo de
            // onboarding e nunca chegou na conclusão — senão toda visita comum (sem
            // fluxo nenhum) ganharia o selo de abandono à toa.
            var indiceOndeParou = teveOnboarding && !concluiu ? indiceUltimoOnboarding : -1;

            return (
              <table>
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>LP</th>
                    <th>Evento</th>
                    <th>Rótulo</th>
                    <th>Página</th>
                    <th>Origem</th>
                  </tr>
                </thead>
                <tbody>
                  {eventos.map(function (ev, i) {
                    return (
                      <tr key={i}>
                        <td>{formatarData(ev.criado_em)}</td>
                        <td>{ev.site_nome}</td>
                        <td>
                          {nomeAmigavelEvento(ev.tipo_evento)}
                          {i === indiceOndeParou && <span className="selo-parou">parou aqui</span>}
                        </td>
                        <td>{ev.tipo_evento === EVENTO_TELA_VISTA && ev.rotulo ? nomeDaTela(ev.rotulo) : ev.rotulo || "—"}</td>
                        <td style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {ev.pagina || "—"}
                        </td>
                        <td>{ev.origem ? <Origem origem={ev.origem} /> : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            );
          })()}

          {respostasOnboarding && respostasOnboarding.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <h2>Respostas do onboarding</h2>
              <p className="vazio" style={{ marginBottom: 16 }}>
                Conteúdo completo enviado via relinqTrackPasso(..., {"{"} respostas {"}"}) em cada etapa.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Etapa</th>
                    <th>Resposta</th>
                  </tr>
                </thead>
                <tbody>
                  {respostasOnboarding.map(function (r, i) {
                    return (
                      <tr key={i}>
                        <td style={{ whiteSpace: "nowrap" }}>{formatarData(r.criado_em)}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{nomeAmigavelEvento(r.passo)}</td>
                        <td style={{ maxWidth: 480 }}>{renderizarResposta(r.respostas)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Shell>
  );
}
