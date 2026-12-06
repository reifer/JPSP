import { Request, Response } from 'express';
import { AppError } from '../../../shared/errors/AppError';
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
  TransferirPessoaInput,
  UpdatePessoaInput,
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
  if (input.escopo === 'PRESBITERIO' && !req.activeRoles?.includes('ADMIN_GLOBAL')) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar categoria global.', 'FORBIDDEN_SCOPE');
  }
  const created = await auxRepo.createCategoria({
    escopo: input.escopo,
    presbiterioId: req.presbiterioId ?? null,
    igrejaId: req.tenantIgrejaId ?? null,
    nome: input.nome,
    descricao: input.descricao ?? null,
  });
  res.status(201).json({ data: created });
}

export async function listCargosController(req: Request, res: Response): Promise<void> {
  const data = await auxRepo.listCargos(req.tenantIgrejaId ?? null);
  res.status(200).json({ data });
}

export async function createCargoController(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateCargoInput;
  if (input.escopo === 'PRESBITERIO' && !req.activeRoles?.includes('ADMIN_GLOBAL')) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar cargo global.', 'FORBIDDEN_SCOPE');
  }
  const created = await auxRepo.createCargo({
    escopo: input.escopo,
    presbiterioId: req.presbiterioId ?? null,
    igrejaId: req.tenantIgrejaId ?? null,
    nome: input.nome,
  });
  res.status(201).json({ data: created });
}

export async function listCamposAdicionaisController(req: Request, res: Response): Promise<void> {
  const data = await auxRepo.listCamposAdicionais(req.tenantIgrejaId ?? null);
  res.status(200).json({ data });
}

export async function createCampoAdicionalController(req: Request, res: Response): Promise<void> {
  const input = req.body as CreateCampoAdicionalInput;
  if (input.escopo === 'PRESBITERIO' && !req.activeRoles?.includes('ADMIN_GLOBAL')) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar campo global.', 'FORBIDDEN_SCOPE');
  }
  const created = await auxRepo.createCampoAdicional({
    escopo: input.escopo,
    presbiterioId: req.presbiterioId ?? null,
    igrejaId: req.tenantIgrejaId ?? null,
    rotulo: input.rotulo,
    tipoCampo: input.tipo_campo,
    opcoesJson: input.opcoes_json ?? null,
  });
  res.status(201).json({ data: created });
}

export async function createVinculoFamiliarController(req: Request, res: Response): Promise<void> {
  const pessoaId = String(req.params.id);
  const input = req.body as CreateVinculoFamiliarInput;
  const pessoa = await pessoaRepo.findPessoaById(pessoaId);
  if (!pessoa) throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');

  const created = await auxRepo.createVinculoFamiliar({
    igrejaId: pessoa.igreja_id,
    pessoaId,
    pessoaRelacionadaId: input.pessoa_relacionada_id,
    tipoVinculo: input.tipo_vinculo,
  });
  res.status(201).json({ data: created });
}

export async function deleteVinculoFamiliarController(req: Request, res: Response): Promise<void> {
  const deleted = await auxRepo.deleteVinculoFamiliar(
    String(req.params.id),
    String(req.params.vinculoId)
  );
  if (!deleted) throw new AppError(404, 'Vínculo não encontrado.', 'NOT_FOUND');
  res.status(200).json({ deleted: true });
}
