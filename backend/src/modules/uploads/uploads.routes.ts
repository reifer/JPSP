import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../shared/errors/AppError';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';

export function getUploadsRootDir(): string {
  return path.resolve(__dirname, '../../../uploads');
}

const MAX_FILE_SIZE_MB_BY_CATEGORIA: Record<'avatars' | 'logos' | 'grupos', number> = {
  avatars: 3,
  logos: 3,
  grupos: 5,
};

const uploadImageSchema = z.object({
  dataUrl: z.string().min(20),
  categoria: z.enum(['avatars', 'logos', 'grupos']).default('avatars'),
});

function detectMagicMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const EXT_BY_MIME: Record<'image/jpeg' | 'image/png' | 'image/webp' | 'image/svg+xml', string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
};

export function saveBase64Image(
  dataUrl: string,
  categoria: 'avatars' | 'logos' | 'grupos'
): { url: string; mimeType: string; size: number } {
  const match = /^data:(image\/(?:jpeg|png|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) {
    throw new AppError(
      400,
      'Formato inválido. Envie uma imagem JPEG, PNG, WebP ou SVG em base64.',
      'INVALID_IMAGE_FORMAT'
    );
  }

  const declaredMime = match[1] as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/svg+xml';
  if (declaredMime === 'image/svg+xml' && categoria !== 'logos') {
    throw new AppError(
      400,
      'SVG é permitido apenas para logos.',
      'INVALID_IMAGE_FORMAT'
    );
  }

  const base64Data = match[2]!;
  const buffer = Buffer.from(base64Data, 'base64');

  const maxMb = MAX_FILE_SIZE_MB_BY_CATEGORIA[categoria];
  const maxBytes = maxMb * 1024 * 1024;

  if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
    throw new AppError(400, `A imagem deve ter no máximo ${maxMb} MB.`, 'FILE_TOO_LARGE');
  }

  let actualMime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/svg+xml' | null = null;
  if (declaredMime === 'image/svg+xml') {
    const svgText = buffer.toString('utf8');
    const hasSvgTag = /<svg[\s>]/i.test(svgText);
    const hasDangerousContent = /<script|on[a-z]+\s*=|javascript:/i.test(svgText);
    if (!hasSvgTag || hasDangerousContent) {
      throw new AppError(
        400,
        'SVG inválido ou com conteúdo não permitido.',
        'INVALID_IMAGE_FORMAT'
      );
    }
    actualMime = 'image/svg+xml';
  } else {
    actualMime = detectMagicMime(buffer);
    if (!actualMime || actualMime !== declaredMime) {
      throw new AppError(
        400,
        'Assinatura do arquivo inválida. Apenas JPEG, PNG e WebP reais são permitidos.',
        'INVALID_IMAGE_FORMAT'
      );
    }
  }

  const targetDir = path.join(getUploadsRootDir(), categoria);
  fs.mkdirSync(targetDir, { recursive: true });

  const filename = `${crypto.randomUUID()}${EXT_BY_MIME[actualMime]}`;
  const fullPath = path.join(targetDir, filename);
  fs.writeFileSync(fullPath, buffer);

  return {
    url: `/uploads/${categoria}/${filename}`,
    mimeType: actualMime,
    size: buffer.byteLength,
  };
}

export const uploadsRouter = Router();
uploadsRouter.use(express.json({ limit: '8mb' }));
uploadsRouter.use(authMiddleware, tenantGuard);

uploadsRouter.post(
  '/imagem',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ body: uploadImageSchema }),
  (req, res) => {
    const { dataUrl, categoria } = req.body as z.infer<typeof uploadImageSchema>;
    const saved = saveBase64Image(dataUrl, categoria);
    res.status(201).json({ data: saved });
  }
);
