import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import { pool } from '../../config/database';
import { AppError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/middlewares/audit-log.interceptor';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { roleGuard } from '../../shared/middlewares/role-guard.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';

export const UPLOAD_JSON_BODY_LIMIT = '8mb';
const UPLOAD_CATEGORIES = ['avatars', 'logos', 'grupos'] as const;
export type UploadCategoria = (typeof UPLOAD_CATEGORIES)[number];

export function getUploadsRootDir(): string {
  return path.resolve(__dirname, '../../../uploads');
}

const MAX_FILE_SIZE_MB_BY_CATEGORIA: Record<UploadCategoria, number> = {
  avatars: 3,
  logos: 3,
  grupos: 5,
};

const uploadImageSchema = z.object({
  dataUrl: z.string().min(20),
  categoria: z.enum(UPLOAD_CATEGORIES).default('avatars'),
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

const EXT_BY_MIME: Record<'image/jpeg' | 'image/png' | 'image/webp', string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/\u0000/g, '')
    .replace(/&#(\d+);?/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

export function assertSafeSvgContent(svgText: string): void {
  const hasSvgTag = /<svg[\s>]/i.test(svgText) && /<\/svg>/i.test(svgText);
  if (!hasSvgTag) {
    throw new AppError(
      400,
      'SVG inválido ou com conteúdo inseguro não permitido.',
      'INVALID_IMAGE_FORMAT'
    );
  }

  const normalized = decodeBasicHtmlEntities(svgText);
  const candidates = [svgText, normalized];
  const dangerousPatterns: RegExp[] = [
    /<!DOCTYPE/i,
    /<!ENTITY/i,
    /<\?xml-stylesheet/i,
    /<(?:script|foreignObject|iframe|object|embed|link|meta|animate|animateTransform|animateMotion|set|handler|audio|video)[\s>/]/i,
    /\bon[a-z]+\s*=/i,
    /(?:javascript|vbscript)\s*:/i,
    /data\s*:\s*(?:text\/html|image\/svg)/i,
    /@import/i,
    /(?:xlink:)?href\s*=\s*['"]?\s*(?:https?:|\/\/|javascript:|vbscript:|data:)/i,
    /url\(\s*['"]?\s*(?:https?:|\/\/|javascript:|vbscript:|data:)/i,
  ];

  for (const text of candidates) {
    if (dangerousPatterns.some((re) => re.test(text))) {
      throw new AppError(
        400,
        'SVG inválido ou com conteúdo inseguro não permitido.',
        'INVALID_IMAGE_FORMAT'
      );
    }
  }
}

export async function saveBase64Image(
  dataUrl: string,
  categoria: UploadCategoria
): Promise<{ url: string; mimeType: string; size: number }> {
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

  let actualMime: 'image/jpeg' | 'image/png' | 'image/webp';
  let outputBuffer = buffer;

  if (declaredMime === 'image/svg+xml') {
    const svgText = buffer.toString('utf8');
    assertSafeSvgContent(svgText);
    try {
      outputBuffer = await sharp(buffer, { density: 144, limitInputPixels: 4096 * 4096 })
        .resize(1024, 1024, { fit: 'inside' })
        .png()
        .toBuffer();
      actualMime = 'image/png';
    } catch {
      throw new AppError(
        400,
        'SVG inválido ou malformado.',
        'INVALID_IMAGE_FORMAT'
      );
    }
  } else {
    const detected = detectMagicMime(buffer);
    if (!detected || detected !== declaredMime) {
      throw new AppError(
        400,
        'Assinatura do arquivo inválida. Apenas JPEG, PNG e WebP reais são permitidos.',
        'INVALID_IMAGE_FORMAT'
      );
    }
    actualMime = detected;
  }

  const targetDir = path.join(getUploadsRootDir(), categoria);
  await fs.promises.mkdir(targetDir, { recursive: true });

  const filename = `${crypto.randomUUID()}${EXT_BY_MIME[actualMime]}`;
  const fullPath = path.join(targetDir, filename);
  await fs.promises.writeFile(fullPath, outputBuffer);

  return {
    url: `/uploads/${categoria}/${filename}`,
    mimeType: actualMime,
    size: outputBuffer.byteLength,
  };
}

export function resolveSafeLocalUploadPath(assetUrl: string | null | undefined): string | null {
  if (!assetUrl || typeof assetUrl !== 'string') return null;
  const trimmed = assetUrl.trim();
  const match = /^\/uploads\/(avatars|logos|grupos)\/([A-Za-z0-9._-]+)$/.exec(trimmed);
  if (!match) return null;

  const uploadsRoot = path.resolve(getUploadsRootDir());
  const resolved = path.resolve(uploadsRoot, match[1]!, match[2]!);
  if (!resolved.startsWith(uploadsRoot + path.sep)) {
    return null;
  }
  return resolved;
}

export async function isUploadUrlReferencedInDb(assetUrl: string): Promise<boolean> {
  const res = await pool.query<{ referenced: boolean }>(
    `SELECT (
       EXISTS (SELECT 1 FROM pessoas WHERE foto_url = $1 AND deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM igrejas_locais WHERE logo_url = $1 AND deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM presbiterios WHERE logo_url = $1)
       OR EXISTS (SELECT 1 FROM celulas WHERE (capa_url = $1 OR avatar_url = $1) AND deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM agenda_murais WHERE imagem_url = $1 AND deleted_at IS NULL)
       OR EXISTS (SELECT 1 FROM pessoa_valores_campos_adicionais WHERE arquivo_url = $1)
     ) AS referenced`,
    [assetUrl]
  );
  return Boolean(res.rows[0]?.referenced);
}

export async function removeLocalUploadIfUnreferenced(
  assetUrl: string | null | undefined
): Promise<boolean> {
  const safePath = resolveSafeLocalUploadPath(assetUrl);
  if (!safePath || !assetUrl) return false;

  const referenced = await isUploadUrlReferencedInDb(assetUrl).catch(() => true);
  if (referenced) return false;

  try {
    await fs.promises.unlink(safePath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}

export async function cleanupOrphanUploads(
  maxAgeMs = 24 * 60 * 60 * 1000
): Promise<{ scanned: number; deleted: number }> {
  const refsRes = await pool.query<{ url: string }>(
    `SELECT url FROM (
       SELECT foto_url AS url FROM pessoas WHERE foto_url LIKE '/uploads/%' AND deleted_at IS NULL
       UNION
       SELECT logo_url AS url FROM igrejas_locais WHERE logo_url LIKE '/uploads/%' AND deleted_at IS NULL
       UNION
       SELECT logo_url AS url FROM presbiterios WHERE logo_url LIKE '/uploads/%'
       UNION
       SELECT capa_url AS url FROM celulas WHERE capa_url LIKE '/uploads/%' AND deleted_at IS NULL
       UNION
       SELECT avatar_url AS url FROM celulas WHERE avatar_url LIKE '/uploads/%' AND deleted_at IS NULL
       UNION
       SELECT imagem_url AS url FROM agenda_murais WHERE imagem_url LIKE '/uploads/%' AND deleted_at IS NULL
       UNION
       SELECT arquivo_url AS url FROM pessoa_valores_campos_adicionais WHERE arquivo_url LIKE '/uploads/%'
     ) refs`
  );
  const referencedSet = new Set(refsRes.rows.map((r) => r.url));
  const now = Date.now();
  let scanned = 0;
  let deleted = 0;

  for (const categoria of UPLOAD_CATEGORIES) {
    const dirPath = path.join(getUploadsRootDir(), categoria);
    let entries: string[];
    try {
      entries = await fs.promises.readdir(dirPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') continue;
      throw err;
    }

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry);
      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(fullPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') continue;
        throw err;
      }
      if (!stat.isFile()) continue;

      scanned += 1;
      const url = `/uploads/${categoria}/${entry}`;
      if (referencedSet.has(url)) continue;
      if (now - stat.mtimeMs <= maxAgeMs) continue;

      try {
        await fs.promises.unlink(fullPath);
        deleted += 1;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw err;
        }
      }
    }
  }

  return { scanned, deleted };
}

export const uploadsRouter = Router();
uploadsRouter.use(express.json({ limit: UPLOAD_JSON_BODY_LIMIT }));
uploadsRouter.use(authMiddleware, tenantGuard);

uploadsRouter.post(
  '/imagem',
  roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'),
  validateDto({ body: uploadImageSchema }),
  async (req, res, next) => {
    try {
      const { dataUrl, categoria } = req.body as z.infer<typeof uploadImageSchema>;
      const roles = req.activeRoles ?? [];
      const isAdmin = roles.includes('ADMIN_GLOBAL') || roles.includes('ADMIN_LOCAL');

      if (categoria === 'logos' && !isAdmin) {
        throw new AppError(403, 'Apenas administradores podem enviar logos.', 'FORBIDDEN_ROLE');
      }

      if (
        categoria === 'grupos' &&
        !isAdmin &&
        !(roles.includes('LIDER_CELULA') && (req.allowedCelulaIds?.length ?? 0) > 0)
      ) {
        throw new AppError(
          403,
          'Sem permissão para enviar imagens de grupos.',
          'FORBIDDEN_ROLE'
        );
      }

      const saved = await saveBase64Image(dataUrl, categoria);
      await recordAuditLog({
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: req.tenantIgrejaId ?? null,
        entidade: 'uploads',
        entidade_id: req.user!.id,
        acao: 'UPLOAD_IMAGE',
        dados_novos: {
          url: saved.url,
          categoria,
          mimeType: saved.mimeType,
          size: saved.size,
        },
        ip_address: req.ip ?? null,
      });
      res.status(201).json({ data: saved });
    } catch (err) {
      next(err);
    }
  }
);
