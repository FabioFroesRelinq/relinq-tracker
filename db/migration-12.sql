-- Migration 12: liga o visitante do tracker.js ao Client ID do GA4.
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- Nos sites que usam GTM junto com o tracker.js (ex: Relinq Sales), os
-- eventos do GTM (lead, compra) chegam com o Client ID do GA4, e os do
-- tracker com o visitor_id dele. O tracker.js lê o cookie _ga e manda os
-- dois juntos; o /api/track guarda o par aqui e usa pra gravar o evento do
-- GTM na jornada da mesma pessoa.
--
-- Sem esta migration tudo continua funcionando; só os eventos do GTM ficam
-- com o Client ID como visitante, separados da jornada de quem visitou.

CREATE TABLE IF NOT EXISTS visitante_ga (
  ga_client_id VARCHAR(64) NOT NULL PRIMARY KEY,
  visitor_id VARCHAR(64) NOT NULL,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
