import { Request, Response } from 'express';
import * as auxRepo from '../repositories/celula-aux.repository';
import * as celulaService from '../services/celula.service';
import * as reuniaoService from '../services/celula-reuniao.service';
import * as categoriaService from '../services/celula-categoria.service';
import {
  AddMembroCelulaInput,
  CreateCategoriaCelulaInput,
  CreateCelulaInput,
  CreateReuniaoCelulaInput,
  CreateVisitanteCelulaInput,
  ListCelulasQuery,
  MetricasReunioesQuery,
  RelatorioCelulaQuery,
  UpdateCategoriaCelulaInput,
  UpdateCelulaInput,
  UpdateMembroCelulaInput,
  UpdateReuniaoCelulaInput,
} from '../schemas/celula.schemas';

export async function listCelulasController(req: Request, res: Response): Promise<void> {
  const result = await celulaService.listCelulas(req, req.query as unknown as ListCelulasQuery);
  res.status(200).json(result);
}

export async function getCelulaDetailController(req: Request, res: Response): Promise<void> {
  const data = await celulaService.getCelulaDetail(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createCelulaController(req: Request, res: Response): Promise<void> {
  const data = await celulaService.createCelula(req, req.body as CreateCelulaInput);
  res.status(201).json({ data });
}

export async function updateCelulaController(req: Request, res: Response): Promise<void> {
  const data = await celulaService.updateCelula(
    req,
    String(req.params.id),
    req.body as UpdateCelulaInput
  );
  res.status(200).json({ data });
}

export async function archiveCelulaController(req: Request, res: Response): Promise<void> {
  const data = await celulaService.archiveCelula(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function listMembrosController(req: Request, res: Response): Promise<void> {
  const incluirInativos = req.query.incluir_inativos === 'true';
  const data = await celulaService.listMembros(req, String(req.params.id), incluirInativos);
  res.status(200).json({ data });
}

export async function addMembroController(req: Request, res: Response): Promise<void> {
  const data = await celulaService.addMembro(
    req,
    String(req.params.id),
    req.body as AddMembroCelulaInput
  );
  res.status(201).json({ data });
}

export async function updateMembroController(req: Request, res: Response): Promise<void> {
  const data = await celulaService.updateMembro(
    req,
    String(req.params.id),
    String(req.params.membroId),
    req.body as UpdateMembroCelulaInput
  );
  res.status(200).json({ data });
}

export async function createVisitanteController(req: Request, res: Response): Promise<void> {
  const data = await reuniaoService.criarVisitantePelaCelula(
    req,
    String(req.params.id),
    req.body as CreateVisitanteCelulaInput
  );
  res.status(201).json({ data });
}

export async function listReunioesController(req: Request, res: Response): Promise<void> {
  const data = await reuniaoService.listReunioes(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function getMetricasReunioesController(req: Request, res: Response): Promise<void> {
  const data = await reuniaoService.getMetricasReunioes(
    req,
    String(req.params.id),
    req.query as unknown as MetricasReunioesQuery
  );
  res.status(200).json({ data });
}

export async function createReuniaoController(req: Request, res: Response): Promise<void> {
  const data = await reuniaoService.criarReuniao(
    req,
    String(req.params.id),
    req.body as CreateReuniaoCelulaInput
  );
  res.status(201).json({ data });
}

export async function updateReuniaoController(req: Request, res: Response): Promise<void> {
  const data = await reuniaoService.atualizarReuniao(
    req,
    String(req.params.id),
    String(req.params.reuniaoId),
    req.body as UpdateReuniaoCelulaInput
  );
  res.status(200).json({ data });
}

export async function listCategoriasController(req: Request, res: Response): Promise<void> {
  const data = await categoriaService.listCategorias(req);
  res.status(200).json({ data });
}

export async function createCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await categoriaService.createCategoria(req, req.body as CreateCategoriaCelulaInput);
  res.status(201).json({ data });
}

export async function updateCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await categoriaService.updateCategoria(
    req,
    String(req.params.id),
    req.body as UpdateCategoriaCelulaInput
  );
  res.status(200).json({ data });
}

export async function deleteCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await categoriaService.deleteCategoria(req, String(req.params.id));
  res.status(200).json(data);
}

export async function relatorioCelulaController(req: Request, res: Response): Promise<void> {
  const data = await auxRepo.getRelatorioCelula(
    String(req.params.tipo),
    req.tenantIgrejaId ?? null,
    req.query as unknown as RelatorioCelulaQuery
  );
  res.status(200).json({ tipo: req.params.tipo, data });
}
