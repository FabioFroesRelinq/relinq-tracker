import { useEffect, useState } from "react";
import Link from "next/link";
import Secao from "./Secao";
import CartaoKpi from "./CartaoKpi";
import Ajuda from "./Ajuda";
import BotaoClarity from "./BotaoClarity";
import { buscarJson } from "../lib/buscarJson";
import { FRUSTRACOES, fmtN, fmtPct, fmtTempo, haQuanto } from "../lib/clarityPainel";

// Os 4 sinais de frustração mais úteis pra decidir mudança numa LP.
var SINAIS = ["rage", "dead", "quickback", "erroScript"];

// Seção "Comportamento na página" do Painel por LP: números do Microsoft
// Clarity da LP escolhida (ou de todas). Vêm da última coleta guardada
// (últimas 24h), não do período filtrado no painel — por isso o aviso no
// cabeçalho. Sem coleta nenhuma (Clarity não configurado ainda), a seção
// nem aparece.
export default function ComportamentoClarity({ site, aberta, aoAlternar }) {
  const [dados, setDados] = useState(null);

  useEffect(
    function () {
      if (!site) return;
      var cancelado = false;
      setDados(null);
      buscarJson("/api/clarity?resumo=" + encodeURIComponent(site))
        .then(function (d) {
          if (!cancelado) setDados(d);
        })
        .catch(function () {
          // Seção complementar: se falhar, o painel segue sem ela.
        });
      return function () {
        cancelado = true;
      };
    },
    [site]
  );

  if (!dados || !dados.tabelaOk || !dados.em) return null;

  var r = dados.resumo;
  var todas = site === "todas";

  return (
    <Secao
      id="clarity"
      titulo="Comportamento na página (Clarity)"
      aberta={aberta}
      aoAlternar={aoAlternar}
      extra={
        <span className="secao-extra-grupo">
          <span className="vazio" style={{ fontSize: "0.75rem" }}>
            Últimas 24h · coletado {haQuanto(dados.em)}
          </span>
          <Ajuda texto="Medido pelo Microsoft Clarity na última coleta (cobre as 24h anteriores a ela), não no período escolhido acima. Os sinais de frustração são % das sessões." />
        </span>
      }
    >
      {!r ? (
        <p className="vazio">
          {dados.semDominio
            ? "Essa LP não tem Domínio no cadastro, então o painel não sabe quais páginas do Clarity são dela. Preencha o Domínio em Cadastrar LP."
            : "O Clarity não registrou sessões dessa LP nas últimas 24h."}
        </p>
      ) : (
        <div className="cards">
          <CartaoKpi
            rotulo="Sessões no Clarity"
            valor={fmtN(r.sessoes)}
            rodape={!todas && dados.paginas > 1 ? dados.paginas + " páginas" : null}
          />
          <CartaoKpi
            rotulo={
              <>
                Rolagem média
                <Ajuda texto="Até onde, em média, as pessoas rolaram a página (100% = até o fim)." />
              </>
            }
            valor={fmtPct(r.scroll)}
          />
          <CartaoKpi
            rotulo={
              <>
                Tempo ativo
                <Ajuda texto="Tempo em que a pessoa estava de fato interagindo (rolando, clicando, digitando), sem contar a aba parada." />
              </>
            }
            valor={fmtTempo(r.tempoAtivo)}
          />
          {FRUSTRACOES.filter(function (f) {
            return SINAIS.indexOf(f.chave) !== -1;
          }).map(function (f) {
            var dado = r.frustracoes[f.chave];
            return (
              <CartaoKpi
                key={f.chave}
                rotulo={
                  <>
                    {f.rotulo}
                    <Ajuda texto={f.ajuda} />
                  </>
                }
                valor={fmtPct(dado ? dado.pct : null)}
                secundario="das sessões"
              />
            );
          })}
        </div>
      )}

      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start", marginTop: 4 }}>
        <Link href="/clarity" className="link-acao">
          Ver páginas e detalhes na aba Clarity
        </Link>
        {!todas && <BotaoClarity tag="relinq_site" valor={site} rotulo="Ver gravações desta LP no Clarity" />}
      </div>
    </Secao>
  );
}
