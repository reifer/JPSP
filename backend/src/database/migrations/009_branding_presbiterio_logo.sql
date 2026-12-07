-- 009_branding_presbiterio_logo.sql
-- Adiciona logo_url e nome_ministerio na tabela presbiterios para branding contextual (Fase A12)

ALTER TABLE presbiterios
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS nome_ministerio VARCHAR(150) NOT NULL DEFAULT 'Sistema Jovens PSP';
