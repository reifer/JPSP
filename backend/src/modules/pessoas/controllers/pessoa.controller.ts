import { Request, Response } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as pessoaRepo from '../repositories/pessoa.repository';
import * as auxRepo from '../repositories/pessoa-aux.repository';
import * as pessoaService from '../services/pessoa.service';
import * as transferenciaService from '../services/transferencia.service';
import * as deduplicacaoService from '../services/deduplicacao.service';
import {
  AniversariantesQuery,
  AprovarPendenteInput,
  AutocadastroPublicoInput,
  BatchPessoasInput,
  CreateCampoAdicionalInput,
  CreateCargoInput,
  CreateCategoriaInput,
  CreatePessoaInput,
  CreateVinculoFamiliarInput,
  ListPessoasQuery,
  TransferirCelulaInput,
  TransferirPessoaInput,
  UpdateCampoAdicionalInput,
  UpdateCargoInput,
  UpdateCategoriaInput,
  UpdatePessoaInput,
  UpdateStatusPessoaInput,
} from '../schemas/pessoa.schemas';

export async function listPessoasController(req: Request, res: Response): Promise<void> {
  const result = await pessoaService.listPessoas(req, req.query as unknown as ListPessoasQuery);
  res.status(200).json(result);
}

export async function getPessoaByIdController(req: Request, res: Response): Promise<void> {
  const data = await pessoaService.getPessoaById(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createPessoaController(req: Request, res: Response): Promise<void> {
  const created = await pessoaService.createPessoa(req, req.body as CreatePessoaInput);
  res.status(201).json({ data: created });
}

export async function updatePessoaController(req: Request, res: Response): Promise<void> {
  const updated = await pessoaService.updatePessoa(
    req,
    String(req.params.id),
    req.body as UpdatePessoaInput
  );
  res.status(200).json({ data: updated });
}

export async function arquivarPessoaController(req: Request, res: Response): Promise<void> {
  const { arquivar } = req.body as { arquivar: boolean };
  const updated = await pessoaService.arquivarPessoa(req, String(req.params.id), arquivar);
  res.status(200).json({ data: updated });
}

export async function updateStatusPessoaController(req: Request, res: Response): Promise<void> {
  const { status } = req.body as UpdateStatusPessoaInput;
  const updated = await pessoaService.updateStatusPessoa(req, String(req.params.id), status);
  res.status(200).json({ data: updated });
}

export async function hardDeletePessoaController(req: Request, res: Response): Promise<void> {
  const result = await pessoaService.hardDeletePessoa(req, String(req.params.id));
  res.status(200).json({ data: result });
}

export async function transferirCelulaController(req: Request, res: Response): Promise<void> {
  const data = await pessoaService.transferirCelula(
    req,
    String(req.params.id),
    req.body as TransferirCelulaInput
  );
  res.status(200).json({ data });
}

export async function transferirPessoaController(req: Request, res: Response): Promise<void> {
  const data = await transferenciaService.transferirPessoa(
    req,
    String(req.params.id),
    req.body as TransferirPessoaInput
  );
  res.status(200).json({ data });
}

export async function batchPessoasController(req: Request, res: Response): Promise<void> {
  const result = await pessoaService.batchPessoas(req, req.body as BatchPessoasInput);
  res.status(200).json({ data: result });
}

export async function autocadastroPublicoController(req: Request, res: Response): Promise<void> {
  const result = await deduplicacaoService.autocadastroPublico(
    String(req.params.slug),
    req.body as AutocadastroPublicoInput,
    req.ip ?? null
  );
  res.status(201).json({ data: result });
}

export async function listarPendentesController(req: Request, res: Response): Promise<void> {
  const data = await deduplicacaoService.listarPendentes(req);
  res.status(200).json({ data });
}

export async function aprovarPendenteController(req: Request, res: Response): Promise<void> {
  const data = await deduplicacaoService.aprovarPendente(
    req,
    String(req.params.id),
    req.body as AprovarPendenteInput
  );
  res.status(200).json({ data });
}

export async function exportarPessoasController(req: Request, res: Response): Promise<void> {
  const csv = await pessoaService.exportarCsv(req, req.query as unknown as ListPessoasQuery);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pessoas.csv"');
  res.status(200).send(csv);
}

export async function aniversariantesController(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as AniversariantesQuery;
  const roles = req.activeRoles ?? [];
  const liderOnly =
    roles.includes('LIDER_CELULA') &&
    !roles.includes('ADMIN_GLOBAL') &&
    !roles.includes('ADMIN_LOCAL');

  const data = await pessoaRepo.listAniversariantes({
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    allowedCelulaIds: req.allowedCelulaIds ?? [],
    isLiderCelulaOnly: liderOnly,
    mes: q.mes,
    page: q.page,
    perPage: q.perPage,
  });
  res.status(200).json(data);
}

export async function relatorioController(req: Request, res: Response): Promise<void> {
  const data = await pessoaRepo.getRelatorioAnalitico(
    String(req.params.tipo),
    req.tenantIgrejaId ?? null
  );
  res.status(200).json({ tipo: req.params.tipo, data });
}

export async function historicoPessoasController(req: Request, res: Response): Promise<void> {
  const data = await pessoaRepo.listHistoricoPessoas(req.tenantIgrejaId ?? null);
  res.status(200).json({ data });
}

export async function listCategoriasController(req: Request, res: Response): Promise<void> {
  const data = await auxRepo.listCategorias(req.tenantIgrejaId ?? null);
  res.status(200).json({ data });
}

export async function createCategoriaController(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateCategoriaInput;
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const escopo: 'PRESBITERIO' | 'LOCAL' =
    input.escopo ??
    (isGlobal && req.contextModo === 'PRESBITERIO' && !req.tenantIgrejaId
      ? 'PRESBITERIO'
      : 'LOCAL');

  if (escopo === 'PRESBITERIO' && !isGlobal) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar categoria global.', 'FORBIDDEN_SCOPE');
  }
  if (escopo === 'LOCAL' && !req.tenantIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar este registro.', 'VALIDATION_ERROR');
  }

  const existing = await auxRepo.findCategoriaByNomeEscopo({
    escopo,
    presbiterioId: req.presbiterioId ?? null,
    igrejaId: req.tenantIgrejaId ?? null,
    nome: input.nome,
  });
  if (existing) {
    throw new AppError(
      409,
      'Já existe uma categoria com este nome neste escopo.',
      'CATEGORY_ALREADY_EXISTS'
    );
  }

  const created = await withTransaction(async (client) => {
    const row = await auxRepo.createCategoria(
      {
        escopo,
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: req.tenantIgrejaId ?? null,
        nome: input.nome,
        descricao: input.descricao ?? null,
      },
      client
    );

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: row.presbiterio_id,
        igreja_id: row.igreja_id,
        entidade: 'pessoa_categorias',
        entidade_id: row.id,
        acao: 'CREATE',
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );

    return row;
  });

  res.status(201).json({ data: created });
}

function assertTaxonomyScope(req: Request, item: { escopo: string; igreja_id: string | null }) {
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  if (item.escopo === 'PRESBITERIO' && !isGlobal) {
    throw new AppError(
      403,
      'Apenas ADMIN_GLOBAL pode alterar ou excluir taxonomia do Presbitério.',
      'FORBIDDEN_SCOPE'
    );
  }
  if (item.escopo === 'LOCAL' && !isGlobal && item.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a taxonomia de outra igreja.', 'FORBIDDEN_TENANT');
  }
}

export async function updateCategoriaController(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const before = await auxRepo.findCategoriaById(id);
  if (!before) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertTaxonomyScope(req, before);

  const input = req.body as UpdateCategoriaInput;
  if (input.nome) {
    const dup = await auxRepo.findCategoriaByNomeEscopo({
      escopo: before.escopo,
      presbiterioId: before.presbiterio_id,
      igrejaId: before.igreja_id,
      nome: input.nome,
      excludeId: id,
    });
    if (dup) {
      throw new AppError(
        409,
        'Já existe uma categoria com este nome neste escopo.',
        'CATEGORY_ALREADY_EXISTS'
      );
    }
  }

  const updated = await withTransaction(async (client) => {
    const row = await auxRepo.updateCategoria(
      id,
      {
        nome: input.nome,
        descricao: input.descricao,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: before.igreja_id,
        entidade: 'pessoa_categorias',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  res.status(200).json({ data: updated });
}

export async function deleteCategoriaController(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const before = await auxRepo.findCategoriaById(id);
  if (!before) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
  assertTaxonomyScope(req, before);

  const totalPessoas = await auxRepo.countActivePessoasByCategoria(id);
  const desvincular = req.query.desvincular === 'true';

  if (totalPessoas > 0 && !desvincular) {
    throw new AppError(
      409,
      `Esta categoria possui ${totalPessoas} pessoa(s) vinculada(s). Confirme a desvinculação (?desvincular=true) para excluir.`,
      'CATEGORY_IN_USE',
      { totalPessoas }
    );
  }

  await withTransaction(async (client) => {
    if (desvincular && totalPessoas > 0) {
      await auxRepo.deleteVinculosByCategoria(client, id);
    }
    await auxRepo.softDeleteCategoria(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: before.igreja_id,
        entidade: 'pessoa_categorias',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        dados_novos: { desvinculados: desvincular ? totalPessoas : 0 },
        ip_address: req.ip ?? null,
      },
      client
    );
  });

  res.status(200).json({ deleted: true, desvinculados: desvincular ? totalPessoas : 0 });
}

export async function listCargosController(req: Request, res: Response): Promise<void> {
  const data = await auxRepo.listCargos(req.tenantIgrejaId ?? null);
  res.status(200).json({ data });
}

export async function createCargoController(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateCargoInput;
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const escopo: 'PRESBITERIO' | 'LOCAL' =
    input.escopo ??
    (isGlobal && req.contextModo === 'PRESBITERIO' && !req.tenantIgrejaId
      ? 'PRESBITERIO'
      : 'LOCAL');
  if (escopo === 'PRESBITERIO' && !isGlobal) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar cargo global.', 'FORBIDDEN_SCOPE');
  }
  if (escopo === 'LOCAL' && !req.tenantIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar este registro.', 'VALIDATION_ERROR');
  }
  const created = await withTransaction(async (client) => {
    const row = await auxRepo.createCargo(
      {
        escopo,
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: req.tenantIgrejaId ?? null,
        nome: input.nome,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: row.presbiterio_id,
        igreja_id: row.igreja_id,
        entidade: 'pessoa_cargos',
        entidade_id: row.id,
        acao: 'CREATE',
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  res.status(201).json({ data: created });
}

export async function updateCargoController(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const before = await auxRepo.findCargoById(id);
  if (!before) throw new AppError(404, 'Cargo não encontrado.', 'NOT_FOUND');
  assertTaxonomyScope(req, before);

  const input = req.body as UpdateCargoInput;
  const updated = await withTransaction(async (client) => {
    const row = await auxRepo.updateCargo(id, { nome: input.nome }, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: before.igreja_id,
        entidade: 'pessoa_cargos',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  res.status(200).json({ data: updated });
}

export async function deleteCargoController(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const before = await auxRepo.findCargoById(id);
  if (!before) throw new AppError(404, 'Cargo não encontrado.', 'NOT_FOUND');
  assertTaxonomyScope(req, before);

  await withTransaction(async (client) => {
    await auxRepo.softDeleteCargo(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: before.igreja_id,
        entidade: 'pessoa_cargos',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  res.status(200).json({ deleted: true });
}

export async function listCamposAdicionaisController(req: Request, res: Response): Promise<void> {
  const data = await auxRepo.listCamposAdicionais(req.tenantIgrejaId ?? null);
  res.status(200).json({ data });
}

export async function createCampoAdicionalController(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateCampoAdicionalInput;
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const escopo: 'PRESBITERIO' | 'LOCAL' =
    input.escopo ??
    (isGlobal && req.contextModo === 'PRESBITERIO' && !req.tenantIgrejaId
      ? 'PRESBITERIO'
      : 'LOCAL');
  if (escopo === 'PRESBITERIO' && !isGlobal) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar campo global.', 'FORBIDDEN_SCOPE');
  }
  if (escopo === 'LOCAL' && !req.tenantIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar este registro.', 'VALIDATION_ERROR');
  }
  const created = await withTransaction(async (client) => {
    const row = await auxRepo.createCampoAdicional(
      {
        escopo,
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: req.tenantIgrejaId ?? null,
        rotulo: input.rotulo,
        tipoCampo: input.tipo_campo,
        opcoesJson: input.opcoes_json ?? null,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: row.presbiterio_id,
        igreja_id: row.igreja_id,
        entidade: 'pessoa_campos_adicionais',
        entidade_id: row.id,
        acao: 'CREATE',
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  res.status(201).json({ data: created });
}

export async function updateCampoAdicionalController(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const before = await auxRepo.findCampoAdicionalById(id);
  if (!before) throw new AppError(404, 'Campo adicional não encontrado.', 'NOT_FOUND');
  assertTaxonomyScope(req, before);

  const input = req.body as UpdateCampoAdicionalInput;
  const updated = await withTransaction(async (client) => {
    const row = await auxRepo.updateCampoAdicional(
      id,
      {
        rotulo: input.rotulo,
        tipo_campo: input.tipo_campo,
        opcoes_json: input.opcoes_json,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: before.igreja_id,
        entidade: 'pessoa_campos_adicionais',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  res.status(200).json({ data: updated });
}

export async function deleteCampoAdicionalController(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  const before = await auxRepo.findCampoAdicionalById(id);
  if (!before) throw new AppError(404, 'Campo adicional não encontrado.', 'NOT_FOUND');
  assertTaxonomyScope(req, before);

  await withTransaction(async (client) => {
    await auxRepo.softDeleteCampoAdicional(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: before.igreja_id,
        entidade: 'pessoa_campos_adicionais',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  res.status(200).json({ deleted: true });
}

export async function createVinculoFamiliarController(req: Request, res: Response): Promise<void> {
  const pessoaId = String(req.params.id);
  const input = req.body as CreateVinculoFamiliarInput;
  if (pessoaId === input.pessoa_relacionada_id) {
    throw new AppError(
      400,
      'Não é permitido criar vínculo familiar da pessoa consigo mesma.',
      'VALIDATION_ERROR'
    );
  }

  const pessoa = await pessoaRepo.findPessoaById(pessoaId);
  if (!pessoa || pessoa.deleted_at) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  if (!pessoa.igreja_id) {
    throw new AppError(400, 'Vínculo familiar requer pessoa vinculada a uma igreja local.', 'VALIDATION_ERROR');
  }

  const relacionada = await pessoaRepo.findPessoaById(input.pessoa_relacionada_id);
  if (!relacionada || relacionada.deleted_at) {
    throw new AppError(404, 'Pessoa relacionada não encontrada.', 'NOT_FOUND');
  }
  if (!isGlobal && relacionada.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(
      403,
      'Não é permitido criar vínculo familiar com pessoa de outra igreja.',
      'FORBIDDEN_TENANT'
    );
  }
  if (relacionada.igreja_id !== pessoa.igreja_id) {
    throw new AppError(
      403,
      'Ambas as pessoas do vínculo familiar devem pertencer à mesma igreja.',
      'FORBIDDEN_TENANT'
    );
  }

  const created = await withTransaction(async (client) => {
    const row = await auxRepo.createVinculoFamiliar(
      {
        igrejaId: pessoa.igreja_id!,
        pessoaId,
        pessoaRelacionadaId: input.pessoa_relacionada_id,
        tipoVinculo: input.tipo_vinculo,
      },
      client
    );

    if (input.tipo_vinculo === 'SPOUSE') {
      await client.query(
        `UPDATE pessoas
         SET conjuge_pessoa_id = $2,
             estado_civil = 'CASADO'::estado_civil_enum,
             updated_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL`,
        [pessoaId, input.pessoa_relacionada_id]
      );
      await auxRepo.syncConjugeVinculoFamiliar(client, {
        igrejaId: pessoa.igreja_id!,
        pessoaId,
        conjugePessoaId: input.pessoa_relacionada_id,
      });
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: pessoa.igreja_id,
        entidade: 'pessoa_vinculos_familiares',
        entidade_id: row.id,
        acao: 'CREATE',
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );

    return row;
  });

  res.status(201).json({ data: created });
}

export async function deleteVinculoFamiliarController(req: Request, res: Response): Promise<void> {
  const pessoaId = String(req.params.id);
  const vinculoId = String(req.params.vinculoId);
  const pessoa = await pessoaRepo.findPessoaById(pessoaId);
  if (!pessoa) throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const vinculo = await auxRepo.findVinculoFamiliarById(pessoaId, vinculoId);
  if (!vinculo) throw new AppError(404, 'Vínculo não encontrado.', 'NOT_FOUND');
  if (!isGlobal && vinculo.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a vínculo familiar de outra igreja.', 'FORBIDDEN_TENANT');
  }

  await withTransaction(async (client) => {
    const deleted = await auxRepo.deleteVinculoFamiliar(
      pessoaId,
      vinculoId,
      isGlobal ? null : (req.tenantIgrejaId ?? null),
      client
    );
    if (!deleted) throw new AppError(404, 'Vínculo não encontrado.', 'NOT_FOUND');

    if (vinculo.tipo_vinculo === 'SPOUSE') {
      await client.query(
        `DELETE FROM pessoa_vinculos_familiares
         WHERE tipo_vinculo = 'SPOUSE'
           AND pessoa_id = $1
           AND pessoa_relacionada_id = $2`,
        [vinculo.pessoa_relacionada_id, pessoaId]
      );
      await client.query(
        `UPDATE pessoas
         SET conjuge_pessoa_id = NULL, updated_at = NOW()
         WHERE (id = $1 AND conjuge_pessoa_id = $2)
            OR (id = $2 AND conjuge_pessoa_id = $1)`,
        [pessoaId, vinculo.pessoa_relacionada_id]
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: vinculo.igreja_id,
        entidade: 'pessoa_vinculos_familiares',
        entidade_id: vinculoId,
        acao: 'DELETE',
        dados_anteriores: vinculo,
        ip_address: req.ip ?? null,
      },
      client
    );
  });

  res.status(200).json({ deleted: true });
}
