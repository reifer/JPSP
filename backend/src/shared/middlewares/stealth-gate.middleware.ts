import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';

export function isStealthGateActive(): boolean {
  return env.STEALTH_GATE_ENABLED;
}

export function stealthGatePublicBlockMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!isStealthGateActive()) {
    next();
    return;
  }

  res.status(404).json({ message: 'Not Found' });
}

export function stealthGateRobotsHeaderMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (isStealthGateActive()) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
}
