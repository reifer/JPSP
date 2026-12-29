import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { getDatePartsInSaoPaulo } from '../../../shared/utils/timezone';
import { ListPessoasQuery } from '../schemas/pessoa.schemas';

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

const SORT_WHITELIST: Record<string, string> = {
  codigo: 'p.codigo',
  nome_completo: 'p.nome_completo',
  nome_social: 'p.nome_social',
  cpf: 'p.cpf',
  email: 'p.email',
  telefone: 'p.telefone',
  telefone_2: 'p.telefone_2',
  data_nascimento: 'p.data_nascimento',
  idade: 'EXTRACT(YEAR FROM AGE(p.data_nascimento))',
  faixa_etaria: 'EXTRACT(YEAR FROM AGE(p.data_nascimento))',
  genero: 'p.genero',
  escolaridade: 'p.escolaridade',
  estado_civil: 'p.estado_civil',
  data_conversao: 'p.data_conversao',
  batizado: 'p.batizado',
  data_batismo: 'p.data_batismo',
  endereco_bairro: 'p.endereco_bairro',
  endereco_cidade: 'p.endereco_cidade',
  endereco_estado: 'p.endereco_estado',
  status: 'p.status',
  igreja_nome: "COALESCE(NULLIF(TRIM(il.nome_igreja), ''), il.nome_juventude)",
  created_at: 'p.created_at',
  updated_at: 'p.updated_at',
};

export interface PessoaRow {
  id: string;
  codigo: number;
  igreja_id: string | null;
  igreja_nome?: string;
  foto_url: string | null;
  nome_completo: string;
  nome_social: string | null;
  cpf: string | null;
  documento_2: string | null;
  email: string | null;
  telefone: string | null;
  telefone_2: string | null;
  data_nascimento: string | null;
  idade: number | null;
  faixa_etaria: string | null;
  genero: string;
  escolaridade: string;
  estado_civil: string;
  nome_conjuge: string | null;
  conjuge_convertido: boolean | null;
  conjuge_pessoa_id: string | null;
  data_conversao: string | null;
  batizado: boolean | null;
  data_batismo: string | null;
  local_batismo: string | null;
  endereco_logradouro: string | null;
  endereco_numero: string | null;
  endereco_bairro: string | null;
  endereco_cep: string | null;
  endereco_cidade: string | null;
  endereco_estado: string | null;
  endereco_pais: string | null;
  anotacoes_publicas: string | null;
  anotacoes_privadas?: string | null;
  sem_celula?: boolean;
  lgpd_consent: boolean;
  status: string;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
}

const FAIXA_ETARIA_SQL = `
  CASE
    WHEN p.data_nascimento IS NULL THEN NULL
    WHEN EXTRACT(YEAR FROM AGE(p.data_nascimento)) < 12 THEN 'CRIANCA'
    WHEN EXTRACT(YEAR FROM AGE(p.data_nascimento)) < 18 THEN 'ADOLESCENTE'
    WHEN EXTRACT(YEAR FROM AGE(p.data_nascimento)) < 30 THEN 'JOVEM'
    WHEN EXTRACT(YEAR FROM AGE(p.data_nascimento)) < 60 THEN 'ADULTO'
    ELSE 'IDOSO'
  END
`;

export async function listPessoas(params: {
  query: ListPessoasQuery;
  tenantIgrejaId: string | null;
  allowedCelulaIds?: string[];
  isLiderCelulaOnly: boolean;
}) {
  const { query, tenantIgrejaId, allowedCelulaIds, isLiderCelulaOnly } = params;
  const baseConditions: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (query.status === 'INATIVO') {
    baseConditions.push(`p.status = 'INATIVO'`);
  } else {
    baseConditions.push(`p.deleted_at IS NULL`);
    baseConditions.push(`p.status = $${idx++}::status_pessoa_enum`);
    values.push(query.status);
  }

  const targetIgrejaId = tenantIgrejaId ?? query.igrejaId ?? query.igrejaIdFilter ?? null;
  if (targetIgrejaId) {
    baseConditions.push(`p.igreja_id = $${idx++}`);
    values.push(targetIgrejaId);
  }

  if (query.categoria) {
    const catMap: Record<string, string> = {
      PASTOR: 'Pastor',
      LIDER: 'Líder',
      MEMBRO: 'Membro',
      TESOUREIRO: 'Tesoureiro',
    };
    const catName = catMap[query.categoria.toUpperCase()] ?? query.categoria;
    baseConditions.push(
      `EXISTS (
         SELECT 1
         FROM pessoa_categoria_vinculos pcv
         INNER JOIN pessoa_categorias pc ON pc.id = pcv.categoria_id
         WHERE pcv.pessoa_id = p.id
           AND pc.deleted_at IS NULL
           AND LOWER(pc.nome) = LOWER($${idx++})
       )`
    );
    values.push(catName);
  }

  if (isLiderCelulaOnly) {
    const celulas = allowedCelulaIds && allowedCelulaIds.length > 0 ? allowedCelulaIds : ['00000000-0000-0000-0000-000000000000'];
    baseConditions.push(
      `EXISTS (SELECT 1 FROM celula_membros cm WHERE cm.pessoa_id = p.id AND cm.ativo = TRUE AND cm.celula_id = ANY($${idx++}::uuid[]))`
    );
    values.push(celulas);
  }

  if (query.q) {
    baseConditions.push(
      `(p.nome_completo ILIKE $${idx} OR p.email ILIKE $${idx} OR p.telefone ILIKE $${idx} OR p.cpf ILIKE $${idx})`
    );
    values.push(`%${query.q}%`);
    idx++;
  }

  if (query.genero && query.genero.length > 0) {
    baseConditions.push(`p.genero::text = ANY($${idx++}::text[])`);
    values.push(query.genero);
  }

  if (query.estadoCivil && query.estadoCivil.length > 0) {
    baseConditions.push(`p.estado_civil::text = ANY($${idx++}::text[])`);
    values.push(query.estadoCivil);
  }

  if (query.escolaridade && query.escolaridade.length > 0) {
    baseConditions.push(`p.escolaridade::text = ANY($${idx++}::text[])`);
    values.push(query.escolaridade);
  }

  if (query.batizado !== undefined) {
    baseConditions.push(`p.batizado = $${idx++}`);
    values.push(query.batizado);
  }

  if (query.categoriaIds && query.categoriaIds.length > 0) {
    baseConditions.push(
      `EXISTS (SELECT 1 FROM pessoa_categoria_vinculos pcv WHERE pcv.pessoa_id = p.id AND pcv.categoria_id = ANY($${idx++}::uuid[]))`
    );
    values.push(query.categoriaIds);
  }

  if (query.cargoIds && query.cargoIds.length > 0) {
    baseConditions.push(
      `EXISTS (SELECT 1 FROM pessoa_cargo_vinculos pcrv WHERE pcrv.pessoa_id = p.id AND pcrv.cargo_id = ANY($${idx++}::uuid[]))`
    );
    values.push(query.cargoIds);
  }

  if (query.faixaEtaria && query.faixaEtaria.length > 0) {
    baseConditions.push(`(${FAIXA_ETARIA_SQL}) = ANY($${idx++}::text[])`);
    values.push(query.faixaEtaria);
  }

  const whereSql = baseConditions.length > 0 ? `WHERE ${baseConditions.join(' AND ')}` : '';
  const sortCol = SORT_WHITELIST[query.sortBy] ?? 'p.nome_completo';
  const sortDir = query.sortDir === 'desc' ? 'DESC' : 'ASC';
  const offset = (query.page - 1) * query.perPage;

  const dataValues = [...values, query.perPage, offset];

  const [rowsRes, countRes, countsStatusRes] = await Promise.all([
    pool.query<PessoaRow>(
      `SELECT
         p.*,
         COALESCE(NULLIF(TRIM(il.nome_igreja), ''), il.nome_juventude) AS igreja_nome,
         EXTRACT(YEAR FROM AGE(p.data_nascimento))::int AS idade,
         ${FAIXA_ETARIA_SQL} AS faixa_etaria
       FROM pessoas p
       INNER JOIN igrejas_locais il ON il.id = p.igreja_id
       ${whereSql}
       ORDER BY ${sortCol} ${sortDir} NULLS LAST, p.nome_completo ASC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      dataValues
    ),
    pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM pessoas p ${whereSql}`,
      values
    ),
    pool.query<{ status: string; total: string }>(
      `SELECT status::text AS status, COUNT(*)::text AS total
       FROM pessoas p
       WHERE ($1::uuid IS NULL OR p.igreja_id = $1)
         AND (p.deleted_at IS NULL OR p.status = 'INATIVO')
       GROUP BY status`,
      [targetIgrejaId]
    ),
  ]);

  const countsByStatus: Record<string, number> = {
    ATIVO: 0,
    INATIVO: 0,
    VISITANTE: 0,
    PENDENTE_REVISAO: 0,
  };
  for (const r of countsStatusRes.rows) {
    countsByStatus[r.status] = Number(r.total);
  }

  const total = Number(countRes.rows[0]?.total ?? '0');

  return {
    data: rowsRes.rows,
    meta: {
      total,
      page: query.page,
      perPage: query.perPage,
      totalPages: Math.max(1, Math.ceil(total / query.perPage)),
      countsByStatus,
    },
  };
}

export async function findPessoaById(id: string, client?: PoolClient): Promise<PessoaRow | null> {
  const db = client ?? pool;
  const res = await db.query<PessoaRow>(
    `SELECT
       p.*,
       COALESCE(NULLIF(TRIM(il.nome_igreja), ''), il.nome_juventude, 'Presbitério') AS igreja_nome,
       EXTRACT(YEAR FROM AGE(p.data_nascimento))::int AS idade,
       ${FAIXA_ETARIA_SQL} AS faixa_etaria
     FROM pessoas p
     LEFT JOIN igrejas_locais il ON il.id = p.igreja_id
     WHERE p.id = $1
     LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function isPessoaInCelulas(pessoaId: string, celulaIds: string[]): Promise<boolean> {
  if (celulaIds.length === 0) return false;
  const res = await pool.query(
    `SELECT 1 FROM celula_membros WHERE pessoa_id = $1 AND celula_id = ANY($2::uuid[]) AND ativo = TRUE LIMIT 1`,
    [pessoaId, celulaIds]
  );
  return (res.rowCount ?? 0) > 0;
}

export async function findPessoaByCpfGlobal(
  cpf: string,
  excludePessoaId?: string
): Promise<{
  id: string;
  igreja_id: string | null;
  igreja_nome: string;
  status: string;
  deleted_at: Date | null;
} | null> {
  const res = await pool.query<{
    id: string;
    igreja_id: string | null;
    igreja_nome: string;
    status: string;
    deleted_at: Date | null;
  }>(
    `SELECT p.id, p.igreja_id, COALESCE(NULLIF(TRIM(il.nome_igreja), ''), il.nome_juventude, 'Presbitério') AS igreja_nome,
            p.status::text AS status, p.deleted_at
     FROM pessoas p
     LEFT JOIN igrejas_locais il ON il.id = p.igreja_id
     WHERE p.cpf = $1 AND ($2::uuid IS NULL OR p.id <> $2)
     LIMIT 1`,
    [cpf, excludePessoaId ?? null]
  );
  return res.rows[0] ?? null;
}

export async function findPossiveisDuplicatas(params: {
  igrejaId: string;
  nomeCompleto: string;
  email?: string | null;
  telefone?: string | null;
  excludePessoaId?: string | null;
  excludePendentes?: boolean;
}) {
  const res = await pool.query<{
    id: string;
    nome_completo: string;
    email: string | null;
    telefone: string | null;
    status: string;
  }>(
    `SELECT id, nome_completo, email, telefone, status::text AS status
     FROM pessoas
     WHERE igreja_id = $1 AND deleted_at IS NULL
       AND ($5::uuid IS NULL OR id <> $5)
       AND ($6::boolean IS FALSE OR status <> 'PENDENTE_REVISAO')
       AND (
         LOWER(nome_completo) = LOWER($2)
         OR ($3::text IS NOT NULL AND LOWER(email) = LOWER($3))
         OR ($4::text IS NOT NULL AND telefone = $4)
       )
     LIMIT 5`,
    [
      params.igrejaId,
      params.nomeCompleto,
      params.email ?? null,
      params.telefone ?? null,
      params.excludePessoaId ?? null,
      Boolean(params.excludePendentes),
    ]
  );
  return res.rows;
}

export async function createPessoaRecord(
  client: PoolClient,
  data: Record<string, unknown>
): Promise<PessoaRow> {
  const res = await client.query<PessoaRow>(
    `INSERT INTO pessoas (
       igreja_id, foto_url, nome_completo, nome_social, cpf, documento_2,
       email, telefone, telefone_2, data_nascimento, genero, escolaridade,
       estado_civil, nome_conjuge, conjuge_convertido, conjuge_pessoa_id,
       data_conversao, batizado, data_batismo, local_batismo,
       endereco_logradouro, endereco_numero, endereco_bairro, endereco_cep,
       endereco_cidade, endereco_estado, endereco_pais,
       anotacoes_publicas, anotacoes_privadas, sem_celula, lgpd_consent, status
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10, $11::genero_pessoa_enum, $12::escolaridade_enum,
       $13::estado_civil_enum, $14, $15, $16,
       $17, $18, $19, $20,
       $21, $22, $23, $24,
       $25, $26, $27,
       $28, $29, $30, $31, $32::status_pessoa_enum
     )
     RETURNING *`,
    [
      data.igreja_id,
      data.foto_url ?? null,
      data.nome_completo,
      data.nome_social ?? null,
      data.cpf ?? null,
      data.documento_2 ?? null,
      normalizeEmail(data.email),
      data.telefone ?? null,
      data.telefone_2 ?? null,
      data.data_nascimento ?? null,
      data.genero ?? 'NAO_INFORMADO',
      data.escolaridade ?? 'NENHUM',
      data.estado_civil ?? 'SOLTEIRO',
      data.nome_conjuge ?? null,
      data.conjuge_convertido ?? null,
      data.conjuge_pessoa_id ?? null,
      data.data_conversao ?? null,
      data.batizado ?? null,
      data.data_batismo ?? null,
      data.local_batismo ?? null,
      data.endereco_logradouro ?? null,
      data.endereco_numero ?? null,
      data.endereco_bairro ?? null,
      data.endereco_cep ?? null,
      data.endereco_cidade ?? 'São Paulo',
      data.endereco_estado ?? 'São Paulo',
      data.endereco_pais ?? 'Brazil',
      data.anotacoes_publicas ?? null,
      data.anotacoes_privadas ?? null,
      Boolean(data.sem_celula ?? false),
      data.lgpd_consent ?? true,
      data.status ?? 'ATIVO',
    ]
  );
  return res.rows[0]!;
}

export async function updatePessoaRecord(
  client: PoolClient,
  id: string,
  data: Record<string, unknown>
): Promise<PessoaRow | null> {
  const allowedCols = [
    'foto_url', 'nome_completo', 'nome_social', 'cpf', 'documento_2',
    'email', 'telefone', 'telefone_2', 'data_nascimento', 'genero',
    'escolaridade', 'estado_civil', 'nome_conjuge', 'conjuge_convertido', 'conjuge_pessoa_id',
    'data_conversao', 'batizado', 'data_batismo', 'local_batismo',
    'endereco_logradouro', 'endereco_numero', 'endereco_bairro', 'endereco_cep',
    'endereco_cidade', 'endereco_estado', 'endereco_pais',
    'anotacoes_publicas', 'anotacoes_privadas', 'status',
  ];

  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  for (const col of allowedCols) {
    if (data[col] !== undefined) {
      if (col === 'genero') fields.push(`${col} = $${idx++}::genero_pessoa_enum`);
      else if (col === 'escolaridade') fields.push(`${col} = $${idx++}::escolaridade_enum`);
      else if (col === 'estado_civil') fields.push(`${col} = $${idx++}::estado_civil_enum`);
      else if (col === 'status') fields.push(`${col} = $${idx++}::status_pessoa_enum`);
      else fields.push(`${col} = $${idx++}`);
      values.push(col === 'email' ? normalizeEmail(data[col]) : data[col]);
    }
  }

  let updatedRow: PessoaRow | null = null;
  if (fields.length === 0) {
    const existing = await client.query<PessoaRow>(`SELECT * FROM pessoas WHERE id = $1`, [id]);
    updatedRow = existing.rows[0] ?? null;
  } else {
    fields.push(`updated_at = NOW()`);
    values.push(id);

    const res = await client.query<PessoaRow>(
      `UPDATE pessoas SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values
    );
    updatedRow = res.rows[0] ?? null;
  }

  if (updatedRow && data.email !== undefined) {
    const normalizedEmail = normalizeEmail(data.email);
    const linkedUserRes = await client.query<{ id: string; email_login: string }>(
      `SELECT id, email_login FROM usuarios WHERE pessoa_id = $1 FOR UPDATE`,
      [id]
    );
    const linkedUser = linkedUserRes.rows[0];
    if (linkedUser) {
      if (normalizedEmail === null) {
        throw new AppError(
          400,
          'Não é permitido remover o e-mail de uma pessoa que possui conta de acesso vinculada.',
          'EMAIL_REQUIRED_FOR_USER'
        );
      }
      if (linkedUser.email_login.trim().toLowerCase() !== normalizedEmail) {
        const dupEmailRes = await client.query<{ id: string }>(
          `SELECT id FROM usuarios WHERE LOWER(TRIM(email_login)) = $1 AND id <> $2 LIMIT 1`,
          [normalizedEmail, linkedUser.id]
        );
        if (dupEmailRes.rows[0]) {
          throw new AppError(409, 'E-mail já utilizado por outro usuário.', 'EMAIL_ALREADY_IN_USE');
        }
        try {
          await client.query(
            `UPDATE usuarios SET email_login = $2, updated_at = NOW() WHERE id = $1`,
            [linkedUser.id, normalizedEmail]
          );
        } catch (err) {
          if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === '23505') {
            throw new AppError(409, 'E-mail já utilizado por outro usuário.', 'EMAIL_ALREADY_IN_USE');
          }
          throw err;
        }
      }
    }
  }

  return updatedRow;
}

export async function archiveOrRestorePessoa(
  client: PoolClient,
  id: string,
  arquivar: boolean,
  targetStatus?: 'ATIVO' | 'VISITANTE' | 'PENDENTE_REVISAO'
): Promise<PessoaRow | null> {
  const currentRes = await client.query<{
    id: string;
    igreja_id: string | null;
    status: string;
  }>(`SELECT id, igreja_id, status::text AS status FROM pessoas WHERE id = $1 FOR UPDATE`, [id]);
  const current = currentRes.rows[0];
  if (!current) return null;

  if (arquivar) {
    const res = await client.query<PessoaRow>(
      `UPDATE pessoas
       SET deleted_at = NOW(),
           status = 'INATIVO'::status_pessoa_enum,
           sem_celula = TRUE,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    await client.query(
      `UPDATE celula_membros
       SET ativo = FALSE, data_saida = COALESCE(data_saida, CURRENT_DATE)
       WHERE pessoa_id = $1 AND ativo = TRUE`,
      [id]
    );

    await client.query(
      `UPDATE igreja_designacoes
       SET ativo = FALSE, revogado_em = NOW()
       WHERE pessoa_id = $1 AND ativo = TRUE`,
      [id]
    );

    const userRes = await client.query<{ id: string }>(
      `UPDATE usuarios
       SET ativo = FALSE,
           versao_token = versao_token + 1,
           updated_at = NOW()
       WHERE pessoa_id = $1
       RETURNING id`,
      [id]
    );
    const usuarioId = userRes.rows[0]?.id;
    if (usuarioId) {
      await client.query(
        `UPDATE usuario_papeis SET ativo = FALSE WHERE usuario_id = $1 AND ativo = TRUE`,
        [usuarioId]
      );
      await client.query(
        `UPDATE push_subscriptions SET ativo = FALSE, updated_at = NOW() WHERE usuario_id = $1 AND ativo = TRUE`,
        [usuarioId]
      );
    }

    return res.rows[0] ?? null;
  }

  let restoredStatus: 'ATIVO' | 'VISITANTE' | 'PENDENTE_REVISAO' = 'ATIVO';
  if (targetStatus) {
    restoredStatus = targetStatus;
  } else if (current.status === 'VISITANTE' || current.status === 'PENDENTE_REVISAO') {
    restoredStatus = current.status;
  } else {
    const lastAuditRes = await client.query<{ prev_status: string | null }>(
      `SELECT dados_anteriores->>'status' AS prev_status
       FROM audit_logs
       WHERE entidade = 'pessoas'
         AND entidade_id = $1
         AND acao IN ('ARCHIVE', 'DEACTIVATE')
       ORDER BY created_at DESC
       LIMIT 1`,
      [id]
    );
    const prevStatus = lastAuditRes.rows[0]?.prev_status;
    if (prevStatus === 'VISITANTE' || prevStatus === 'PENDENTE_REVISAO') {
      restoredStatus = prevStatus;
    }
  }

  const res = await client.query<PessoaRow>(
    `UPDATE pessoas
     SET deleted_at = NULL,
         status = $2::status_pessoa_enum,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, restoredStatus]
  );

  const userRes = await client.query<{ id: string }>(
    `UPDATE usuarios
     SET ativo = TRUE, updated_at = NOW()
     WHERE pessoa_id = $1
     RETURNING id`,
    [id]
  );
  const usuarioId = userRes.rows[0]?.id;
  if (usuarioId && current.igreja_id) {
    const activeRoleRes = await client.query<{ id: string }>(
      `SELECT id FROM usuario_papeis WHERE usuario_id = $1 AND ativo = TRUE LIMIT 1`,
      [usuarioId]
    );
    if (!activeRoleRes.rows[0]) {
      await client.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo)
         SELECT $1, p.id, NULL, $2, NULL, TRUE
         FROM papeis p
         WHERE p.codigo = 'MEMBRO'
         ON CONFLICT DO NOTHING`,
        [usuarioId, current.igreja_id]
      );
    }
  }

  return res.rows[0] ?? null;
}

export async function findPessoaOperationalHistory(
  client: PoolClient,
  pessoaId: string
): Promise<string[]> {
  const res = await client.query<{
    has_presencas: boolean;
    has_visitas: boolean;
    has_transacoes: boolean;
    has_matriculas: boolean;
    has_acompanhamentos: boolean;
    has_transferencias: boolean;
    has_inscricoes: boolean;
  }>(
    `SELECT
       EXISTS (SELECT 1 FROM celula_reuniao_presencas WHERE pessoa_id = $1) AS has_presencas,
       EXISTS (SELECT 1 FROM celula_reuniao_visitantes WHERE pessoa_id = $1) AS has_visitas,
       EXISTS (SELECT 1 FROM financeiro_transacoes WHERE pessoa_id = $1) AS has_transacoes,
       EXISTS (SELECT 1 FROM ensino_turma_matriculas WHERE pessoa_id = $1) AS has_matriculas,
       EXISTS (SELECT 1 FROM ensino_acompanhamento_participantes WHERE pessoa_id = $1) AS has_acompanhamentos,
       EXISTS (SELECT 1 FROM pessoa_transferencias WHERE pessoa_id = $1) AS has_transferencias,
       EXISTS (SELECT 1 FROM agenda_evento_inscricoes WHERE pessoa_id = $1) AS has_inscricoes`,
    [pessoaId]
  );
  const row = res.rows[0];
  if (!row) return [];

  const vinculos: string[] = [];
  if (row.has_presencas) vinculos.push('celula_reuniao_presencas');
  if (row.has_visitas) vinculos.push('celula_reuniao_visitantes');
  if (row.has_transacoes) vinculos.push('financeiro_transacoes');
  if (row.has_matriculas) vinculos.push('ensino_turma_matriculas');
  if (row.has_acompanhamentos) vinculos.push('ensino_acompanhamento_participantes');
  if (row.has_transferencias) vinculos.push('pessoa_transferencias');
  if (row.has_inscricoes) vinculos.push('agenda_evento_inscricoes');
  return vinculos;
}

export async function isLastActiveAdminGlobal(client: PoolClient, pessoaId: string): Promise<boolean> {
  const targetRes = await client.query<{ is_global: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM usuarios u
       INNER JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
       INNER JOIN papeis pa ON pa.id = up.papel_id AND pa.codigo = 'ADMIN_GLOBAL'
       WHERE u.pessoa_id = $1 AND u.ativo = TRUE
     ) AS is_global`,
    [pessoaId]
  );
  if (!targetRes.rows[0]?.is_global) return false;

  const othersRes = await client.query<{ total: string }>(
    `SELECT COUNT(DISTINCT u.id)::text AS total
     FROM usuarios u
     INNER JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
     INNER JOIN papeis pa ON pa.id = up.papel_id AND pa.codigo = 'ADMIN_GLOBAL'
     WHERE u.ativo = TRUE AND u.pessoa_id <> $1`,
    [pessoaId]
  );
  return Number(othersRes.rows[0]?.total ?? '0') === 0;
}

export async function hardDeletePessoa(client: PoolClient, id: string): Promise<void> {
  await client.query(`SELECT id FROM pessoas WHERE id = $1 FOR UPDATE`, [id]);

  const vinculos = await findPessoaOperationalHistory(client, id);
  if (vinculos.length > 0) {
    throw new AppError(
      409,
      'Não é permitido excluir definitivamente uma pessoa que possui histórico operacional. Utilize o arquivamento do cadastro.',
      'PERSON_HAS_OPERATIONAL_HISTORY',
      { vinculos_historicos: vinculos }
    );
  }

  // 1. Remover usuário vinculado (ON DELETE RESTRICT em usuarios.pessoa_id; cascateia usuario_papeis, push e notificações)
  await client.query(`DELETE FROM usuarios WHERE pessoa_id = $1`, [id]);
  // 2. Remover pessoa somente sem histórico operacional (preservando ON DELETE RESTRICT em pessoa_transferencias)
  await client.query(`DELETE FROM pessoas WHERE id = $1`, [id]);
}

export async function listAniversariantes(params: {
  tenantIgrejaId: string | null;
  allowedCelulaIds?: string[];
  isLiderCelulaOnly: boolean;
  mes?: number;
  page: number;
  perPage: number;
}) {
  const targetMes = params.mes ?? getDatePartsInSaoPaulo().month;
  const offset = (params.page - 1) * params.perPage;
  const celulaFilter = params.isLiderCelulaOnly
    ? `AND EXISTS (SELECT 1 FROM celula_membros cm WHERE cm.pessoa_id = p.id AND cm.ativo = TRUE AND cm.celula_id = ANY($3::uuid[]))`
    : '';

  const baseParams = [
    params.tenantIgrejaId,
    targetMes,
    ...(params.isLiderCelulaOnly ? [params.allowedCelulaIds ?? []] : []),
  ];

  const [itemsRes, monthsRes] = await Promise.all([
    pool.query(
      `SELECT p.id, p.nome_completo, p.foto_url, p.data_nascimento, p.telefone, p.email,
              COALESCE(NULLIF(TRIM(il.nome_igreja), ''), il.nome_juventude) AS igreja_nome,
              EXTRACT(DAY FROM p.data_nascimento)::int AS dia
       FROM pessoas p
       INNER JOIN igrejas_locais il ON il.id = p.igreja_id
       WHERE p.deleted_at IS NULL AND p.status = 'ATIVO' AND p.data_nascimento IS NOT NULL
         AND ($1::uuid IS NULL OR p.igreja_id = $1)
         AND EXTRACT(MONTH FROM p.data_nascimento) = $2
         ${celulaFilter}
       ORDER BY dia ASC, p.nome_completo ASC
       LIMIT ${params.perPage} OFFSET ${offset}`,
      baseParams
    ),
    pool.query<{ mes: number; total: string }>(
      `SELECT EXTRACT(MONTH FROM p.data_nascimento)::int AS mes, COUNT(*)::text AS total
       FROM pessoas p
       WHERE p.deleted_at IS NULL AND p.status = 'ATIVO' AND p.data_nascimento IS NOT NULL
         AND ($1::uuid IS NULL OR p.igreja_id = $1)
       GROUP BY mes
       ORDER BY mes ASC`,
      [params.tenantIgrejaId]
    ),
  ]);

  return {
    data: itemsRes.rows,
    mes: targetMes,
    contadores_mensais: monthsRes.rows.map((r) => ({ mes: r.mes, total: Number(r.total) })),
  };
}

export async function getRelatorioAnalitico(
  tipo: string,
  tenantIgrejaId: string | null
): Promise<Array<{ label: string; total: number }>> {
  let sql = '';
  switch (tipo) {
    case 'cargos':
      sql = `SELECT COALESCE(pc.nome, 'Sem cargo') AS label, COUNT(*)::int AS total
             FROM pessoas p
             LEFT JOIN pessoa_cargo_vinculos pcv ON pcv.pessoa_id = p.id
             LEFT JOIN pessoa_cargos pc ON pc.id = pcv.cargo_id
             WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
    case 'campos_adicionais':
      sql = `SELECT pca.rotulo AS label, COUNT(pv.id)::int AS total
             FROM pessoa_campos_adicionais pca
             LEFT JOIN pessoa_valores_campos_adicionais pv ON pv.campo_id = pca.id
             LEFT JOIN pessoas p ON p.id = pv.pessoa_id AND p.deleted_at IS NULL
             WHERE pca.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1 OR p.id IS NULL)
             GROUP BY pca.rotulo ORDER BY total DESC`;
      break;
    case 'faixa_etaria':
      sql = `SELECT COALESCE(${FAIXA_ETARIA_SQL}, 'NAO_INFORMADA') AS label, COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
    case 'aniversarios':
      sql = `SELECT TO_CHAR(p.data_nascimento, 'MM') AS label, COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND p.data_nascimento IS NOT NULL
               AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY label ASC`;
      break;
    case 'sexo':
      sql = `SELECT p.genero::text AS label, COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
    case 'estado_civil':
      sql = `SELECT p.estado_civil::text AS label, COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
    case 'batismo':
      sql = `SELECT CASE WHEN p.batizado = TRUE THEN 'Batizado' WHEN p.batizado = FALSE THEN 'Não batizado' ELSE 'Não informado' END AS label,
                    COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
    case 'data_conversao':
      sql = `SELECT COALESCE(TO_CHAR(p.data_conversao, 'YYYY'), 'Não informado') AS label, COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY label DESC`;
      break;
    case 'bairro':
      sql = `SELECT COALESCE(NULLIF(TRIM(p.endereco_bairro), ''), 'Não informado') AS label, COUNT(*)::int AS total
             FROM pessoas p WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
    case 'permissoes':
    default:
      sql = `SELECT COALESCE(pa.codigo, 'SEM_ACESSO') AS label, COUNT(DISTINCT p.id)::int AS total
             FROM pessoas p
             LEFT JOIN usuarios u ON u.pessoa_id = p.id
             LEFT JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
             LEFT JOIN papeis pa ON pa.id = up.papel_id
             WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.igreja_id = $1)
             GROUP BY label ORDER BY total DESC`;
      break;
  }

  const res = await pool.query<{ label: string; total: number }>(sql, [tenantIgrejaId]);
  return res.rows;
}

export async function listHistoricoPessoas(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT al.id, al.usuario_id, u.email_login, al.igreja_id, al.entidade, al.entidade_id,
            al.acao, al.dados_anteriores, al.dados_novos, al.ip_address, al.created_at
     FROM audit_logs al
     LEFT JOIN usuarios u ON u.id = al.usuario_id
     WHERE al.entidade = 'pessoas'
       AND ($1::uuid IS NULL OR al.igreja_id = $1)
     ORDER BY al.created_at DESC
     LIMIT 100`,
    [tenantIgrejaId]
  );
  return res.rows;
}
