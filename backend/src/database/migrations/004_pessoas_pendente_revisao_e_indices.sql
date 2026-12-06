-- ============================================================================
-- 004_pessoas_pendente_revisao_e_indices.sql
-- Módulo 01 (Pessoas): Adiciona PENDENTE_REVISAO e índices de performance
-- ============================================================================

ALTER TYPE status_pessoa_enum ADD VALUE IF NOT EXISTS 'PENDENTE_REVISAO';

CREATE INDEX IF NOT EXISTS idx_pessoas_aniversario
    ON pessoas(EXTRACT(MONTH FROM data_nascimento), EXTRACT(DAY FROM data_nascimento))
    WHERE deleted_at IS NULL AND status = 'ATIVO' AND data_nascimento IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pessoas_busca_nome
    ON pessoas USING gin(to_tsvector('portuguese', nome_completo))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pessoa_transf_pessoa
    ON pessoa_transferencias(pessoa_id, data_transferencia DESC);
