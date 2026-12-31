import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  consumeRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

export function pwaIconRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ip = req.ip || 'unknown';
  const parsedMax = Number(process.env.PWA_ICON_RATE_LIMIT_MAX ?? env.PWA_ICON_RATE_LIMIT_MAX);
  const max = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : env.PWA_ICON_RATE_LIMIT_MAX;
  const parsedWindow = Number(
    process.env.PWA_ICON_RATE_LIMIT_WINDOW_MS ?? env.PWA_ICON_RATE_LIMIT_WINDOW_MS
  );
  const windowMs =
    Number.isFinite(parsedWindow) && parsedWindow > 0
      ? parsedWindow
      : env.PWA_ICON_RATE_LIMIT_WINDOW_MS;

  void (async () => {
    try {
      const result = await consumeRateLimitBucket('pwa_icon:ip', ip, max, windowMs);
      if (result.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas requisições de ícone PWA. Aguarde alguns instantes.',
          result.retryAfterSec
        );
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  })();
}

export function resetPwaIconRateLimit(): void {
  void resetRateLimitScope('pwa_icon:');
}
