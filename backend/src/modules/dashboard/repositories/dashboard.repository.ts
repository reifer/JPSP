import { pool } from '../../../config/database';
import { todaySaoPauloISO } from '../../../shared/utils/timezone';

function toPctOrNull(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(2)) : null;
}

export async function getAssiduidadeResumo(params: {
  igrejaId: string;
  celulaId?: string | null;
  dataInicio: string;
  dataFim: string;
}) {
  const res = await pool.query<{
    p_celula: string;
    t_celula: string;
    p_agenda: string;
    t_agenda: string;
  }>(
    `WITH cel AS (
       SELECT
         COUNT(*) FILTER (WHERE crp.presente = TRUE)::bigint AS p_celula,
         COUNT(*)::bigint AS t_celula
       FROM celula_reuniao_presencas crp
       INNER JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
       WHERE cr.igreja_id = $1
         AND cr.data_reuniao BETWEEN $2::date AND $3::date
         AND ($4::uuid IS NULL OR cr.celula_id = $4::uuid)
     ),
     ag AS (
       SELECT
         COUNT(*) FILTER (WHERE aei.checkin_em IS NOT NULL)::bigint AS p_agenda,
         COUNT(*)::bigint AS t_agenda
       FROM agenda_evento_inscricoes aei
       INNER JOIN agenda_eventos ae ON ae.id = aei.evento_id
       WHERE aei.igreja_id = $1
         AND aei.pessoa_id IS NOT NULL
         AND aei.status_inscricao IN ('CONFIRMADA', 'PENDENTE')
         AND ae.status = 'PUBLICADO'
         AND ae.deleted_at IS NULL
         AND ae.inicio_em::date BETWEEN $2::date AND $3::date
         AND (
           $4::uuid IS NULL
           OR EXISTS (
             SELECT 1 FROM celula_membros cm
             WHERE cm.celula_id = $4::uuid AND cm.pessoa_id = aei.pessoa_id AND cm.ativo = TRUE
           )
         )
     )
     SELECT cel.p_celula::text, cel.t_celula::text, ag.p_agenda::text, ag.t_agenda::text
     FROM cel, ag`,
    [params.igrejaId, params.dataInicio, params.dataFim, params.celulaId ?? null]
  );

  const row = res.rows[0]!;
  const pCel = Number(row.p_celula);
  const tCel = Number(row.t_celula);
  const pAg = Number(row.p_agenda);
  const tAg = Number(row.t_agenda);

  const assiduidade_celula_pct = tCel > 0 ? Number(((pCel / tCel) * 100).toFixed(2)) : null;
  const assiduidade_agenda_pct = tAg > 0 ? Number(((pAg / tAg) * 100).toFixed(2)) : null;
  const tGeral = tCel + tAg;
  const assiduidade_geral_pct = tGeral > 0 ? Number((((pCel + pAg) / tGeral) * 100).toFixed(2)) : null;

  return {
    assiduidade_celula_pct,
    assiduidade_agenda_pct,
    assiduidade_geral_pct,
  };
}

export async function getRankingMaisPresentes(params: {
  igrejaId: string;
  celulaId?: string | null;
  dataInicio: string;
  dataFim: string;
  limit: number;
}) {
  const res = await pool.query<{
    pessoa_id: string;
    nome_completo: string;
    foto_url: string | null;
    presencas_celula: number;
    presencas_agenda: number;
    total_presencas_geral: number;
    assiduidade_geral_pct: string | null;
  }>(
    `WITH freq_celula AS (
       SELECT
         crp.pessoa_id,
         COUNT(*) FILTER (WHERE crp.presente = TRUE)::int AS presencas_celula,
         COUNT(*)::int AS total_chamadas_celula
       FROM celula_reuniao_presencas crp
       INNER JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
       WHERE cr.igreja_id = $1
         AND cr.data_reuniao BETWEEN $2::date AND $3::date
         AND ($4::uuid IS NULL OR cr.celula_id = $4::uuid)
       GROUP BY crp.pessoa_id
     ),
     freq_agenda AS (
       SELECT
         aei.pessoa_id,
         COUNT(*) FILTER (WHERE aei.checkin_em IS NOT NULL)::int AS presencas_agenda,
         COUNT(*)::int AS total_inscricoes_agenda
       FROM agenda_evento_inscricoes aei
       INNER JOIN agenda_eventos ae ON ae.id = aei.evento_id
       WHERE aei.igreja_id = $1
         AND aei.pessoa_id IS NOT NULL
         AND aei.status_inscricao <> 'CANCELADA'
         AND ae.deleted_at IS NULL
         AND ae.inicio_em::date BETWEEN $2::date AND $3::date
       GROUP BY aei.pessoa_id
     )
     SELECT
       p.id AS pessoa_id,
       p.nome_completo,
       p.foto_url,
       COALESCE(fc.presencas_celula, 0) AS presencas_celula,
       COALESCE(fa.presencas_agenda, 0) AS presencas_agenda,
       (COALESCE(fc.presencas_celula, 0) + COALESCE(fa.presencas_agenda, 0))::int AS total_presencas_geral,
       ROUND(
         ((COALESCE(fc.presencas_celula, 0) + COALESCE(fa.presencas_agenda, 0))::numeric /
         NULLIF(COALESCE(fc.total_chamadas_celula, 0) + COALESCE(fa.total_inscricoes_agenda, 0), 0)) * 100,
         2
       )::text AS assiduidade_geral_pct
     FROM pessoas p
     LEFT JOIN freq_celula fc ON fc.pessoa_id = p.id
     LEFT JOIN freq_agenda fa ON fa.pessoa_id = p.id
     WHERE p.igreja_id = $1
       AND p.status = 'ATIVO'
       AND p.deleted_at IS NULL
       AND (
         $4::uuid IS NULL
         OR EXISTS (
           SELECT 1 FROM celula_membros cm
           WHERE cm.celula_id = $4::uuid AND cm.pessoa_id = p.id AND cm.ativo = TRUE
         )
       )
       AND (COALESCE(fc.presencas_celula, 0) + COALESCE(fa.presencas_agenda, 0)) > 0
     ORDER BY total_presencas_geral DESC, assiduidade_geral_pct DESC, presencas_celula DESC, p.nome_completo ASC
     LIMIT $5`,
    [params.igrejaId, params.dataInicio, params.dataFim, params.celulaId ?? null, params.limit]
  );

  return res.rows.map((r) => ({
    ...r,
    assiduidade_geral_pct: toPctOrNull(r.assiduidade_geral_pct),
  }));
}

export async function getRadarEvasao(params: {
  igrejaId: string;
  celulaId?: string | null;
}) {
  const res = await pool.query<{
    pessoa_id: string;
    nome_completo: string;
    telefone: string | null;
    celula_id: string;
    celula_nome: string;
    faltas_consecutivas: number;
    ultima_presenca_em: string | null;
    nivel_alerta: 'ATENCAO' | 'CRITICO';
    faltou_ultimo_evento: boolean;
  }>(
    `WITH chamadas_ordenadas AS (
       SELECT
         cm.celula_id,
         c.nome AS celula_nome,
         cm.pessoa_id,
         cr.data_reuniao,
         crp.presente,
         ROW_NUMBER() OVER (
           PARTITION BY cm.celula_id, cm.pessoa_id
           ORDER BY cr.data_reuniao DESC, cr.created_at DESC
         ) AS rn
       FROM celula_membros cm
       INNER JOIN celulas c ON c.id = cm.celula_id
       INNER JOIN celula_reunioes cr ON cr.celula_id = cm.celula_id
       INNER JOIN celula_reuniao_presencas crp
         ON crp.reuniao_id = cr.id AND crp.pessoa_id = cm.pessoa_id
       WHERE cm.igreja_id = $1
         AND cm.ativo = TRUE
         AND c.deleted_at IS NULL
         AND ($2::uuid IS NULL OR cm.celula_id = $2::uuid)
     ),
     primeira_presenca AS (
       SELECT
         celula_id,
         pessoa_id,
         MIN(rn) FILTER (WHERE presente = TRUE) AS primeira_rn_presente,
         MAX(rn) AS total_chamadas,
         MAX(data_reuniao) FILTER (WHERE presente = TRUE) AS ultima_presenca_em
       FROM chamadas_ordenadas
       GROUP BY celula_id, pessoa_id
     )
     SELECT
       pp.pessoa_id,
       p.nome_completo,
       p.telefone,
       pp.celula_id,
       MAX(co.celula_nome) AS celula_nome,
       COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas)::int AS faltas_consecutivas,
       pp.ultima_presenca_em::text,
       CASE
         WHEN COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas) >= 5 THEN 'CRITICO'
         ELSE 'ATENCAO'
       END AS nivel_alerta,
       EXISTS (
         SELECT 1
         FROM agenda_evento_inscricoes aei
         INNER JOIN agenda_eventos ae ON ae.id = aei.evento_id
         WHERE aei.pessoa_id = pp.pessoa_id
           AND aei.status_inscricao = 'CONFIRMADA'
           AND aei.checkin_em IS NULL
           AND ae.fim_em < NOW()
           AND ae.fim_em >= NOW() - INTERVAL '60 days'
           AND ae.deleted_at IS NULL
       ) AS faltou_ultimo_evento
     FROM primeira_presenca pp
     INNER JOIN pessoas p ON p.id = pp.pessoa_id
     INNER JOIN chamadas_ordenadas co ON co.celula_id = pp.celula_id AND co.pessoa_id = pp.pessoa_id
     WHERE p.status = 'ATIVO'
       AND p.deleted_at IS NULL
       AND COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas) >= 3
     GROUP BY pp.pessoa_id, p.nome_completo, p.telefone, pp.celula_id, pp.primeira_rn_presente, pp.total_chamadas, pp.ultima_presenca_em
     ORDER BY faltas_consecutivas DESC, p.nome_completo ASC`,
    [params.igrejaId, params.celulaId ?? null]
  );

  return res.rows;
}

export async function getPresbiterioDashboardData(params: {
  presbiterioId: string;
  dataInicio: string;
  dataFim: string;
}) {
  const [
    kpisRes,
    igrejasRes,
    evolucaoRes,
    celulasRiscoRes,
    transferenciasRes,
  ] = await Promise.all([
    pool.query<{
      jovens_ativos: number;
      celulas_ativas: number;
      celulas_inativas: number;
      pessoas_sem_celula: number;
      inscritos_eventos_globais: number;
      assiduidade_media_pct: string | null;
      saldo_presbiterio: string;
      saldo_local_total: string;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM pessoas p
          JOIN igrejas_locais ig ON ig.id = p.igreja_id
          WHERE ig.presbiterio_id = $1 AND ig.deleted_at IS NULL AND ig.ativo = TRUE AND p.status = 'ATIVO' AND p.deleted_at IS NULL) AS jovens_ativos,
         (SELECT COUNT(*)::int FROM celulas c
          JOIN igrejas_locais ig ON ig.id = c.igreja_id
          WHERE ig.presbiterio_id = $1 AND ig.deleted_at IS NULL AND ig.ativo = TRUE AND c.status = 'ATIVO' AND c.deleted_at IS NULL) AS celulas_ativas,
         (SELECT COUNT(*)::int FROM celulas c
          JOIN igrejas_locais ig ON ig.id = c.igreja_id
          WHERE ig.presbiterio_id = $1 AND ig.deleted_at IS NULL AND ig.ativo = TRUE AND c.status = 'INATIVO' AND c.deleted_at IS NULL) AS celulas_inativas,
         (SELECT COUNT(*)::int FROM pessoas p
          JOIN igrejas_locais ig ON ig.id = p.igreja_id
          WHERE ig.presbiterio_id = $1 AND ig.deleted_at IS NULL AND ig.ativo = TRUE AND p.status = 'ATIVO' AND p.deleted_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM celula_membros cm
              INNER JOIN celulas c ON c.id = cm.celula_id
              WHERE cm.pessoa_id = p.id AND cm.ativo = TRUE AND c.deleted_at IS NULL
            )) AS pessoas_sem_celula,
         (SELECT COUNT(*)::int FROM agenda_evento_inscricoes aei
          JOIN agenda_eventos ae ON ae.id = aei.evento_id
          WHERE ae.escopo = 'PRESBITERIO' AND ae.presbiterio_id = $1 AND ae.status = 'PUBLICADO' AND ae.deleted_at IS NULL
            AND aei.status_inscricao IN ('CONFIRMADA', 'PENDENTE')) AS inscritos_eventos_globais,
         (SELECT ROUND((COUNT(*) FILTER (WHERE crp.presente = TRUE)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::text
          FROM celula_reuniao_presencas crp
          JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
          JOIN igrejas_locais ig ON ig.id = cr.igreja_id
          WHERE ig.presbiterio_id = $1 AND cr.data_reuniao BETWEEN $2::date AND $3::date) AS assiduidade_media_pct,
         COALESCE((
           SELECT SUM(c.saldo_inicial
             + COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('RECEITA','TRANSF_RECEBIDA')), 0)
             - COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('DESPESA','TRANSF_ENVIADA')), 0))
           FROM financeiro_contas c WHERE c.escopo = 'PRESBITERIO' AND c.presbiterio_id = $1 AND c.deleted_at IS NULL
         ), 0)::numeric(15,2)::text AS saldo_presbiterio,
         COALESCE((
           SELECT SUM(c.saldo_inicial
             + COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('RECEITA','TRANSF_RECEBIDA')), 0)
             - COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('DESPESA','TRANSF_ENVIADA')), 0))
           FROM financeiro_contas c
           JOIN igrejas_locais ig ON ig.id = c.igreja_id
           WHERE c.escopo = 'LOCAL' AND ig.presbiterio_id = $1 AND c.deleted_at IS NULL
         ), 0)::numeric(15,2)::text AS saldo_local_total`,
      [params.presbiterioId, params.dataInicio, params.dataFim]
    ),
    pool.query<{
      igreja_id: string;
      nome_igreja: string;
      nome_juventude: string;
      slug: string;
      jovens_ativos: number;
      celulas_ativas: number;
      assiduidade_pct: string | null;
    }>(
      `SELECT
         ig.id AS igreja_id,
         ig.nome_igreja,
         ig.nome_juventude,
         ig.slug,
         (SELECT COUNT(*)::int FROM pessoas p WHERE p.igreja_id = ig.id AND p.status = 'ATIVO' AND p.deleted_at IS NULL) AS jovens_ativos,
         (SELECT COUNT(*)::int FROM celulas c WHERE c.igreja_id = ig.id AND c.status = 'ATIVO' AND c.deleted_at IS NULL) AS celulas_ativas,
         (SELECT ROUND((COUNT(*) FILTER (WHERE crp.presente = TRUE)::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::text
          FROM celula_reuniao_presencas crp
          JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
          WHERE cr.igreja_id = ig.id AND cr.data_reuniao BETWEEN $2::date AND $3::date) AS assiduidade_pct
       FROM igrejas_locais ig
       WHERE ig.presbiterio_id = $1 AND ig.deleted_at IS NULL AND ig.ativo = TRUE
       ORDER BY assiduidade_pct DESC NULLS LAST, jovens_ativos DESC`,
      [params.presbiterioId, params.dataInicio, params.dataFim]
    ),
    pool.query<{ semana: string; membros_presentes: number; visitantes: number }>(
      `SELECT
         DATE_TRUNC('week', cr.data_reuniao)::date::text AS semana,
         COUNT(*) FILTER (WHERE crp.presente = TRUE)::int AS membros_presentes,
         COALESCE(SUM(cr.qtd_visitantes), 0)::int AS visitantes
       FROM celula_reunioes cr
       JOIN igrejas_locais ig ON ig.id = cr.igreja_id
       LEFT JOIN celula_reuniao_presencas crp ON crp.reuniao_id = cr.id
       WHERE ig.presbiterio_id = $1 AND cr.data_reuniao BETWEEN $2::date AND $3::date
       GROUP BY 1
       ORDER BY 1 ASC`,
      [params.presbiterioId, params.dataInicio, params.dataFim]
    ),
    pool.query(
      `SELECT c.id, c.nome, ig.nome_igreja, c.ultima_reuniao_em::text,
              COALESCE(EXTRACT(DAY FROM (NOW() - c.ultima_reuniao_em))::int, 999) AS dias_sem_reuniao
       FROM celulas c
       JOIN igrejas_locais ig ON ig.id = c.igreja_id
       WHERE ig.presbiterio_id = $1 AND c.deleted_at IS NULL
         AND (c.ultima_reuniao_em IS NULL OR c.ultima_reuniao_em <= CURRENT_DATE - INTERVAL '21 days')
       ORDER BY dias_sem_reuniao DESC
       LIMIT 20`,
      [params.presbiterioId]
    ),
    pool.query(
      `SELECT pt.id, p.nome_completo, ig_orig.nome_igreja AS origem_nome,
              ig_dest.nome_igreja AS destino_nome, pt.data_transferencia::text
       FROM pessoa_transferencias pt
       JOIN pessoas p ON p.id = pt.pessoa_id
       JOIN igrejas_locais ig_orig ON ig_orig.id = pt.igreja_origem_id
       JOIN igrejas_locais ig_dest ON ig_dest.id = pt.igreja_destino_id
       WHERE ig_dest.presbiterio_id = $1
       ORDER BY pt.data_transferencia DESC
       LIMIT 10`,
      [params.presbiterioId]
    ),
  ]);

  const k = kpisRes.rows[0]!;
  return {
    kpis: {
      ...k,
      assiduidade_media_pct: toPctOrNull(k.assiduidade_media_pct),
    },
    comparativo_igrejas: igrejasRes.rows.map((i) => ({
      ...i,
      assiduidade_pct: toPctOrNull(i.assiduidade_pct),
    })),
    evolucao_presencas: evolucaoRes.rows,
    celulas_em_risco: celulasRiscoRes.rows,
    transferencias_recentes: transferenciasRes.rows,
  };
}

export async function getIgrejaExtraData(params: {
  igrejaId: string;
  dataInicio: string;
  dataFim: string;
  referenceDate?: string;
}) {
  const refIsoDate = params.referenceDate ?? todaySaoPauloISO();
  const [countsRes, porCelulaRes, serieRes, fluxoRes, visitantesRes, anivRes] = await Promise.all([
    pool.query<{
      jovens_ativos: number;
      visitantes_pendentes_revisao: number;
      celulas_ativas: number;
      celulas_inativas: number;
      pessoas_sem_celula: number;
      alunos_ensino_ativos: number;
      saldo_atual: string;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM pessoas WHERE igreja_id = $1 AND status = 'ATIVO' AND deleted_at IS NULL) AS jovens_ativos,
         (SELECT COUNT(*)::int FROM pessoas WHERE igreja_id = $1 AND status = 'PENDENTE_REVISAO' AND deleted_at IS NULL) AS visitantes_pendentes_revisao,
         (SELECT COUNT(*)::int FROM celulas WHERE igreja_id = $1 AND status = 'ATIVO' AND deleted_at IS NULL) AS celulas_ativas,
         (SELECT COUNT(*)::int FROM celulas WHERE igreja_id = $1 AND status = 'INATIVO' AND deleted_at IS NULL) AS celulas_inativas,
         (SELECT COUNT(*)::int FROM pessoas p WHERE p.igreja_id = $1 AND p.status = 'ATIVO' AND p.deleted_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM celula_membros cm
              INNER JOIN celulas c ON c.id = cm.celula_id
              WHERE cm.pessoa_id = p.id AND cm.ativo = TRUE AND c.deleted_at IS NULL
            )) AS pessoas_sem_celula,
         (SELECT COUNT(DISTINCT m.pessoa_id)::int FROM ensino_turma_matriculas m
            JOIN ensino_turmas t ON t.id = m.turma_id
            JOIN pessoas p ON p.id = m.pessoa_id
            WHERE m.igreja_id = $1
              AND m.status_matricula = 'ATIVO'
              AND p.deleted_at IS NULL
              AND t.deleted_at IS NULL
              AND t.status IN ('PREPARANDO', 'EM_ANDAMENTO')) AS alunos_ensino_ativos,
         COALESCE((
           SELECT SUM(c.saldo_inicial
             + COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('RECEITA','TRANSF_RECEBIDA')), 0)
             - COALESCE((SELECT SUM(t.valor) FROM financeiro_transacoes t WHERE t.conta_id = c.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('DESPESA','TRANSF_ENVIADA')), 0))
           FROM financeiro_contas c WHERE c.escopo = 'LOCAL' AND c.igreja_id = $1 AND c.deleted_at IS NULL
         ), 0)::numeric(15,2)::text AS saldo_atual`,
      [params.igrejaId]
    ),
    pool.query<{ celula_id: string; nome: string; assiduidade_pct: string | null; total_reunioes: number }>(
      `SELECT c.id AS celula_id, c.nome,
              ROUND((COUNT(*) FILTER (WHERE crp.presente = TRUE)::numeric / NULLIF(COUNT(crp.reuniao_id), 0)) * 100, 2)::text AS assiduidade_pct,
              COUNT(DISTINCT cr.id)::int AS total_reunioes
       FROM celulas c
       LEFT JOIN celula_reunioes cr ON cr.celula_id = c.id AND cr.data_reuniao BETWEEN $2::date AND $3::date
       LEFT JOIN celula_reuniao_presencas crp ON crp.reuniao_id = cr.id
       WHERE c.igreja_id = $1 AND c.deleted_at IS NULL
       GROUP BY c.id, c.nome
       ORDER BY assiduidade_pct DESC NULLS LAST`,
      [params.igrejaId, params.dataInicio, params.dataFim]
    ),
    pool.query<{ semana: string; membros_presentes: number; visitantes: number }>(
      `SELECT DATE_TRUNC('week', cr.data_reuniao)::date::text AS semana,
              COUNT(*) FILTER (WHERE crp.presente = TRUE)::int AS membros_presentes,
              COALESCE(SUM(cr.qtd_visitantes), 0)::int AS visitantes
       FROM celula_reunioes cr
       LEFT JOIN celula_reuniao_presencas crp ON crp.reuniao_id = cr.id
       WHERE cr.igreja_id = $1 AND cr.data_reuniao BETWEEN $2::date AND $3::date
       GROUP BY 1 ORDER BY 1 ASC`,
      [params.igrejaId, params.dataInicio, params.dataFim]
    ),
    pool.query<{ mes: string; receitas: string; despesas: string }>(
      `SELECT TO_CHAR(t.data_competencia, 'YYYY-MM') AS mes,
              COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS receitas,
              COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS despesas
       FROM financeiro_transacoes t
       WHERE t.escopo = 'LOCAL' AND t.igreja_id = $1 AND t.deleted_at IS NULL AND t.tipo IN ('RECEITA', 'DESPESA')
         AND EXTRACT(YEAR FROM t.data_competencia) = EXTRACT(YEAR FROM CURRENT_DATE)
       GROUP BY 1 ORDER BY 1 ASC`,
      [params.igrejaId]
    ),
    pool.query(
      `SELECT id, nome_completo, telefone, status, created_at
       FROM pessoas
       WHERE igreja_id = $1 AND status IN ('PENDENTE_REVISAO', 'VISITANTE') AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 10`,
      [params.igrejaId]
    ),
    pool.query(
      `SELECT p.id, p.nome_completo, p.telefone, p.data_nascimento::text
       FROM pessoas p
       INNER JOIN LATERAL (
         SELECT MIN(gs.offset_dias) AS dias_ate_aniversario
         FROM generate_series(0, 7) AS gs(offset_dias)
         WHERE TO_CHAR(p.data_nascimento, 'MM-DD') = TO_CHAR($2::date + gs.offset_dias, 'MM-DD')
            OR (
              TO_CHAR(p.data_nascimento, 'MM-DD') = '02-29'
              AND TO_CHAR($2::date + gs.offset_dias, 'MM-DD') = '02-28'
              AND TO_CHAR(($2::date + gs.offset_dias) + 1, 'MM-DD') = '03-01'
            )
         HAVING MIN(gs.offset_dias) IS NOT NULL
       ) aniv ON TRUE
       WHERE p.igreja_id = $1
         AND p.status = 'ATIVO'
         AND p.deleted_at IS NULL
         AND p.data_nascimento IS NOT NULL
       ORDER BY aniv.dias_ate_aniversario ASC, p.nome_completo ASC
       LIMIT 10`,
      [params.igrejaId, refIsoDate]
    ),
  ]);

  return {
    counts: countsRes.rows[0]!,
    assiduidade_por_celula: porCelulaRes.rows.map((r) => ({
      ...r,
      assiduidade_pct: toPctOrNull(r.assiduidade_pct),
    })),
    serie_presencas_visitantes: serieRes.rows,
    fluxo_financeiro_mensal: fluxoRes.rows,
    visitantes_pendentes: visitantesRes.rows,
    aniversariantes_7d: anivRes.rows,
  };
}

export async function getCelulaExtraData(params: {
  igrejaId: string;
  celulaId: string;
  dataInicio: string;
  dataFim: string;
}) {
  const [infoRes, historicoRes, eventosRes, anivRes] = await Promise.all([
    pool.query<{
      id: string;
      nome: string;
      status: string;
      ultima_reuniao_em: string | null;
      dias_sem_reuniao: number | null;
      membros_ativos: number;
      visitantes_periodo: number;
    }>(
      `SELECT c.id, c.nome, c.status::text, c.ultima_reuniao_em::text,
              CASE WHEN c.ultima_reuniao_em IS NULL THEN NULL ELSE EXTRACT(DAY FROM (NOW() - c.ultima_reuniao_em))::int END AS dias_sem_reuniao,
              (SELECT COUNT(*)::int
               FROM celula_membros cm
               INNER JOIN pessoas p ON p.id = cm.pessoa_id
               WHERE cm.celula_id = c.id AND cm.ativo = TRUE AND p.deleted_at IS NULL) AS membros_ativos,
              COALESCE((SELECT SUM(cr.qtd_visitantes)::int FROM celula_reunioes cr
                        WHERE cr.celula_id = c.id AND cr.data_reuniao BETWEEN $2::date AND $3::date), 0) AS visitantes_periodo
       FROM celulas c WHERE c.id = $1 AND c.deleted_at IS NULL`,
      [params.celulaId, params.dataInicio, params.dataFim]
    ),
    pool.query<{ data_reuniao: string; presentes: number; visitantes: number }>(
      `SELECT cr.data_reuniao::text,
              COUNT(*) FILTER (WHERE crp.presente = TRUE)::int AS presentes,
              cr.qtd_visitantes AS visitantes
       FROM celula_reunioes cr
       LEFT JOIN celula_reuniao_presencas crp ON crp.reuniao_id = cr.id
       WHERE cr.celula_id = $1 AND cr.data_reuniao BETWEEN $2::date AND $3::date
       GROUP BY cr.id, cr.data_reuniao, cr.qtd_visitantes
       ORDER BY cr.data_reuniao ASC`,
      [params.celulaId, params.dataInicio, params.dataFim]
    ),
    pool.query(
      `SELECT id, titulo, inicio_em, escopo
       FROM agenda_eventos
       WHERE status = 'PUBLICADO' AND deleted_at IS NULL AND inicio_em >= NOW()
         AND (escopo = 'PRESBITERIO' OR (escopo = 'LOCAL' AND igreja_id = $1))
       ORDER BY inicio_em ASC LIMIT 5`,
      [params.igrejaId]
    ),
    pool.query(
      `SELECT p.id, p.nome_completo, p.data_nascimento::text
       FROM celula_membros cm
       JOIN pessoas p ON p.id = cm.pessoa_id
       WHERE cm.celula_id = $1 AND cm.ativo = TRUE AND p.deleted_at IS NULL AND p.data_nascimento IS NOT NULL
         AND EXTRACT(MONTH FROM p.data_nascimento) = EXTRACT(MONTH FROM CURRENT_DATE)
       ORDER BY EXTRACT(DAY FROM p.data_nascimento) ASC`,
      [params.celulaId]
    ),
  ]);

  return {
    celula: infoRes.rows[0] ?? null,
    historico_reunioes: historicoRes.rows,
    proximos_eventos: eventosRes.rows,
    aniversariantes_celula: anivRes.rows,
  };
}
