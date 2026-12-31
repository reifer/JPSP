import { PoolClient } from 'pg';
import { pool } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import {
  CreateReuniaoCelulaInput,
  MetricasReunioesQuery,
  UpdateReuniaoCelulaInput,
} from '../schemas/celula.schemas';

export async function assertReuniaoReferenciasSameTenant(
  client: PoolClient,
  igrejaId: string,
  params: {
    presencaPessoaIds?: string[];
    visitantePessoaIds?: string[];
    estudoId?: string | null;
  }
): Promise<void> {
  const uniquePessoaIds = Array.from(
    new Set([...(params.presencaPessoaIds ?? []), ...(params.visitantePessoaIds ?? [])])
  );
  if (uniquePessoaIds.length > 0) {
    const res = await client.query<{
      id: string;
      igreja_id: string | null;
      deleted_at: Date | null;
    }>(
      `SELECT id, igreja_id, deleted_at FROM pessoas WHERE id = ANY($1::uuid[])`,
      [uniquePessoaIds]
    );
    if (res.rows.length !== uniquePessoaIds.length || res.rows.some((r) => r.deleted_at !== null)) {
      throw new AppError(
        404,
        'Uma ou mais pessoas informadas na reunião não foram encontradas.',
        'NOT_FOUND'
      );
    }
    if (res.rows.some((r) => r.igreja_id !== igrejaId)) {
      throw new AppError(
        403,
        'Não é permitido vincular presença ou visitante de outra igreja na reunião.',
        'FORBIDDEN_TENANT'
      );
    }
  }

  if (params.estudoId) {
    const estRes = await client.query<{ id: string; escopo: string; igreja_id: string | null }>(
      `SELECT id, escopo::text AS escopo, igreja_id
       FROM ensino_estudos
       WHERE id = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [params.estudoId]
    );
    const estudo = estRes.rows[0];
    if (!estudo) {
      throw new AppError(404, 'Estudo informado não encontrado.', 'NOT_FOUND');
    }
    if (estudo.escopo === 'LOCAL' && estudo.igreja_id !== igrejaId) {
      throw new AppError(403, 'Estudo informado pertence a outra igreja.', 'FORBIDDEN_TENANT');
    }
  }
}

export async function listReunioesByCelula(celulaId: string, membroPessoaId?: string | null) {
  const res = await pool.query(
    `SELECT cr.id, cr.codigo, cr.celula_id, cr.data_reuniao::text AS data_reuniao, cr.tema,
            cr.estudo_id, ee.titulo AS estudo_titulo,
            cr.valor_total::float8 AS valor_total, cr.qtd_visitantes, cr.created_at,
            cr.recepcao_descricao, cr.recepcao_nota,
            cr.quebra_gelo_descricao, cr.quebra_gelo_nota,
            cr.musica_descricao, cr.musica_nota,
            cr.mensagem_descricao, cr.mensagem_nota,
            cr.comunhao_descricao, cr.comunhao_nota,
            cr.avaliacao_grupo_nota, cr.avaliacao_lider_nota,
            cr.nota_geral, cr.observacoes,
            (SELECT COUNT(*)::int FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id AND crp.presente = TRUE) AS total_presentes,
            (SELECT COUNT(*)::int FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id) AS total_chamados,
            ((SELECT COUNT(*)::int FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id AND crp.presente = TRUE) + cr.qtd_visitantes) AS total_geral,
            COALESCE(
              (SELECT json_agg(json_build_object('pessoa_id', crp.pessoa_id, 'presente', crp.presente))
               FROM celula_reuniao_presencas crp
               WHERE crp.reuniao_id = cr.id),
              '[]'::json
            ) AS presencas,
            COALESCE(
              (SELECT json_agg(json_build_object('id', crv.id, 'codigo', crv.codigo, 'nome', crv.nome, 'contato', crv.contato, 'pessoa_id', crv.pessoa_id) ORDER BY crv.created_at ASC)
               FROM celula_reuniao_visitantes crv
               WHERE crv.reuniao_id = cr.id),
              '[]'::json
            ) AS visitantes
            ${
              membroPessoaId
                ? `, (SELECT crp.presente FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id AND crp.pessoa_id = $2 LIMIT 1) AS minha_presenca`
                : ''
            }
     FROM celula_reunioes cr
     LEFT JOIN ensino_estudos ee ON ee.id = cr.estudo_id AND ee.deleted_at IS NULL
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
  const visitantesList = params.input.visitantes ?? [];
  await assertReuniaoReferenciasSameTenant(client, params.igrejaId, {
    presencaPessoaIds: params.input.presencas.map((p) => p.pessoa_id),
    visitantePessoaIds: visitantesList
      .map((v) => v.pessoa_id)
      .filter((id): id is string => Boolean(id)),
    estudoId: params.input.estudo_id ?? null,
  });

  const qtdVisitantesConsolidada = Math.max(
    visitantesList.length,
    params.input.qtd_visitantes ?? 0
  );
  const valorTotal = params.input.valor_total ?? 0;

  const reuniaoRes = await client.query<{
    id: string;
    codigo: number;
    data_reuniao: string;
    tema: string | null;
    valor_total: number;
    qtd_visitantes: number;
  }>(
    `INSERT INTO celula_reunioes (
       igreja_id, celula_id, data_reuniao, tema, estudo_id, valor_total, qtd_visitantes, registrado_por_usuario_id,
       recepcao_descricao, recepcao_nota, quebra_gelo_descricao, quebra_gelo_nota,
       musica_descricao, musica_nota, mensagem_descricao, mensagem_nota,
       comunhao_descricao, comunhao_nota, avaliacao_grupo_nota, avaliacao_lider_nota,
       nota_geral, observacoes
     )
     VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
     RETURNING id, codigo, data_reuniao::text, tema, estudo_id, valor_total::float8 AS valor_total, qtd_visitantes,
               recepcao_descricao, recepcao_nota, quebra_gelo_descricao, quebra_gelo_nota,
               musica_descricao, musica_nota, mensagem_descricao, mensagem_nota,
               comunhao_descricao, comunhao_nota, avaliacao_grupo_nota, avaliacao_lider_nota,
               nota_geral, observacoes`,
    [
      params.igrejaId,
      params.celulaId,
      params.input.data_reuniao,
      params.input.tema ?? null,
      params.input.estudo_id ?? null,
      valorTotal,
      qtdVisitantesConsolidada,
      params.registradoPorUsuarioId,
      params.input.recepcao_descricao ?? null,
      params.input.recepcao_nota ?? null,
      params.input.quebra_gelo_descricao ?? null,
      params.input.quebra_gelo_nota ?? null,
      params.input.musica_descricao ?? null,
      params.input.musica_nota ?? null,
      params.input.mensagem_descricao ?? null,
      params.input.mensagem_nota ?? null,
      params.input.comunhao_descricao ?? null,
      params.input.comunhao_nota ?? null,
      params.input.avaliacao_grupo_nota ?? null,
      params.input.avaliacao_lider_nota ?? null,
      params.input.nota_geral ?? null,
      params.input.observacoes ?? null,
    ]
  );
  const reuniao = reuniaoRes.rows[0]!;

  if (visitantesList.length > 0) {
    for (const v of visitantesList) {
      await client.query(
        `INSERT INTO celula_reuniao_visitantes (reuniao_id, nome, contato, pessoa_id)
         VALUES ($1, $2, $3, $4)`,
        [reuniao.id, v.nome, v.contato ?? null, v.pessoa_id ?? null]
      );
    }
  }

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

  await syncCelulaUltimaReuniao(client, params.celulaId, { reactivateInativo: true });

  return reuniao;
}

export async function syncCelulaUltimaReuniao(
  client: PoolClient,
  celulaId: string,
  options?: { forceActive?: boolean; reactivateInativo?: boolean }
): Promise<void> {
  await client.query(
    `WITH max_reuniao AS (
       SELECT MAX(cr.data_reuniao) AS max_data
       FROM celula_reunioes cr
       WHERE cr.celula_id = $1
         AND (
           cr.estudo_id IS NULL
           OR cr.nota_geral IS NOT NULL
           OR cr.offline_local_id IS NOT NULL
           OR EXISTS (SELECT 1 FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id)
           OR EXISTS (SELECT 1 FROM celula_reuniao_visitantes crv WHERE crv.reuniao_id = cr.id)
         )
     )
     UPDATE celulas c
     SET ultima_reuniao_em = CASE
           WHEN mr.max_data IS NOT NULL THEN (mr.max_data::timestamp AT TIME ZONE 'America/Sao_Paulo')
           ELSE c.ultima_reuniao_em
         END,
         status = CASE
           WHEN $2::boolean AND c.status != 'ARQUIVADO' THEN 'ATIVO'::status_celula_enum
           WHEN $3::boolean AND c.status = 'INATIVO' THEN 'ATIVO'::status_celula_enum
           ELSE c.status
         END,
         updated_at = NOW()
     FROM max_reuniao mr
     WHERE c.id = $1`,
    [celulaId, Boolean(options?.forceActive), Boolean(options?.reactivateInativo)]
  );
}

export async function updateReuniaoWithPresencas(
  client: PoolClient,
  reuniaoId: string,
  celulaId: string,
  igrejaId: string,
  input: UpdateReuniaoCelulaInput
) {
  await assertReuniaoReferenciasSameTenant(client, igrejaId, {
    presencaPessoaIds: input.presencas?.map((p) => p.pessoa_id) ?? [],
    visitantePessoaIds: (input.visitantes ?? [])
      .map((v) => v.pessoa_id)
      .filter((id): id is string => Boolean(id)),
    estudoId: input.estudo_id ?? null,
  });

  const hasVisitantesArray = input.visitantes !== undefined;
  const qtdVisitantesParam = hasVisitantesArray
    ? Math.max(input.visitantes!.length, input.qtd_visitantes ?? 0)
    : (input.qtd_visitantes ?? null);

  const hasTema = input.tema !== undefined;
  const res = await client.query(
    `UPDATE celula_reunioes
     SET tema = CASE WHEN $23::boolean THEN $3 ELSE tema END,
         valor_total = COALESCE($4, valor_total),
         qtd_visitantes = CASE
           WHEN $24::boolean THEN $5::integer
           WHEN $5::integer IS NOT NULL THEN GREATEST(
             $5::integer,
             (SELECT COUNT(*)::int FROM celula_reuniao_visitantes WHERE reuniao_id = $1)
           )
           ELSE qtd_visitantes
         END,
         data_reuniao = COALESCE($6::date, data_reuniao),
         estudo_id = CASE WHEN $7::boolean THEN $8::uuid ELSE estudo_id END,
         recepcao_descricao = COALESCE($9, recepcao_descricao),
         recepcao_nota = COALESCE($10, recepcao_nota),
         quebra_gelo_descricao = COALESCE($11, quebra_gelo_descricao),
         quebra_gelo_nota = COALESCE($12, quebra_gelo_nota),
         musica_descricao = COALESCE($13, musica_descricao),
         musica_nota = COALESCE($14, musica_nota),
         mensagem_descricao = COALESCE($15, mensagem_descricao),
         mensagem_nota = COALESCE($16, mensagem_nota),
         comunhao_descricao = COALESCE($17, comunhao_descricao),
         comunhao_nota = COALESCE($18, comunhao_nota),
         avaliacao_grupo_nota = COALESCE($19, avaliacao_grupo_nota),
         avaliacao_lider_nota = COALESCE($20, avaliacao_lider_nota),
         nota_geral = COALESCE($21, nota_geral),
         observacoes = COALESCE($22, observacoes),
         updated_at = NOW()
     WHERE id = $1 AND celula_id = $2
     RETURNING id, codigo, data_reuniao::text AS data_reuniao, tema, estudo_id, valor_total::float8 AS valor_total, qtd_visitantes,
               recepcao_descricao, recepcao_nota, quebra_gelo_descricao, quebra_gelo_nota,
               musica_descricao, musica_nota, mensagem_descricao, mensagem_nota,
               comunhao_descricao, comunhao_nota, avaliacao_grupo_nota, avaliacao_lider_nota,
               nota_geral, observacoes`,
    [
      reuniaoId,
      celulaId,
      input.tema ?? null,
      input.valor_total ?? null,
      qtdVisitantesParam,
      input.data_reuniao ?? null,
      input.estudo_id !== undefined,
      input.estudo_id ?? null,
      input.recepcao_descricao ?? null,
      input.recepcao_nota ?? null,
      input.quebra_gelo_descricao ?? null,
      input.quebra_gelo_nota ?? null,
      input.musica_descricao ?? null,
      input.musica_nota ?? null,
      input.mensagem_descricao ?? null,
      input.mensagem_nota ?? null,
      input.comunhao_descricao ?? null,
      input.comunhao_nota ?? null,
      input.avaliacao_grupo_nota ?? null,
      input.avaliacao_lider_nota ?? null,
      input.nota_geral ?? null,
      input.observacoes ?? null,
      hasTema,
      hasVisitantesArray,
    ]
  );

  if (!res.rows[0]) return null;

  if (hasVisitantesArray) {
    await client.query(`DELETE FROM celula_reuniao_visitantes WHERE reuniao_id = $1`, [reuniaoId]);
    for (const v of input.visitantes!) {
      await client.query(
        `INSERT INTO celula_reuniao_visitantes (reuniao_id, nome, contato, pessoa_id)
         VALUES ($1, $2, $3, $4)`,
        [reuniaoId, v.nome, v.contato ?? null, v.pessoa_id ?? null]
      );
    }
  }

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

  await syncCelulaUltimaReuniao(client, celulaId, { reactivateInativo: true });

  return res.rows[0];
}

export async function getMetricasReunioesByCelula(
  celulaId: string,
  query: MetricasReunioesQuery
) {
  const conditions = ['cr.celula_id = $1'];
  const values: unknown[] = [celulaId];
  let idx = 2;

  if (query.data_inicio) {
    conditions.push(`cr.data_reuniao >= $${idx++}::date`);
    values.push(query.data_inicio);
  }
  if (query.data_fim) {
    conditions.push(`cr.data_reuniao <= $${idx++}::date`);
    values.push(query.data_fim);
  }

  const res = await pool.query<{
    reuniao_id: string;
    data_reuniao: string;
    participantes: number;
    visitantes: number;
  }>(
    `SELECT cr.id AS reuniao_id,
            cr.data_reuniao::text AS data_reuniao,
            (SELECT COUNT(*)::int FROM celula_reuniao_presencas crp WHERE crp.reuniao_id = cr.id AND crp.presente = TRUE) AS participantes,
            cr.qtd_visitantes AS visitantes
     FROM celula_reunioes cr
     WHERE ${conditions.join(' AND ')}
     ORDER BY cr.data_reuniao ASC, cr.created_at ASC`,
    values
  );

  const serie = res.rows.map((r) => ({
    reuniao_id: r.reuniao_id,
    data_reuniao: r.data_reuniao,
    participantes: Number(r.participantes),
    visitantes: Number(r.visitantes),
    total: Number(r.participantes) + Number(r.visitantes),
  }));

  const totais = serie.reduce(
    (acc, item) => ({
      participantes: acc.participantes + item.participantes,
      visitantes: acc.visitantes + item.visitantes,
      total: acc.total + item.total,
    }),
    { participantes: 0, visitantes: 0, total: 0 }
  );

  return { serie, totais };
}
