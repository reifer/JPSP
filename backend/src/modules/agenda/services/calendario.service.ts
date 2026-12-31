import { Request } from 'express';
import { RRule } from 'rrule';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import * as calRepo from '../repositories/agenda-calendario.repository';
import {
  CalendarioQuery,
  CreateAgendaCategoriaInput,
  CreateAtividadeInput,
  UpdateAgendaCategoriaInput,
  UpdateAtividadeInput,
} from '../schemas/agenda.schemas';

export async function listCategorias(req: Request) {
  return calRepo.listCategorias(req.tenantIgrejaId ?? null);
}

export async function createCategoria(req: Request, input: CreateAgendaCategoriaInput) {
  const escopo = input.escopo ?? (req.contextModo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL');
  assertCanMutateScope(escopo, req);

  return withTransaction(async (client) => {
    const created = await calRepo.createCategoria(
      {
        escopo,
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: req.tenantIgrejaId ?? null,
        input,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: created.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: created.escopo === 'LOCAL' ? (created.igreja_id ?? null) : null,
        entidade: 'agenda_categorias',
        entidade_id: created.id,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );
    return created;
  });
}

export async function updateCategoria(
  req: Request,
  id: string,
  input: UpdateAgendaCategoriaInput
) {
  const cat = await calRepo.findCategoriaById(id);
  if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(cat.escopo, req);
  if (cat.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return withTransaction(async (client) => {
    const updated = await calRepo.updateCategoria(id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: cat.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: cat.escopo === 'LOCAL' ? (cat.igreja_id ?? null) : null,
        entidade: 'agenda_categorias',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: cat,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });
}

export async function deleteCategoria(req: Request, id: string) {
  const cat = await calRepo.findCategoriaById(id);
  if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(cat.escopo, req);
  if (cat.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await withTransaction(async (client) => {
    await calRepo.softDeleteCategoria(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: cat.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: cat.escopo === 'LOCAL' ? (cat.igreja_id ?? null) : null,
        entidade: 'agenda_categorias',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: cat,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  return { deleted: true };
}

export async function getCalendarioUnificado(req: Request, query: CalendarioQuery) {
  const tenantIgrejaId = req.tenantIgrejaId ?? null;
  const inicioDate = new Date(query.inicio);
  const fimDate = new Date(query.fim);

  const [atividades, eventos, celulas] = await Promise.all([
    calRepo.listAtividadesHibridas({ tenantIgrejaId, categoriaId: query.categoria_id }),
    query.incluir_eventos
      ? calRepo.listEventosPublicadosNoPeriodo({
          tenantIgrejaId,
          inicio: query.inicio,
          fim: query.fim,
        })
      : Promise.resolve([]),
    query.incluir_celulas
      ? calRepo.listCelulasAtivasParaCalendario(tenantIgrejaId)
      : Promise.resolve([]),
  ]);

  const excecoes = await calRepo.listExcecoesByAtividadeIds(atividades.map((a) => a.id));
  const excecoesMap = new Map<string, typeof excecoes>();
  for (const ex of excecoes) {
    const arr = excecoesMap.get(ex.atividade_id) ?? [];
    arr.push(ex);
    excecoesMap.set(ex.atividade_id, arr);
  }

  const items: Array<Record<string, unknown>> = [];

  for (const ativ of atividades) {
    const durationMs = new Date(ativ.fim_em).getTime() - new Date(ativ.inicio_em).getTime();
    const ativExcecoes = excecoesMap.get(ativ.id) ?? [];

    if (ativ.rrule) {
      try {
        const ruleOptions = RRule.parseString(ativ.rrule);
        ruleOptions.dtstart = new Date(ativ.inicio_em);
        const rule = new RRule(ruleOptions);
        const occurrences = rule.between(inicioDate, fimDate, true);

        for (const occ of occurrences) {
          const occIso = occ.toISOString();
          const ex = ativExcecoes.find(
            (e) =>
              Math.abs(new Date(e.data_ocorrencia_original).getTime() - occ.getTime()) < 60_000
          );
          if (ex?.cancelada) continue;

          items.push({
            origem: 'ATIVIDADE',
            id: ativ.id,
            escopo: ativ.escopo,
            titulo: ativ.titulo,
            inicio_em: ex?.novo_inicio_em ?? occIso,
            fim_em: ex?.novo_fim_em ?? new Date(occ.getTime() + durationMs).toISOString(),
            local: ex?.novo_local ?? ativ.local,
            cor_hex: ativ.categoria_cor ?? '#1E3A8A',
            recorrente: true,
          });
        }
      } catch {
        // fallback se RRULE inválida
      }
    } else {
      const start = new Date(ativ.inicio_em);
      if (start >= inicioDate && start <= fimDate) {
        items.push({
          origem: 'ATIVIDADE',
          id: ativ.id,
          escopo: ativ.escopo,
          titulo: ativ.titulo,
          inicio_em: ativ.inicio_em,
          fim_em: ativ.fim_em,
          local: ativ.local,
          cor_hex: ativ.categoria_cor ?? '#1E3A8A',
          recorrente: false,
        });
      }
    }
  }

  for (const ev of eventos) {
    items.push({
      origem: 'EVENTO',
      id: ev.id,
      escopo: ev.escopo,
      titulo: ev.titulo,
      inicio_em: ev.inicio_em,
      fim_em: ev.fim_em ?? ev.inicio_em,
      local: ev.local_nome,
      cor_hex: '#7C3AED',
      recorrente: false,
    });
  }

  for (const cel of celulas) {
    items.push({
      origem: 'CELULA',
      id: cel.id,
      escopo: 'LOCAL',
      titulo: `Grupo: ${cel.nome}`,
      dia_semana: cel.dia_semana,
      horario: cel.horario,
      local: cel.bairro,
      cor_hex: '#059669',
      recorrente: true,
    });
  }

  return items;
}

export async function createAtividade(req: Request, input: CreateAtividadeInput) {
  const escopo = input.escopo ?? (req.contextModo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL');
  assertCanMutateScope(escopo, req);

  const normalizedRrule = input.rrule?.trim() || null;
  if (normalizedRrule) {
    try {
      RRule.parseString(normalizedRrule);
    } catch {
      throw new AppError(400, 'Regra RRULE inválida.', 'INVALID_RRULE');
    }
  }

  const targetIgrejaId =
    escopo === 'LOCAL' ? (req.tenantIgrejaId ?? input.igreja_id ?? null) : null;
  if (escopo === 'LOCAL' && !targetIgrejaId) {
    throw new AppError(
      400,
      'Selecione uma igreja para criar uma atividade local.',
      'VALIDATION_ERROR'
    );
  }

  return withTransaction(async (client) => {
    const created = await calRepo.createAtividade(
      {
        escopo,
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: targetIgrejaId,
        input: {
          ...input,
          rrule: normalizedRrule,
        },
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: created.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: created.igreja_id ?? null,
        entidade: 'agenda_atividades',
        entidade_id: created.id,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );
    return created;
  });
}

export async function updateAtividade(
  req: Request,
  id: string,
  input: UpdateAtividadeInput
) {
  const ativ = await calRepo.findAtividadeById(id);
  if (!ativ) throw new AppError(404, 'Atividade não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(ativ.escopo, req);

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  if (
    ativ.escopo === 'LOCAL' &&
    (!isGlobal || Boolean(req.tenantIgrejaId)) &&
    ativ.igreja_id !== req.tenantIgrejaId
  ) {
    throw new AppError(403, 'Acesso negado a atividade de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const normalizedInput: UpdateAtividadeInput = { ...input };
  if (normalizedInput.rrule !== undefined) {
    const normalizedRrule = normalizedInput.rrule?.trim() || null;
    if (normalizedRrule) {
      try {
        RRule.parseString(normalizedRrule);
      } catch {
        throw new AppError(400, 'Regra RRULE inválida.', 'INVALID_RRULE');
      }
    }
    normalizedInput.rrule = normalizedRrule;
  }

  if (normalizedInput.excecao_data_original) {
    const cancelar = Boolean(normalizedInput.cancelar_ocorrencia);
    if (
      !cancelar &&
      (!normalizedInput.inicio_em ||
        !normalizedInput.fim_em ||
        new Date(normalizedInput.fim_em) < new Date(normalizedInput.inicio_em))
    ) {
      throw new AppError(
        400,
        'Para reagendar uma ocorrência, informe inicio_em e fim_em válidos (fim_em >= inicio_em).',
        'VALIDATION_ERROR'
      );
    }

    return withTransaction(async (client) => {
      const ex = await calRepo.upsertExcecaoAtividade(
        {
          atividadeId: id,
          dataOriginal: normalizedInput.excecao_data_original!,
          cancelada: cancelar,
          novoInicioEm: normalizedInput.inicio_em ?? null,
          novoFimEm: normalizedInput.fim_em ?? null,
          novoLocal: normalizedInput.local ?? null,
        },
        client
      );
      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          presbiterio_id: ativ.presbiterio_id ?? req.presbiterioId ?? null,
          igreja_id: ativ.igreja_id ?? null,
          entidade: 'agenda_atividade_excecoes',
          entidade_id: ex.id,
          acao: cancelar ? 'CANCEL_OCCURRENCE' : 'RESCHEDULE_OCCURRENCE',
          dados_novos: ex,
          ip_address: req.ip ?? null,
        },
        client
      );
      return ex;
    });
  }

  const effectiveInicio = new Date(normalizedInput.inicio_em ?? ativ.inicio_em);
  const effectiveFim = new Date(normalizedInput.fim_em ?? ativ.fim_em);
  if (effectiveFim < effectiveInicio) {
    throw new AppError(400, 'fim_em deve ser maior ou igual a inicio_em.', 'VALIDATION_ERROR');
  }

  if (normalizedInput.categoria_id) {
    const cat = await calRepo.findCategoriaById(normalizedInput.categoria_id);
    if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
    if (ativ.escopo === 'PRESBITERIO' && cat.escopo !== 'PRESBITERIO') {
      throw new AppError(
        403,
        'Atividade global não pode usar categoria local.',
        'FORBIDDEN_TENANT'
      );
    }
    if (ativ.escopo === 'LOCAL' && cat.escopo === 'LOCAL' && cat.igreja_id !== ativ.igreja_id) {
      throw new AppError(403, 'Acesso negado a categoria de outra igreja.', 'FORBIDDEN_TENANT');
    }
  }

  if (normalizedInput.celula_id) {
    const celRes = await pool.query<{ id: string; igreja_id: string }>(
      `SELECT id, igreja_id FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [normalizedInput.celula_id]
    );
    const celula = celRes.rows[0];
    if (!celula) throw new AppError(404, 'Grupo não encontrado.', 'NOT_FOUND');
    if (ativ.escopo !== 'LOCAL' || celula.igreja_id !== ativ.igreja_id) {
      throw new AppError(403, 'Grupo não pertence à igreja da atividade.', 'FORBIDDEN_TENANT');
    }
  }

  return withTransaction(async (client) => {
    const updated = await calRepo.updateAtividade(client, id, normalizedInput);
    if (!updated) {
      throw new AppError(404, 'Atividade não encontrada.', 'NOT_FOUND');
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: ativ.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: ativ.igreja_id ?? null,
        entidade: 'agenda_atividades',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: ativ,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );

    return updated;
  });
}

export async function deleteAtividade(req: Request, id: string) {
  const ativ = await calRepo.findAtividadeById(id);
  if (!ativ) throw new AppError(404, 'Atividade não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(ativ.escopo, req);
  if (ativ.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && ativ.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a atividade de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await withTransaction(async (client) => {
    await calRepo.softDeleteAtividade(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: ativ.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: ativ.igreja_id ?? null,
        entidade: 'agenda_atividades',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: ativ,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  return { deleted: true };
}

function formatIcsDate(dateInput: Date | string): string {
  return new Date(dateInput).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function escapeIcsText(value: string | null | undefined): string {
  if (!value) return '';
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export async function gerarFeedIcsPorSlug(slug: string, categoriaId?: string): Promise<string> {
  const inicio = new Date(Date.now() - 30 * 86400_000).toISOString();
  const fim = new Date(Date.now() + 365 * 86400_000).toISOString();
  const isPresbiterio = slug.trim().toLowerCase() === 'presbiterio';

  let calName = 'Lighthouse Sistema de Gestão Ministerial';
  let tenantIgrejaId: string | null = null;

  if (isPresbiterio) {
    const presbRes = await pool.query<{ nome_ministerio: string | null; nome: string }>(
      `SELECT nome_ministerio, nome FROM presbiterios LIMIT 1`
    );
    calName =
      presbRes.rows[0]?.nome_ministerio ||
      presbRes.rows[0]?.nome ||
      'Lighthouse Sistema de Gestão Ministerial';
  } else {
    const igRes = await pool.query<{ id: string; nome_juventude: string }>(
      `SELECT id, nome_juventude
       FROM igrejas_locais
       WHERE slug = $1 AND ativo = TRUE AND deleted_at IS NULL
       LIMIT 1`,
      [slug]
    );
    const igreja = igRes.rows[0];
    if (!igreja) throw new AppError(404, 'Igreja não encontrada.', 'NOT_FOUND');
    tenantIgrejaId = igreja.id;
    calName = igreja.nome_juventude;
  }

  const [atividades, eventos] = await Promise.all([
    calRepo.listAtividadesPublicasParaIcs({
      tenantIgrejaId,
      apenasPresbiterio: isPresbiterio,
      inicio,
      fim,
      categoriaId,
    }),
    categoriaId
      ? Promise.resolve([])
      : calRepo.listEventosPublicadosNoPeriodo({
          tenantIgrejaId,
          apenasPresbiterio: isPresbiterio,
          inicio,
          fim,
        }),
  ]);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lighthouse Sistema de Gestão Ministerial//Agenda//PT-BR',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
  ];

  for (const a of atividades) {
    const cleanRrule = a.rrule
      ? String(a.rrule)
          .replace(/^RRULE:/i, '')
          .replace(/[\r\n]+/g, '')
          .trim()
      : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:ativ-${String(a.id).replace(/[\r\n]+/g, '')}@jovenspsp.org.br`,
      `DTSTAMP:${formatIcsDate(new Date())}`,
      `DTSTART:${formatIcsDate(a.inicio_em)}`,
      `DTEND:${formatIcsDate(a.fim_em)}`,
      `SUMMARY:${escapeIcsText(a.titulo)}`,
      ...(a.local ? [`LOCATION:${escapeIcsText(a.local)}`] : []),
      ...(a.descricao ? [`DESCRIPTION:${escapeIcsText(a.descricao)}`] : []),
      ...(cleanRrule ? [`RRULE:${cleanRrule}`] : []),
      'END:VEVENT'
    );
  }

  for (const e of eventos) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:evento-${String(e.id).replace(/[\r\n]+/g, '')}@jovenspsp.org.br`,
      `DTSTAMP:${formatIcsDate(new Date())}`,
      `DTSTART:${formatIcsDate(e.inicio_em)}`,
      `DTEND:${formatIcsDate(e.fim_em ?? e.inicio_em)}`,
      `SUMMARY:${escapeIcsText(e.titulo)}`,
      ...(e.local_nome ? [`LOCATION:${escapeIcsText(e.local_nome)}`] : []),
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
