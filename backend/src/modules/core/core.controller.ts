import { Request, Response } from 'express';
import * as coreService from './core.service';
import {
  AtribuirDesignacaoInput,
  AtribuirPapelInput,
  AuditLogsQuery,
  CreateIgrejaInput,
  UpdateIgrejaInput,
  UpdatePresbiterioBrandingInput,
} from './core.schemas';

export async function getManifestController(req: Request, res: Response): Promise<void> {
  const slug =
    typeof req.query.igreja === 'string'
      ? req.query.igreja
      : typeof req.query.igreja_slug === 'string'
      ? req.query.igreja_slug
      : undefined;
  const manifest = await coreService.getManifest(slug);
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(manifest);
}

export async function getPwaIconController(req: Request, res: Response): Promise<void> {
  const variante = String(req.params.variante ?? '');
  const slug =
    typeof req.query.igreja === 'string'
      ? req.query.igreja
      : typeof req.query.igreja_slug === 'string'
      ? req.query.igreja_slug
      : undefined;
  const result = await coreService.getPwaIconVariant(variante, slug);
  if (result.kind === 'redirect') {
    res.redirect(302, result.url);
    return;
  }
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('ETag', result.etag);
  if (req.headers['if-none-match'] === result.etag) {
    res.status(304).end();
    return;
  }
  res.status(200).send(result.buffer);
}

export async function getPublicIgrejaBrandingController(req: Request, res: Response): Promise<void> {
  const data = await coreService.getPublicIgrejaBranding(String(req.params.slug));
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.status(200).json({ data });
}

export async function listIgrejasController(req: Request, res: Response): Promise<void> {
  const data = await coreService.listIgrejas(req);
  res.status(200).json({ data });
}

export async function getIgrejaByIdController(req: Request, res: Response): Promise<void> {
  const data = await coreService.getIgrejaById(req, String(req.params.id));
  res.status(200).json({ data });
}

export async function createIgrejaController(req: Request, res: Response): Promise<void> {
  const created = await coreService.createIgreja(req, req.body as CreateIgrejaInput);
  res.status(201).json({ data: created });
}

export async function updateIgrejaController(req: Request, res: Response): Promise<void> {
  const updated = await coreService.updateIgreja(
    req,
    String(req.params.id),
    req.body as UpdateIgrejaInput
  );
  res.status(200).json({ data: updated });
}

export async function deleteIgrejaController(req: Request, res: Response): Promise<void> {
  const deleted = await coreService.deleteIgreja(req, String(req.params.id));
  res.status(200).json({ success: true, data: deleted });
}

export async function listPapeisController(req: Request, res: Response): Promise<void> {
  const data = await coreService.listPapeisByIgreja(req, String(req.params.igrejaId));
  res.status(200).json({ data });
}

export async function atribuirPapelController(req: Request, res: Response): Promise<void> {
  const created = await coreService.atribuirPapel(
    req,
    String(req.params.igrejaId),
    req.body as AtribuirPapelInput
  );
  res.status(201).json({ data: created });
}

export async function revogarPapelController(req: Request, res: Response): Promise<void> {
  const revoked = await coreService.revogarPapel(
    req,
    String(req.params.igrejaId),
    String(req.params.usuarioPapelId)
  );
  res.status(200).json({ data: revoked });
}

export async function listDesignacoesController(req: Request, res: Response): Promise<void> {
  const data = await coreService.listDesignacoesByIgreja(req, String(req.params.igrejaId));
  res.status(200).json({ data });
}

export async function atribuirDesignacaoController(req: Request, res: Response): Promise<void> {
  const created = await coreService.atribuirDesignacao(
    req,
    String(req.params.igrejaId),
    req.body as AtribuirDesignacaoInput
  );
  res.status(201).json({ data: created });
}

export async function revogarDesignacaoController(req: Request, res: Response): Promise<void> {
  const revoked = await coreService.revogarDesignacao(
    req,
    String(req.params.igrejaId),
    String(req.params.designacaoId)
  );
  res.status(200).json({ data: revoked });
}

export async function listAuditLogsController(req: Request, res: Response): Promise<void> {
  const data = await coreService.listAuditLogs(req, req.query as unknown as AuditLogsQuery);
  res.status(200).json({ data });
}

export async function getPresbiterioBrandingController(req: Request, res: Response): Promise<void> {
  const data = await coreService.getPresbiterioBranding(req);
  res.status(200).json({ data });
}

export async function updatePresbiterioBrandingController(req: Request, res: Response): Promise<void> {
  const data = await coreService.updatePresbiterioBranding(
    req,
    req.body as UpdatePresbiterioBrandingInput
  );
  res.status(200).json({ data });
}
