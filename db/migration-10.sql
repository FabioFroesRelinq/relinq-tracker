-- Migration 10: de onde o visitante veio (origem de cada visita).
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- O tracker.js manda, junto de cada "visita", o referrer, os IDs de clique de
-- anúncio e se a página abriu dentro de um app (Instagram, Facebook...). O
-- /api/track classifica isso na hora (lib/origem.js) e grava aqui:
--   origem_canal:  site_relinq, anuncio, ia, busca, social, email, referencia,
--                  campanha, interno ou direto
--   origem_fonte:  quem exatamente (Google, ChatGPT, Instagram, nome da LP,
--                  domínio do site que mandou a pessoa...)
--   referrer:      página anterior, sem query string (origem + caminho)
--   click_id_tipo: gclid, fbclid, ttclid, msclkid...
--   click_id:      o valor do ID de clique (serve pra subir conversões offline
--                  no Google Ads / Meta depois)
--
-- Sem esta migration o tracker segue gravando normalmente, só sem a origem
-- (a jornada ainda mostra a origem pelas UTMs, quando houver).
-- Só visitas novas ganham origem; as antigas ficam em branco.

ALTER TABLE events
  ADD COLUMN origem_canal VARCHAR(30) NULL,
  ADD COLUMN origem_fonte VARCHAR(100) NULL,
  ADD COLUMN referrer VARCHAR(500) NULL,
  ADD COLUMN click_id_tipo VARCHAR(20) NULL,
  ADD COLUMN click_id VARCHAR(255) NULL;

CREATE INDEX idx_events_origem ON events (site_id, origem_canal, criado_em);

-- A jornada busca todos os eventos de um visitante em qualquer LP; o índice
-- que existe hoje começa por site_id e não ajuda nessa busca.
CREATE INDEX idx_events_visitor_data ON events (visitor_id, criado_em);
