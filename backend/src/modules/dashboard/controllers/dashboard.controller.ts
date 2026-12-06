import { NextFunction, Request, Response } from 'express';
import { dashboardPeriodoQuerySchema } from '../schemas/dashboard.schemas';
import * as dashboardService from '../services/dashboard.service';

export async function getDashboardPresbiterio(req: Request, res: Response, next: NextFunction) {
  try {
    const query = dashboardPeriodoQuerySchema.parse(req.query);
    const data = await dashboardService.getDashboardPresbiterio(req, query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardIgreja(req: Request, res: Response, next: NextFunction) {
  try {
    const query = dashboardPeriodoQuerySchema.parse(req.query);
    const data = await dashboardService.getDashboardIgreja(req, query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardCelula(req: Request, res: Response, next: NextFunction) {
  try {
    const query = dashboardPeriodoQuerySchema.parse(req.query);
    const data = await dashboardService.getDashboardCelula(req, String(req.params.id), query);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}
