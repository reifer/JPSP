import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { FinanceiroScope } from '../financeiro-scope';
import {
  CreateCategoriaFinanceiraInput,
  CreateCentroCustoInput,
  CreateContaInput,
  CreateContatoCategoriaInput,
  CreateContatoInput,
  UpdateCategoriaFinanceiraInput,
  UpdateCentroCustoInput,
  UpdateContaInput,
  UpdateContatoInput,
} from '../schemas/financeiro.schemas';

function scopeWhere(scope: FinanceiroScope, alias = ''): { clause: string; params: unknown[] } {
  const prefix = alias ? `${alias}.` : '';
  if (scope.escopo === 'PRESBITERIO') {
    return {
      clause: `${prefix}escopo = 'PRESBITERIO' AND ${prefix}presbiterio_id = $1 AND ${prefix}igreja_id IS NULL`,
      params: [scope.presbiterioId],
    };
  }
  return {
    clause: `${prefix}escopo = 'LOCAL' AND ${prefix}igreja_id = $1`,
    params: [scope.igrejaId],
  };
}

function handlePgUniqueError(err: unknown, message: string): never {
  const pgErr = err as { code?: string };
  if (pgErr?.code === '23505') {
    throw new AppError(409, message, 'CONFLICT');
  }
  throw err;
}

export interface ContaComSaldoRow {
  id: string;
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterio_id: string | null;
  igreja_id: string | null;
  nome: string;
  descricao: string | null;
  saldo_inicial: string;
  saldo_atual: string;
  created_at: string;
  updated_at: string;
}

export async function listContasComSaldo(scope: FinanceiroScope): Promise<ContaComSaldoRow[]> {
  const sw = scopeWhere(scope, 'c');
  const res = await pool.query<ContaComSaldoRow>(
    `SELECT
       c.id, c.escopo, c.presbiterio_id, c.igreja_id, c.nome, c.descricao,
       c.saldo_inicial::text,
       (
         c.saldo_inicial
         + COALESCE(SUM(CASE WHEN t.tipo IN ('RECEITA', 'TRANSF_RECEBIDA') AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)
         - COALESCE(SUM(CASE WHEN t.tipo IN ('DESPESA', 'TRANSF_ENVIADA') AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)
       )::numeric(15,2)::text AS saldo_atual,
       c.created_at, c.updated_at
     FROM financeiro_contas c
     LEFT JOIN financeiro_transacoes t ON t.conta_id = c.id AND t.deleted_at IS NULL
     WHERE ${sw.clause} AND c.deleted_at IS NULL
     GROUP BY c.id
     ORDER BY c.nome ASC`,
    sw.params
  );
  return res.rows;
}

export async function findContaByIdRaw(id: string) {
  const res = await pool.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    nome: string;
    descricao: string | null;
    saldo_inicial: string;
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, descricao, saldo_inicial::text
     FROM financeiro_contas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createConta(
  scope: FinanceiroScope,
  input: CreateContaInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO financeiro_contas (escopo, presbiterio_id, igreja_id, nome, descricao, saldo_inicial)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, escopo, presbiterio_id, igreja_id, nome, descricao, saldo_inicial::text, created_at, updated_at`,
    [scope.escopo, scope.presbiterioId, scope.igrejaId, input.nome, input.descricao ?? null, input.saldo_inicial]
  );
  return res.rows[0];
}

export async function updateConta(
  id: string,
  input: UpdateContaInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE financeiro_contas
     SET nome = COALESCE($2, nome),
         descricao = CASE WHEN $3::boolean THEN $4 ELSE descricao END,
         saldo_inicial = COALESCE($5, saldo_inicial),
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id, escopo, presbiterio_id, igreja_id, nome, descricao, saldo_inicial::text, created_at, updated_at`,
    [id, input.nome ?? null, input.descricao !== undefined, input.descricao ?? null, input.saldo_inicial ?? null]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteConta(id: string, client?: PoolClient) {
  const db = client ?? pool;
  await db.query(`UPDATE financeiro_contas SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
}

// --- Categorias ---
export async function listCategorias(scope: FinanceiroScope, tipo?: 'RECEITA' | 'DESPESA') {
  const sw = scopeWhere(scope);
  const params: unknown[] = [...sw.params];
  let extra = '';
  if (tipo) {
    params.push(tipo);
    extra = ` AND tipo = $${params.length}`;
  }
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, descricao, tipo, created_at, updated_at
     FROM financeiro_categorias
     WHERE ${sw.clause} AND deleted_at IS NULL ${extra}
     ORDER BY tipo ASC, nome ASC`,
    params
  );
  return res.rows;
}

export async function findCategoriaByIdRaw(id: string) {
  const res = await pool.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    nome: string;
    descricao: string | null;
    tipo: 'RECEITA' | 'DESPESA';
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, descricao, tipo
     FROM financeiro_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createCategoria(
  scope: FinanceiroScope,
  input: CreateCategoriaFinanceiraInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  try {
    const res = await db.query(
      `INSERT INTO financeiro_categorias (escopo, presbiterio_id, igreja_id, nome, descricao, tipo)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, escopo, presbiterio_id, igreja_id, nome, descricao, tipo, created_at, updated_at`,
      [scope.escopo, scope.presbiterioId, scope.igrejaId, input.nome, input.descricao ?? null, input.tipo]
    );
    return res.rows[0];
  } catch (err) {
    handlePgUniqueError(err, 'Já existe uma categoria financeira com este nome e tipo.');
  }
}

export async function updateCategoria(
  id: string,
  input: UpdateCategoriaFinanceiraInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  try {
    const res = await db.query(
      `UPDATE financeiro_categorias
       SET nome = COALESCE($2, nome),
           descricao = CASE WHEN $3::boolean THEN $4 ELSE descricao END,
           tipo = COALESCE($5, tipo),
           updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id, escopo, presbiterio_id, igreja_id, nome, descricao, tipo, created_at, updated_at`,
      [id, input.nome ?? null, input.descricao !== undefined, input.descricao ?? null, input.tipo ?? null]
    );
    return res.rows[0] ?? null;
  } catch (err) {
    handlePgUniqueError(err, 'Já existe uma categoria financeira com este nome e tipo.');
  }
}

export async function softDeleteCategoria(id: string, client?: PoolClient) {
  const db = client ?? pool;
  await db.query(`UPDATE financeiro_categorias SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
}

// --- Centros de Custos ---
export async function listCentrosCustos(scope: FinanceiroScope) {
  const sw = scopeWhere(scope);
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, descricao, created_at, updated_at
     FROM financeiro_centros_custos
     WHERE ${sw.clause} AND deleted_at IS NULL
     ORDER BY nome ASC`,
    sw.params
  );
  return res.rows;
}

export async function findCentroCustoByIdRaw(id: string) {
  const res = await pool.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    nome: string;
    descricao: string | null;
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, descricao
     FROM financeiro_centros_custos WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createCentroCusto(
  scope: FinanceiroScope,
  input: CreateCentroCustoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  try {
    const res = await db.query(
      `INSERT INTO financeiro_centros_custos (escopo, presbiterio_id, igreja_id, nome, descricao)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, escopo, presbiterio_id, igreja_id, nome, descricao, created_at, updated_at`,
      [scope.escopo, scope.presbiterioId, scope.igrejaId, input.nome, input.descricao ?? null]
    );
    return res.rows[0];
  } catch (err) {
    handlePgUniqueError(err, 'Já existe um centro de custo com este nome.');
  }
}

export async function updateCentroCusto(
  id: string,
  input: UpdateCentroCustoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  try {
    const res = await db.query(
      `UPDATE financeiro_centros_custos
       SET nome = COALESCE($2, nome),
           descricao = CASE WHEN $3::boolean THEN $4 ELSE descricao END,
           updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id, escopo, presbiterio_id, igreja_id, nome, descricao, created_at, updated_at`,
      [id, input.nome ?? null, input.descricao !== undefined, input.descricao ?? null]
    );
    return res.rows[0] ?? null;
  } catch (err) {
    handlePgUniqueError(err, 'Já existe um centro de custo com este nome.');
  }
}

export async function softDeleteCentroCusto(id: string, client?: PoolClient) {
  const db = client ?? pool;
  await db.query(`UPDATE financeiro_centros_custos SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
}

// --- Contatos e Categorias de Contatos ---
export async function listContatoCategorias(scope: FinanceiroScope) {
  const sw = scopeWhere(scope);
  const res = await pool.query(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, created_at
     FROM financeiro_contato_categorias
     WHERE ${sw.clause} AND deleted_at IS NULL
     ORDER BY nome ASC`,
    sw.params
  );
  return res.rows;
}

export async function findContatoCategoriaByIdRaw(id: string) {
  const res = await pool.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    nome: string;
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome
     FROM financeiro_contato_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createContatoCategoria(
  scope: FinanceiroScope,
  input: CreateContatoCategoriaInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO financeiro_contato_categorias (escopo, presbiterio_id, igreja_id, nome)
     VALUES ($1, $2, $3, $4)
     RETURNING id, escopo, presbiterio_id, igreja_id, nome, created_at`,
    [scope.escopo, scope.presbiterioId, scope.igrejaId, input.nome]
  );
  return res.rows[0];
}

export async function listContatos(scope: FinanceiroScope, categoriaId?: string) {
  const sw = scopeWhere(scope, 'c');
  const params: unknown[] = [...sw.params];
  let extra = '';
  if (categoriaId) {
    params.push(categoriaId);
    extra = ` AND c.categoria_id = $${params.length}`;
  }
  const res = await pool.query(
    `SELECT c.id, c.escopo, c.presbiterio_id, c.igreja_id, c.categoria_id,
            cc.nome AS categoria_nome, c.tipo_pessoa, c.nome, c.email,
            c.telefone_1, c.telefone_2, c.anotacoes, c.created_at, c.updated_at
     FROM financeiro_contatos c
     LEFT JOIN financeiro_contato_categorias cc ON cc.id = c.categoria_id AND cc.deleted_at IS NULL
     WHERE ${sw.clause} AND c.deleted_at IS NULL ${extra}
     ORDER BY c.nome ASC`,
    params
  );
  return res.rows;
}

export async function findContatoByIdRaw(id: string) {
  const res = await pool.query<{
    id: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    nome: string;
    tipo_pessoa: 'PF' | 'PJ';
  }>(
    `SELECT id, escopo, presbiterio_id, igreja_id, nome, tipo_pessoa
     FROM financeiro_contatos WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createContato(
  scope: FinanceiroScope,
  input: CreateContatoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO financeiro_contatos (
       escopo, presbiterio_id, igreja_id, categoria_id, tipo_pessoa,
       nome, email, telefone_1, telefone_2, anotacoes
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      scope.escopo,
      scope.presbiterioId,
      scope.igrejaId,
      input.categoria_id ?? null,
      input.tipo_pessoa,
      input.nome,
      input.email || null,
      input.telefone_1 ?? null,
      input.telefone_2 ?? null,
      input.anotacoes ?? null,
    ]
  );
  return res.rows[0];
}

export async function updateContato(
  id: string,
  input: UpdateContatoInput,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE financeiro_contatos
     SET categoria_id = CASE WHEN $2::boolean THEN $3 ELSE categoria_id END,
         tipo_pessoa = COALESCE($4, tipo_pessoa),
         nome = COALESCE($5, nome),
         email = CASE WHEN $6::boolean THEN $7 ELSE email END,
         telefone_1 = CASE WHEN $8::boolean THEN $9 ELSE telefone_1 END,
         telefone_2 = CASE WHEN $10::boolean THEN $11 ELSE telefone_2 END,
         anotacoes = CASE WHEN $12::boolean THEN $13 ELSE anotacoes END,
         updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING *`,
    [
      id,
      input.categoria_id !== undefined,
      input.categoria_id ?? null,
      input.tipo_pessoa ?? null,
      input.nome ?? null,
      input.email !== undefined,
      input.email || null,
      input.telefone_1 !== undefined,
      input.telefone_1 ?? null,
      input.telefone_2 !== undefined,
      input.telefone_2 ?? null,
      input.anotacoes !== undefined,
      input.anotacoes ?? null,
    ]
  );
  return res.rows[0] ?? null;
}

export async function softDeleteContato(id: string, client?: PoolClient) {
  const db = client ?? pool;
  await db.query(`UPDATE financeiro_contatos SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
}
