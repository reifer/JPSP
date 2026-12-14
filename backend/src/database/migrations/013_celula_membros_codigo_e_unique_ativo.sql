-- 013_celula_membros_codigo_e_unique_ativo.sql
-- Fase 3 - Parte 1: codigo auto-incremental em celula_membros e índice único parcial apenas para vínculos ativos

ALTER TABLE celula_membros
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE;

ALTER TABLE celula_membros
  DROP CONSTRAINT IF EXISTS uq_celula_pessoa_ativa;

CREATE UNIQUE INDEX IF NOT EXISTS uq_celula_membro_ativo_unico
  ON celula_membros (celula_id, pessoa_id)
  WHERE ativo = TRUE;
