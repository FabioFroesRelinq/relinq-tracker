// Busca JSON numa API do painel e trata resposta de erro como erro de
// verdade. As APIs respondem { erro: "..." } com status 4xx/5xx quando
// algo dá errado (banco fora do ar, sessão expirada...); sem isso, a
// página recebia esse objeto como se fossem os dados e quebrava ao ler
// campos que não existem nele.
//
// Uso: buscarJson("/api/sites").then(usarDados).catch(function (e) { mostrar(e.message); })
export function buscarJson(url, opcoes) {
  return fetch(url, opcoes).then(function (r) {
    return r
      .json()
      .catch(function () {
        return null; // corpo vazio ou não-JSON (ex.: página de erro do servidor)
      })
      .then(function (json) {
        if (!r.ok) {
          var erro = new Error((json && json.erro) || "Erro ao carregar (HTTP " + r.status + ")");
          erro.status = r.status;
          throw erro;
        }
        if (json === null) throw new Error("Resposta inválida do servidor");
        return json;
      });
  });
}
