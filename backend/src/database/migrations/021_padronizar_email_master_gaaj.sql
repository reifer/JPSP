-- Migration 021: Padroniza e-mail master legado (gaaj@iprsm.com.br -> gaaj.iprsm@gmail.com)
-- Execução 100% idempotente: só migra se o registro legado existir e o e-mail destino ainda não existir.

DO $$
DECLARE
  v_legacy_user_id UUID;
  v_legacy_pessoa_id UUID;
  v_target_exists BOOLEAN;
BEGIN
  SELECT id, pessoa_id
    INTO v_legacy_user_id, v_legacy_pessoa_id
    FROM usuarios
   WHERE LOWER(TRIM(email_login)) = 'gaaj@iprsm.com.br'
   LIMIT 1;

  IF v_legacy_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM usuarios
     WHERE LOWER(TRIM(email_login)) = 'gaaj.iprsm@gmail.com'
  ) INTO v_target_exists;

  IF v_target_exists THEN
    RETURN;
  END IF;

  UPDATE usuarios
     SET email_login = 'gaaj.iprsm@gmail.com',
         updated_at = NOW()
   WHERE id = v_legacy_user_id;

  IF v_legacy_pessoa_id IS NOT NULL THEN
    UPDATE pessoas
       SET email = 'gaaj.iprsm@gmail.com',
           updated_at = NOW()
     WHERE id = v_legacy_pessoa_id
       AND LOWER(TRIM(COALESCE(email, ''))) = 'gaaj@iprsm.com.br';
  END IF;
END $$;
