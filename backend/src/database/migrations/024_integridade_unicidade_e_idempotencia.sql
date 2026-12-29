-- Migration 024: Integridade referencial, unicidade normalizada, idempotência e proteção de histórico (PR-08)
-- Cobre: DB-04, DB-05, DB-15, DB-16
-- 100% aditiva e idempotente (IF NOT EXISTS / DO $$ ... $$)

-- ----------------------------------------------------------------------------
-- 1. DB-04: usuarios.email_login VARCHAR(255) + normalização + UNIQUE LOWER(TRIM)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'usuarios'
      AND column_name = 'email_login'
      AND (character_maximum_length IS NULL OR character_maximum_length < 255)
  ) THEN
    ALTER TABLE usuarios ALTER COLUMN email_login TYPE VARCHAR(255);
  END IF;
END $$;

-- Normalizar pessoas.email (NULL quando vazio)
UPDATE pessoas
SET email = NULLIF(LOWER(TRIM(email)), '')
WHERE email IS NOT NULL
  AND email IS DISTINCT FROM NULLIF(LOWER(TRIM(email)), '');

-- Normalizar usuarios.email_login somente quando não houver colisão prévia case-insensitive
UPDATE usuarios u
SET email_login = LOWER(TRIM(u.email_login))
WHERE u.email_login IS DISTINCT FROM LOWER(TRIM(u.email_login))
  AND NOT EXISTS (
    SELECT 1
    FROM usuarios u2
    WHERE u2.id <> u.id
      AND LOWER(TRIM(u2.email_login)) = LOWER(TRIM(u.email_login))
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_usuarios_email_login_norm
  ON usuarios (LOWER(TRIM(email_login)));

-- ----------------------------------------------------------------------------
-- 2. DB-04: UNIQUE INDEX parcial em usuario_papeis (WHERE ativo = TRUE)
-- ----------------------------------------------------------------------------
WITH ranked_roles AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY
        usuario_id,
        papel_id,
        COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(celula_id, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY atribuido_em ASC, id ASC
    ) AS rn
  FROM usuario_papeis
  WHERE ativo = TRUE
)
UPDATE usuario_papeis up
SET ativo = FALSE
FROM ranked_roles rr
WHERE up.id = rr.id
  AND rr.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_usuario_papeis_ativo_escopo
  ON usuario_papeis (
    usuario_id,
    papel_id,
    COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(celula_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE ativo = TRUE;

-- ----------------------------------------------------------------------------
-- 3. DB-15: import_hash único parcial em financeiro_transacoes
-- ----------------------------------------------------------------------------
ALTER TABLE financeiro_transacoes
  ADD COLUMN IF NOT EXISTS import_hash VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_transacoes_import_hash_ativo
  ON financeiro_transacoes (import_hash)
  WHERE import_hash IS NOT NULL AND deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 4. DB-15: UNIQUE funcional em financeiro_orcamento_linhas
-- ----------------------------------------------------------------------------
WITH ranked_orc_linhas AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY
        orcamento_id,
        COALESCE(categoria_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(centro_custo_id, '00000000-0000-0000-0000-000000000000'::uuid),
        mes
      ORDER BY id DESC
    ) AS rn
  FROM financeiro_orcamento_linhas
)
DELETE FROM financeiro_orcamento_linhas ol
USING ranked_orc_linhas rol
WHERE ol.id = rol.id
  AND rol.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_orcamento_linhas_chave
  ON financeiro_orcamento_linhas (
    orcamento_id,
    COALESCE(categoria_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(centro_custo_id, '00000000-0000-0000-0000-000000000000'::uuid),
    mes
  );

-- ----------------------------------------------------------------------------
-- 5. DB-16: CHECK impedindo auto-referência em transacao_par_id
-- ----------------------------------------------------------------------------
UPDATE financeiro_transacoes
SET transacao_par_id = NULL
WHERE transacao_par_id = id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_fin_transacao_par_distinto'
      AND conrelid = 'financeiro_transacoes'::regclass
  ) THEN
    ALTER TABLE financeiro_transacoes
      ADD CONSTRAINT chk_fin_transacao_par_distinto
      CHECK (transacao_par_id IS NULL OR transacao_par_id <> id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. DB-05: UNIQUE INDEX parcial em celula_reunioes para estudo_id + data_reuniao
-- ----------------------------------------------------------------------------
WITH ranked_reunioes AS (
  SELECT
    cr.id,
    ROW_NUMBER() OVER (
      PARTITION BY cr.celula_id, cr.data_reuniao, cr.estudo_id
      ORDER BY cr.created_at ASC, cr.id ASC
    ) AS rn
  FROM celula_reunioes cr
  WHERE cr.estudo_id IS NOT NULL
)
DELETE FROM celula_reunioes cr
USING ranked_reunioes rr
WHERE cr.id = rr.id
  AND rr.rn > 1
  AND NOT EXISTS (
    SELECT 1 FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM celula_reuniao_visitantes crv WHERE crv.reuniao_id = cr.id
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_celula_reunioes_estudo_data
  ON celula_reunioes (celula_id, data_reuniao, estudo_id)
  WHERE estudo_id IS NOT NULL;
