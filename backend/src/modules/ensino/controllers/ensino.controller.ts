import { Request, Response } from 'express';
import * as acompService from '../services/acompanhamento.service';
import * as escolaTurmaService from '../services/escola-turma.service';
import * as estudoService from '../services/estudo.service';
import {
  CreateAcompanhamentoInput,
  CreateEscolaInput,
  CreateEstudoCategoriaInput,
  CreateEstudoInput,
  CreateMatriculaInput,
  CreateTurmaInput,
  EnsinoListQuery,
  UpdateAcompanhamentoInput,
  UpdateEscolaInput,
  UpdateEstudoInput,
  UpdateMatriculaInput,
  UpdateTurmaInput,
} from '../schemas/ensino.schemas';

export async function listCategoriasController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.listCategorias(req);
  res.status(200).json({ data });
}

export async function createCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.createCategoria(req, req.body as CreateEstudoCategoriaInput);
  res.status(201).json({ data });
}

export async function deleteCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.deleteCategoria(req, String(req.params.id));
  res.status(200).json(data);
}

export async function listEstudosController(req: Request, res: Response): Promise<void> {
  const result = await estudoService.listEstudos(req, req.query as unknown as EnsinoListQuery);
  res.status(200).json(result);
}

export async function getEstudoController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.getEstudoById(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createEstudoController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.createEstudo(req, req.body as CreateEstudoInput);
  res.status(201).json({ data });
}

export async function updateEstudoController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.updateEstudo(
    req,
    String(req.params.id),
    req.body as UpdateEstudoInput
  );
  res.status(200).json({ data });
}

export async function deleteEstudoController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.deleteEstudo(req, String(req.params.id));
  res.status(200).json(data);
}

export async function marcarEstudoLidoController(req: Request, res: Response): Promise<void> {
  const data = await estudoService.marcarEstudoComoLido(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function listEscolasController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.listEscolas(req);
  res.status(200).json({ data });
}

export async function createEscolaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.createEscola(req, req.body as CreateEscolaInput);
  res.status(201).json({ data });
}

export async function updateEscolaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.updateEscola(
    req,
    String(req.params.id),
    req.body as UpdateEscolaInput
  );
  res.status(200).json({ data });
}

export async function deleteEscolaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.deleteEscola(req, String(req.params.id));
  res.status(200).json(data);
}

export async function listTurmasController(req: Request, res: Response): Promise<void> {
  const result = await escolaTurmaService.listTurmas(req, req.query as unknown as EnsinoListQuery);
  res.status(200).json(result);
}

export async function getTurmaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.getTurmaById(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createTurmaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.createTurma(req, req.body as CreateTurmaInput);
  res.status(201).json({ data });
}

export async function updateTurmaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.updateTurma(
    req,
    String(req.params.id),
    req.body as UpdateTurmaInput
  );
  res.status(200).json({ data });
}

export async function deleteTurmaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.deleteTurma(req, String(req.params.id));
  res.status(200).json(data);
}

export async function listMatriculasController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.listMatriculas(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createMatriculaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.createMatricula(
    req,
    String(req.params.id),
    req.body as CreateMatriculaInput
  );
  res.status(201).json({ data });
}

export async function updateMatriculaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.updateMatricula(
    req,
    String(req.params.id),
    String(req.params.pessoaId),
    req.body as UpdateMatriculaInput
  );
  res.status(200).json({ data });
}

export async function deleteMatriculaController(req: Request, res: Response): Promise<void> {
  const data = await escolaTurmaService.deleteMatricula(
    req,
    String(req.params.id),
    String(req.params.pessoaId)
  );
  res.status(200).json(data);
}

export async function listAcompanhamentosController(req: Request, res: Response): Promise<void> {
  const data = await acompService.listAcompanhamentos(req);
  res.status(200).json({ data });
}

export async function createAcompanhamentoController(req: Request, res: Response): Promise<void> {
  const data = await acompService.createAcompanhamento(req, req.body as CreateAcompanhamentoInput);
  res.status(201).json({ data });
}

export async function updateAcompanhamentoController(req: Request, res: Response): Promise<void> {
  const data = await acompService.updateAcompanhamento(
    req,
    String(req.params.id),
    req.body as UpdateAcompanhamentoInput
  );
  res.status(200).json({ data });
}

export async function deleteAcompanhamentoController(req: Request, res: Response): Promise<void> {
  const data = await acompService.deleteAcompanhamento(req, String(req.params.id));
  res.status(200).json(data);
}
