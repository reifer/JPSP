-- 011_pessoa_categorias_codigo_e_indices.sql
-- Fase 1 - Parte 2: codigo auto-incremental em pessoa_categorias, unicidade de nome por escopo e índice em categoria_id

ALTER TABLE pessoa_categorias
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pessoa_cat_presb_nome
  ON pessoa_categorias (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pessoa_cat_local_nome
  ON pessoa_categorias (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pessoa_cat_vinculos_categoria
  ON pessoa_categoria_vinculos (categoria_id);
