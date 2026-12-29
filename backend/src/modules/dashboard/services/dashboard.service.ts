import { Request } from 'express';
import { AppError } from '../../../shared/errors/AppError';
import { assertCelulaAccess } from '../../grupos/services/celula.service';
import { shiftIsoDate, todaySaoPauloISO } from '../../../shared/utils/timezone';
import * as dashboardRepo from '../repositories/dashboard.repository';
import { DashboardPeriodoQuery } from '../schemas/dashboard.schemas';

export function resolvePeriodo(
  query: DashboardPeriodoQuery,
  refDate: Date = new Date()
): {
  tipo: '30d' | '60d' | '90d' | 'custom';
  data_inicio: string;
  data_fim: string;
} {
  if (query.periodo === 'custom' && query.data_inicio && query.data_fim) {
    return {
      tipo: 'custom',
      data_inicio: query.data_inicio,
      data_fim: query.data_fim,
    };
  }

  const days = query.periodo === '90d' ? 90 : query.periodo === '60d' ? 60 : 30;
  const data_fim = todaySaoPauloISO(refDate);
  const data_inicio = shiftIsoDate(data_fim, -days);

  return {
    tipo: query.periodo,
    data_inicio,
    data_fim,
  };
}

export async function getDashboardPresbiterio(req: Request, query: DashboardPeriodoQuery) {
  if (req.contextModo !== 'PRESBITERIO' || !req.presbiterioId) {
    throw new AppError(
      403,
      'Dashboard do Presbitério disponível apenas no contexto PRESBITERIO.',
      'FORBIDDEN_SCOPE'
    );
  }

  const periodo = resolvePeriodo(query);
  const data = await dashboardRepo.getPresbiterioDashboardData({
    presbiterioId: req.presbiterioId,
    dataInicio: periodo.data_inicio,
    dataFim: periodo.data_fim,
  });

  return {
    periodo,
    ...data,
  };
}

export async function getDashboardIgreja(req: Request, query: DashboardPeriodoQuery) {
  const igrejaId = req.tenantIgrejaId;
  if (!igrejaId) {
    throw new AppError(
      400,
      'Selecione uma igreja local (X-Context-Igreja-Id) para visualizar o dashboard da igreja.',
      'TENANT_REQUIRED'
    );
  }

  const periodo = resolvePeriodo(query);
  const [assiduidade, ranking, radar, extra] = await Promise.all([
    dashboardRepo.getAssiduidadeResumo({
      igrejaId,
      dataInicio: periodo.data_inicio,
      dataFim: periodo.data_fim,
    }),
    dashboardRepo.getRankingMaisPresentes({
      igrejaId,
      dataInicio: periodo.data_inicio,
      dataFim: periodo.data_fim,
      limit: query.ranking_limit,
    }),
    dashboardRepo.getRadarEvasao({ igrejaId }),
    dashboardRepo.getIgrejaExtraData({
      igrejaId,
      dataInicio: periodo.data_inicio,
      dataFim: periodo.data_fim,
    }),
  ]);

  return {
    periodo,
    kpis: {
      ...extra.counts,
      ...assiduidade,
    },
    graficos: {
      assiduidade_por_celula: extra.assiduidade_por_celula,
      serie_presencas_visitantes: extra.serie_presencas_visitantes,
      fluxo_financeiro_mensal: extra.fluxo_financeiro_mensal,
    },
    ranking_mais_presentes: ranking,
    radar_evasao: radar,
    visitantes_pendentes: extra.visitantes_pendentes,
    aniversariantes_7d: extra.aniversariantes_7d,
  };
}

export async function getDashboardCelula(
  req: Request,
  celulaId: string,
  query: DashboardPeriodoQuery
) {
  const celula = await assertCelulaAccess(req, celulaId);
  const periodo = resolvePeriodo(query);

  const [assiduidade, ranking, radar, extra] = await Promise.all([
    dashboardRepo.getAssiduidadeResumo({
      igrejaId: celula.igreja_id,
      celulaId,
      dataInicio: periodo.data_inicio,
      dataFim: periodo.data_fim,
    }),
    dashboardRepo.getRankingMaisPresentes({
      igrejaId: celula.igreja_id,
      celulaId,
      dataInicio: periodo.data_inicio,
      dataFim: periodo.data_fim,
      limit: query.ranking_limit,
    }),
    dashboardRepo.getRadarEvasao({
      igrejaId: celula.igreja_id,
      celulaId,
    }),
    dashboardRepo.getCelulaExtraData({
      igrejaId: celula.igreja_id,
      celulaId,
      dataInicio: periodo.data_inicio,
      dataFim: periodo.data_fim,
    }),
  ]);

  return {
    periodo,
    celula: extra.celula,
    kpis: {
      ...assiduidade,
      membros_ativos: extra.celula?.membros_ativos ?? 0,
      visitantes_periodo: extra.celula?.visitantes_periodo ?? 0,
      total_radar_evasao: radar.length,
    },
    historico_reunioes: extra.historico_reunioes,
    ranking_mais_presentes: ranking,
    radar_evasao: radar,
    proximos_eventos: extra.proximos_eventos,
    aniversariantes_celula: extra.aniversariantes_celula,
  };
}
