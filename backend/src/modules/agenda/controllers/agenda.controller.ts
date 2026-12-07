import { Request, Response } from 'express';
import * as calendarioService from '../services/calendario.service';
import * as checkinService from '../services/checkin.service';
import * as eventoService from '../services/evento.service';
import * as muralService from '../services/mural.service';
import {
  CalendarioQuery,
  CheckinOfflineSyncInput,
  CheckinOnlineInput,
  CreateAgendaCategoriaInput,
  CreateAtividadeInput,
  CreateEventoInput,
  CreateInscricaoInput,
  CreateMuralInput,
  UpdateAgendaCategoriaInput,
  UpdateAtividadeInput,
  UpdateEventoInput,
  UpdateMuralInput,
} from '../schemas/agenda.schemas';

export async function listCategoriasController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.listCategorias(req);
  res.status(200).json({ data });
}

export async function createCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.createCategoria(req, req.body as CreateAgendaCategoriaInput);
  res.status(201).json({ data });
}

export async function updateCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.updateCategoria(
    req,
    String(req.params.id),
    req.body as UpdateAgendaCategoriaInput
  );
  res.status(200).json({ data });
}

export async function deleteCategoriaController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.deleteCategoria(req, String(req.params.id));
  res.status(200).json(data);
}

export async function calendarioController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.getCalendarioUnificado(
    req,
    req.query as unknown as CalendarioQuery
  );
  res.status(200).json({ data });
}

export async function createAtividadeController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.createAtividade(req, req.body as CreateAtividadeInput);
  res.status(201).json({ data });
}

export async function updateAtividadeController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.updateAtividade(
    req,
    String(req.params.id),
    req.body as UpdateAtividadeInput
  );
  res.status(200).json({ data });
}

export async function deleteAtividadeController(req: Request, res: Response): Promise<void> {
  const data = await calendarioService.deleteAtividade(req, String(req.params.id));
  res.status(200).json(data);
}

export async function feedIcsController(req: Request, res: Response): Promise<void> {
  const categoriaId =
    typeof req.query.categoria_id === 'string' ? req.query.categoria_id : undefined;
  const ics = await calendarioService.gerarFeedIcsPorSlug(String(req.params.slug), categoriaId);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.status(200).send(ics);
}

export async function listEventosController(req: Request, res: Response): Promise<void> {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const data = await eventoService.listEventos(req, status);
  res.status(200).json({ data });
}

export async function getEventoDetailController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.getEventoDetail(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createEventoController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.createEvento(req, req.body as CreateEventoInput);
  res.status(201).json({ data });
}

export async function updateEventoController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.updateEvento(
    req,
    String(req.params.id),
    req.body as UpdateEventoInput
  );
  res.status(200).json({ data });
}

export async function duplicarEventoController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.duplicarEvento(req, String(req.params.id));
  res.status(201).json({ data });
}

export async function deleteEventoController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.deleteEvento(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function listInscricoesController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.listInscricoes(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createInscricoesController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.createInscricoes(
    req,
    String(req.params.id),
    req.body as CreateInscricaoInput
  );
  res.status(201).json({ data });
}

export async function cancelarInscricaoController(req: Request, res: Response): Promise<void> {
  const data = await eventoService.cancelarInscricao(
    req,
    String(req.params.id),
    String(req.params.inscricaoId)
  );
  res.status(200).json({ data });
}

export async function checkinOnlineController(req: Request, res: Response): Promise<void> {
  const body = req.body as CheckinOnlineInput;
  const data = await checkinService.fazerCheckinOnline(
    req,
    String(req.params.id),
    body.codigo_checkin
  );
  res.status(200).json({ data });
}

export async function checkinSyncController(req: Request, res: Response): Promise<void> {
  const data = await checkinService.sincronizarCheckinsOffline(
    req,
    String(req.params.id),
    req.body as CheckinOfflineSyncInput
  );
  res.status(200).json({ data });
}

export async function listMuraisController(req: Request, res: Response): Promise<void> {
  const data = await muralService.listMurais(req);
  res.status(200).json({ data });
}

export async function createMuralController(req: Request, res: Response): Promise<void> {
  const data = await muralService.createMural(req, req.body as CreateMuralInput);
  res.status(201).json({ data });
}

export async function updateMuralController(req: Request, res: Response): Promise<void> {
  const data = await muralService.updateMural(
    req,
    String(req.params.id),
    req.body as UpdateMuralInput
  );
  res.status(200).json({ data });
}

export async function deleteMuralController(req: Request, res: Response): Promise<void> {
  const data = await muralService.deleteMural(req, String(req.params.id));
  res.status(200).json(data);
}
