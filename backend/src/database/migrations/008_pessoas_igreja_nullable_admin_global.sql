-- Fase A10: permitir pessoas.igreja_id NULL para ADMIN_GLOBAL de escopo PRESBITERIO
ALTER TABLE pessoas
  ALTER COLUMN igreja_id DROP NOT NULL;
