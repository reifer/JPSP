-- Fase A1: Suporte a registro temporal de redefinição de senha em usuarios
ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS senha_redefinida_em TIMESTAMPTZ;
