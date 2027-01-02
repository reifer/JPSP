import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { CreateEventoInput, UpdateEventoInput } from '../schemas/agenda.schemas';

export async function listEventos(params: {
  tenantIgrejaId: string | null;
  status?: string;
  onlyPublished: boolean;
}) {
  const conditions = [
    `e.deleted_at IS NULL`,
    `(e.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR e.igreja_id = $1))`,
  ];
  const values: unknown[] = [params.tenantIgrejaId];
  let idx = 2;

  if (params.onlyPublished) {
    conditions.push(`e.status = 'PUBLICADO'`);
  } else if (params.status) {
    conditions.push(`e.status = $${idx++}::status_evento_enum`);
    values.push(params.status);
  }

  const res = await pool.query(
    `SELECT e.*,
            (SELECT COUNT(*)::int FROM agenda_evento_inscricoes i WHERE i.evento_id = e.id AND i.status_inscricao IN ('PENDENTE', 'CONFIRMADA')) AS vagas_ocupadas,
            (SELECT COUNT(*)::int FROM agenda_evento_inscricoes i WHERE i.evento_id = e.id AND i.checkin_em IS NOT NULL) AS total_checkins
     FROM agenda_eventos e
     WHERE ${conditions.join(' AND ')}
     ORDER BY e.inicio_em DESC`,
    values
  );
  return res.rows;
}

export async function findEventoById(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `SELECT e.*,
            (SELECT COUNT(*)::int FROM agenda_evento_inscricoes i WHERE i.evento_id = e.id AND i.status_inscricao IN ('PENDENTE', 'CONFIRMADA')) AS vagas_ocupadas,
            (SELECT COUNT(*)::int FROM agenda_evento_inscricoes i WHERE i.evento_id = e.id AND i.checkin_em IS NOT NULL) AS total_checkins
     FROM agenda_eventos e
     WHERE e.id = $1 AND e.deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function findMinhaInscricaoByEvento(eventoId: string, pessoaId: string) {
  const res = await pool.query<{
    id: string;
    evento_id: string;
    igreja_id: string;
    pessoa_id: string;
    status_inscricao: string;
    codigo_checkin: string;
    checkin_em: string | null;
  }>(
    `SELECT i.id, i.evento_id, i.igreja_id, i.pessoa_id,
            i.status_inscricao::text AS status_inscricao,
            i.codigo_checkin, i.checkin_em
     FROM agenda_evento_inscricoes i
     WHERE i.evento_id = $1 AND i.pessoa_id = $2 AND i.status_inscricao <> 'CANCELADA'
     ORDER BY i.created_at DESC
     LIMIT 1`,
    [eventoId, pessoaId]
  );
  return res.rows[0] ?? null;
}

export async function findEventoForUpdate(client: PoolClient, id: string) {
  const res = await client.query(
    `SELECT * FROM agenda_eventos WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function countVagasOcupadas(client: PoolClient, eventoId: string): Promise<number> {
  const res = await client.query<{ total: string }>(
    `SELECT COUNT(*)::text AS total
     FROM agenda_evento_inscricoes
     WHERE evento_id = $1 AND status_inscricao IN ('PENDENTE', 'CONFIRMADA')`,
    [eventoId]
  );
  return Number(res.rows[0]?.total ?? '0');
}

export async function createEvento(
  client: PoolClient,
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    eventoOrigemId?: string | null;
    input: CreateEventoInput;
  }
) {
  const res = await client.query(
    `INSERT INTO agenda_eventos (
       escopo, presbiterio_id, igreja_id, evento_origem_id, centro_custo_id,
       titulo, descricao, inicio_em, fim_em, local_nome, pago, valor_inscricao, status, limite_vagas
     ) VALUES (
       $1::escopo_recurso_enum, $2, $3, $4, $5,
       $6, $7, $8::timestamptz, $9::timestamptz, $10, $11, $12, $13::status_evento_enum, $14
     )
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.eventoOrigemId ?? null,
      params.input.centro_custo_id ?? null,
      params.input.titulo,
      params.input.descricao ?? null,
      params.input.inicio_em,
      params.input.fim_em ?? null,
      params.input.local_nome ?? null,
      params.input.pago,
      params.input.valor_inscricao,
      params.input.status,
      params.input.limite_vagas ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function updateEvento(
  client: PoolClient,
  id: string,
  input: UpdateEventoInput
) {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  const cols: Array<[keyof UpdateEventoInput, string, string?]> = [
    ['titulo', 'titulo'],
    ['descricao', 'descricao'],
    ['inicio_em', 'inicio_em', 'timestamptz'],
    ['fim_em', 'fim_em', 'timestamptz'],
    ['local_nome', 'local_nome'],
    ['centro_custo_id', 'centro_custo_id'],
    ['pago', 'pago'],
    ['valor_inscricao', 'valor_inscricao'],
    ['limite_vagas', 'limite_vagas'],
    ['status', 'status', 'status_evento_enum'],
  ];

  for (const [key, col, cast] of cols) {
    if (input[key] !== undefined) {
      fields.push(`${col} = $${idx++}${cast ? `::${cast}` : ''}`);
      values.push(input[key]);
    }
  }

  if (fields.length === 0) return findEventoById(id, client);

  fields.push(`updated_at = NOW()`);
  values.push(id);

  const res = await client.query(
    `UPDATE agenda_eventos SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL RETURNING *`,
    values
  );
  return res.rows[0] ?? null;
}

export async function softDeleteEvento(client: PoolClient, id: string) {
  const res = await client.query(
    `UPDATE agenda_eventos
     SET deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createInscricao(
  client: PoolClient,
  params: {
    eventoId: string;
    igrejaId: string;
    pessoaId: string | null;
    visitanteNome?: string | null;
    visitanteEmail?: string | null;
    visitanteTelefone?: string | null;
    statusInscricao: 'PENDENTE' | 'CONFIRMADA' | 'LISTA_ESPERA';
    codigoCheckin: string;
  }
) {
  const res = await client.query(
    `INSERT INTO agenda_evento_inscricoes (
       evento_id, igreja_id, pessoa_id, visitante_nome, visitante_email,
       visitante_telefone, status_inscricao, codigo_checkin
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::status_inscricao_enum, $8)
     RETURNING *`,
    [
      params.eventoId,
      params.igrejaId,
      params.pessoaId,
      params.visitanteNome ?? null,
      params.visitanteEmail ?? null,
      params.visitanteTelefone ?? null,
      params.statusInscricao,
      params.codigoCheckin,
    ]
  );
  return res.rows[0]!;
}

export async function listInscricoesByEvento(
  eventoId: string,
  tenantIgrejaId: string | null
) {
  const res = await pool.query(
    `SELECT i.*, p.nome_completo, p.email, p.telefone, il.nome_juventude AS igreja_nome
     FROM agenda_evento_inscricoes i
     LEFT JOIN pessoas p ON p.id = i.pessoa_id
     INNER JOIN igrejas_locais il ON il.id = i.igreja_id
     WHERE i.evento_id = $1
       AND ($2::uuid IS NULL OR i.igreja_id = $2)
     ORDER BY i.created_at DESC`,
    [eventoId, tenantIgrejaId]
  );
  return res.rows;
}

export async function findInscricaoByIdForUpdate(
  client: PoolClient,
  eventoId: string,
  inscricaoId: string
) {
  const res = await client.query<{
    id: string;
    evento_id: string;
    igreja_id: string;
    pessoa_id: string | null;
    status_inscricao: string;
    evento_escopo: 'PRESBITERIO' | 'LOCAL';
    evento_igreja_id: string | null;
  }>(
    `SELECT i.*, e.escopo AS evento_escopo, e.igreja_id AS evento_igreja_id
     FROM agenda_evento_inscricoes i
     INNER JOIN agenda_eventos e ON e.id = i.evento_id AND e.deleted_at IS NULL
     WHERE i.id = $1 AND i.evento_id = $2
     FOR UPDATE OF i`,
    [inscricaoId, eventoId]
  );
  return res.rows[0] ?? null;
}

export async function cancelarInscricao(
  client: PoolClient,
  eventoId: string,
  inscricaoId: string
) {
  const res = await client.query(
    `UPDATE agenda_evento_inscricoes
     SET status_inscricao = 'CANCELADA', updated_at = NOW()
     WHERE id = $1 AND evento_id = $2 AND status_inscricao <> 'CANCELADA'
     RETURNING *`,
    [inscricaoId, eventoId]
  );
  return res.rows[0] ?? null;
}

export async function findInscricaoByCodigo(eventoId: string, codigoCheckin: string) {
  const res = await pool.query(
    `SELECT * FROM agenda_evento_inscricoes
     WHERE evento_id = $1 AND codigo_checkin = $2 AND status_inscricao <> 'CANCELADA'
     LIMIT 1`,
    [eventoId, codigoCheckin]
  );
  return res.rows[0] ?? null;
}

export async function marcarCheckin(
  params: {
    inscricaoId: string;
    checkinEm: string;
    usuarioId: string;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE agenda_evento_inscricoes
     SET checkin_em = $2::timestamptz,
         checkin_por_usuario_id = $3,
         updated_at = NOW()
     WHERE id = $1
       AND checkin_em IS NULL
       AND status_inscricao <> 'CANCELADA'
     RETURNING *`,
    [params.inscricaoId, params.checkinEm, params.usuarioId]
  );
  return res.rows[0] ?? null;
}
