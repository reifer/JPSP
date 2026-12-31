import { PoolClient } from 'pg';
import { pool } from '../../config/database';

/** Política operacional de retenção de trilhas de auditoria (LGPD): 24 meses. */
export const AUDIT_LOG_RETENTION_DAYS = 730;

export interface AuditLogInput {
  usuario_id?: string | null;
  presbiterio_id?: string | null;
  igreja_id?: string | null;
  entidade: string;
  entidade_id: string;
  acao: string;
  dados_anteriores?: unknown;
  dados_novos?: unknown;
  ip_address?: string | null;
}

const SECRET_KEYS_TO_OMIT = new Set([
  'senha',
  'senha_hash',
  'senha_atual',
  'senha_inicial',
  'password',
  'password_hash',
  'currentpassword',
  'newpassword',
  'confirmnewpassword',
  'token',
  'token_hash',
  'access_token',
  'refresh_token',
  'reset_token',
  'p256dh',
  'auth',
  'credencial_biometria_id',
  'chave_publica_spki_b64url',
  'signature',
  'authenticator_data',
  'client_data_json',
]);

function maskEmailValue(raw: string): string {
  const trimmed = raw.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  if (!domain) return '***';
  return `${local[0]}***@${domain}`;
}

function maskCpfValue(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11) {
    return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
  }
  return '***';
}

function maskPhoneValue(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `***${digits.slice(-4)}`;
  }
  return '***';
}

function maskCepValue(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 2) {
    return `${digits.slice(0, 2)}***-***`;
  }
  return '***';
}

function maskBirthDateValue(raw: unknown): string {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? '****-**-**' : `${raw.getUTCFullYear()}-**-**`;
  }
  const str = String(raw).trim();
  const match = /^(\d{4})-\d{2}-\d{2}/.exec(str);
  if (match) {
    return `${match[1]}-**-**`;
  }
  return '****-**-**';
}

function maskFieldValue(keyLower: string, value: unknown): unknown {
  if (value === null || value === undefined || value === '') {
    return value;
  }

  if (keyLower === 'data_nascimento') {
    return maskBirthDateValue(value);
  }

  if (typeof value !== 'string') {
    return '[MASCARADO]';
  }

  const trimmed = value.trim();
  if (!trimmed) return value;

  if (keyLower === 'cpf') {
    return maskCpfValue(trimmed);
  }
  if (keyLower === 'documento_2') {
    return trimmed.length > 2 ? `***${trimmed.slice(-2)}` : '***';
  }
  if (keyLower === 'email' || keyLower === 'email_login' || keyLower === 'visitante_email') {
    return maskEmailValue(trimmed);
  }
  if (
    keyLower === 'telefone' ||
    keyLower === 'telefone_1' ||
    keyLower === 'telefone_2' ||
    keyLower === 'visitante_telefone' ||
    keyLower === 'contato'
  ) {
    return trimmed.includes('@') ? maskEmailValue(trimmed) : maskPhoneValue(trimmed);
  }
  if (keyLower === 'endereco_cep' || keyLower === 'cep') {
    return maskCepValue(trimmed);
  }
  if (
    keyLower === 'endereco' ||
    keyLower === 'endereco_logradouro' ||
    keyLower === 'logradouro' ||
    keyLower === 'endereco_numero' ||
    keyLower === 'endereco_bairro' ||
    keyLower === 'anotacoes_privadas'
  ) {
    return '[MASCARADO]';
  }

  return value;
}

const PII_KEYS = new Set([
  'cpf',
  'documento_2',
  'email',
  'email_login',
  'visitante_email',
  'telefone',
  'telefone_1',
  'telefone_2',
  'visitante_telefone',
  'contato',
  'endereco',
  'endereco_logradouro',
  'logradouro',
  'endereco_numero',
  'endereco_bairro',
  'endereco_cep',
  'cep',
  'anotacoes_privadas',
  'data_nascimento',
]);

function sanitizeRecursive(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;

  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeRecursive(item, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, rawVal] of Object.entries(value as Record<string, unknown>)) {
    const keyLower = key.toLowerCase();
    if (SECRET_KEYS_TO_OMIT.has(keyLower)) {
      continue;
    }
    if (PII_KEYS.has(keyLower)) {
      out[key] = maskFieldValue(keyLower, rawVal);
      continue;
    }
    out[key] = sanitizeRecursive(rawVal, seen);
  }
  return out;
}

export function sanitizeAuditPayload(value: unknown): unknown {
  if (value === undefined) return undefined;
  return sanitizeRecursive(value, new WeakSet<object>());
}

export async function recordAuditLog(
  input: AuditLogInput,
  client?: PoolClient
): Promise<void> {
  const executor = client ?? pool;
  const sanitizedBefore =
    input.dados_anteriores !== undefined ? sanitizeAuditPayload(input.dados_anteriores) : undefined;
  const sanitizedAfter =
    input.dados_novos !== undefined ? sanitizeAuditPayload(input.dados_novos) : undefined;

  await executor.query(
    `INSERT INTO audit_logs (
       usuario_id, presbiterio_id, igreja_id, entidade, entidade_id,
       acao, dados_anteriores, dados_novos, ip_address
     ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
    [
      input.usuario_id ?? null,
      input.presbiterio_id ?? null,
      input.igreja_id ?? null,
      input.entidade,
      input.entidade_id,
      input.acao,
      sanitizedBefore !== undefined ? JSON.stringify(sanitizedBefore) : null,
      sanitizedAfter !== undefined ? JSON.stringify(sanitizedAfter) : null,
      input.ip_address ?? null,
    ]
  );
}
