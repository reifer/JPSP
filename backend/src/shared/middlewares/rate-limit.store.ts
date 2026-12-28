import { Response } from 'express';
import { pool } from '../../config/database';

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const MAX_MEMORY_BUCKETS = 5000;
const CLEANUP_INTERVAL_MS = 60_000;
const memoryFallbackStore = new Map<string, MemoryBucket>();

let lastCleanupAt = 0;
let pendingResetChain: Promise<void> = Promise.resolve();

function buildMemoryKey(escopo: string, chave: string): string {
  return `${escopo}::${chave}`;
}

function pruneMemoryStore(now: number): void {
  for (const [k, bucket] of memoryFallbackStore.entries()) {
    if (bucket.resetAt <= now) {
      memoryFallbackStore.delete(k);
    }
  }
  while (memoryFallbackStore.size >= MAX_MEMORY_BUCKETS) {
    const oldestKey = memoryFallbackStore.keys().next().value;
    if (!oldestKey) break;
    memoryFallbackStore.delete(oldestKey);
  }
}

function consumeMemoryFallback(
  escopo: string,
  chave: string,
  max: number,
  windowMs: number
): { limited: boolean; count: number; retryAfterSec: number } {
  const now = Date.now();
  pruneMemoryStore(now);
  const key = buildMemoryKey(escopo, chave);
  const current = memoryFallbackStore.get(key);
  if (!current || current.resetAt <= now) {
    const resetAt = now + windowMs;
    memoryFallbackStore.set(key, { count: 1, resetAt });
    return {
      limited: 1 > max,
      count: 1,
      retryAfterSec: Math.max(1, Math.ceil(windowMs / 1000)),
    };
  }
  current.count += 1;
  return {
    limited: current.count > max,
    count: current.count,
    retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
  };
}

function peekMemoryFallback(
  escopo: string,
  chave: string,
  max: number
): { limited: boolean; count: number; retryAfterSec: number } {
  const now = Date.now();
  const key = buildMemoryKey(escopo, chave);
  const current = memoryFallbackStore.get(key);
  if (!current || current.resetAt <= now) {
    if (current) memoryFallbackStore.delete(key);
    return { limited: false, count: 0, retryAfterSec: 0 };
  }
  return {
    limited: current.count >= max,
    count: current.count,
    retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
  };
}

function maybeCleanupExpiredDbRows(): void {
  const now = Date.now();
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return;
  }
  lastCleanupAt = now;
  void pool.query(`DELETE FROM auth_rate_limits WHERE expira_em <= NOW()`).catch(() => {
    // Cleanup oportunista: não bloqueia nem derruba a requisição
  });
}

export async function consumeRateLimitBucket(
  escopo: string,
  chave: string,
  max: number,
  windowMs: number
): Promise<{ limited: boolean; count: number; retryAfterSec: number }> {
  await pendingResetChain;
  maybeCleanupExpiredDbRows();

  const normalizedKey = chave.slice(0, 255);
  try {
    const res = await pool.query<{ contagem: number; retry_after_sec: number }>(
      `INSERT INTO auth_rate_limits (escopo, chave, contagem, expira_em, updated_at)
       VALUES ($1, $2, 1, NOW() + ($3::bigint * INTERVAL '1 millisecond'), NOW())
       ON CONFLICT (escopo, chave) DO UPDATE
       SET contagem = CASE
             WHEN auth_rate_limits.expira_em <= NOW() THEN 1
             ELSE auth_rate_limits.contagem + 1
           END,
           expira_em = CASE
             WHEN auth_rate_limits.expira_em <= NOW()
               THEN NOW() + ($3::bigint * INTERVAL '1 millisecond')
             ELSE auth_rate_limits.expira_em
           END,
           updated_at = NOW()
       RETURNING contagem,
                 GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expira_em - NOW()))))::int AS retry_after_sec`,
      [escopo, normalizedKey, Math.max(1000, Math.floor(windowMs))]
    );
    const row = res.rows[0];
    const count = Number(row?.contagem ?? 1);
    const retryAfterSec = Number(row?.retry_after_sec ?? Math.ceil(windowMs / 1000));
    return {
      limited: count > max,
      count,
      retryAfterSec: Math.max(1, retryAfterSec),
    };
  } catch {
    return consumeMemoryFallback(escopo, normalizedKey, max, windowMs);
  }
}

export async function peekRateLimitBucket(
  escopo: string,
  chave: string,
  max: number
): Promise<{ limited: boolean; count: number; retryAfterSec: number }> {
  await pendingResetChain;

  const normalizedKey = chave.slice(0, 255);
  try {
    const res = await pool.query<{ contagem: number; retry_after_sec: number }>(
      `SELECT contagem,
              GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expira_em - NOW()))))::int AS retry_after_sec
       FROM auth_rate_limits
       WHERE escopo = $1 AND chave = $2 AND expira_em > NOW()
       LIMIT 1`,
      [escopo, normalizedKey]
    );
    const row = res.rows[0];
    if (!row) {
      return { limited: false, count: 0, retryAfterSec: 0 };
    }
    const count = Number(row.contagem);
    return {
      limited: count >= max,
      count,
      retryAfterSec: Math.max(1, Number(row.retry_after_sec)),
    };
  } catch {
    return peekMemoryFallback(escopo, normalizedKey, max);
  }
}

export async function clearRateLimitBucket(escopo: string, chave: string): Promise<void> {
  await pendingResetChain;

  const normalizedKey = chave.slice(0, 255);
  memoryFallbackStore.delete(buildMemoryKey(escopo, normalizedKey));
  try {
    await pool.query(`DELETE FROM auth_rate_limits WHERE escopo = $1 AND chave = $2`, [
      escopo,
      normalizedKey,
    ]);
  } catch {
    // Ignora falha transitória no cleanup
  }
}

export function resetRateLimitScope(escopoPrefix: string): Promise<void> {
  for (const key of Array.from(memoryFallbackStore.keys())) {
    if (key.startsWith(escopoPrefix)) {
      memoryFallbackStore.delete(key);
    }
  }

  pendingResetChain = pendingResetChain
    .then(async () => {
      await pool.query(`DELETE FROM auth_rate_limits WHERE escopo LIKE $1`, [
        `${escopoPrefix}%`,
      ]);
    })
    .catch(() => {
      // Ignora erro caso o pool já esteja encerrado em teardown
    });

  return pendingResetChain;
}

export function sendRateLimitExceeded(
  res: Response,
  message: string,
  retryAfterSec: number
): void {
  res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
  res.status(429).json({
    success: false,
    message,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message,
    },
  });
}
