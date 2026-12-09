import Icone from "./Icones";
import { urlGravacoes } from "../lib/clarityPainel";

// Link "Ver gravações no Clarity": abre numa aba nova a lista de gravações
// do Clarity já filtrada pela tag (relinq_visitor = ID da pessoa, ou
// relinq_site = slug da LP).
export default function BotaoClarity({ tag, valor, rotulo, className }) {
  return (
    <a
      className={"link-acao" + (className ? " " + className : "")}
      href={urlGravacoes(tag, valor)}
      target="_blank"
      rel="noopener noreferrer"
      title={"Abre no Clarity as gravações com " + tag + " = " + valor}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}
    >
      <Icone nome="play" tamanho={14} /> {rotulo || "Ver gravações no Clarity"}
    </a>
  );
}
