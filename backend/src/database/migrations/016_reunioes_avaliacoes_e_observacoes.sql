-- 016_reunioes_avaliacoes_e_observacoes.sql
-- Avaliação estruturada (0 a 10), campos descritivos e observações em celula_reunioes

ALTER TABLE celula_reunioes
  ADD COLUMN IF NOT EXISTS recepcao_descricao TEXT,
  ADD COLUMN IF NOT EXISTS recepcao_nota SMALLINT CHECK (recepcao_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS quebra_gelo_descricao TEXT,
  ADD COLUMN IF NOT EXISTS quebra_gelo_nota SMALLINT CHECK (quebra_gelo_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS musica_descricao TEXT,
  ADD COLUMN IF NOT EXISTS musica_nota SMALLINT CHECK (musica_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS mensagem_descricao TEXT,
  ADD COLUMN IF NOT EXISTS mensagem_nota SMALLINT CHECK (mensagem_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS comunhao_descricao TEXT,
  ADD COLUMN IF NOT EXISTS comunhao_nota SMALLINT CHECK (comunhao_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS avaliacao_grupo_nota SMALLINT CHECK (avaliacao_grupo_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS avaliacao_lider_nota SMALLINT CHECK (avaliacao_lider_nota BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS nota_geral SMALLINT CHECK (nota_geral BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS observacoes TEXT;
