-- Migration 17: campanhas da Meta vinculadas a uma LP ou a uma VSL.
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- Com o vínculo, a aba VSL e o Painel por LP puxam sozinhos da aba Anúncios
-- (tabelas da migration-15) o investimento, as impressões e os cliques dessas
-- campanhas no período, e calculam custo por conversão, ROAS e CPC. Sem
-- vínculo, a VSL continua com o investimento digitado à mão.
--
--   video_id = ''   -> vínculo da LP inteira (Painel por LP; também vale pra
--                      toda VSL dessa LP que não tiver vínculo próprio)
--   video_id = 'x'  -> vínculo só daquela VSL
--
-- Só guarda a ligação: os números vêm sempre de meta_anuncios_diario.

CREATE TABLE IF NOT EXISTS campanhas_vinculadas (
    site_id INT NOT NULL,
    video_id VARCHAR(100) NOT NULL DEFAULT '',
    campanha_id VARCHAR(30) NOT NULL,
    conta_id VARCHAR(30) NULL,
    campanha_nome VARCHAR(255) NULL,         -- cópia do nome na hora do vínculo (a campanha pode sumir da Meta)
    criado_em DATETIME NOT NULL,             -- UTC
    criado_por INT NULL,
    PRIMARY KEY (site_id, video_id, campanha_id),
    INDEX idx_vinculos_campanha (campanha_id),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);
