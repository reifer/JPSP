import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';

interface RateBucket {
  count: number;
  resetAt: number;
}

const ipBuckets = new Map<string, RateBucket>();

export function biometriaRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const current = ipBuckets.get(ip);

  if (!current || current.resetAt <= now) {
    ipBuckets.set(ip, { count: 1, resetAt: now + env.BIOMETRIA_RATE_LIMIT_WINDOW_MS });
    next();
    return;
  }

  if (current.count >= env.BIOMETRIA_RATE_LIMIT_MAX) {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Muitas tentativas biométricas. Aguarde alguns minutos e tente novamente.',
      },
    });
    return;
  }

  current.count += 1;
  next();
}

export function resetBiometriaRateLimit(): void {
  ipBuckets.clear();
}
