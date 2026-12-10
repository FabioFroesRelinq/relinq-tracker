import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Shell from "../components/Shell";
import CartaoKpi from "../components/CartaoKpi";
import EstadoVazio from "../components/EstadoVazio";
import Esqueleto from "../components/Esqueleto";
import Ajuda from "../components/Ajuda";
import Icone from "../components/Icones";
import BotaoClarity from "../components/BotaoClarity";
import { Delta, DeltaPP, variacao } from "../components/Delta";
import { PontoLP } from "../components/coresLP";
import { buscarJson } from "../lib/buscarJson";
import e from "../styles/resumo.module.css";

// Aba "Resumo do dia": o que o Claude escreveu sobre o dia anterior de cada
// LP (tarefa agendada do Claude Code, todo dia às 07:30 de Brasília, ver
// lib/resumoDiario.js), com os números que ele leu em cartões e gráficos.
// "Todas as LPs" mostra um cartão por LP; escolhendo uma, o resumo completo.
// Cada resumo é de um dia, escolhido no seletor (não segue o período das
// outras abas).

const nf = new Intl.NumberFormat("pt-BR");
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function fmtN(n) {
  return n == null ? "—" : nf.format(n);
}
function fmtPct(n) {
  return n == null || !isFinite(n) ? "—" : nf1.format(n) + "%";
}
function fmtTempo(seg) {
  if (seg == null) return "—";
  seg = Math.round(seg);
  if (seg < 60) return seg + "s";
  var m = Math.floor(seg / 60);
  var s = seg % 60;
  return m + "min" + (s ? " " + s + "s" : "");
}
function ddmm(dia) {
  return dia ? dia.slice(8, 10) + "/" + dia.slice(5, 7) : "";
}
var SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
function diaDaSemana(dia) {
  return SEMANA[new Date(dia + "T12:00:00Z").getUTCDay()];
}
function rotuloDia(dia, ontem) {
  var base = diaDaSemana(dia).slice(0, 3) + " " + ddmm(dia);
  return dia === ontem ? "Ontem · " + base : base;
}
function horaLocal(iso) {
  if (!iso) return "";
  var d = new Date(iso);
  return (
    d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) +
    " às " +
    d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  );
}

var TONS = {
  positivo: { rotulo: "Dia bom", icone: "▲", classe: e.tomPositivo },
  neutro: { rotulo: "Dia normal", icone: "●", classe: e.tomNeutro },
  atencao: { rotulo: "Pede atenção", icone: "!", classe: e.tomAtencao },
};
var ORDEM_TOM = { atencao: 0, positivo: 1, neutro: 2 };

var IMPACTOS = {
  alto: { rotulo: "Impacto alto", classe: e.impactoAlto },
  medio: { rotulo: "Impacto médio", classe: e.impactoMedio },
  baixo: { rotulo: "Impacto baixo", classe: e.impactoBaixo },
};
var AREAS = { pagina: "Página", oferta: "Oferta", campanha: "Campanha", formulario: "Formulário", video: "Vídeo" };

var DISPOSITIVOS = {
  mobile: "Celular",
  desktop: "Computador",
  tablet: "Tablet",
  app_ios: "App iPhone",
  app_android: "App Android",
  desconhecido: "Não identificado",
};

var TEXTO_NAO_LIGADO =
  "O resumo com IA ainda não foi ligado: falta a variável RESUMO_IA_SECRET na Vercel e a tarefa agendada no Claude Code (ver README).";

function SeloTom({ tom, grande }) {
  var t = TONS[tom] || TONS.neutro;
  return (
    <span className={e.selo + " " + t.classe + (grande ? " " + e.seloGrande : "")}>
      <span aria-hidden="true" className={e.seloIcone}>
        {t.icone}
      </span>
      {t.rotulo}
    </span>
  );
}

// Comparação com a média dos 7 dias antes, no rodapé dos cartões.
function VsMedia({ children, temBase }) {
  if (!temBase) return <span className="vazio">sem dados na semana anterior</span>;
  return (
    <>
      {children}
      <span className="vazio">vs média de 7 dias</span>
    </>
  );
}

export default function ResumoDoDia() {
  const router = useRouter();
  const [site, setSite] = useState("todas");
  const [dia, setDia] = useState("");
  const [hidratado, setHidratado] = useState(false);
  const [sites, setSites] = useState([]);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  // LP e dia vêm da URL (dá pra mandar o link de um resumo pra alguém).
  useEffect(
    function () {
      if (!router.isReady || hidratado) return;
      if (router.query.site) setSite(String(router.query.site));
      if (router.query.dia) setDia(String(router.query.dia));
      setHidratado(true);
    },
    [router.isReady]
  );

  useEffect(
    function () {
      if (!hidratado) return;
      var query = Object.assign({}, router.query, { site: site });
      if (dia) query.dia = dia;
      else delete query.dia;
      router.replace({ pathname: router.pathname, query: query }, undefined, { shallow: true });
    },
    [site, dia, hidratado]
  );

  useEffect(function () {
    buscarJson("/api/sites")
      .then(function (lista) {
        if (Array.isArray(lista)) setSites(lista);
      })
      .catch(function () {});
  }, []);

  useEffect(
    function () {
      if (!hidratado) return;
      var cancelado = false;
      setCarregando(true);
      setErro("");
      buscarJson("/api/resumo-diario?site=" + encodeURIComponent(site) + (dia ? "&dia=" + dia : ""))
        .then(function (d) {
          if (!cancelado) setDados(Object.assign({ site: site }, d));
        })
        .catch(function (err) {
          if (!cancelado) {
            setDados(null);
            setErro(err.message);
          }
        })
        .finally(function () {
          if (!cancelado) setCarregando(false);
        });
      return function () {
        cancelado = true;
      };
    },
    [site, dia, hidratado]
  );

  var infoSite = {};
  sites.forEach(function (s) {
    infoSite[s.slug] = s;
  });

  var todas = site === "todas";
  var pronto = dados && dados.site === site;
  var diaAtual = pronto ? dados.diaEscolhido : dia;

  // Dias do seletor: os que têm resumo, mais ontem (pra dizer quando sai).
  var opcoes = pronto
    ? (dados.dias || []).map(function (d) {
        return d.dia;
      })
    : [];
  if (pronto && dados.ontem && opcoes.indexOf(dados.ontem) === -1) opcoes.push(dados.ontem);
  if (diaAtual && opcoes.indexOf(diaAtual) === -1) opcoes.push(diaAtual);
  opcoes.sort().reverse();

  function abrirLP(slug) {
    setSite(slug);
    if (pronto && dados.diaEscolhido) setDia(dados.diaEscolhido);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <Shell
      titulo="Resumo do dia"
      subtitulo="Como cada LP foi ontem, em 1 minuto: escrito pela IA toda manhã às 07:30 com os números do tracker e do Clarity"
      filtro={{ site: site }}
    >
      <div className="barra-filtros">
        <div className="filtros">
          <span className="select-lp">
            {!todas && infoSite[site] && <PontoLP site={infoSite[site]} tamanho={10} />}
            <select
              aria-label="LP"
              value={site}
              onChange={function (ev) {
                setSite(ev.target.value);
              }}
            >
              <option value="todas">Todas as LPs</option>
              {sites.map(function (s) {
                return (
                  <option key={s.slug} value={s.slug}>
                    {s.nome}
                  </option>
                );
              })}
            </select>
          </span>
          {opcoes.length > 0 && (
            <select
              aria-label="Dia do resumo"
              value={diaAtual || opcoes[0]}
              onChange={function (ev) {
                setDia(ev.target.value);
              }}
            >
              {opcoes.map(function (d) {
                return (
                  <option key={d} value={d}>
                    {rotuloDia(d, pronto ? dados.ontem : null)}
                  </option>
                );
              })}
            </select>
          )}
          <Ajuda texto="Escrito pelo Claude (IA) todo dia às 07:30 com os números do dia anterior: tracker da Relinq e Clarity. Os gráficos usam exatamente os números que a IA leu. A IA pode errar no texto: na dúvida, confira no Painel por LP." />
        </div>
      </div>

      {erro && !pronto ? (
        <EstadoVazio icone="pulso" titulo="Não deu pra carregar o resumo" texto={erro} />
      ) : carregando && !pronto ? (
        <Esqueleto cartoes={4} secoes={2} />
      ) : !dados.tabelaOk ? (
        <EstadoVazio
          icone="brilho"
          titulo="O resumo do dia ainda não está ligado"
          texto="Falta rodar a migration-14 no banco (tabela resumos_diarios). Depois disso, a tarefa agendada começa a escrever um resumo por LP toda manhã."
        />
      ) : todas ? (
        <VisaoTodas dados={dados} infoSite={infoSite} aoAbrir={abrirLP} />
      ) : (
        <VisaoLP dados={dados} infoSite={infoSite} diaAlvo={diaAtual || dados.ontem} />
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// Todas as LPs: um cartão por LP
// ---------------------------------------------------------------------------

function VisaoTodas({ dados, infoSite, aoAbrir }) {
  var lps = (dados.lps || []).slice().sort(function (a, b) {
    var ta = a.status === "ok" ? ORDEM_TOM[a.tom] : -1;
    var tb = b.status === "ok" ? ORDEM_TOM[b.tom] : -1;
    return ta - tb || (b.visitantes || 0) - (a.visitantes || 0);
  });

  if (!lps.length) {
    return (
      <EstadoVazio
        icone="brilho"
        titulo="Ainda não há resumos"
        texto={
          dados.configurado
            ? "O primeiro sai por volta das 07:30, com o dia anterior de cada LP. LPs com menos de 5 visitantes no dia não ganham resumo."
            : TEXTO_NAO_LIGADO
        }
      />
    );
  }

  var contagem = { positivo: 0, neutro: 0, atencao: 0 };
  var falhas = 0;
  var totalVisitantes = 0;
  lps.forEach(function (l) {
    if (l.status === "ok") contagem[l.tom] = (contagem[l.tom] || 0) + 1;
    else falhas += 1;
    totalVisitantes += l.visitantes || 0;
  });

  return (
    <>
      <div className={e.faixaDia}>
        <div>
          <span className={e.faixaRotulo}>
            {diaDaSemana(dados.diaEscolhido)}, {ddmm(dados.diaEscolhido)}
            {dados.diaEscolhido === dados.ontem ? " (ontem)" : ""}
          </span>
          <strong className={e.faixaTitulo}>
            {lps.length} {lps.length === 1 ? "LP analisada" : "LPs analisadas"} · {fmtN(totalVisitantes)} visitantes
          </strong>
        </div>
        <div className={e.faixaContagem}>
          {contagem.atencao > 0 && (
            <span className={e.selo + " " + e.tomAtencao}>
              {contagem.atencao} {contagem.atencao === 1 ? "pede" : "pedem"} atenção
            </span>
          )}
          {contagem.positivo > 0 && (
            <span className={e.selo + " " + e.tomPositivo}>
              {contagem.positivo} {contagem.positivo === 1 ? "dia bom" : "dias bons"}
            </span>
          )}
          {contagem.neutro > 0 && (
            <span className={e.selo + " " + e.tomNeutro}>
              {contagem.neutro} {contagem.neutro === 1 ? "dia normal" : "dias normais"}
            </span>
          )}
          {falhas > 0 && <span className={e.selo + " " + e.tomAtencao}>{falhas} sem resumo</span>}
        </div>
      </div>

      <div className={e.gradeLPs}>
        {lps.map(function (l) {
          return <CartaoLP key={l.slug} l={l} site={infoSite[l.slug]} aoAbrir={aoAbrir} />;
        })}
      </div>

      <p className={"vazio " + e.notaRodape}>
        LPs com menos de 5 visitantes no dia não ganham resumo. Clique num cartão pra ver o resumo completo.
      </p>
    </>
  );
}

function CartaoLP({ l, site, aoAbrir }) {
  var ok = l.status === "ok";
  var k = l.numeros;
  var tomClasse = ok ? (TONS[l.tom] || TONS.neutro).classe : e.tomAtencao;
  return (
    <button
      type="button"
      className={e.cartaoLP + " " + tomClasse}
      onClick={function () {
        aoAbrir(l.slug);
      }}
      title="Abrir o resumo completo desta LP"
    >
      <span className={e.cartaoLPTopo}>
        <span className={e.cartaoLPNome}>
          <PontoLP site={site} tamanho={10} />
          <strong>{l.nome}</strong>
        </span>
        {ok ? (
          <SeloTom tom={l.tom} />
        ) : (
          <span className={e.selo + " " + e.tomAtencao}>
            <span aria-hidden="true" className={e.seloIcone}>
              !
            </span>
            Falhou
          </span>
        )}
      </span>

      <span className={e.cartaoLPManchete}>{ok ? l.manchete : l.erro || "Não deu pra gerar o resumo desse dia."}</span>

      {ok && k && (
        <span className={e.miniNumeros}>
          <span className={e.miniNumero}>
            <span className={e.miniRotulo}>Visitantes</span>
            <span className={e.miniValor}>{fmtN(k.visitantes)}</span>
            {k.media7.temBase && <Delta v={variacao(k.visitantes, k.media7.visitantes)} />}
          </span>
          <span className={e.miniNumero}>
            <span className={e.miniRotulo}>{k.resultado.taxa}</span>
            <span className={e.miniValor}>{fmtPct(k.taxaResultado)}</span>
            {k.media7.temBase && <DeltaPP atual={k.taxaResultado} anterior={k.media7.taxaResultado} />}
          </span>
          <span className={e.miniNumero}>
            <span className={e.miniRotulo}>{k.resultado.contagem}</span>
            <span className={e.miniValor}>{fmtN(k.comResultado)}</span>
          </span>
        </span>
      )}

      <span className={e.cartaoLPRodape}>
        <span className="vazio">
          {ok && l.melhorias > 0
            ? l.melhorias + (l.melhorias === 1 ? " melhoria sugerida" : " melhorias sugeridas")
            : ok
            ? "Nenhuma mudança sugerida"
            : ""}
        </span>
        <span className={e.verMais}>
          Ver resumo <Icone nome="chevron" tamanho={14} className={e.setaDireita} />
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Uma LP: o resumo completo
// ---------------------------------------------------------------------------

function VisaoLP({ dados, infoSite, diaAlvo }) {
  var atual = dados.atual && dados.atual.dia === diaAlvo ? dados.atual : null;
  var r = atual && atual.resumo;

  if (!r) {
    var texto;
    if (!dados.configurado) texto = TEXTO_NAO_LIGADO;
    else if (atual && atual.status === "erro")
      texto = "Não deu pra gerar o resumo de " + ddmm(diaAlvo) + ": " + (atual.erro || "erro desconhecido") + ".";
    else if (diaAlvo === dados.ontem)
      texto = "O resumo de ontem (" + ddmm(diaAlvo) + ") sai por volta das 07:30. LPs com menos de 5 visitantes no dia não ganham resumo.";
    else texto = "Essa LP não tem resumo de " + ddmm(diaAlvo) + " (provavelmente teve menos de 5 visitantes).";
    return <EstadoVazio icone="brilho" titulo="Sem resumo nesse dia" texto={texto} />;
  }

  var k = atual.numeros;
  var t = TONS[r.tom] || TONS.neutro;
  var lp = dados.lp || {};

  return (
    <div className={e.resumo}>
      {/* 1. Manchete */}
      <section className={e.hero + " " + t.classe}>
        <div className={e.heroTopo}>
          <SeloTom tom={r.tom} grande />
          <span className="vazio">
            <PontoLP site={infoSite[lp.slug]} tamanho={8} /> {lp.nome} · {diaDaSemana(atual.dia)}, {ddmm(atual.dia)}
            {atual.dia === dados.ontem ? " (ontem)" : ""}
          </span>
        </div>
        <h2 className={e.heroManchete}>{r.manchete}</h2>
        <p className={e.heroTexto}>{r.resumo}</p>
      </section>

      {/* 2. Números do dia */}
      {k && <CartoesDoDia k={k} />}

      {/* 3. Destaques + caminho do visitante */}
      <div className={e.duasColunas}>
        <Bloco titulo="O que chamou atenção" icone="brilho">
          {r.destaques.length === 0 ? (
            <p className="vazio">Sem destaques nesse dia.</p>
          ) : (
            <ul className={e.destaques}>
              {r.destaques.map(function (d, i) {
                var classe = d.tipo === "positivo" ? e.destaquePositivo : d.tipo === "negativo" ? e.destaqueNegativo : e.destaqueNeutro;
                var simbolo = d.tipo === "positivo" ? "▲" : d.tipo === "negativo" ? "▼" : "•";
                var nome = d.tipo === "positivo" ? "Bom" : d.tipo === "negativo" ? "Ruim" : "Neutro";
                return (
                  <li key={i} className={e.destaque}>
                    <span className={e.destaqueIcone + " " + classe} title={nome}>
                      <span aria-hidden="true">{simbolo}</span>
                      <span className={e.somenteLeitor}>{nome}: </span>
                    </span>
                    <span>{d.texto}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Bloco>

        {k && (
          <Bloco
            titulo="Caminho do visitante"
            icone="funil"
            ajuda={"De todos que entraram na página, quantos clicaram em algum botão e quantos chegaram ao resultado da LP (" + k.resultado.descricao + ")."}
          >
            <Barras
              maximo={k.visitantes}
              itens={[
                { nome: "Entraram na página", valor: k.visitantes, texto: fmtN(k.visitantes), sub: "100%" },
                { nome: "Clicaram em algum botão", valor: k.comClique, texto: fmtN(k.comClique), sub: fmtPct(k.taxaClique) },
                { nome: k.resultado.contagem, valor: k.comResultado, texto: fmtN(k.comResultado), sub: fmtPct(k.taxaResultado), forte: true },
              ]}
            />
            {k.whatsapp && (
              <p className={"vazio " + e.notaBloco}>
                WhatsApp: {fmtN(k.whatsapp.clicaram)} clicaram no botão
                {k.whatsapp.verificados > 0 ? ", " + fmtN(k.whatsapp.abriram_verificado) + " abriram de fato" : ""}.
              </p>
            )}
          </Bloco>
        )}
      </div>

      {/* 4. O que melhorar */}
      <Bloco titulo="O que melhorar" icone="check" subtitulo="Em ordem de impacto esperado. Cada sugestão vem com o número que a sustenta.">
        {r.melhorias.length === 0 ? (
          <p className="vazio">Nenhuma mudança se sustenta nos números desse dia. Mantém como está.</p>
        ) : (
          <ol className={e.melhorias}>
            {r.melhorias.map(function (m, i) {
              var imp = IMPACTOS[m.impacto] || IMPACTOS.medio;
              return (
                <li key={i} className={e.melhoria}>
                  <div className={e.melhoriaTopo}>
                    <span className={e.melhoriaNumero}>{i + 1}</span>
                    <span className={e.selo + " " + imp.classe}>{imp.rotulo}</span>
                    {AREAS[m.area] && <span className={e.selo + " " + e.area}>{AREAS[m.area]}</span>}
                  </div>
                  <strong className={e.melhoriaTitulo}>{m.titulo}</strong>
                  <p className={e.melhoriaPorque}>
                    <span className={e.rotuloLinha}>Por quê</span>
                    {m.evidencia}
                  </p>
                  <p className={e.melhoriaAcao}>
                    <span className={e.rotuloLinha}>O que fazer</span>
                    {m.acao}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </Bloco>

      {/* 5. Números em detalhe */}
      {k && <Detalhes k={k} />}

      {/* 6. Gravações e avisos */}
      {(r.gravacoes.length > 0 || r.avisos.length > 0) && (
        <div className={e.duasColunas}>
          {r.gravacoes.length > 0 && (
            <Bloco
              titulo="Gravações que valem assistir"
              icone="play"
              ajuda="Visitantes reais escolhidos pela IA. O link abre a gravação da sessão no Clarity."
            >
              <ul className={e.gravacoes}>
                {r.gravacoes.map(function (g) {
                  return (
                    <li key={g.visitante} className={e.gravacao}>
                      <p>{g.motivo}</p>
                      <div className={e.gravacaoRodape}>
                        {g.perfil && <span className="vazio">{traduzirPerfil(g.perfil)}</span>}
                        <BotaoClarity tag="relinq_visitor" valor={g.visitante} rotulo="Assistir no Clarity" />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Bloco>
          )}
          {r.avisos.length > 0 && (
            <Bloco titulo="Avisos sobre os dados" icone="ajuda" ajuda="Problemas de medição (não da página) que a IA percebeu: vale avisar quem cuida do tracking.">
              <ul className={e.avisos}>
                {r.avisos.map(function (a, i) {
                  return <li key={i}>{a}</li>;
                })}
              </ul>
            </Bloco>
          )}
        </div>
      )}

      <p className={"vazio " + e.notaRodape}>
        Escrito pelo Claude em {horaLocal(atual.geradoEm)}. A IA pode errar no texto: na dúvida, confira os números no Painel por LP.
      </p>
    </div>
  );
}

function traduzirPerfil(perfil) {
  return perfil
    .split(" · ")
    .map(function (p) {
      return DISPOSITIVOS[p] || p;
    })
    .join(" · ");
}

function Bloco({ titulo, icone, ajuda, subtitulo, children, className }) {
  return (
    <section className={e.bloco + (className ? " " + className : "")}>
      <h3 className={e.blocoTitulo}>
        {icone && (
          <span className={e.blocoIcone}>
            <Icone nome={icone} tamanho={15} />
          </span>
        )}
        {titulo}
        {ajuda && <Ajuda texto={ajuda} />}
      </h3>
      {subtitulo && <p className={e.blocoSub}>{subtitulo}</p>}
      {children}
    </section>
  );
}

function CartoesDoDia({ k }) {
  var m = k.media7;
  var serieVis = (k.serie || []).map(function (d) {
    return d.visitantes;
  });
  var serieRes = (k.serie || []).map(function (d) {
    return d.taxaResultado || 0;
  });
  return (
    <div className="cards">
      <CartaoKpi
        rotulo={<>Visitantes<Ajuda texto="Pessoas diferentes que entraram na LP no dia. A linha mostra os últimos 8 dias." /></>}
        valor={fmtN(k.visitantes)}
        acento="#4f74f0"
        serie={serieVis}
        rodape={
          <VsMedia temBase={m.temBase}>
            <Delta v={variacao(k.visitantes, m.visitantes)} />
          </VsMedia>
        }
      />
      <CartaoKpi
        rotulo={<>{k.resultado.contagem}<Ajuda texto={"O resultado que essa LP busca: " + k.resultado.descricao + ". A porcentagem é sobre os visitantes do dia; a linha mostra a taxa nos últimos 8 dias."} /></>}
        valor={fmtN(k.comResultado)}
        secundario={fmtPct(k.taxaResultado) + " dos visitantes"}
        acento="#3fb67b"
        serie={serieRes}
        rodape={
          <VsMedia temBase={m.temBase}>
            <DeltaPP atual={k.taxaResultado} anterior={m.taxaResultado} />
          </VsMedia>
        }
      />
      <CartaoKpi
        rotulo={<>Clicaram em botões<Ajuda texto="Visitantes que clicaram em pelo menos um botão ou link da LP." /></>}
        valor={fmtPct(k.taxaClique)}
        secundario={fmtN(k.comClique) + " visitantes"}
        acento="#e0a43a"
        rodape={
          <VsMedia temBase={m.temBase}>
            <DeltaPP atual={k.taxaClique} anterior={m.taxaClique} />
          </VsMedia>
        }
      />
      <CartaoKpi
        rotulo={<>Saíram sem interagir<Ajuda texto="Taxa de rejeição: visitantes que não clicaram em nada nem chegaram ao resultado. Quanto menor, melhor." /></>}
        valor={fmtPct(k.rejeicao)}
        acento="#e5607a"
        secundario="quanto menor, melhor"
      />
      <CartaoKpi
        rotulo={<>Tempo na página<Ajuda texto="Tempo típico (mediana) que o visitante ficou na LP: metade ficou mais que isso, metade menos." /></>}
        valor={fmtTempo(k.tempoMediano)}
        acento="#9a86ec"
        secundario="tempo típico por visitante"
      />
    </div>
  );
}

// Barras horizontais com o número escrito ao lado (sem precisar de legenda).
function Barras({ itens, maximo, vazio }) {
  if (!itens.length) return <p className="vazio">{vazio || "Sem dados."}</p>;
  var max =
    maximo ||
    Math.max.apply(
      null,
      itens.map(function (i) {
        return i.valor || 0;
      })
    ) ||
    1;
  return (
    <ul className={e.barras}>
      {itens.map(function (i) {
        var largura = Math.max(0, Math.min(100, ((i.valor || 0) / max) * 100));
        return (
          <li key={i.nome} className={e.barra} title={i.nome + ": " + i.texto + (i.sub ? " (" + i.sub + ")" : "")}>
            <span className={e.barraNome}>{i.nome}</span>
            <span className={e.barraTrilho}>
              <span className={e.barraValor + (i.forte ? " " + e.barraForte : "")} style={{ width: largura + "%" }} />
            </span>
            <span className={e.barraNumero}>
              <strong>{i.texto}</strong>
              {i.sub && <span className={e.barraSub}>{i.sub}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Detalhes({ k }) {
  var r = k.rolagem || {};
  var rolagem = [
    { nome: "Passaram de 25%", valor: r.passou25 },
    { nome: "Chegaram à metade", valor: r.chegou50 },
    { nome: "Chegaram a 75%", valor: r.chegou75 },
    { nome: "Chegaram ao fim", valor: r.chegouFim },
  ]
    .filter(function (x) {
      return x.valor != null;
    })
    .map(function (x) {
      return { nome: x.nome, valor: x.valor, texto: fmtPct(x.valor) };
    });

  function grupos(lista, traduzir) {
    return (lista || []).map(function (g) {
      return {
        nome: traduzir ? traduzir[g.nome] || g.nome : g.nome,
        valor: g.visitantes,
        texto: fmtN(g.visitantes),
        sub: fmtPct(g.taxaResultado) + " " + k.resultado.verbo,
      };
    });
  }

  var v = k.video;
  var video = v
    ? [
        { nome: "Deram play", valor: 100, texto: fmtN(v.plays), sub: "100%" },
        { nome: "Viram 25%", valor: v.ate25, texto: fmtPct(v.ate25) },
        { nome: "Viram metade", valor: v.ate50, texto: fmtPct(v.ate50) },
        { nome: "Viram 75%", valor: v.ate75, texto: fmtPct(v.ate75) },
        { nome: "Viram até o fim", valor: v.completaram, texto: fmtPct(v.completaram) },
      ]
    : null;

  return (
    <>
      <h3 className={e.divisor}>Os números em detalhe</h3>
      <div className={e.gradeDetalhes}>
        <Bloco titulo="De onde vieram" icone="megafone" ajuda="Canal de origem de cada visitante (primeira visita do dia). Ao lado: quantos visitantes e a taxa de resultado de cada canal. Com menos de ~30 visitantes, a taxa ainda é sinal fraco.">
          <Barras itens={grupos(k.origens)} vazio="Sem origem registrada." />
        </Bloco>

        <Bloco titulo="Celular ou computador" icone="tv" ajuda="Visitantes por tipo de aparelho e a taxa de resultado de cada um.">
          <Barras itens={grupos(k.dispositivos, DISPOSITIVOS)} vazio="Sem dispositivo registrado." />
        </Bloco>

        <Bloco titulo="Até onde leram a página" icone="barras" ajuda="Porcentagem dos visitantes que rolaram a página até cada ponto. Se cai muito cedo, o começo da LP não está segurando.">
          <Barras itens={rolagem} maximo={100} vazio="Sem dados de rolagem." />
        </Bloco>

        <Bloco titulo="Horário das visitas" icone="colunas" ajuda="Visitas em cada hora do dia (horário de Brasília). Passe o mouse nas colunas pra ver o número.">
          <Horas horas={k.horas || []} />
        </Bloco>

        {video && (
          <Bloco titulo="Quem assistiu o vídeo" icone="play" ajuda="Dos visitantes que deram play, quantos chegaram a cada ponto do vídeo.">
            <Barras itens={video} maximo={100} />
          </Bloco>
        )}

        {k.botoes && k.botoes.length > 0 && (
          <Bloco titulo="Botões mais clicados" icone="pulso" ajuda="Botões e links da LP com mais visitantes clicando no dia.">
            <Barras
              itens={k.botoes.map(function (b) {
                return { nome: b.rotulo, valor: b.visitantes, texto: fmtN(b.visitantes), sub: "visitantes" };
              })}
            />
          </Bloco>
        )}

        {k.clarity && <BlocoClarity c={k.clarity} />}
      </div>
    </>
  );
}

function BlocoClarity({ c }) {
  var f = c.frustracao || {};
  var sinais = [
    { chave: "rage", nome: "Cliques de irritação", ajuda: "Clicou várias vezes seguidas no mesmo lugar" },
    { chave: "dead", nome: "Cliques sem resposta", ajuda: "Clicou em algo que não faz nada" },
    { chave: "quickback", nome: "Entraram e voltaram", ajuda: "Saiu da página e voltou logo em seguida" },
  ].filter(function (s) {
    return f[s.chave] != null;
  });
  return (
    <Bloco titulo="Sinais de frustração (Clarity)" icone="olho" ajuda="Porcentagem das sessões gravadas pelo Clarity em que cada sinal apareceu. Janela de 24h até a coleta da meia-noite.">
      <div className={e.clarity}>
        {sinais.map(function (s) {
          return (
            <div key={s.chave} className={e.clarityItem} title={s.ajuda}>
              <span className={e.clarityValor}>{fmtPct(f[s.chave])}</span>
              <span className={e.clarityNome}>{s.nome}</span>
            </div>
          );
        })}
        <div className={e.clarityItem}>
          <span className={e.clarityValor}>{fmtTempo(c.tempoAtivo)}</span>
          <span className={e.clarityNome}>Tempo ativo médio</span>
        </div>
      </div>
      <p className={"vazio " + e.notaBloco}>{fmtN(c.sessoes)} sessões gravadas.</p>
    </Bloco>
  );
}

function Horas({ horas }) {
  const [foco, setFoco] = useState(null);
  var max = Math.max.apply(null, horas.concat([0]));
  if (!max) return <p className="vazio">Sem visitas registradas.</p>;
  var pico = horas.indexOf(max);
  var mostrada = foco == null ? pico : foco;
  return (
    <div>
      <p className={e.horasLegenda}>
        {foco == null ? "Pico: " : ""}
        <strong>
          {mostrada}h às {mostrada + 1}h
        </strong>{" "}
        · {fmtN(horas[mostrada])} {horas[mostrada] === 1 ? "visita" : "visitas"}
      </p>
      <div
        className={e.horas}
        role="img"
        aria-label={"Visitas por hora. Pico das " + pico + "h às " + (pico + 1) + "h, com " + max + " visitas."}
        onMouseLeave={function () {
          setFoco(null);
        }}
      >
        {horas.map(function (v, h) {
          return (
            <span
              key={h}
              className={e.horaColuna + (h === mostrada ? " " + e.horaAtiva : "")}
              onMouseEnter={function () {
                setFoco(h);
              }}
            >
              <span className={e.horaBarra} style={{ height: v ? Math.max(4, (v / max) * 100) + "%" : 0 }} />
            </span>
          );
        })}
      </div>
      <div className={e.horasEixo} aria-hidden="true">
        <span>0h</span>
        <span>6h</span>
        <span>12h</span>
        <span>18h</span>
        <span>23h</span>
      </div>
    </div>
  );
}
