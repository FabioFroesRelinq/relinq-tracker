import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Shell from "../components/Shell";
import { buscarJson } from "../lib/buscarJson";
import { esquecerEu, destinoSeguro } from "../lib/useEu";
import { haQuanto, descreverNavegador } from "../lib/formatoConta";
import estilos from "../styles/usuarios.module.css";

function postar(corpo) {
  return buscarJson("/api/eu", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

export default function MinhaConta() {
  const router = useRouter();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [form, setForm] = useState({ atual: "", nova: "", confirma: "" });
  const [msgSenha, setMsgSenha] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [msgSessoes, setMsgSessoes] = useState("");

  function carregar() {
    buscarJson("/api/eu")
      .then(setDados)
      .catch(function (e) {
        setErro(e.message);
      });
  }
  useEffect(carregar, []);

  var eu = dados && dados.usuario;
  var obrigatorio = !!(eu && eu.trocarSenha);

  function mudar(campo) {
    return function (e) {
      var n = Object.assign({}, form);
      n[campo] = e.target.value;
      setForm(n);
    };
  }

  function trocarSenha(e) {
    e.preventDefault();
    setMsgSenha(null);
    if (form.nova !== form.confirma) {
      setMsgSenha({ ok: false, texto: "As duas senhas novas não são iguais" });
      return;
    }
    setEnviando(true);
    postar({ acao: "senha", atual: form.atual, nova: form.nova })
      .then(function (r) {
        esquecerEu();
        setForm({ atual: "", nova: "", confirma: "" });
        if (obrigatorio) {
          // Recarrega de verdade: o menu e as telas passam a funcionar.
          window.location.href = destinoSeguro(router.query.redirect, "/resumo");
          return;
        }
        setMsgSenha({
          ok: true,
          texto:
            "Senha trocada." +
            (r.sessoesEncerradas
              ? " " + r.sessoesEncerradas + (r.sessoesEncerradas === 1 ? " outra sessão foi encerrada." : " outras sessões foram encerradas.")
              : ""),
        });
        carregar();
      })
      .catch(function (e) {
        setMsgSenha({ ok: false, texto: e.message });
      })
      .finally(function () {
        setEnviando(false);
      });
  }

  function sairDosOutros() {
    setMsgSessoes("");
    postar({ acao: "encerrar_outras" })
      .then(function (r) {
        setMsgSessoes(r.encerradas ? "Pronto: " + r.encerradas + " sessão(ões) encerrada(s)." : "Não havia outras sessões.");
        carregar();
      })
      .catch(function (e) {
        setMsgSessoes(e.message);
      });
  }

  var outras = dados ? dados.sessoes.filter(function (s) { return !s.atual; }).length : 0;

  return (
    <Shell titulo="Minha conta" subtitulo="Seus dados de acesso e onde você está logado">
      {erro && (
        <p className="login-erro" role="alert">
          {erro}
        </p>
      )}

      {obrigatorio && (
        <div className={estilos.aviso}>
          <p>
            <strong>Você entrou com uma senha temporária.</strong> Crie a sua senha pra continuar usando o tracker.
          </p>
        </div>
      )}

      <div className={estilos.grade}>
        <form className={"form-cadastro " + estilos.formulario} onSubmit={trocarSenha}>
          <h2>{obrigatorio ? "Criar sua senha" : "Trocar senha"}</h2>

          <label htmlFor="atual">{obrigatorio ? "Senha temporária" : "Senha atual"}</label>
          <input id="atual" type="password" value={form.atual} onChange={mudar("atual")} autoComplete="current-password" required />

          <label htmlFor="nova">Senha nova</label>
          <input id="nova" type="password" value={form.nova} onChange={mudar("nova")} autoComplete="new-password" required />
          <p className={estilos.dica} style={{ marginTop: 6 }}>
            Pelo menos 10 caracteres. Uma frase curta funciona bem (ex.: três palavras que só você ligaria).
          </p>

          <label htmlFor="confirma">Repita a senha nova</label>
          <input
            id="confirma"
            type="password"
            value={form.confirma}
            onChange={mudar("confirma")}
            autoComplete="new-password"
            required
          />

          {msgSenha && (
            <div className={estilos.aviso + (msgSenha.ok ? " " + estilos.avisoOk : "")} style={{ marginTop: 16, marginBottom: 0 }} role="status">
              <p>{msgSenha.texto}</p>
            </div>
          )}

          <button className="btn" type="submit" disabled={enviando || !eu} style={{ marginTop: 16 }}>
            {enviando ? "Salvando..." : obrigatorio ? "Criar senha e continuar" : "Trocar senha"}
          </button>
          {!obrigatorio && (
            <p className={estilos.mudo} style={{ marginTop: 10, marginBottom: 0 }}>
              Ao trocar a senha, você sai de todos os outros aparelhos.
            </p>
          )}
        </form>

        <div>
          <div className="secao">
            <h2 style={{ marginTop: 0 }}>Seus dados</h2>
            {eu ? (
              <dl className={estilos.dados}>
                <dt>Nome</dt>
                <dd>{eu.nome}</dd>
                <dt>E-mail</dt>
                <dd>{eu.email}</dd>
                <dt>Papel</dt>
                <dd>
                  {eu.papel === "admin" ? "Administrador (gerencia usuários)" : "Membro"}
                </dd>
              </dl>
            ) : (
              <p className="vazio">Carregando…</p>
            )}
            <p className={estilos.mudo} style={{ marginBottom: 0 }}>
              Pra mudar nome ou e-mail, fale com um administrador.
            </p>
          </div>

          <div className="secao">
            <div className="secao-cabecalho">
              <h2 style={{ margin: 0 }}>Onde você está logado</h2>
              {outras > 0 && (
                <button type="button" className="btn-atalho" onClick={sairDosOutros}>
                  Sair dos outros aparelhos
                </button>
              )}
            </div>
            {msgSessoes && <p className={estilos.mudo}>{msgSessoes}</p>}
            {dados && (
              <table>
                <thead>
                  <tr>
                    <th>Aparelho</th>
                    <th>IP</th>
                    <th>Último uso</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.sessoes.map(function (s, i) {
                    return (
                      <tr key={i}>
                        <td>
                          {descreverNavegador(s.navegador)}
                          {s.atual && <span className={"selo-status selo-ok " + estilos.este}>este</span>}
                        </td>
                        <td className={estilos.mudo}>{s.ip || "—"}</td>
                        <td>{s.atual ? "agora" : haQuanto(s.ultimoUso)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </Shell>
  );
}
