import crypto from 'node:crypto';

export const FIRST_ACCESS_FALLBACK_SLUG = 'Equipe';

const GROUP_SLUG_MAP: Readonly<Record<string, string>> = {
  'amplie i': 'Amplie1',
  'amplie 1': 'Amplie1',
  'amplie ii': 'Amplie2',
  'amplie 2': 'Amplie2',
  'connect i': 'Connect1',
  'connect 1': 'Connect1',
  'connect ii': 'Connect2',
  'connect 2': 'Connect2',
  'connect iii': 'Connect3',
  'connect 3': 'Connect3',
  'only way': 'OnlyWay',
  onlyway: 'OnlyWay',
};

function normalizeGroupKey(groupName: string): string {
  return groupName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function resolveGroupSlug(groupName?: string | null): string {
  if (!groupName) return FIRST_ACCESS_FALLBACK_SLUG;
  const key = normalizeGroupKey(groupName);
  return GROUP_SLUG_MAP[key] ?? FIRST_ACCESS_FALLBACK_SLUG;
}

export function generateFirstAccessPassword(groupName?: string | null): string {
  const slug = resolveGroupSlug(groupName);
  const word = crypto.randomInt(2) === 0 ? 'Light' : 'House';
  const digits = String(crypto.randomInt(100)).padStart(2, '0');
  return `${slug}${word}${digits}`;
}

export interface QueryableDb {
  query: <T = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ) => Promise<{ rows: T[]; rowCount: number | null }>;
}

export async function resolvePrimaryGroupNameForPessoa(
  db: QueryableDb,
  pessoaId: string,
  preferredCelulaId?: string | null
): Promise<string | null> {
  if (preferredCelulaId) {
    const preferredRes = await db.query<{ nome: string }>(
      `SELECT nome FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [preferredCelulaId]
    );
    if (preferredRes.rows[0]?.nome) {
      return preferredRes.rows[0].nome;
    }
  }

  const memberRes = await db.query<{ nome: string }>(
    `SELECT c.nome
     FROM celula_membros cm
     INNER JOIN celulas c ON c.id = cm.celula_id
     WHERE cm.pessoa_id = $1
       AND cm.ativo = TRUE
       AND c.deleted_at IS NULL
     ORDER BY
       CASE cm.funcao
         WHEN 'LIDER' THEN 1
         WHEN 'CO_LIDER' THEN 2
         WHEN 'MEMBRO' THEN 3
         ELSE 4
       END ASC,
       cm.data_entrada ASC NULLS LAST,
       c.nome ASC
     LIMIT 1`,
    [pessoaId]
  );
  if (memberRes.rows[0]?.nome) {
    return memberRes.rows[0].nome;
  }

  const roleRes = await db.query<{ nome: string }>(
    `SELECT c.nome
     FROM usuario_papeis up
     INNER JOIN usuarios u ON u.id = up.usuario_id
     INNER JOIN celulas c ON c.id = up.celula_id
     WHERE u.pessoa_id = $1
       AND up.ativo = TRUE
       AND up.celula_id IS NOT NULL
       AND c.deleted_at IS NULL
     ORDER BY c.nome ASC
     LIMIT 1`,
    [pessoaId]
  );
  return roleRes.rows[0]?.nome ?? null;
}
