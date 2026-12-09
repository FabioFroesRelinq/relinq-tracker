import { useEffect, useRef, useState } from "react";
import Icone from "./Icones";
import { urlClarity } from "../lib/clarityPainel";

// Botão "Ver gravações no Clarity": copia o valor da tag (ID do visitante ou
// slug da LP) e abre a lista de gravações do Clarity numa aba nova. O
// Clarity não tem link documentado que já abra filtrado por tag, então
// fica um passo manual: colar o valor no filtro de Tags personalizadas.
export default function BotaoClarity({ tag, valor, rotulo, className }) {
  const [dica, setDica] = useState(false);
  const timer = useRef(null);

  useEffect(function () {
    return function () {
      clearTimeout(timer.current);
    };
  }, []);

  function abrir() {
    // Abre a aba já no clique (antes de qualquer espera), senão o navegador
    // pode tratar como pop-up e bloquear.
    window.open(urlClarity("impressions"), "_blank", "noopener,noreferrer");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(valor).catch(function () {});
    }
    setDica(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(function () {
      setDica(false);
    }, 15000);
  }

  return (
    <span className={className} style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
      <button
        type="button"
        className="link-acao"
        onClick={abrir}
        title={"Copia " + valor + " e abre as gravações no Clarity"}
        style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
      >
        <Icone nome="play" tamanho={14} /> {rotulo || "Ver gravações no Clarity"}
      </button>
      {dica && (
        <span className="vazio" role="status" style={{ fontSize: "0.75rem", maxWidth: 360 }}>
          Copiado. No Clarity: <strong>Filtros → Tags personalizadas → {tag}</strong> e cole <code>{valor}</code>.
        </span>
      )}
    </span>
  );
}
