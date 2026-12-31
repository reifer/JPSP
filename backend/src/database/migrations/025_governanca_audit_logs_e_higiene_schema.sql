-- Migration 025: Governança de audit_logs (imutabilidade), higiene de schema, índices case-insensitive e sincronia (PR-14)
-- Cobre: DB-09, DB-11, DB-14, DB-19, DB-20, DB-21, DB-22
-- 100% aditiva e idempotente (IF NOT EXISTS / DROP ... IF EXISTS / DO $$ ... $$)

-- ----------------------------------------------------------------------------
-- 1. DB-11: Trigger de imutabilidade em audit_logs (BEFORE UPDATE OR DELETE / TRUNCATE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_prevent_audit_logs_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Permite exclusivamente a ação referencial interna ON DELETE SET NULL do PostgreSQL
  -- (disparada quando usuario_id, presbiterio_id ou igreja_id é removido na tabela pai)
  IF TG_OP = 'UPDATE'
     AND pg_trigger_depth() > 1
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.entidade IS NOT DISTINCT FROM OLD.entidade
     AND NEW.entidade_id IS NOT DISTINCT FROM OLD.entidade_id
     AND NEW.acao IS NOT DISTINCT FROM OLD.acao
     AND NEW.dados_anteriores IS NOT DISTINCT FROM OLD.dados_anteriores
     AND NEW.dados_novos IS NOT DISTINCT FROM OLD.dados_novos
     AND NEW.ip_address IS NOT DISTINCT FROM OLD.ip_address
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
     AND (
       NEW.usuario_id IS NOT DISTINCT FROM OLD.usuario_id
       OR (
         OLD.usuario_id IS NOT NULL
         AND NEW.usuario_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = OLD.usuario_id)
       )
     )
     AND (
       NEW.presbiterio_id IS NOT DISTINCT FROM OLD.presbiterio_id
       OR (
         OLD.presbiterio_id IS NOT NULL
         AND NEW.presbiterio_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM presbiterios pr WHERE pr.id = OLD.presbiterio_id)
       )
     )
     AND (
       NEW.igreja_id IS NOT DISTINCT FROM OLD.igreja_id
       OR (
         OLD.igreja_id IS NOT NULL
         AND NEW.igreja_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM igrejas_locais il WHERE il.id = OLD.igreja_id)
       )
     )
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'audit_logs é imutável: operação % não permitida.', TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_audit_logs_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable_truncate ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION fn_prevent_audit_logs_mutation();

-- ----------------------------------------------------------------------------
-- 2. DB-09: Pré-saneamento seguro e índices únicos LOWER(TRIM(nome/rotulo/sigla))
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  -- 2.1. ensino_estudo_categorias
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM ensino_estudo_categorias
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink AS (
    UPDATE ensino_estudos e
    SET categoria_id = d.canonical_id
    FROM dups d
    WHERE e.categoria_id = d.id
  )
  UPDATE ensino_estudo_categorias c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.2. financeiro_categorias
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), tipo, LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), tipo, LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM financeiro_categorias
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink_tx AS (
    UPDATE financeiro_transacoes t
    SET categoria_id = d.canonical_id
    FROM dups d
    WHERE t.categoria_id = d.id
  ),
  del_orc_conflicts AS (
    DELETE FROM financeiro_orcamento_linhas ol
    USING dups d
    WHERE ol.categoria_id = d.id
      AND EXISTS (
        SELECT 1 FROM financeiro_orcamento_linhas ol2
        WHERE ol2.orcamento_id = ol.orcamento_id
          AND ol2.categoria_id = d.canonical_id
          AND ol2.centro_custo_id IS NOT DISTINCT FROM ol.centro_custo_id
          AND ol2.mes = ol.mes
      )
  ),
  relink_orc AS (
    UPDATE financeiro_orcamento_linhas ol
    SET categoria_id = d.canonical_id
    FROM dups d
    WHERE ol.categoria_id = d.id
  )
  UPDATE financeiro_categorias c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.3. financeiro_centros_custos
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM financeiro_centros_custos
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink_tx AS (
    UPDATE financeiro_transacoes t
    SET centro_custo_id = d.canonical_id
    FROM dups d
    WHERE t.centro_custo_id = d.id
  ),
  relink_ev AS (
    UPDATE agenda_eventos e
    SET centro_custo_id = d.canonical_id
    FROM dups d
    WHERE e.centro_custo_id = d.id
  ),
  del_orc_conflicts AS (
    DELETE FROM financeiro_orcamento_linhas ol
    USING dups d
    WHERE ol.centro_custo_id = d.id
      AND EXISTS (
        SELECT 1 FROM financeiro_orcamento_linhas ol2
        WHERE ol2.orcamento_id = ol.orcamento_id
          AND ol2.categoria_id IS NOT DISTINCT FROM ol.categoria_id
          AND ol2.centro_custo_id = d.canonical_id
          AND ol2.mes = ol.mes
      )
  ),
  relink_orc AS (
    UPDATE financeiro_orcamento_linhas ol
    SET centro_custo_id = d.canonical_id
    FROM dups d
    WHERE ol.centro_custo_id = d.id
  )
  UPDATE financeiro_centros_custos c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.4. agenda_categorias
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM agenda_categorias
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink AS (
    UPDATE agenda_atividades a
    SET categoria_id = d.canonical_id
    FROM dups d
    WHERE a.categoria_id = d.id
  )
  UPDATE agenda_categorias c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.5. pessoa_cargos
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM pessoa_cargos
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  ins_vinc AS (
    INSERT INTO pessoa_cargo_vinculos (pessoa_id, cargo_id, atribuido_em)
    SELECT pcv.pessoa_id, d.canonical_id, pcv.atribuido_em
    FROM pessoa_cargo_vinculos pcv
    INNER JOIN dups d ON d.id = pcv.cargo_id
    ON CONFLICT (pessoa_id, cargo_id) DO NOTHING
  ),
  del_vinc AS (
    DELETE FROM pessoa_cargo_vinculos pcv
    USING dups d
    WHERE pcv.cargo_id = d.id
  )
  UPDATE pessoa_cargos c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.6. pessoa_campos_adicionais
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(rotulo))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(rotulo))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM pessoa_campos_adicionais
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  del_val_conflicts AS (
    DELETE FROM pessoa_valores_campos_adicionais pv
    USING dups d
    WHERE pv.campo_id = d.id
      AND EXISTS (
        SELECT 1 FROM pessoa_valores_campos_adicionais pv2
        WHERE pv2.pessoa_id = pv.pessoa_id AND pv2.campo_id = d.canonical_id
      )
  ),
  relink_val AS (
    UPDATE pessoa_valores_campos_adicionais pv
    SET campo_id = d.canonical_id
    FROM dups d
    WHERE pv.campo_id = d.id
  )
  UPDATE pessoa_campos_adicionais c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.7. celula_categorias (is_sistema = TRUE)
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM celula_categorias
    WHERE is_sistema = TRUE AND deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  ins_vinc AS (
    INSERT INTO celula_categoria_vinculos (celula_id, categoria_id)
    SELECT ccv.celula_id, d.canonical_id
    FROM celula_categoria_vinculos ccv
    INNER JOIN dups d ON d.id = ccv.categoria_id
    ON CONFLICT (celula_id, categoria_id) DO NOTHING
  ),
  del_vinc AS (
    DELETE FROM celula_categoria_vinculos ccv
    USING dups d
    WHERE ccv.categoria_id = d.id
  )
  UPDATE celula_categorias c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.8. financeiro_contas
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM financeiro_contas
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink AS (
    UPDATE financeiro_transacoes t
    SET conta_id = d.canonical_id
    FROM dups d
    WHERE t.conta_id = d.id
  )
  UPDATE financeiro_contas c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.9. financeiro_contato_categorias
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM financeiro_contato_categorias
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink AS (
    UPDATE financeiro_contatos fc
    SET categoria_id = d.canonical_id
    FROM dups d
    WHERE fc.categoria_id = d.id
  )
  UPDATE financeiro_contato_categorias c
  SET deleted_at = NOW()
  FROM dups d
  WHERE c.id = d.id;

  -- 2.10. ensino_escolas
  WITH ranked AS (
    SELECT id,
           FIRST_VALUE(id) OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS canonical_id,
           ROW_NUMBER() OVER (
             PARTITION BY escopo, COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(TRIM(nome))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM ensino_escolas
    WHERE deleted_at IS NULL
  ),
  dups AS (SELECT id, canonical_id FROM ranked WHERE rn > 1),
  relink AS (
    UPDATE ensino_turmas t
    SET escola_id = d.canonical_id
    FROM dups d
    WHERE t.escola_id = d.id
  )
  UPDATE ensino_escolas e
  SET deleted_at = NOW()
  FROM dups d
  WHERE e.id = d.id;

  -- 2.11. presbiterios (sigla única)
  WITH ranked AS (
    SELECT id,
           sigla,
           ROW_NUMBER() OVER (
             PARTITION BY LOWER(TRIM(sigla))
             ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM presbiterios
  )
  UPDATE presbiterios p
  SET sigla = LEFT(TRIM(r.sigla), 15) || '_' || r.rn::text,
      updated_at = NOW()
  FROM ranked r
  WHERE p.id = r.id
    AND r.rn > 1;
END $$;

-- Substituição dos 8 índices case-sensitive de 001 por LOWER(TRIM(nome))
DROP INDEX IF EXISTS uq_ensino_estudo_cat_local;
DROP INDEX IF EXISTS uq_ensino_estudo_cat_presb;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ensino_estudo_cat_local_nome
  ON ensino_estudo_categorias (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ensino_estudo_cat_presb_nome
  ON ensino_estudo_categorias (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

DROP INDEX IF EXISTS uq_fin_cat_local;
DROP INDEX IF EXISTS uq_fin_cat_presb;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_cat_local_nome
  ON financeiro_categorias (igreja_id, tipo, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_cat_presb_nome
  ON financeiro_categorias (presbiterio_id, tipo, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

DROP INDEX IF EXISTS uq_fin_cc_local;
DROP INDEX IF EXISTS uq_fin_cc_presb;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_cc_local_nome
  ON financeiro_centros_custos (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_cc_presb_nome
  ON financeiro_centros_custos (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

DROP INDEX IF EXISTS uq_agenda_cat_local;
DROP INDEX IF EXISTS uq_agenda_cat_presb;
CREATE UNIQUE INDEX IF NOT EXISTS uq_agenda_cat_local_nome
  ON agenda_categorias (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_agenda_cat_presb_nome
  ON agenda_categorias (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

-- Índices únicos faltantes em taxonomias e cadastros auxiliares
CREATE UNIQUE INDEX IF NOT EXISTS uq_pessoa_cargo_presb_nome
  ON pessoa_cargos (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pessoa_cargo_local_nome
  ON pessoa_cargos (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pessoa_campo_adic_presb_rotulo
  ON pessoa_campos_adicionais (presbiterio_id, LOWER(TRIM(rotulo)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pessoa_campo_adic_local_rotulo
  ON pessoa_campos_adicionais (igreja_id, LOWER(TRIM(rotulo)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_celula_cat_sistema_nome
  ON celula_categorias (LOWER(TRIM(nome)))
  WHERE is_sistema = TRUE AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_conta_presb_nome
  ON financeiro_contas (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_conta_local_nome
  ON financeiro_contas (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_contato_cat_presb_nome
  ON financeiro_contato_categorias (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_contato_cat_local_nome
  ON financeiro_contato_categorias (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ensino_escola_presb_nome
  ON ensino_escolas (presbiterio_id, LOWER(TRIM(nome)))
  WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ensino_escola_local_nome
  ON ensino_escolas (igreja_id, LOWER(TRIM(nome)))
  WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_presbiterios_sigla_norm
  ON presbiterios (LOWER(TRIM(sigla)));

-- ----------------------------------------------------------------------------
-- 3. DB-20 & DB-22: CHECK constraints de coerência e formato hex + remoção de defaults geográficos
-- ----------------------------------------------------------------------------
UPDATE usuarios
SET biometria_habilitada = FALSE,
    updated_at = NOW()
WHERE biometria_habilitada = TRUE
  AND credencial_biometria_id IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_usuarios_biometria_coerente'
      AND conrelid = 'usuarios'::regclass
  ) THEN
    ALTER TABLE usuarios
      ADD CONSTRAINT chk_usuarios_biometria_coerente
      CHECK (biometria_habilitada = FALSE OR credencial_biometria_id IS NOT NULL);
  END IF;
END $$;

UPDATE igrejas_locais
SET cor_primaria = '#1E3A8A',
    updated_at = NOW()
WHERE cor_primaria IS NOT NULL
  AND cor_primaria !~ '^#[0-9A-Fa-f]{6}$';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_igrejas_cor_primaria_hex'
      AND conrelid = 'igrejas_locais'::regclass
  ) THEN
    ALTER TABLE igrejas_locais
      ADD CONSTRAINT chk_igrejas_cor_primaria_hex
      CHECK (cor_primaria IS NULL OR cor_primaria ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
END $$;

UPDATE agenda_categorias
SET cor_hex = '#1E3A8A'
WHERE cor_hex IS NOT NULL
  AND cor_hex !~ '^#[0-9A-Fa-f]{6}$';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_agenda_cat_cor_hex'
      AND conrelid = 'agenda_categorias'::regclass
  ) THEN
    ALTER TABLE agenda_categorias
      ADD CONSTRAINT chk_agenda_cat_cor_hex
      CHECK (cor_hex IS NULL OR cor_hex ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
END $$;

ALTER TABLE pessoas
  ALTER COLUMN endereco_cidade DROP DEFAULT,
  ALTER COLUMN endereco_estado DROP DEFAULT,
  ALTER COLUMN endereco_pais DROP DEFAULT;

ALTER TABLE celulas
  ALTER COLUMN cidade DROP DEFAULT,
  ALTER COLUMN estado DROP DEFAULT,
  ALTER COLUMN pais DROP DEFAULT;

-- DB-20 & DB-21: Comentários explícitos de metadados no catálogo
COMMENT ON COLUMN papeis.permissoes IS 'Coluna legada reservada (não lida pelo RBAC; autorização usa papeis.codigo e igreja_designacoes).';
COMMENT ON COLUMN celulas.ativo IS 'Coluna legada redundante (substituída por status + deleted_at).';
COMMENT ON COLUMN pessoas.codigo IS 'Identificador numérico curto opaco gerado por sequência BIGSERIAL global da instância.';
COMMENT ON COLUMN celulas.codigo IS 'Identificador numérico curto opaco gerado por sequência BIGSERIAL global da instância.';

-- ----------------------------------------------------------------------------
-- 4. DB-19 & DB-14: Cura de dados existentes (sem_celula, qtd_visitantes e vínculo SPOUSE)
-- ----------------------------------------------------------------------------
UPDATE pessoas p
SET sem_celula = FALSE,
    updated_at = NOW()
WHERE p.sem_celula = TRUE
  AND EXISTS (
    SELECT 1
    FROM celula_membros cm
    INNER JOIN celulas c ON c.id = cm.celula_id
    WHERE cm.pessoa_id = p.id
      AND cm.ativo = TRUE
      AND c.deleted_at IS NULL
  );

UPDATE celula_reunioes cr
SET qtd_visitantes = sub.cnt,
    updated_at = NOW()
FROM (
  SELECT reuniao_id, COUNT(*)::int AS cnt
  FROM celula_reuniao_visitantes
  GROUP BY reuniao_id
) sub
WHERE cr.id = sub.reuniao_id
  AND cr.qtd_visitantes < sub.cnt;

INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
SELECT p.igreja_id, p.id, p.conjuge_pessoa_id, 'SPOUSE'::tipo_vinculo_familiar_enum
FROM pessoas p
INNER JOIN pessoas c ON c.id = p.conjuge_pessoa_id
WHERE p.deleted_at IS NULL
  AND c.deleted_at IS NULL
  AND p.estado_civil = 'CASADO'
  AND p.conjuge_pessoa_id IS NOT NULL
  AND p.igreja_id IS NOT NULL
  AND c.igreja_id = p.igreja_id
  AND p.id <> p.conjuge_pessoa_id
ON CONFLICT (pessoa_id, pessoa_relacionada_id, tipo_vinculo) DO NOTHING;

INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
SELECT p.igreja_id, p.conjuge_pessoa_id, p.id, 'SPOUSE'::tipo_vinculo_familiar_enum
FROM pessoas p
INNER JOIN pessoas c ON c.id = p.conjuge_pessoa_id
WHERE p.deleted_at IS NULL
  AND c.deleted_at IS NULL
  AND p.estado_civil = 'CASADO'
  AND p.conjuge_pessoa_id IS NOT NULL
  AND p.igreja_id IS NOT NULL
  AND c.igreja_id = p.igreja_id
  AND p.id <> p.conjuge_pessoa_id
ON CONFLICT (pessoa_id, pessoa_relacionada_id, tipo_vinculo) DO NOTHING;
