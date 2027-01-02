import { PoolClient } from 'pg';
import { pool, withTransaction } from '../../../config/database';
import {
  CreateEstudoCategoriaInput,
  CreateEstudoInput,
  EnsinoListQuery,
  UpdateEstudoInput,
} from '../schemas/ensino.schemas';

export async function listCategorias(tenantIgrejaId: string | null) {
  const res = await pool.query(
    `SELECT * FROM ensino_estudo_categorias
     WHERE deleted_at IS NULL
       AND (escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR igreja_id = $1))
     ORDER BY escopo ASC, nome ASC`,
    [tenantIgrejaId]
  );
  return res.rows;
}

export async function findCategoriaById(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `SELECT * FROM ensino_estudo_categorias WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  );
  return res.rows[0] ?? null;
}

export async function createCategoria(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    input: CreateEstudoCategoriaInput;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query(
    `INSERT INTO ensino_estudo_categorias (escopo, presbiterio_id, igreja_id, nome, descricao)
     VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.nome,
      params.input.descricao ?? null,
    ]
  );
  return res.rows[0]!;
}

export async function softDeleteCategoria(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE ensino_estudo_categorias SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}

const SORT_COLUMNS: Record<string, string> = {
  titulo: 'e.titulo',
  categoria: "COALESCE(ec.nome, '')",
  temporada_serie: "COALESCE(e.temporada_serie, '')",
  data_referencia: 'e.data_referencia',
  created_at: 'e.created_at',
};

export async function listEstudos(
  tenantIgrejaId: string | null,
  query: EnsinoListQuery,
  usuarioId?: string
) {
  const conditions = [
    `e.deleted_at IS NULL`,
    `(e.escopo = 'PRESBITERIO' OR ($1::uuid IS NULL OR e.igreja_id = $1))`,
  ];
  const values: unknown[] = [tenantIgrejaId];
  let idx = 2;

  if (query.q) {
    conditions.push(
      `(e.titulo ILIKE $${idx} OR COALESCE(e.temporada_serie, '') ILIKE $${idx} OR COALESCE(e.texto_biblico, '') ILIKE $${idx})`
    );
    values.push(`%${query.q}%`);
    idx++;
  }
  if (query.escopo) {
    conditions.push(`e.escopo = $${idx++}::escopo_recurso_enum`);
    values.push(query.escopo);
  }
  if (query.categoria_id) {
    conditions.push(`e.categoria_id = $${idx++}`);
    values.push(query.categoria_id);
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const offset = (query.page - 1) * query.per_page;
  const orderCol = SORT_COLUMNS[query.sort_by] ?? 'e.created_at';
  const orderDir = query.sort_dir === 'asc' ? 'ASC' : 'DESC';

  const [rowsRes, countRes] = await Promise.all([
    pool.query(
      `SELECT e.*, ec.nome AS categoria_nome,
              COALESCE(ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(e.datas_planejadas) AS d ORDER BY d), '{}'::text[]) AS datas_planejadas,
              COALESCE(
                (SELECT json_agg(json_build_object('id', c.id, 'nome', c.nome) ORDER BY c.nome)
                 FROM ensino_estudo_grupos eeg
                 INNER JOIN celulas c ON c.id = eeg.celula_id
                 WHERE eeg.estudo_id = e.id AND c.deleted_at IS NULL),
                '[]'::json
              ) AS grupos,
              COALESCE(
                (SELECT array_agg(eeg.celula_id) FROM ensino_estudo_grupos eeg WHERE eeg.estudo_id = e.id),
                '{}'::uuid[]
              ) AS grupo_ids,
              ${
                usuarioId
                  ? `EXISTS (
                       SELECT 1 FROM ensino_estudo_leituras eel
                       WHERE eel.estudo_id = e.id AND eel.usuario_id = $${idx + 2} AND eel.lido_em IS NOT NULL
                     )`
                  : 'FALSE'
              } AS lido_pelo_usuario
       FROM ensino_estudos e
       LEFT JOIN ensino_estudo_categorias ec ON ec.id = e.categoria_id
       ${whereSql}
       ORDER BY ${orderCol} ${orderDir} NULLS LAST, e.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      usuarioId ? [...values, query.per_page, offset, usuarioId] : [...values, query.per_page, offset]
    ),
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM ensino_estudos e ${whereSql}`, values),
  ]);

  const total = Number(countRes.rows[0]?.total ?? '0');
  return {
    data: rowsRes.rows,
    meta: {
      page: query.page,
      per_page: query.per_page,
      total,
      total_pages: Math.max(1, Math.ceil(total / query.per_page)),
    },
  };
}

export async function findEstudoById(id: string, usuarioId?: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `SELECT e.*, ec.nome AS categoria_nome,
            COALESCE(ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(e.datas_planejadas) AS d ORDER BY d), '{}'::text[]) AS datas_planejadas,
            COALESCE(
              (SELECT json_agg(json_build_object('id', c.id, 'nome', c.nome) ORDER BY c.nome)
               FROM ensino_estudo_grupos eeg
               INNER JOIN celulas c ON c.id = eeg.celula_id
               WHERE eeg.estudo_id = e.id AND c.deleted_at IS NULL),
              '[]'::json
            ) AS grupos,
            COALESCE(
              (SELECT array_agg(eeg.celula_id) FROM ensino_estudo_grupos eeg WHERE eeg.estudo_id = e.id),
              '{}'::uuid[]
            ) AS grupo_ids,
            ${
              usuarioId
                ? `EXISTS (
                     SELECT 1 FROM ensino_estudo_leituras eel
                     WHERE eel.estudo_id = e.id AND eel.usuario_id = $2 AND eel.lido_em IS NOT NULL
                   )`
                : 'FALSE'
            } AS lido_pelo_usuario
     FROM ensino_estudos e
     LEFT JOIN ensino_estudo_categorias ec ON ec.id = e.categoria_id
     WHERE e.id = $1 AND e.deleted_at IS NULL
     LIMIT 1`,
    usuarioId ? [id, usuarioId] : [id]
  );
  return res.rows[0] ?? null;
}

export async function marcarEstudoComoLido(
  estudoId: string,
  usuarioId: string,
  client?: PoolClient
) {
  const db = client ?? pool;
  const res = await db.query<{ lido_em: string }>(
    `INSERT INTO ensino_estudo_leituras (estudo_id, usuario_id, lido_em)
     VALUES ($1, $2, NOW())
     ON CONFLICT (estudo_id, usuario_id) DO UPDATE SET
       lido_em = COALESCE(ensino_estudo_leituras.lido_em, NOW()),
       updated_at = NOW()
     RETURNING lido_em::text AS lido_em`,
    [estudoId, usuarioId]
  );
  return res.rows[0]!;
}

export async function createEstudo(
  params: {
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string | null;
    igrejaId: string | null;
    usuarioId: string;
    input: CreateEstudoInput;
  },
  client?: PoolClient
) {
  const db = client ?? pool;
  const datasUnicas = Array.from(new Set(params.input.datas_planejadas ?? [])).sort();
  const res = await db.query(
    `INSERT INTO ensino_estudos (
       escopo, presbiterio_id, igreja_id, categoria_id, titulo, texto_biblico, temporada_serie, data_referencia, datas_planejadas, conteudo_html, anexo_url, criado_por_usuario_id
     ) VALUES ($1::escopo_recurso_enum, $2, $3, $4, $5, $6, $7, $8::date, $9::date[], $10, $11, $12)
     RETURNING *`,
    [
      params.escopo,
      params.escopo === 'PRESBITERIO' ? params.presbiterioId : null,
      params.escopo === 'LOCAL' ? params.igrejaId : null,
      params.input.categoria_id ?? null,
      params.input.titulo,
      params.input.texto_biblico ?? null,
      params.input.temporada_serie ?? null,
      params.input.data_referencia ?? null,
      datasUnicas,
      params.input.conteudo_html ?? null,
      params.input.anexo_url ?? null,
      params.usuarioId,
    ]
  );
  return res.rows[0]!;
}

export async function updateEstudo(id: string, input: UpdateEstudoInput, client?: PoolClient) {
  const db = client ?? pool;
  const fields: string[] = ['updated_at = NOW()'];
  const values: unknown[] = [];
  let idx = 1;

  if (input.categoria_id !== undefined) {
    fields.push(`categoria_id = $${idx++}`);
    values.push(input.categoria_id);
  }
  if (input.titulo !== undefined) {
    fields.push(`titulo = $${idx++}`);
    values.push(input.titulo);
  }
  if (input.texto_biblico !== undefined) {
    fields.push(`texto_biblico = $${idx++}`);
    values.push(input.texto_biblico);
  }
  if (input.temporada_serie !== undefined) {
    fields.push(`temporada_serie = $${idx++}`);
    values.push(input.temporada_serie);
  }
  if (input.data_referencia !== undefined) {
    fields.push(`data_referencia = $${idx++}::date`);
    values.push(input.data_referencia);
  }
  if (input.datas_planejadas !== undefined) {
    const datasUnicas = Array.from(new Set(input.datas_planejadas)).sort();
    fields.push(`datas_planejadas = $${idx++}::date[]`);
    values.push(datasUnicas);
  }
  if (input.conteudo_html !== undefined) {
    fields.push(`conteudo_html = $${idx++}`);
    values.push(input.conteudo_html);
  }
  if (input.anexo_url !== undefined) {
    fields.push(`anexo_url = $${idx++}`);
    values.push(input.anexo_url);
  }

  values.push(id);
  const res = await db.query(
    `UPDATE ensino_estudos
     SET ${fields.join(', ')}
     WHERE id = $${idx} AND deleted_at IS NULL
     RETURNING *`,
    values
  );
  return res.rows[0] ?? null;
}

export async function syncEstudoGrupos(
  estudoId: string,
  grupoIds: string[],
  client?: PoolClient
): Promise<void> {
  const db = client ?? pool;
  await db.query(`DELETE FROM ensino_estudo_grupos WHERE estudo_id = $1`, [estudoId]);
  const uniqueIds = Array.from(new Set(grupoIds));
  for (const celulaId of uniqueIds) {
    await db.query(
      `INSERT INTO ensino_estudo_grupos (estudo_id, celula_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [estudoId, celulaId]
    );
  }
}

export async function prepararReunioesParaEstudo(
  params: {
    estudoId: string;
    titulo: string;
    datas: string[];
    grupos: Array<{ id: string; igreja_id: string }>;
    usuarioId: string;
  },
  client?: PoolClient
): Promise<number> {
  const datasUnicas = Array.from(
    new Set(params.datas.map((d) => String(d).slice(0, 10)).filter(Boolean))
  ).sort();

  const execute = async (db: PoolClient): Promise<number> => {
    let criadas = 0;
    for (const grupo of params.grupos) {
      for (const data of datasUnicas) {
        const res = await db.query(
          `INSERT INTO celula_reunioes (igreja_id, celula_id, data_reuniao, tema, estudo_id, qtd_visitantes, valor_total, registrado_por_usuario_id)
           VALUES ($1, $2, $3::date, $4, $5, 0, 0, $6)
           ON CONFLICT (celula_id, data_reuniao, estudo_id) WHERE estudo_id IS NOT NULL
           DO NOTHING
           RETURNING id`,
          [grupo.igreja_id, grupo.id, data, params.titulo, params.estudoId, params.usuarioId]
        );
        if ((res.rowCount ?? 0) > 0) {
          criadas++;
        }
      }
    }
    return criadas;
  };

  if (client) {
    return execute(client);
  }
  return withTransaction(execute);
}

export async function softDeleteEstudo(id: string, client?: PoolClient) {
  const db = client ?? pool;
  const res = await db.query(
    `UPDATE ensino_estudos SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id]
  );
  return (res.rowCount ?? 0) > 0;
}
