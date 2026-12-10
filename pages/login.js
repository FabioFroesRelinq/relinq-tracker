import { useState } from "react";
import { useRouter } from "next/router";
import Icone from "../components/Icones";

const LOGO =
  "https://lightblue-monkey-580531.hostingersite.com/wp-content/uploads/2026/09/logo-removebg-preview.png";

const RECURSOS = [
  { rotulo: "Funil de conversão", icone: "funil" },
  { rotulo: "Origem das visitas", icone: "comparar" },
  { rotulo: "Jornada do cliente", icone: "jornada" },
  { rotulo: "Saúde do tracking", icone: "pulso" },
];

export default function Login() {
  const router = useRouter();
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);

  function entrar(e) {
    e.preventDefault();
    setErro("");
    setCarregando(true);

    fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario: usuario, senha: senha }),
    })
      .then(function (r) {
        if (!r.ok) throw new Error("Usuário ou senha inválidos");
        return r.json();
      })
      .then(function () {
        // Volta pra página que a pessoa tentou abrir; quem entrou pelo
        // endereço principal (ou direto no /login) cai no Resumo do dia.
        var pedido = router.query.redirect ? String(router.query.redirect) : "";
        const destino = pedido && pedido !== "/" ? pedido : "/resumo";
        router.push(destino);
      })
      .catch(function (err) {
        setErro(err.message);
      })
      .finally(function () {
        setCarregando(false);
      });
  }

  return (
    <div className="login-container">
      <div className="login-lado-form">
        <form className="login-box" onSubmit={entrar}>
          <h1>Entrar no Tracker</h1>
          <p>Use as credenciais do time para acessar o painel.</p>


          <label>
            Usuário
            <input
              type="text"
              value={usuario}
              onChange={function (e) {
                setUsuario(e.target.value);
              }}
              autoComplete="username"
              autoFocus
              required
            />
          </label>

          <label>
            Senha
            <input
              type="password"
              value={senha}
              onChange={function (e) {
                setSenha(e.target.value);
              }}
              autoComplete="current-password"
              required
            />
          </label>

          {erro ? (
            <p className="login-erro" role="alert">
              {erro}
            </p>
          ) : null}

          <button type="submit" disabled={carregando}>
            {carregando ? "Entrando..." : "Entrar"}
          </button>

          <span className="login-rodape">Acesso restrito ao time Relinq.</span>
        </form>

      </div>

      <aside className="login-lado-marca">
        <img src={LOGO} alt="Relinq" className="logo-relinq" />
        <div>
        <h2>Cada visita das suas LPs, do primeiro clique à conversão.</h2>
        <p>
          Funil, origem do tráfego, jornada dos clientes e a saúde do tracking de todas as landing pages num
          painel só.
        </p>
        <ul className="login-recursos">
          {RECURSOS.map(function (r) {
            return (
              <li key={r.rotulo}>
                <Icone nome={r.icone} tamanho={14} />
                {r.rotulo}
              </li>
            );
          })}
        </ul>
        </div>
      </aside>
    </div>
  );
}
