/**
 * Runner de migrations SQL do PostgreSQL (DB-02 / DB-17).
 *
 * Regras obrigatórias para novas migrations:
 * 1. Todo DDL novo deve ser idempotente (`IF NOT EXISTS` / blocos `DO $$ ... $$`).
 * 2. Restrição do PostgreSQL para `ALTER TYPE ... ADD VALUE`: quando executada dentro
 *    de transação (`BEGIN ... COMMIT`), o novo valor de `ENUM` NÃO pode ser referenciado
 *    em DML/DDL na mesma transação — somente após o `COMMIT` (ou em uma migration posterior).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PoolClient } from 'pg';
import { pool } from '../config/database';

export const MIGRATION_ADVISORY_LOCK_KEY_1 = 0x4a505350; // 'JPSP'
export const MIGRATION_ADVISORY_LOCK_KEY_2 = 0x00000001;

export const BASE_001_ENUMS = [
  'escopo_nivel_enum',
  'escopo_recurso_enum',
  'status_pessoa_enum',
  'genero_pessoa_enum',
  'escolaridade_enum',
  'estado_civil_enum',
  'tipo_campo_adicional_enum',
  'tipo_vinculo_familiar_enum',
  'funcao_celula_enum',
  'dia_semana_enum',
  'turno_enum',
  'perfil_genero_celula_enum',
  'status_celula_enum',
  'status_turma_enum',
  'papel_turma_enum',
  'status_matricula_enum',
  'status_acompanhamento_enum',
  'papel_acompanhamento_enum',
  'tipo_categoria_financeira_enum',
  'tipo_pessoa_contato_enum',
  'tipo_transacao_enum',
  'status_transacao_enum',
  'metodo_contabil_enum',
  'status_orcamento_enum',
  'status_evento_enum',
  'status_inscricao_enum',
  'tipo_mural_enum',
] as const;

export const BASE_001_TABLES = [
  'presbiterios',
  'igrejas_locais',
  'celulas',
  'pessoas',
  'usuarios',
  'pessoa_transferencias',
  'papeis',
  'usuario_papeis',
  'audit_logs',
  'pessoa_categorias',
  'pessoa_categoria_vinculos',
  'pessoa_cargos',
  'pessoa_cargo_vinculos',
  'pessoa_campos_adicionais',
  'pessoa_valores_campos_adicionais',
  'pessoa_vinculos_familiares',
  'celula_membros',
  'celula_categorias',
  'celula_categoria_vinculos',
  'celula_reunioes',
  'celula_reuniao_presencas',
  'ensino_estudo_categorias',
  'ensino_estudos',
  'ensino_escolas',
  'ensino_turmas',
  'ensino_turma_matriculas',
  'ensino_acompanhamentos',
  'ensino_acompanhamento_participantes',
  'financeiro_contas',
  'financeiro_categorias',
  'financeiro_centros_custos',
  'financeiro_contato_categorias',
  'financeiro_contatos',
  'financeiro_transacoes',
  'financeiro_orcamentos',
  'financeiro_orcamento_linhas',
  'agenda_categorias',
  'agenda_atividades',
  'agenda_eventos',
  'agenda_evento_inscricoes',
  'agenda_murais',
] as const;

export interface BaseSchema001Inspection {
  status: 'empty' | 'partial' | 'complete';
  existingTables: string[];
  missingTables: string[];
  existingEnums: string[];
  missingEnums: string[];
}

export async function inspectBaseSchema001(
  client: Pick<PoolClient, 'query'>,
  schemaName = 'public'
): Promise<BaseSchema001Inspection> {
  const [tablesRes, enumsRes] = await Promise.all([
    client.query<{ relname: string }>(
      `SELECT c.relname
       FROM pg_catalog.pg_class c
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1
         AND c.relkind = 'r'
         AND c.relname = ANY($2::text[])`,
      [schemaName, [...BASE_001_TABLES]]
    ),
    client.query<{ typname: string }>(
      `SELECT t.typname
       FROM pg_catalog.pg_type t
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = $1
         AND t.typtype = 'e'
         AND t.typname = ANY($2::text[])`,
      [schemaName, [...BASE_001_ENUMS]]
    ),
  ]);

  const existingTableSet = new Set(tablesRes.rows.map((r) => r.relname));
  const existingEnumSet = new Set(enumsRes.rows.map((r) => r.typname));

  const existingTables = BASE_001_TABLES.filter((t) => existingTableSet.has(t));
  const missingTables = BASE_001_TABLES.filter((t) => !existingTableSet.has(t));
  const existingEnums = BASE_001_ENUMS.filter((e) => existingEnumSet.has(e));
  const missingEnums = BASE_001_ENUMS.filter((e) => !existingEnumSet.has(e));

  const status: BaseSchema001Inspection['status'] =
    existingTables.length === 0 && existingEnums.length === 0
      ? 'empty'
      : missingTables.length === 0 && missingEnums.length === 0
      ? 'complete'
      : 'partial';

  return {
    status,
    existingTables,
    missingTables,
    existingEnums,
    missingEnums,
  };
}

export interface RunMigrationsOptions {
  migrationsDir?: string;
  schemaName?: string;
}

export async function runMigrations(options: RunMigrationsOptions = {}): Promise<void> {
  const migrationsDir = options.migrationsDir ?? path.resolve(__dirname, 'migrations');
  const schemaName = options.schemaName ?? 'public';

  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [
      MIGRATION_ADVISORY_LOCK_KEY_1,
      MIGRATION_ADVISORY_LOCK_KEY_2,
    ]);
    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    const appliedResult = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations'
    );
    const applied = new Set(appliedResult.rows.map((row) => row.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`[migrate] Ignorada (já aplicada): ${file}`);
        continue;
      }

      if (file === '001_init_global_schema.sql') {
        const baseline = await inspectBaseSchema001(client, schemaName);

        if (baseline.status === 'partial') {
          throw new Error(
            `[migrate] Schema base parcial/inconsistente detectado no schema "${schemaName}" antes de aplicar ${file}. ` +
              `Tabelas ausentes (${baseline.missingTables.length}): ${baseline.missingTables.join(', ') || 'nenhuma'}; ` +
              `Enums ausentes (${baseline.missingEnums.length}): ${baseline.missingEnums.join(', ') || 'nenhum'}.`
          );
        }

        if (baseline.status === 'complete') {
          if (process.env.BASELINE_EXISTING_DB === 'false') {
            throw new Error(
              `[migrate] Schema base completo encontrado em "${schemaName}", mas BASELINE_EXISTING_DB=false bloqueia o baseline implícito de ${file}. Defina BASELINE_EXISTING_DB=true para confirmar.`
            );
          }

          await client.query(
            'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
            [file]
          );
          console.log(
            `[migrate] Baseline verificado (${baseline.existingTables.length} tabelas e ${baseline.existingEnums.length} enums presentes) — marcada como aplicada: ${file}`
          );
          continue;
        }
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
          [file]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
      console.log(`[migrate] Aplicada com sucesso: ${file}`);
    }
  } finally {
    if (lockAcquired) {
      await client
        .query('SELECT pg_advisory_unlock($1, $2)', [
          MIGRATION_ADVISORY_LOCK_KEY_1,
          MIGRATION_ADVISORY_LOCK_KEY_2,
        ])
        .catch(() => {});
    }
    client.release();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log('[migrate] Concluído.');
    })
    .catch((error) => {
      console.error('[migrate] Erro ao executar migrations:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
