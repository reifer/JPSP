-- 012_grupos_codigo_avatar_descricao_e_categorias.sql
-- Fase 2 - Parte 1: codigo auto-incremental em celulas e celula_categorias, avatar_url, descricao e índices de unicidade/vínculo

ALTER TABLE celulas
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS descricao TEXT;

ALTER TABLE celula_categorias
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_celula_cat_presb_nome
  ON celula_categorias (presbiterio_id, LOWER(TRIM(nome)))
  WHERE is_sistema = FALSE AND presbiterio_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_celula_cat_local_nome
  ON celula_categorias (igreja_id, LOWER(TRIM(nome)))
  WHERE is_sistema = FALSE AND igreja_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_celula_cat_vinculos_categoria
  ON celula_categoria_vinculos (categoria_id);
