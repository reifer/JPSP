import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertSameFinanceiroScope, resolveFinanceiroScope } from '../financeiro-scope';
import * as cadastrosRepo from '../repositories/cadastros.repository';
import * as transacaoRepo from '../repositories/transacao.repository';
import { ImportarTransacoesInput } from '../schemas/financeiro.schemas';

interface ParsedItem {
  linha: number;
  data: string;
  descricao: string;
  valor: number;
  tipo: 'RECEITA' | 'DESPESA';
  duplicada: boolean;
}

function normalizeDate(raw: string): string | null {
  const clean = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const br = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const ofx = clean.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofx) return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  return null;
}

function parseAmount(raw: string): number | null {
  const clean = raw.trim().replace(/[R$\s]/g, '');
  if (!clean) return null;
  const normalized =
    clean.includes(',') && clean.includes('.')
      ? clean.replace(/\./g, '').replace(',', '.')
      : clean.includes(',')
      ? clean.replace(',', '.')
      : clean;
  const num = Number(normalized);
  return Number.isFinite(num) && num !== 0 ? Number(num.toFixed(2)) : null;
}

function parseCsv(conteudo: string): Array<Omit<ParsedItem, 'duplicada'>> {
  const lines = conteudo
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const items: Array<Omit<ParsedItem, 'duplicada'>> = [];

  lines.forEach((line, idx) => {
    const sep = line.includes(';') ? ';' : ',';
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) return;
    const data = normalizeDate(cols[0]!);
    if (!data) return; // pula cabeçalho
    const descricao = cols[1]!.slice(0, 255) || 'Lançamento importado';
    const amount = parseAmount(cols[2]!);
    if (amount === null) return;
    const tipoCol = cols[3]?.toUpperCase();
    const tipo: 'RECEITA' | 'DESPESA' =
      tipoCol === 'DESPESA' || amount < 0 ? 'DESPESA' : 'RECEITA';
    items.push({
      linha: idx + 1,
      data,
      descricao,
      valor: Math.abs(amount),
      tipo,
    });
  });

  return items;
}

function parseOfx(conteudo: string): Array<Omit<ParsedItem, 'duplicada'>> {
  const blocks = conteudo.split(/<STMTTRN>/i).slice(1);
  const items: Array<Omit<ParsedItem, 'duplicada'>> = [];

  blocks.forEach((block, idx) => {
    const dtMatch = block.match(/<DTPOSTED>([^\r\n<]+)/i);
    const amtMatch = block.match(/<TRNAMT>([^\r\n<]+)/i);
    const memoMatch = block.match(/<(?:MEMO|NAME)>([^\r\n<]+)/i);

    const data = dtMatch ? normalizeDate(dtMatch[1]!) : null;
    const amount = amtMatch ? parseAmount(amtMatch[1]!) : null;
    if (!data || amount === null) return;

    items.push({
      linha: idx + 1,
      data,
      descricao: (memoMatch?.[1]?.trim() || 'Lançamento OFX').slice(0, 255),
      valor: Math.abs(amount),
      tipo: amount < 0 ? 'DESPESA' : 'RECEITA',
    });
  });

  return items;
}

export async function importarTransacoes(req: Request, input: ImportarTransacoesInput) {
  const scope = resolveFinanceiroScope(req);

  if (input.conta_id) {
    const conta = await cadastrosRepo.findContaByIdRaw(input.conta_id);
    if (!conta) throw new AppError(404, 'Conta não encontrada.', 'NOT_FOUND');
    assertSameFinanceiroScope(conta, scope);
  }

  const rawItems =
    input.formato === 'OFX' ? parseOfx(input.conteudo) : parseCsv(input.conteudo);

  const preview: ParsedItem[] = [];
  for (const item of rawItems) {
    const dup = await transacaoRepo.findDuplicateCandidate(scope, {
      data_vencimento: item.data,
      valor: item.valor,
      descricao: item.descricao,
    });
    preview.push({ ...item, duplicada: Boolean(dup) });
  }

  if (!input.confirmar) {
    return {
      confirmado: false,
      total_lidos: preview.length,
      novos: preview.filter((p) => !p.duplicada).length,
      duplicados: preview.filter((p) => p.duplicada).length,
      itens: preview,
    };
  }

  const novos = preview.filter((p) => !p.duplicada);
  const createdIds = await withTransaction(async (client) => {
    const ids: string[] = [];
    for (const item of novos) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO financeiro_transacoes (
           escopo, presbiterio_id, igreja_id, conta_id, tipo, status,
           descricao, valor, data_competencia, data_vencimento, data_pagamento
         ) VALUES ($1,$2,$3,$4,$5,'PAGO',$6,$7,$8,$8,$8)
         RETURNING id`,
        [
          scope.escopo,
          scope.presbiterioId,
          scope.igrejaId,
          input.conta_id ?? null,
          item.tipo,
          item.descricao,
          item.valor,
          item.data,
        ]
      );
      ids.push(res.rows[0]!.id);
    }

    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_transacoes',
        entidade_id: ids[0] ?? req.user?.id ?? '00000000-0000-0000-0000-000000000000',
        acao: 'IMPORT',
        dados_novos: {
          formato: input.formato,
          importados: ids.length,
          duplicados_ignorados: preview.length - novos.length,
        },
        ip_address: req.ip ?? null,
      },
      client
    );

    return ids;
  });

  return {
    confirmado: true,
    total_lidos: preview.length,
    importados: createdIds.length,
    duplicados_ignorados: preview.length - novos.length,
    itens: preview,
  };
}
