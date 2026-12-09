import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import Relogio from "../components/Relogio";
import Shell from "../components/Shell";
import EstadoVazio from "../components/EstadoVazio";
import Esqueleto from "../components/Esqueleto";
import { PontoLP } from "../components/coresLP";
import { lerPeriodoInicial, salvarPeriodo } from "../lib/filtroUrl";
import { buscarJson } from "../lib/buscarJson";

function formatarData(date) {
  return date.toISOString().slice(0, 10);
}

export default function VisaoGeral() {
  const router = useRouter();
  const [dataInicio, setDataInicio] = useState(
    formatarData(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))
  );
  const [dataFim, setDataFim] = useState(formatarData(new Date()));
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [infoSites, setInfoSites] = useState({}); // slug -> LP (pra pegar a cor)
  const [periodoHidratado, setPeriodoHidratado] = useState(false);

  // Hidrata o período uma única vez (URL, senão o que ficou salvo da
  // última visita) e depois persiste na URL/navegador a cada mudança.
  useEffect(
    function () {
      if (!router.isReady || periodoHidratado) return;
      var p = lerPeriodoInicial(router.query, dataInicio, dataFim);
      if (p.inicio !== dataInicio) setDataInicio(p.inicio);
      if (p.fim !== dataFim) setDataFim(p.fim);
      setPeriodoHidratado(true);
    },
    [router.isReady]
  );

  useEffect(
    function () {
      if (!periodoHidratado) return;
      salvarPeriodo(dataInicio, dataFim);
      var query = Object.assign({}, router.query, { inicio: dataInicio, fim: dataFim });
      router.replace({ pathname: router.pathname, query: query }, undefined, { shallow: true });
    },
    [dataInicio, dataFim]
  );

  useEffect(function () {
    fetch("/api/sites")
      .then(function (r) {
        return r.json();
      })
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

  useEffect(
    function () {
      var primeiraCarga = true;
      var cancelado = false;

      // Período novo: descarta os números do período anterior pra não
      // mostrá-los como se fossem deste, caso a primeira leitura falhe.
      setDados(null);
      setErro("");

      function carregarVisaoGeral() {
        if (primeiraCarga) setCarregando(true);
        buscarJson("/api/visao-geral?inicio=" + dataInicio + "&fim=" + dataFim)
          .then(function (resultado) {
            if (cancelado) return;
            setDados(resultado);
            setErro("");
          })
          .catch(function (e) {
            if (!cancelado) setErro(e.message);
          })
          .finally(function () {
            if (cancelado) return;
            setCarregando(false);
            primeiraCarga = false;
          });
      }

      carregarVisaoGeral();
      var intervalo = setInterval(carregarVisaoGeral, 10000); // atualiza sozinho a cada 10s

      return function () {
        cancelado = true;
        clearInterval(intervalo);
      };
    },
    [dataInicio, dataFim]
  );

  function aplicarAtalho(dias) {
    setDataInicio(formatarData(new Date(Date.now() - dias * 24 * 60 * 60 * 1000)));
    setDataFim(formatarData(new Date()));
  }

  return (
    <Shell
      titulo="Visão geral"
      subtitulo={
        <span className="atualizacao-automatica">
          Atualiza sozinho a cada 10s <Relogio />
        </span>
      }
    >

      <div className="barra-filtros">
      <div className="filtros">
        <input type="date" value={dataInicio} onChange={function (e) { setDataInicio(e.target.value); }} />
        <input type="date" value={dataFim} onChange={function (e) { setDataFim(e.target.value); }} />
        <div className="atalhos">
          <button className="btn-atalho" onClick={function () { aplicarAtalho(0); }}>Hoje</button>
          <button className="btn-atalho" onClick={function () { aplicarAtalho(7); }}>7 dias</button>
          <button className="btn-atalho" onClick={function () { aplicarAtalho(30); }}>30 dias</button>
          <button className="btn-atalho" onClick={function () { aplicarAtalho(90); }}>90 dias</button>
        </div>
      </div>
      </div>

      {erro && (
        <p className="login-erro" role="alert">
          Não foi possível atualizar agora ({erro}).{dados ? " Mostrando a última leitura." : ""}
        </p>
      )}

      {carregando && <Esqueleto cartoes={0} secoes={1} />}

      {!carregando && dados && dados.sites.length === 0 && (
        <EstadoVazio
          titulo="Nenhuma LP cadastrada ainda"
          texto="Cadastre a primeira LP para comparar o desempenho entre elas."
          acao={
            <Link href="/sites" className="btn">
              Cadastrar a primeira LP
            </Link>
          }
        />
      )}

      {!carregando && dados && dados.sites.length > 0 && (
        <div className="secao">
          <table>
            <thead>
              <tr>
                <th>LP</th>
                <th className="num">Visitas</th>
                <th className="num">Cliques</th>
                <th className="num">Conversões</th>
                <th className="num">Taxa de conversão</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {dados.sites.map(function (s) {
                return (
                  <tr key={s.slug}>
                    <td>
                      <span className="lp-nome">
                        <PontoLP site={infoSites[s.slug] || { id: s.id }} />
                        {s.nome}
                      </span>
                    </td>
                    <td className="num">{s.visitas}</td>
                    <td className="num">{s.cliques}</td>
                    <td className="num">{s.conversoes}</td>
                    <td className="num">{s.taxaConversao}%</td>
                    <td className="num">
                      <Link href={"/?site=" + s.slug}>Ver detalhes</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
