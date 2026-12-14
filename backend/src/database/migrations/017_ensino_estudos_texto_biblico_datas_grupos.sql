-- 017_ensino_estudos_texto_biblico_datas_grupos.sql
-- Campo texto_biblico, datas_planejadas opcionais e vínculo opcional ensino_estudo_grupos

ALTER TABLE ensino_estudos
  ADD COLUMN IF NOT EXISTS texto_biblico VARCHAR(255),
  ADD COLUMN IF NOT EXISTS datas_planejadas DATE[] NOT NULL DEFAULT '{}'::date[];

CREATE TABLE IF NOT EXISTS ensino_estudo_grupos (
  estudo_id UUID NOT NULL REFERENCES ensino_estudos(id) ON DELETE CASCADE,
  celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (estudo_id, celula_id)
);

CREATE INDEX IF NOT EXISTS idx_ensino_estudo_grupos_celula
  ON ensino_estudo_grupos (celula_id);
