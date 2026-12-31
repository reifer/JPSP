import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import {
  CreateAgendaCategoriaInput,
  CreateAtividadeInput,
  UpdateAgendaCategoriaInput,
  UpdateAtividadeInput,
} from '../schemas/agenda.schemas';

export async function listCategorias(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, cor_hex, created_at
     FROM agenda_categorias
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
     ORDER BY escopo ASC, nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function findCategoriaById(id: string) {
  const res = await pool.query(
    `SELECT * FROM agenda_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createCategoria(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    input: CreateAgendaCategoriaInput;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO agenda_categorias (escopo, presbiterio_id, igreja_id, nome, cor_hex)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.nome,
      params.input.cor_hex ?? '#1E3A8A',
    ]
  );
  return res.rows[0]!;
}

export async function updateCategoria(
  id: string,
  input: UpdateAgendaCategoriaInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const hasCorHex = input.cor_hex !== undefined;
  const res = await db.query(
    `UPDATE agenda_categorias
     SET nome = COALESCE($2, nome),
         cor_hex = CASE WHEN $3::boolean THEN $4 ELSE cor_hex END
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id, input.nome ?? null, hasCorHex, input.cor_hex ?? null]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteCategoria(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE agenda_categorias SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listAtividadesHibridas(params: {
  tenantIgrejaId: string | null;
  categoriaId?: string;
}) {
  const catFilter = params.categoriaId ? `AND a.categoria_id = $2` : '';
  const values: unknown[] = [params.tenantIgrejaId];
  if (params.categoriaId) values.push(params.categoriaId);

  const res = await pool.query(
    `SELECT a.*, ac.nome AS categoria_nome, ac.cor_hex AS categoria_cor
     FROM agenda_atividades a
     LEFT JOIN agenda_categorias ac ON ac.id = a.categoria_id
     WHERE a.deleted_at IS NULL
       AND (a.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR a.igreja_id = $1))
       ${catFilter}
     ORDER BY a.inicio_em ASC`,
    values
  );
  return res.rows;
}

export async function listExcecoesByAtividadeIds(atividadeIds: string[]) {
  if (atividadeIds.length === 0) return [];
  const res = await pool.query(
    `SELECT * FROM agenda_atividade_excecoes WHERE atividade_id = ANY($1::uuid[])`,
    [atividadeIds]
  );
  return res.rows;
}

export async function findAtividadeById(id: string) {
  const res = await pool.query(
    `SELECT * FROM agenda_atividades WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createAtividade(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    input: CreateAtividadeInput;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO agenda_atividades (
       escopo, presbiterio_id, igreja_id, celula_id, categoria_id,
       titulo, inicio_em, fim_em, dia_inteiro, rrule, local, descricao
     ) VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9, $10, $11, $12)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.celula_id ?? null,
      params.input.categoria_id ?? null,
      params.input.titulo,
      params.input.inicio_em,
      params.input.fim_em,
      params.input.dia_inteiro,
      params.input.rrule ?? null,
      params.input.local ?? null,
      params.input.descricao ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateAtividade(
  client: PoolClient,
  id: string,
  input: UpdateAtividadeInput
) {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  const cols: Array<[keyof UpdateAtividadeInput, string, string?]> = [
    ['titulo', 'titulo'],
    ['categoria_id', 'categoria_id', 'uuid'],
    ['celula_id', 'celula_id', 'uuid'],
    ['inicio_em', 'inicio_em', 'timestamptz'],
    ['fim_em', 'fim_em', 'timestamptz'],
    ['dia_inteiro', 'dia_inteiro', 'boolean'],
    ['rrule', 'rrule'],
    ['local', 'local'],
    ['descricao', 'descricao'],
  ];

  for (const [key, col, cast] of cols) {
    if (input[key] !== undefined) {
      fields.push(`${col} = $${idx++}${cast ? `::${cast}` : ''}`);
      values.push(input[key]);
    }
  }

  if (fields.length === 0) {
    const existing = await client.query(
      `SELECT * FROM agenda_atividades WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [id]
    );
    return existing.rows[0] ?? null;
  }

  fields.push(`updated_at = NOW()`);
  values.push(id);

  const res = await client.query(
    `UPDATE agenda_atividades
     SET ${fields.join(', ')}
     WHERE id = $${idx} AND deleted_at IS NULL
     RETURNING *`,
    values
  );
  return res.rows[0] ?? null;
}

export async function upsertExcecaoAtividade(
  params: {
    atividadeId: string;
    dataOriginal: string;
    cancelada: boolean;
    novoInicioEm?: string | null;
    novoFimEm?: string | null;
    novoLocal?: string | null;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO agenda_atividade_excecoes (
       atividade_id, data_ocorrencia_original, cancelada, novo_inicio_em, novo_fim_em, novo_local
     ) VALUES ($1, $2::timestamptz, $3, $4::timestamptz, $5::timestamptz, $6)
     ON CONFLICT (atividade_id, data_ocorrencia_original) DO UPDATE SET
       cancelada = EXCLUDED.cancelada,
       novo_inicio_em = EXCLUDED.novo_inicio_em,
       novo_fim_em = EXCLUDED.novo_fim_em,
       novo_local = EXCLUDED.novo_local
     RETURNING *`,
    [
      params.atividadeId,
      params.dataOriginal,
      params.cancelada,
      params.novoInicioEm ?? null,
      params.novoFimEm ?? null,
      params.novoLocal ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function softDeleteAtividade(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE agenda_atividades SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function listAtividadesPublicasParaIcs(params: {
  tenantIgrejaId: string | null;
  apenasPresbiterio?: boolean;
  inicio: string;
  fim: string;
  categoriaId?: string;
}) {
  const scopeFilter = params.apenasPresbiterio
    ? `a.escopo = 'PRESBITERIO'`
    : `(a.escopo = 'PRESBITERIO' OR a.igreja_id = $1)`;
  const values: unknown[] = params.apenasPresbiterio
    ? [params.inicio, params.fim]
    : [params.tenantIgrejaId, params.inicio, params.fim];
  const inicioIdx = params.apenasPresbiterio ? 1 : 2;
  const fimIdx = params.apenasPresbiterio ? 2 : 3;

  let catFilter = '';
  if (params.categoriaId) {
    values.push(params.categoriaId);
    catFilter = `AND a.categoria_id = $${values.length}`;
  }

  const res = await pool.query(
    `SELECT a.*, ac.nome AS categoria_nome, ac.cor_hex AS categoria_cor
     FROM agenda_atividades a
     LEFT JOIN agenda_categorias ac ON ac.id = a.categoria_id
     WHERE a.deleted_at IS NULL
       AND a.celula_id IS NULL
       AND (a.categoria_id IS NULL OR ac.deleted_at IS NULL)
       AND ${scopeFilter}
       AND (a.rrule IS NOT NULL OR (a.fim_em >= $${inicioIdx}::timestamptz AND a.inicio_em <= $${fimIdx}::timestamptz))
       ${catFilter}
     ORDER BY a.inicio_em ASC`,
    values
  );
  return res.rows;
}

export async function listEventosPublicadosNoPeriodo(params: {
  tenantIgrejaId: string | null;
  apenasPresbiterio?: boolean;
  inicio: string;
  fim: string;
}) {
  if (params.apenasPresbiterio) {
    const res = await pool.query(
      `SELECT id, escopo, titulo, inicio_em, fim_em, local_nome
       FROM agenda_eventos
       WHERE deleted_at IS NULL
         AND status = 'PUBLICADO'
         AND escopo = 'PRESBITERIO'
         AND inicio_em BETWEEN $1::timestamptz AND $2::timestamptz
       ORDER BY inicio_em ASC`,
      [params.inicio, params.fim]
    );
    return res.rows;
  }

  const res = await pool.query(
    `SELECT id, escopo, titulo, inicio_em, fim_em, local_nome
     FROM agenda_eventos
     WHERE deleted_at IS NULL
       AND status = 'PUBLICADO'
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
       AND inicio_em BETWEEN $2::timestamptz AND $3::timestamptz
     ORDER BY inicio_em ASC`,
    [params.tenantIgrejaId, params.inicio, params.fim]
  );
  return res.rows;
}

export async function listCelulasAtivasParaCalendario(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT id, nome, dia_semana, horario, bairro
     FROM celulas
     WHERE deleted_at IS NULL AND status = 'ATIVO'
       AND ($1::uuid IS NULL OR igreja_id = $1)`,
    [tenantIgrejaId]
  );
  return res.rows;
}
