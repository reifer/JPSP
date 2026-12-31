import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import {
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';
import * as estudoRepo from '../repositories/estudo.repository';
import {
  CreateEstudoCategoriaInput,
  CreateEstudoInput,
  EnsinoListQuery,
  UpdateEstudoInput,
} from '../schemas/ensino.schemas';

function resolveEscopoEnsino(
  req: Request,
  requested?: 'PRESBITERIO' | 'LOCAL'
): 'PRESBITERIO' | 'LOCAL' {
  if (requested) return requested;
  const isGlobalPresb =
    req.activeRoles?.includes('ADMIN_GLOBAL') &&
    req.contextModo === 'PRESBITERIO' &&
    !req.tenantIgrejaId;
  return isGlobalPresb ? 'PRESBITERIO' : 'LOCAL';
}

export async function listCategorias(req: Request) {
  return estudoRepo.listCategorias(req.tenantIgrejaId ?? null);
}

export async function createCategoria(req: Request, input: CreateEstudoCategoriaInput) {
  const escopo = resolveEscopoEnsino(req, input.escopo);
  assertCanMutateScope(escopo, req);
  let presbiterioId = req.presbiterioId ?? null;
  if (escopo === 'PRESBITERIO' && !presbiterioId) {
    const pRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    presbiterioId = pRes.rows[0]?.id ?? null;
  }
  return withTransaction(async (client) => {
    const created = await estudoRepo.createCategoria(
      {
        escopo,
        presbiterioId,
        igrejaId: req.tenantIgrejaId ?? null,
        input,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: presbiterioId,
        igreja_id: escopo === 'LOCAL' ? (req.tenantIgrejaId ?? null) : null,
        entidade: 'ensino_estudo_categorias',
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

export async function deleteCategoria(req: Request, id: string) {
  const cat = await estudoRepo.findCategoriaById(id);
  if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(cat.escopo, req);
  if (cat.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await withTransaction(async (client) => {
    await estudoRepo.softDeleteCategoria(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: cat.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: cat.escopo === 'LOCAL' ? (cat.igreja_id ?? null) : null,
        entidade: 'ensino_estudo_categorias',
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

export async function listEstudos(req: Request, query: EnsinoListQuery) {
  return estudoRepo.listEstudos(req.tenantIgrejaId ?? null, query, req.user?.id);
}

export async function getEstudoById(req: Request, id: string) {
  const estudo = await estudoRepo.findEstudoById(id, req.user?.id);
  if (!estudo) throw new AppError(404, 'Estudo não encontrado.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (!isGlobal && estudo.escopo === 'LOCAL' && estudo.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a estudo de outra igreja.', 'FORBIDDEN_TENANT');
  }

  return estudo;
}

async function validarGruposDoEstudo(
  req: Request,
  grupoIds?: string[]
): Promise<Array<{ id: string; igreja_id: string }>> {
  const uniqueIds = Array.from(new Set(grupoIds ?? []));
  if (uniqueIds.length === 0) return [];

  const res = await pool.query<{ id: string; igreja_id: string }>(
    `SELECT id, igreja_id FROM celulas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new AppError(404, 'Um ou mais grupos selecionados não foram encontrados.', 'NOT_FOUND');
  }

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (!isGlobal && req.tenantIgrejaId) {
    const crossTenant = res.rows.some((g) => g.igreja_id !== req.tenantIgrejaId);
    if (crossTenant) {
      throw new AppError(
        403,
        'Não é permitido vincular grupo de outra igreja ao estudo.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
  }

  return res.rows;
}

async function validarCategoriaDoEstudo(
  escopoEstudo: 'PRESBITERIO' | 'LOCAL',
  igrejaIdEstudo: string | null,
  categoriaId?: string | null
): Promise<void> {
  if (!categoriaId) return;
  const cat = await estudoRepo.findCategoriaById(categoriaId);
  if (!cat) {
    throw new AppError(404, 'Categoria de estudo não encontrada.', 'NOT_FOUND');
  }
  if (cat.escopo === 'LOCAL') {
    if (escopoEstudo === 'PRESBITERIO' || cat.igreja_id !== igrejaIdEstudo) {
      throw new AppError(
        403,
        'Categoria de estudo pertence a outra igreja.',
        'FORBIDDEN_TENANT'
      );
    }
  }
}

export async function createEstudo(
  req: Request,
  input: CreateEstudoInput,
  notifService: INotificationService = defaultNotificationService
) {
  const escopo = resolveEscopoEnsino(req, input.escopo);
  assertCanMutateScope(escopo, req);

  await validarCategoriaDoEstudo(
    escopo,
    escopo === 'LOCAL' ? (req.tenantIgrejaId ?? null) : null,
    input.categoria_id
  );
  const gruposValidados = await validarGruposDoEstudo(req, input.grupo_ids);

  let presbiterioId = req.presbiterioId ?? null;
  if (escopo === 'PRESBITERIO' && !presbiterioId) {
    const pRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    presbiterioId = pRes.rows[0]?.id ?? null;
  }

  const { created, enriched, reunioesPreparadas } = await withTransaction(async (client) => {
    const row = await estudoRepo.createEstudo(
      {
        escopo,
        presbiterioId,
        igrejaId: req.tenantIgrejaId ?? null,
        usuarioId: req.user!.id,
        input,
      },
      client
    );

    if (input.grupo_ids !== undefined) {
      await estudoRepo.syncEstudoGrupos(row.id, input.grupo_ids, client);
    }

    let preparadas = 0;
    if (
      input.gerar_reunioes &&
      gruposValidados.length > 0 &&
      (input.datas_planejadas?.length ?? 0) > 0
    ) {
      preparadas = await estudoRepo.prepararReunioesParaEstudo(
        {
          estudoId: row.id,
          titulo: row.titulo,
          datas: input.datas_planejadas!,
          grupos: gruposValidados,
          usuarioId: req.user!.id,
        },
        client
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: presbiterioId,
        igreja_id: escopo === 'LOCAL' ? (req.tenantIgrejaId ?? null) : null,
        entidade: 'ensino_estudos',
        entidade_id: row.id,
        acao: 'CREATE',
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );

    const enrichedRow = await estudoRepo.findEstudoById(row.id, req.user?.id, client);
    return { created: row, enriched: enrichedRow, reunioesPreparadas: preparadas };
  });

  // Gatilho 1 de Notificação: disparado somente após COMMIT
  if (!presbiterioId && req.tenantIgrejaId) {
    const igRes = await pool.query<{ presbiterio_id: string }>(
      `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
      [req.tenantIgrejaId]
    );
    presbiterioId = igRes.rows[0]?.presbiterio_id ?? null;
  }

  if (presbiterioId) {
    void notifService
      .notificarNovoEstudo({
        estudoId: created.id,
        tituloEstudo: created.titulo,
        escopo: created.escopo,
        presbiterioId,
        igrejaId: created.igreja_id,
        celulaIds: input.grupo_ids,
        atorUsuarioId: req.user!.id,
      })
      .catch((err) => console.error('[EstudoService] Erro push novo estudo:', err));
  }

  return { ...(enriched ?? created), reunioes_preparadas: reunioesPreparadas };
}

export async function updateEstudo(req: Request, id: string, input: UpdateEstudoInput) {
  const before = await getEstudoById(req, id);
  assertCanMutateScope(before.escopo, req);
  if (before.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a estudo de outra igreja.', 'FORBIDDEN_TENANT');
  }
  if (input.categoria_id !== undefined && input.categoria_id !== null) {
    await validarCategoriaDoEstudo(before.escopo, before.igreja_id ?? null, input.categoria_id);
  }
  const gruposValidados = await validarGruposDoEstudo(
    req,
    input.grupo_ids !== undefined ? input.grupo_ids : (before.grupo_ids as string[] | undefined)
  );

  return withTransaction(async (client) => {
    const updated = await estudoRepo.updateEstudo(id, input, client);
    if (input.grupo_ids !== undefined) {
      await estudoRepo.syncEstudoGrupos(id, input.grupo_ids, client);
    }
    let reunioesPreparadas = 0;
    const datasEfetivas =
      input.datas_planejadas ?? (before.datas_planejadas as string[] | undefined) ?? [];
    if (input.gerar_reunioes && gruposValidados.length > 0 && datasEfetivas.length > 0) {
      reunioesPreparadas = await estudoRepo.prepararReunioesParaEstudo(
        {
          estudoId: id,
          titulo: updated?.titulo ?? before.titulo,
          datas: datasEfetivas,
          grupos: gruposValidados,
          usuarioId: req.user!.id,
        },
        client
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.escopo === 'LOCAL' ? (before.igreja_id ?? null) : null,
        entidade: 'ensino_estudos',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );

    const enriched = await estudoRepo.findEstudoById(id, req.user?.id, client);
    return { ...(enriched ?? updated), reunioes_preparadas: reunioesPreparadas };
  });
}

export async function deleteEstudo(req: Request, id: string) {
  const before = await getEstudoById(req, id);
  assertCanMutateScope(before.escopo, req);
  if (before.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a estudo de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await withTransaction(async (client) => {
    await estudoRepo.softDeleteEstudo(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: before.escopo === 'LOCAL' ? (before.igreja_id ?? null) : null,
        entidade: 'ensino_estudos',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  return { deleted: true };
}

export async function marcarEstudoComoLido(req: Request, id: string) {
  const estudo = await getEstudoById(req, id);
  const res = await withTransaction(async (client) => {
    const row = await estudoRepo.marcarEstudoComoLido(id, req.user!.id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: estudo.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: estudo.escopo === 'LOCAL' ? (estudo.igreja_id ?? null) : (req.tenantIgrejaId ?? null),
        entidade: 'ensino_estudo_leituras',
        entidade_id: id,
        acao: 'MARK_READ',
        dados_novos: { estudo_id: id, lido_em: row.lido_em },
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  return { estudo_id: id, lido_pelo_usuario: true, lido_em: res.lido_em };
}
