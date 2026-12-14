-- 015_ensino_estudos_codigo_temporada_e_reuniao_estudo.sql
-- Fase 4 - Parte 1: codigo e descricao em ensino_estudo_categorias, codigo/temporada_serie/data_referencia em ensino_estudos e estudo_id opcional em celula_reunioes

ALTER TABLE ensino_estudo_categorias
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS descricao TEXT;

ALTER TABLE ensino_estudos
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS temporada_serie VARCHAR(150),
  ADD COLUMN IF NOT EXISTS data_referencia DATE;

ALTER TABLE celula_reunioes
  ADD COLUMN IF NOT EXISTS estudo_id UUID REFERENCES ensino_estudos(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_celula_reunioes_estudo
  ON celula_reunioes (estudo_id)
  WHERE estudo_id IS NOT NULL;
