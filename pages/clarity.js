import { useEffect, useState } from "react";
import Shell from "../components/Shell";
import CartaoKpi from "../components/CartaoKpi";
import Ajuda from "../components/Ajuda";
import Icone from "../components/Icones";
import Esqueleto from "../components/Esqueleto";
import EstadoVazio from "../components/EstadoVazio";
import { PontoLP } from "../components/coresLP";
import { buscarJson } from "../lib/buscarJson";
import estilos from "../styles/clarity.module.css";

var nf = new Intl.NumberFormat("pt-BR");
var nf1 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function fmtN(n) {
  return n == null ? "—" : nf.format(n);
}

function fmtDec(n) {
  return n == null ? "—" : nf1.format(n);
}

function fmtPct(n) {
  return n == null ? "—" : nf1.format(n) + "%";
}

// 75 -> "1 min 15 s"
function fmtTempo(seg) {
  if (seg == null) return "—";
  var s = Math.round(seg);
  if (s < 60) return s + " s";
  var m = Math.floor(s / 60);
  var r = s % 60;
  return m + " min" + (r ? " " + String(r).padStart(2, "0") + " s" : "");
}

function haQuanto(iso) {
  if (!iso) return "";
  var min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return "agora há pouco";
  if (min < 60) return "há " + min + " min";
  if (min < 1440) return "há " + Math.floor(min / 60) + " h";
  var d = Math.floor(min / 1440);
  return "há " + d + (d === 1 ? " dia" : " dias");
}

function horaLocal(iso) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// A coleta automática roda à meia-noite de Brasília e cobre as 24h
// anteriores: o ponto do histórico é o dia anterior ao da coleta.
function diaDoHistorico(iso) {
  return new Date(Date.parse(iso) - 4 * 3600 * 1000).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
}

var FRUSTRACOES = [
  {
    chave: "rage",
    rotulo: "Rage clicks",
    ajuda: "Sessões em que a pessoa clicou várias vezes seguidas no mesmo lugar, sinal de irritação (botão que não responde, página lenta).",
  },
  {
    chave: "dead",
    rotulo: "Cliques mortos",
    ajuda: "Sessões com clique em algo que não fez nada: texto, imagem ou ícone que parece clicável e não é.",
  },
  {
    chave: "quickback",
    rotulo: "Voltas rápidas",
    ajuda: "Sessões em que a pessoa entrou numa página e voltou logo em seguida: o que ela encontrou não era o que esperava.",
  },
  {
    chave: "scrollExcessivo",
    rotulo: "Rolagem excessiva",
    ajuda: "Sessões em que a pessoa rolou pra cima e pra baixo mais que o normal, procurando algo que não achou.",
  },
  {
    chave: "erroScript",
    rotulo: "Erros de JavaScript",
    ajuda: "Sessões com erro de JavaScript na página. Pode quebrar botões, formulários ou o próprio tracking.",
  },
  {
    chave: "cliqueErro",
    rotulo: "Cliques com erro",
    ajuda: "Sessões em que um clique disparou um erro de JavaScript: o botão provavelmente não funcionou.",
  },
];

var COLUNAS_PAGINA = ["rage", "dead", "quickback", "erroScript"];

var NOMES_DISPOSITIVO = { pc: "Computador", mobile: "Celular", tablet: "Tablet", other: "Outros" };

var NOMES_CANAL = {
  direct: "Direto",
  organicsearch: "Busca orgânica",
  paidsearch: "Busca paga",
  social: "Rede social",
  organicsocial: "Rede social",
  paidsocial: "Social pago",
  referral: "Referência",
  email: "E-mail",
  display: "Display",
  other: "Outros",
  unassigned: "Sem classificação",
};

function traduzir(mapa, nome) {
  var chave = String(nome || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return mapa[chave] || nome;
}

function pctFrustracao(linha, chave) {
  var f = linha && linha.frustracoes && linha.frustracoes[chave];
  return f ? f.pct : null;
}

var ORDENS = [
  { chave: "sessoes", rotulo: "Mais sessões" },
  { chave: "rage", rotulo: "Mais rage clicks" },
  { chave: "dead", rotulo: "Mais cliques mortos" },
  { chave: "quickback", rotulo: "Mais voltas rápidas" },
  { chave: "erroScript", rotulo: "Mais erros de JavaScript" },
  { chave: "scroll", rotulo: "Menos rolagem" },
];

function ordenarPaginas(linhas, ordem) {
  return linhas.slice().sort(function (a, b) {
    if (ordem === "sessoes") return (b.sessoes || 0) - (a.sessoes || 0);
    if (ordem === "scroll") {
      var sa = a.scroll == null ? Infinity : a.scroll;
      var sb = b.scroll == null ? Infinity : b.scroll;
      return sa - sb;
    }
    return (pctFrustracao(b, ordem) || 0) - (pctFrustracao(a, ordem) || 0);
  });
}

function Barras({ itens, traduzirNome }) {
  if (!itens || itens.length === 0) return <p className="vazio">Sem dados nesta coleta.</p>;
  var lista = itens.slice(0, 8);
  var max = Math.max.apply(
    null,
    lista
      .map(function (i) {
        return i.valor;
      })
      .concat([1])
  );
  return (
    <div className="barras-h">
      {lista.map(function (i, k) {
        var rotulo = traduzirNome ? traduzirNome(i.rotulo) : i.rotulo;
        return (
          <div className="barra-h-linha" key={i.rotulo + "-" + k}>
            <span className="barra-h-rotulo" title={i.rotulo}>
              {rotulo}
            </span>
            <div className="barra-h-trilha">
              <div className="barra-h-preenchimento" style={{ width: (i.valor / max) * 100 + "%", background: "var(--primaria)" }} />
            </div>
            <span className="barra-h-valor">{fmtN(i.valor)}</span>
          </div>
        );
      })}
    </div>
  );
}

function CabecalhoSecao({ titulo, ajuda, extra }) {
  return (
    <div className="secao-cabecalho">
      <h2>
        {titulo} {ajuda && <Ajuda texto={ajuda} />}
      </h2>
      {extra}
    </div>
  );
}

function TabelaPaginas({ paginas, total, infoSites }) {
  const [ordem, setOrdem] = useState("sessoes");
  const [lp, setLp] = useState("");
  const [todas, setTodas] = useState(false);

  var hosts = [];
  paginas.linhas.forEach(function (l) {
    var chave = l.slug || l.host;
    if (chave && hosts.indexOf(chave) === -1) hosts.push(chave);
  });

  var filtradas = paginas.linhas.filter(function (l) {
    return !lp || (l.slug || l.host) === lp;
  });
  var ordenadas = ordenarPaginas(filtradas, ordem);
  var visiveis = todas ? ordenadas : ordenadas.slice(0, 25);

  // Destaca a página quando o sinal é pelo menos o dobro da média do
  // projeto, e só com volume suficiente pra não ser ruído.
  function alto(l, chave) {
    var media = pctFrustracao(total, chave);
    var v = pctFrustracao(l, chave);
    return v != null && media != null && media > 0 && v >= media * 2 && (l.sessoes || 0) >= 20;
  }

  return (
    <section className="secao">
      <CabecalhoSecao
        titulo="Páginas"
        ajuda="Cada página das LPs nas últimas 24h, com os sinais de frustração em % das sessões daquela página. Use a ordenação pra achar onde o visitante trava."
        extra={
          <div className={estilos.controles}>
            {hosts.length > 1 && (
              <select
                className="select-secao"
                value={lp}
                aria-label="Filtrar por LP"
                onChange={function (e) {
                  setLp(e.target.value);
                }}
              >
                <option value="">Todas as LPs</option>
                {hosts.map(function (h) {
                  var site = infoSites[h];
                  return (
                    <option key={h} value={h}>
                      {site ? site.nome : h}
                    </option>
                  );
                })}
              </select>
            )}
            <select
              className="select-secao"
              value={ordem}
              aria-label="Ordenar páginas"
              onChange={function (e) {
                setOrdem(e.target.value);
              }}
            >
              {ORDENS.map(function (o) {
                return (
                  <option key={o.chave} value={o.chave}>
                    {o.rotulo}
                  </option>
                );
              })}
            </select>
          </div>
        }
      />
      {visiveis.length === 0 ? (
        <p className="vazio">Nenhuma página nesta coleta.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Página</th>
              <th>LP</th>
              <th className="num">Sessões</th>
              <th className="num">Rolagem</th>
              <th className="num">Tempo ativo</th>
              <th className="num">Rage</th>
              <th className="num">Mortos</th>
              <th className="num">Voltas</th>
              <th className="num">Erros JS</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map(function (l) {
              var site = l.slug ? infoSites[l.slug] : null;
              return (
                <tr key={l.host + l.caminho}>
                  <td>
                    <span className={estilos.pagina} title={l.url}>
                      {l.caminho}
                    </span>
                    <span className={estilos.host}>
                      {l.host}
                      {l.variacoes > 1 ? " · " + l.variacoes + " variações de URL" : ""}
                    </span>
                  </td>
                  <td className="nowrap">
                    {l.slug ? (
                      <span className="lp-nome">
                        <PontoLP site={site || { slug: l.slug }} />
                        {l.nomeLP}
                      </span>
                    ) : (
                      <span className={estilos.host} title="Nenhuma LP cadastrada com esse domínio (campo Domínio em Cadastrar LP)">
                        —
                      </span>
                    )}
                  </td>
                  <td className="num">{fmtN(l.sessoes)}</td>
                  <td className="num">{fmtPct(l.scroll)}</td>
                  <td className="num nowrap">{fmtTempo(l.tempoAtivo)}</td>
                  {COLUNAS_PAGINA.map(function (c) {
                    return (
                      <td key={c} className={"num" + (alto(l, c) ? " " + estilos.alto : "")}>
                        {fmtPct(pctFrustracao(l, c))}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {ordenadas.length > 25 && (
        <button
          type="button"
          className={"btn-atalho " + estilos.mais}
          onClick={function () {
            setTodas(!todas);
          }}
        >
          {todas ? "Mostrar só as 25 primeiras" : "Mostrar todas as " + ordenadas.length + " páginas"}
        </button>
      )}
      <p className={estilos.nota}>
        Em vermelho: sinal pelo menos 2× acima da média de todas as LPs, em páginas com 20 sessões ou mais. URLs que só
        mudam nos parâmetros (UTMs, fbclid…) contam como a mesma página. A LP é reconhecida pelo campo Domínio em
        Cadastrar LP.
        {paginas.cortado
          ? " O Clarity devolve no máximo 1.000 URLs por consulta: páginas com pouco tráfego podem ter ficado de fora."
          : ""}
      </p>
    </section>
  );
}

function DadosBrutos() {
  const [aberto, setAberto] = useState(false);
  const [bruto, setBruto] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(
    function () {
      if (!aberto || bruto) return;
      buscarJson("/api/clarity?bruto=1")
        .then(function (d) {
          setBruto(d.bruto || {});
        })
        .catch(function (e) {
          setErro(e.message);
        });
    },
    [aberto]
  );

  return (
    <section className={"secao " + estilos.bruto}>
      <details
        onToggle={function (e) {
          setAberto(e.currentTarget.open);
        }}
      >
        <summary>Resposta bruta do Clarity</summary>
        <p className={estilos.nota}>
          O JSON exatamente como a API devolveu na última coleta. Útil pra conferir um número ou ver métricas que o
          painel ainda não mostra.
        </p>
        {erro && <p className="login-erro">{erro}</p>}
        {aberto && !bruto && !erro && <p className="vazio">Carregando…</p>}
        {bruto &&
          Object.keys(bruto).map(function (d) {
            return (
              <div key={d}>
                <h3>
                  {d === "geral" ? "Geral" : "Por " + d} · coletado {haQuanto(bruto[d].em)}
                </h3>
                <pre>{JSON.stringify(bruto[d].json, null, 2)}</pre>
              </div>
            );
          })}
      </details>
    </section>
  );
}

export default function Clarity() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [coletando, setColetando] = useState(false);
  const [msgColeta, setMsgColeta] = useState(null);
  const [infoSites, setInfoSites] = useState({});

  function carregar() {
    return buscarJson("/api/clarity")
      .then(function (d) {
        setDados(d);
        setErro("");
      })
      .catch(function (e) {
        setErro(e.message);
      });
  }

  useEffect(function () {
    carregar();
    buscarJson("/api/sites")
      .then(function (lista) {
        if (!Array.isArray(lista)) return;
        var mapa = {};
        lista.forEach(function (s) {
          mapa[s.slug] = s;
        });
        setInfoSites(mapa);
      })
      .catch(function () {});
  }, []);

  function coletarAgora() {
    setColetando(true);
    setMsgColeta(null);
    buscarJson("/api/clarity", { method: "POST" })
      .then(function (r) {
        var falhas = r.resultados.filter(function (x) {
          return !x.ok;
        });
        if (falhas.length === 0) {
          setMsgColeta({ ok: true, texto: "Coleta feita. Os números abaixo são das últimas 24h." });
        } else {
          setMsgColeta({
            ok: false,
            texto:
              "Parte da coleta falhou: " +
              falhas
                .map(function (f) {
                  return (f.dimensao === "geral" ? "geral" : "por " + f.dimensao) + " (" + f.erro + ")";
                })
                .join("; "),
          });
        }
        return carregar();
      })
      .catch(function (e) {
        setMsgColeta({ ok: false, texto: e.message });
      })
      .finally(function () {
        setColetando(false);
      });
  }

  var projeto = dados ? dados.projeto : "zqir98b6vc";
  var linkClarity = "https://clarity.microsoft.com/projects/view/" + projeto + "/dashboard";
  var cota = dados && dados.cota;
  var podeColetar = dados && dados.configurado && dados.tabelaOk && cota && cota.podeColetar;
  var motivoBloqueio = !dados
    ? ""
    : !dados.tabelaOk
    ? "Rode o db/migration-11.sql no banco primeiro"
    : !dados.configurado
    ? "Configure CLARITY_API_TOKEN no servidor primeiro"
    : cota && !cota.podeColetar
    ? "Limite da API atingido" + (cota.liberaEm ? "; libera às " + horaLocal(cota.liberaEm) : "")
    : "";

  var acoes = (
    <>
      <button
        type="button"
        className="btn-atalho"
        onClick={coletarAgora}
        disabled={!podeColetar || coletando}
        title={motivoBloqueio || "Busca as últimas 24h no Clarity (usa 3 das 10 chamadas diárias da API)"}
      >
        {coletando ? "Coletando…" : "Coletar agora"}
      </button>
      <a className={"btn " + estilos.semMargem} href={linkClarity} target="_blank" rel="noopener noreferrer">
        Abrir no Clarity <Icone nome="externo" tamanho={14} />
      </a>
    </>
  );

  var geral = dados && dados.geral;
  var total = geral ? geral.total : null;
  var historico = (dados && dados.historico) || [];

  function serie(campo) {
    var v = historico
      .map(function (h) {
        return h[campo];
      })
      .filter(function (x) {
        return x != null;
      });
    return v.length > 1 ? v.slice(-30) : null;
  }

  var subtitulo = (
    <span>
      Gravações e comportamento dos visitantes nas LPs, medidos pelo Microsoft Clarity
      {geral ? " · últimas 24h, coletado " + haQuanto(geral.em) : ""}
      {cota && dados.configurado ? (
        <span className={estilos.cota}>
          {" "}
          · {cota.usadas} de {cota.max} chamadas da API usadas em 24h
        </span>
      ) : null}
    </span>
  );

  return (
    <Shell titulo="Clarity" subtitulo={subtitulo} acoes={acoes}>
      {erro && (
        <p className="login-erro" role="alert">
          Não foi possível carregar agora ({erro}).{dados ? " Mostrando a última leitura." : ""}
        </p>
      )}

      {msgColeta && (
        <div className={estilos.aviso + (msgColeta.ok ? " " + estilos.avisoOk : "")} role="status">
          {msgColeta.texto}
        </div>
      )}

      {!dados && !erro && <Esqueleto cartoes={4} secoes={2} />}

      {dados && !dados.tabelaOk && (
        <EstadoVazio
          icone="olho"
          titulo="Falta criar a tabela do Clarity no banco"
          texto="O Clarity já está gravando as sessões nas LPs. Pra trazer os números pra cá, rode o db/migration-11.sql no banco (phpMyAdmin, com o banco certo selecionado) e recarregue esta página."
        />
      )}

      {dados && dados.tabelaOk && !geral && !dados.configurado && (
        <EstadoVazio
          icone="olho"
          titulo="Conecte a API do Clarity"
          texto="A gravação de sessões já está ativa em todas as LPs que têm o tracker. Pra ver os números aqui no painel:"
          acao={
            <ol className={estilos.passos}>
              <li>
                No Clarity, abra o projeto e vá em <strong>Settings → Data Export → Generate new API token</strong>.
              </li>
              <li>
                Na Vercel, crie a variável <code>CLARITY_API_TOKEN</code> com esse token, e <code>CRON_SECRET</code> com
                um valor aleatório (<code>openssl rand -hex 32</code>) pra coleta diária automática.
              </li>
              <li>Faça um novo deploy e clique em “Coletar agora”.</li>
            </ol>
          }
        />
      )}

      {dados && dados.tabelaOk && !geral && dados.configurado && (
        <EstadoVazio
          icone="olho"
          titulo="Nenhuma coleta ainda"
          texto="A coleta automática roda todo dia à meia-noite. Pra ver agora, clique em “Coletar agora” lá em cima. Se o Clarity acabou de ser instalado, os números podem levar algumas horas pra aparecer lá."
        />
      )}

      {dados && dados.falha && (!geral || Date.parse(dados.falha.em) > Date.parse(geral.em)) && (
        <div className={estilos.aviso} role="alert">
          A última tentativa de coleta ({horaLocal(dados.falha.em)}) falhou: {dados.falha.erro || "sem resposta do Clarity"}.
        </div>
      )}

      {geral && (
        <>
          <div className="cards">
            <CartaoKpi
              rotulo={
                <>
                  Sessões <Ajuda texto="Sessões gravadas pelo Clarity nas últimas 24h, em todas as LPs com o tracker." />
                </>
              }
              valor={fmtN(total.sessoes)}
              rodape={total.bots ? fmtN(total.bots) + " sessões de robôs identificadas" : null}
              serie={serie("sessoes")}
            />
            <CartaoKpi
              rotulo={
                <>
                  Usuários distintos <Ajuda texto="Pessoas diferentes (pelo cookie do Clarity) nas últimas 24h." />
                </>
              }
              valor={fmtN(total.usuarios)}
              rodape={total.paginasPorSessao != null ? fmtDec(total.paginasPorSessao) + " páginas por sessão" : null}
              serie={serie("usuarios")}
            />
            <CartaoKpi
              rotulo={
                <>
                  Rolagem média <Ajuda texto="Até onde, em média, as pessoas rolaram as páginas (100% = até o fim)." />
                </>
              }
              valor={fmtPct(total.scroll)}
              serie={serie("scroll")}
            />
            <CartaoKpi
              rotulo={
                <>
                  Tempo ativo{" "}
                  <Ajuda texto="Tempo em que a pessoa estava de fato interagindo (rolando, clicando, digitando), sem contar a aba parada." />
                </>
              }
              valor={fmtTempo(total.tempoAtivo)}
              rodape={total.tempoTotal != null ? fmtTempo(total.tempoTotal) + " de tempo total na página" : null}
              serie={serie("tempoAtivo")}
            />
          </div>

          <section className="secao">
            <CabecalhoSecao
              titulo="Sinais de frustração"
              ajuda="Percentual das sessões em que o Clarity detectou cada sinal. No Clarity, filtre as gravações por esses sinais pra assistir exatamente onde aconteceu."
            />
            <div className="cards">
              {FRUSTRACOES.map(function (f) {
                var dado = total.frustracoes[f.chave];
                return (
                  <CartaoKpi
                    key={f.chave}
                    rotulo={
                      <>
                        {f.rotulo} <Ajuda texto={f.ajuda} />
                      </>
                    }
                    valor={fmtPct(dado ? dado.pct : null)}
                    rodape={dado && dado.ocorrencias != null ? fmtN(dado.ocorrencias) + " ocorrências" : "das sessões"}
                    serie={f.chave === "rage" || f.chave === "dead" || f.chave === "quickback" ? serie(f.chave) : null}
                  />
                );
              })}
            </div>
          </section>

          {dados.paginas && <TabelaPaginas paginas={dados.paginas} total={total} infoSites={infoSites} />}

          <div className="grade-2">
            {dados.canais && (
              <section className="secao">
                <CabecalhoSecao
                  titulo="Canais"
                  ajuda="De onde vieram as sessões, na classificação do próprio Clarity. A origem detalhada de cada visitante continua na Jornada."
                />
                <table>
                  <thead>
                    <tr>
                      <th>Canal</th>
                      <th className="num">Sessões</th>
                      <th className="num">Rolagem</th>
                      <th className="num">Tempo ativo</th>
                      <th className="num">Rage</th>
                      <th className="num">Voltas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.canais.linhas.map(function (c) {
                      return (
                        <tr key={c.chave}>
                          <td>{traduzir(NOMES_CANAL, c.chave)}</td>
                          <td className="num">{fmtN(c.sessoes)}</td>
                          <td className="num">{fmtPct(c.scroll)}</td>
                          <td className="num nowrap">{fmtTempo(c.tempoAtivo)}</td>
                          <td className="num">{fmtPct(pctFrustracao(c, "rage"))}</td>
                          <td className="num">{fmtPct(pctFrustracao(c, "quickback"))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            )}
            <section className="secao">
              <CabecalhoSecao titulo="Dispositivos" />
              <Barras
                itens={geral.listas.dispositivo}
                traduzirNome={function (n) {
                  return traduzir(NOMES_DISPOSITIVO, n);
                }}
              />
            </section>
          </div>

          <div className="grade-2">
            <section className="secao">
              <CabecalhoSecao titulo="Navegadores" />
              <Barras itens={geral.listas.navegador} />
            </section>
            <section className="secao">
              <CabecalhoSecao titulo="Países" />
              <Barras itens={geral.listas.pais} />
            </section>
          </div>

          <div className="grade-2">
            <section className="secao">
              <CabecalhoSecao titulo="Páginas mais visitadas" />
              <Barras itens={geral.listas.paginasPopulares} />
            </section>
            <section className="secao">
              <CabecalhoSecao titulo="Sites que mandaram visitas" />
              <Barras itens={geral.listas.referencias} />
            </section>
          </div>

          {historico.length > 0 && (
            <section className="secao">
              <CabecalhoSecao
                titulo="Histórico diário"
                ajuda="Uma linha por dia, da coleta automática da meia-noite. As coletas manuais não entram aqui, pra cada dia cobrir as mesmas 24h."
              />
              <table>
                <thead>
                  <tr>
                    <th>Dia</th>
                    <th className="num">Sessões</th>
                    <th className="num">Usuários</th>
                    <th className="num">Rolagem</th>
                    <th className="num">Tempo ativo</th>
                    <th className="num">Rage</th>
                    <th className="num">Mortos</th>
                    <th className="num">Voltas</th>
                  </tr>
                </thead>
                <tbody>
                  {historico
                    .slice(-30)
                    .reverse()
                    .map(function (h) {
                      return (
                        <tr key={h.em}>
                          <td className="nowrap">{diaDoHistorico(h.em)}</td>
                          <td className="num">{fmtN(h.sessoes)}</td>
                          <td className="num">{fmtN(h.usuarios)}</td>
                          <td className="num">{fmtPct(h.scroll)}</td>
                          <td className="num nowrap">{fmtTempo(h.tempoAtivo)}</td>
                          <td className="num">{fmtPct(h.rage)}</td>
                          <td className="num">{fmtPct(h.dead)}</td>
                          <td className="num">{fmtPct(h.quickback)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </section>
          )}

          <DadosBrutos />

          <p className={estilos.nota}>
            Pra assistir as gravações de uma LP ou de uma pessoa: no Clarity, filtre por <strong>Tags personalizadas</strong>{" "}
            → <code>relinq_site</code> (slug da LP) ou <code>relinq_visitor</code> (o ID que aparece na Jornada). Os eventos
            do tracker (cliques, WhatsApp, conversão…) também aparecem lá como eventos personalizados.
          </p>
        </>
      )}
    </Shell>
  );
}
