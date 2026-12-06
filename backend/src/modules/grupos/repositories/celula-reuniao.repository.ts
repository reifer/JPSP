import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { CreateReuniaoCelulaInput, UpdateReuniaoCelulaInput } from '../schemas/celula.schemas';

export async function listReunioesByCelula(celulaId: string, membroPessoaId?: string | null) {
  const res = await pool.query(
    `SELECT cr.id, cr.celula_id, cr.data_reuniao, cr.tema, cr.qtd_visitantes, cr.created_at,
            (SELECT COUNT(*)::int FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id AND crp.presente = TRUE) AS total_presentes,
            (SELECT COUNT(*)::int FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id) AS total_chamados
            ${
              membroPessoaId
                ? `, (SELECT crp.presente FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id AND crp.pessoa_id = $2 LIMIT 1) AS minha_presenca`
                : ''
            }
     FROM celula_reunioes cr
     WHERE cr.celula_id = $1
     ORDER BY cr.data_reuniao DESC, cr.created_at DESC
     LIMIT 50`,
    membroPessoaId ? [celulaId, membroPessoaId] : [celulaId]
  );
  return res.rows;
}

export async function createReuniaoWithPresencas(
  client: PoolClient,
  params: {
    igrejaId: string;
    celulaId: string;
    registradoPorUsuarioId: string;
    input: CreateReuniaoCelulaInput;
  }
) {
  const reuniaoRes = await client.query<{
    id: string;
    data_reuniao: string;
    tema: string | null;
    qtd_visitantes: number;
  }>(
    `INSERT INTO celula_reunioes (igreja_id, celula_id, data_reuniao, tema, qtd_visitantes, registrado_por_usuario_id)
     VALUES ($1, $2, $3::date, $4, $5, $6)
     RETURNING id, data_reuniao::text, tema, qtd_visitantes`,
    [
      params.igrejaId,
      params.celulaId,
      params.input.data_reuniao,
      params.input.tema ?? null,
      params.input.qtd_visitantes,
      params.registradoPorUsuarioId,
    ]
  );
  const reuniao = reuniaoRes.rows[0]!;

  if (params.input.presencas.length > 0) {
    const pessoaIds = params.input.presencas.map((p) => p.pessoa_id);
    const presentes = params.input.presencas.map((p) => p.presente);
    await client.query(
      `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
       SELECT $1, pid, pres
       FROM UNNEST($2::uuid[], $3::boolean[]) AS t(pid, pres)
       ON CONFLICT (reuniao_id, pessoa_id) DO UPDATE SET presente = EXCLUDED.presente`,
      [reuniao.id, pessoaIds, presentes]
    );
  }

  // Atualiza ultima_reuniao_em e reativa célula INATIVO -> ATIVO atomicamente
  await client.query(
    `UPDATE celulas
     SET ultima_reuniao_em = GREATEST(COALESCE(ultima_reuniao_em, '1970-01-01'::timestamptz), $2::timestamptz),
         status = CASE WHEN status = 'INATIVO' THEN 'ATIVO'::status_celula_enum ELSE status END,
         updated_at = NOW()
     WHERE id = $1`,
    [params.celulaId, params.input.data_reuniao]
  );

  return reuniao;
}

export async function updateReuniaoWithPresencas(
  client: PoolClient,
  reuniaoId: string,
  celulaId: string,
  input: UpdateReuniaoCelulaInput
) {
  const res = await client.query(
    `UPDATE celula_reunioes
     SET tema = COALESCE($3, tema),
         qtd_visitantes = COALESCE($4, qtd_visitantes),
         data_reuniao = COALESCE($5::date, data_reuniao),
         updated_at = NOW()
     WHERE id = $1 AND celula_id = $2
     RETURNING *`,
    [reuniaoId, celulaId, input.tema ?? null, input.qtd_visitantes ?? null, input.data_reuniao ?? null]
  );

  if (!res.rows[0]) return null;

  if (input.presencas && input.presencas.length > 0) {
    const pessoaIds = input.presencas.map((p) => p.pessoa_id);
    const presentes = input.presencas.map((p) => p.presente);
    await client.query(
      `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
       SELECT $1, pid, pres
       FROM UNNEST($2::uuid[], $3::boolean[]) AS t(pid, pres)
       ON CONFLICT (reuniao_id, pessoa_id) DO UPDATE SET presente = EXCLUDED.presente`,
      [reuniaoId, pessoaIds, presentes]
    );
  }

  return res.rows[0];
}
