import { useEffect, useState } from "react";
import Secao from "./Secao";
import Ajuda from "./Ajuda";
import BotaoClarity from "./BotaoClarity";
import { buscarJson } from "../lib/buscarJson";

// Seção "Resumo do dia" do Painel por LP: o que o Claude escreveu sobre o
// dia anterior da LP (tarefa agendada do Claude Code, todo dia às 07:30 de
// Brasília, ver lib/resumoDiario.js). Não segue o período filtrado no painel: cada resumo
// é de um dia, escolhido no seletor do cabeçalho. Com "Todas as LPs", mostra
// a manchete de cada LP. Sem a tabela (migration-14) a seção nem aparece.

function ddmm(dia) {
  return dia ? dia.slice(8, 10) + "/" + dia.slice(5, 7) : "";
}

function rotuloDia(dia, ontem) {
  if (dia === ontem) return "Ontem (" + ddmm(dia) + ")";
  var semana = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(dia + "T12:00:00Z").getUTCDay()];
  return semana + " " + ddmm(dia);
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
  positivo: { rotulo: "Dia bom", classe: "resumo-tom-positivo" },
  neutro: { rotulo: "Dia normal", classe: "resumo-tom-neutro" },
  atencao: { rotulo: "Atenção", classe: "resumo-tom-atencao" },
};

var IMPACTOS = { alto: "Impacto alto", medio: "Impacto médio", baixo: "Impacto baixo" };

var AREAS = {
  pagina: "Página",
  oferta: "Oferta",
  campanha: "Campanha",
  formulario: "Formulário",
  video: "Vídeo",
};

function SeloTom({ tom }) {
  var t = TONS[tom] || TONS.neutro;
  return <span className={"resumo-selo " + t.classe}>{t.rotulo}</span>;
}

export default function ResumoDiario({ site, aberta, aoAlternar, aoEscolherLP }) {
  const [dados, setDados] = useState(null);
  const [dia, setDia] = useState("");

  // Trocou de LP: volta pro dia mais recente.
  useEffect(
    function () {
      setDia("");
    },
    [site]
  );

  useEffect(
    function () {
      if (!site) return;
      var cancelado = false;
      buscarJson("/api/resumo-diario?site=" + encodeURIComponent(site) + (dia ? "&dia=" + dia : ""))
        .then(function (d) {
          if (!cancelado) setDados(Object.assign({ site: site }, d));
        })
        .catch(function () {
          // Seção complementar: se falhar, o painel segue sem ela.
          if (!cancelado) setDados(null);
        });
      return function () {
        cancelado = true;
      };
    },
    [site, dia]
  );

  if (!dados || !dados.tabelaOk || dados.site !== site) return null;

  var todas = site === "todas";
  var diaAtual = dados.diaEscolhido;

  // Dias do seletor: os que têm resumo, mais ontem (pra dizer quando sai).
  var opcoes = (dados.dias || []).map(function (d) {
    return d.dia;
  });
  if (!todas && dados.ontem && opcoes.indexOf(dados.ontem) === -1) opcoes.unshift(dados.ontem);
  if (diaAtual && opcoes.indexOf(diaAtual) === -1) opcoes.unshift(diaAtual);
  opcoes.sort().reverse();

  var cabecalho = (
    <span className="secao-extra-grupo">
      {opcoes.length > 0 && (
        <select
          className="select-secao"
          aria-label="Dia do resumo"
          value={diaAtual || opcoes[0]}
          onChange={function (e) {
            setDia(e.target.value);
          }}
        >
          {opcoes.map(function (d) {
            return (
              <option key={d} value={d}>
                {rotuloDia(d, dados.ontem)}
              </option>
            );
          })}
        </select>
      )}
      <Ajuda texto="Escrito pelo Claude (IA) todo dia às 07:30 com os números do dia anterior: tracker da Relinq e Clarity. Não segue o período escolhido acima. A IA pode errar: confira os números no painel antes de mudar a LP." />
    </span>
  );

  return (
    <Secao id="resumo-ia" titulo="Resumo do dia (IA)" aberta={aberta} aoAlternar={aoAlternar} extra={cabecalho}>
      {todas ? (
        <Manchetes dados={dados} aoEscolherLP={aoEscolherLP} />
      ) : (
        <ResumoDaLP dados={dados} diaAlvo={diaAtual || dados.ontem} />
      )}
    </Secao>
  );
}

function ResumoDaLP({ dados, diaAlvo }) {
  var atual = dados.atual && dados.atual.dia === diaAlvo ? dados.atual : null;
  var r = atual && atual.resumo;

  if (!r) {
    var texto;
    if (!dados.configurado) {
      texto = "O resumo com IA ainda não foi ligado: falta a variável RESUMO_IA_SECRET na Vercel e a tarefa agendada no Claude Code (ver README).";
    } else if (atual && atual.status === "erro") {
      texto = "Não deu pra gerar o resumo de " + ddmm(diaAlvo) + ": " + (atual.erro || "erro desconhecido") + ".";
    } else if (diaAlvo === dados.ontem) {
      texto =
        "O resumo de ontem (" +
        ddmm(diaAlvo) +
        ") sai por volta das 07:30. LPs com menos de 5 visitantes no dia não ganham resumo.";
    } else {
      texto = "Sem resumo de " + ddmm(diaAlvo) + ".";
    }
    return (
      <div className="resumo-vazio">
        <p className="vazio">{texto}</p>
      </div>
    );
  }

  return (
    <div className="resumo-ia">
      <div className="resumo-topo">
        <SeloTom tom={r.tom} />
        <h3 className="resumo-manchete">{r.manchete}</h3>
      </div>
      <p className="resumo-texto">{r.resumo}</p>

      <div className="resumo-colunas">
        <div>
          <h4 className="resumo-subtitulo">O que melhorar</h4>
          {r.melhorias.length === 0 ? (
            <p className="vazio">Nenhuma mudança se sustenta nos números desse dia.</p>
          ) : (
            <ol className="resumo-melhorias">
              {r.melhorias.map(function (m, i) {
                return (
                  <li key={i} className="resumo-melhoria">
                    <div className="resumo-melhoria-topo">
                      <span className={"resumo-selo resumo-impacto-" + m.impacto}>{IMPACTOS[m.impacto]}</span>
                      {AREAS[m.area] && <span className="resumo-selo resumo-area">{AREAS[m.area]}</span>}
                    </div>
                    <strong className="resumo-melhoria-titulo">{m.titulo}</strong>
                    <p>
                      <span className="resumo-rotulo">Por quê:</span> {m.evidencia}
                    </p>
                    <p>
                      <span className="resumo-rotulo">O que fazer:</span> {m.acao}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div>
          <h4 className="resumo-subtitulo">Destaques do dia</h4>
          {r.destaques.length === 0 ? (
            <p className="vazio">Sem destaques.</p>
          ) : (
            <ul className="resumo-destaques">
              {r.destaques.map(function (d, i) {
                return (
                  <li key={i} className={"resumo-destaque resumo-destaque-" + d.tipo}>
                    {d.texto}
                  </li>
                );
              })}
            </ul>
          )}

          {r.gravacoes.length > 0 && (
            <>
              <h4 className="resumo-subtitulo">Gravações que valem assistir</h4>
              <ul className="resumo-gravacoes">
                {r.gravacoes.map(function (g) {
                  return (
                    <li key={g.visitante}>
                      <p>{g.motivo}</p>
                      <div className="resumo-gravacao-rodape">
                        {g.perfil && <span className="vazio">{g.perfil}</span>}
                        <BotaoClarity tag="relinq_visitor" valor={g.visitante} rotulo="Assistir no Clarity" />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {r.avisos.length > 0 && (
            <>
              <h4 className="resumo-subtitulo">Avisos sobre os dados</h4>
              <ul className="resumo-avisos">
                {r.avisos.map(function (a, i) {
                  return <li key={i}>{a}</li>;
                })}
              </ul>
            </>
          )}
        </div>
      </div>

      <div className="resumo-rodape">
        <span className="vazio">
          Escrito pelo Claude em {horaLocal(atual.geradoEm)}
          {r.visitantes ? " · " + r.visitantes + " visitantes no dia" : ""}
        </span>
      </div>
    </div>
  );
}

function Manchetes({ dados, aoEscolherLP }) {
  if (!dados.lps || dados.lps.length === 0) {
    return (
      <p className="vazio">
        {dados.configurado
          ? "Ainda não há resumos. O primeiro sai por volta das 07:30, com o dia anterior de cada LP."
          : "O resumo com IA ainda não foi ligado: falta a variável RESUMO_IA_SECRET na Vercel e a tarefa agendada no Claude Code (ver README)."}
      </p>
    );
  }
  return (
    <ul className="resumo-manchetes">
      {dados.lps.map(function (l) {
        return (
          <li key={l.slug}>
            <button
              type="button"
              className="resumo-manchete-lp"
              onClick={function () {
                if (aoEscolherLP) aoEscolherLP(l.slug);
              }}
              title="Abrir o resumo completo desta LP"
            >
              <span className="resumo-manchete-nome">
                {l.status === "ok" ? <SeloTom tom={l.tom} /> : <span className="resumo-selo resumo-tom-atencao">Falhou</span>}
                <strong>{l.nome}</strong>
                {l.visitantes ? <span className="vazio">{l.visitantes} visitantes</span> : null}
              </span>
              <span className="resumo-manchete-texto">
                {l.status === "ok" ? l.manchete : l.erro || "Não deu pra gerar o resumo."}
                {l.status === "ok" && l.melhorias > 0 && (
                  <span className="vazio">
                    {" "}
                    · {l.melhorias} {l.melhorias === 1 ? "melhoria sugerida" : "melhorias sugeridas"}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
