import { Request } from 'express';
import { pool } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { FinanceiroScope, resolveFinanceiroScope } from '../financeiro-scope';
import * as cadastrosRepo from '../repositories/cadastros.repository';
import { RelatorioQuery } from '../schemas/financeiro.schemas';

export const RELATORIOS_CATALOGO = [
  'fluxo-caixa-mensal',
  'fluxo-caixa-diario',
  'saldos-por-conta',
  'transferencias',
  'inadimplencia-atrasos',
  'receitas-por-categoria',
  'receitas-por-centro-custo',
  'receitas-por-conta',
  'receitas-por-pessoa',
  'receitas-pendentes',
  'despesas-por-categoria',
  'despesas-por-centro-custo',
  'despesas-por-conta',
  'despesas-por-contato',
  'despesas-pendentes',
] as const;

export type TipoRelatorioFinanceiro = (typeof RELATORIOS_CATALOGO)[number];

function scopeWhere(scope: FinanceiroScope, alias = 't'): { clause: string; params: unknown[] } {
  const prefix = alias ? `${alias}.` : '';
  if (scope.escopo === 'PRESBITERIO') {
    return {
      clause: `${prefix}escopo = 'PRESBITERIO' AND ${prefix}presbiterio_id = $1 AND ${prefix}igreja_id IS NULL`,
      params: [scope.presbiterioId],
    };
  }
  return {
    clause: `${prefix}escopo = 'LOCAL' AND ${prefix}igreja_id = $1`,
    params: [scope.igrejaId],
  };
}

function getDefaultPeriod(query: RelatorioQuery) {
  const now = new Date();
  const y = now.getUTCFullYear();
  return {
    inicio: query.data_inicio ?? `${y}-01-01`,
    fim: query.data_fim ?? `${y}-12-31`,
  };
}

export async function gerarRelatorio(
  req: Request,
  tipo: string,
  query: RelatorioQuery
): Promise<{
  tipo: string;
  titulo: string;
  moeda: 'BRL';
  colunas: string[];
  linhas: Array<Record<string, unknown>>;
}> {
  if (!RELATORIOS_CATALOGO.includes(tipo as TipoRelatorioFinanceiro)) {
    throw new AppError(404, `Relatório "${tipo}" não encontrado.`, 'NOT_FOUND');
  }

  const scope = resolveFinanceiroScope(req);
  const sw = scopeWhere(scope, 't');
  const { inicio, fim } = getDefaultPeriod(query);
  const params = [...sw.params, inicio, fim];

  switch (tipo as TipoRelatorioFinanceiro) {
    case 'saldos-por-conta': {
      const contas = await cadastrosRepo.listContasComSaldo(scope);
      return {
        tipo,
        titulo: 'Saldos por Conta',
        moeda: 'BRL',
        colunas: ['nome', 'saldo_inicial', 'saldo_atual'],
        linhas: contas.map((c) => ({
          nome: c.nome,
          saldo_inicial: c.saldo_inicial,
          saldo_atual: c.saldo_atual,
        })),
      };
    }

    case 'fluxo-caixa-mensal': {
      const res = await pool.query(
        `SELECT TO_CHAR(t.data_competencia, 'YYYY-MM') AS periodo,
                COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS receitas,
                COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS despesas
         FROM financeiro_transacoes t
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo IN ('RECEITA', 'DESPESA')
           AND t.data_competencia BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY 1 ASC`,
        params
      );
      return {
        tipo,
        titulo: 'Fluxo de Caixa Mensal',
        moeda: 'BRL',
        colunas: ['periodo', 'receitas', 'despesas'],
        linhas: res.rows,
      };
    }

    case 'fluxo-caixa-diario': {
      const res = await pool.query(
        `SELECT t.data_vencimento::text AS data,
                COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS receitas,
                COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' THEN t.valor ELSE 0 END), 0)::numeric(15,2)::text AS despesas
         FROM financeiro_transacoes t
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo IN ('RECEITA', 'DESPESA')
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY 1 ASC`,
        params
      );
      return {
        tipo,
        titulo: 'Fluxo de Caixa Diário',
        moeda: 'BRL',
        colunas: ['data', 'receitas', 'despesas'],
        linhas: res.rows,
      };
    }

    case 'transferencias': {
      const res = await pool.query(
        `SELECT t.data_vencimento::text AS data, t.tipo::text, fc.nome AS conta, t.descricao, t.valor::text
         FROM financeiro_transacoes t
         LEFT JOIN financeiro_contas fc ON fc.id = t.conta_id
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo IN ('TRANSF_ENVIADA', 'TRANSF_RECEBIDA')
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         ORDER BY t.data_vencimento DESC`,
        params
      );
      return {
        tipo,
        titulo: 'Transferências entre Contas',
        moeda: 'BRL',
        colunas: ['data', 'tipo', 'conta', 'descricao', 'valor'],
        linhas: res.rows,
      };
    }

    case 'inadimplencia-atrasos': {
      const res = await pool.query(
        `SELECT t.data_vencimento::text AS vencimento, t.tipo::text, t.descricao, t.valor::text
         FROM financeiro_transacoes t
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.status = 'PENDENTE'
           AND t.data_vencimento < CURRENT_DATE
         ORDER BY t.data_vencimento ASC`,
        sw.params
      );
      return {
        tipo,
        titulo: 'Inadimplência e Atrasos',
        moeda: 'BRL',
        colunas: ['vencimento', 'tipo', 'descricao', 'valor'],
        linhas: res.rows,
      };
    }

    case 'receitas-por-categoria':
    case 'despesas-por-categoria': {
      const targetTipo = tipo.startsWith('receitas') ? 'RECEITA' : 'DESPESA';
      const res = await pool.query(
        `SELECT COALESCE(cat.nome, 'Não Classificado') AS categoria,
                COUNT(*)::int AS quantidade,
                COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total
         FROM financeiro_transacoes t
         LEFT JOIN financeiro_categorias cat ON cat.id = t.categoria_id
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo = '${targetTipo}'
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY SUM(t.valor) DESC`,
        params
      );
      return {
        tipo,
        titulo: targetTipo === 'RECEITA' ? 'Receitas por Categoria' : 'Despesas por Categoria',
        moeda: 'BRL',
        colunas: ['categoria', 'quantidade', 'total'],
        linhas: res.rows,
      };
    }

    case 'receitas-por-centro-custo':
    case 'despesas-por-centro-custo': {
      const targetTipo = tipo.startsWith('receitas') ? 'RECEITA' : 'DESPESA';
      const res = await pool.query(
        `SELECT COALESCE(cc.nome, 'Sem Centro de Custo') AS centro_custo,
                COUNT(*)::int AS quantidade,
                COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total
         FROM financeiro_transacoes t
         LEFT JOIN financeiro_centros_custos cc ON cc.id = t.centro_custo_id
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo = '${targetTipo}'
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY SUM(t.valor) DESC`,
        params
      );
      return {
        tipo,
        titulo: targetTipo === 'RECEITA' ? 'Receitas por Centro de Custo' : 'Despesas por Centro de Custo',
        moeda: 'BRL',
        colunas: ['centro_custo', 'quantidade', 'total'],
        linhas: res.rows,
      };
    }

    case 'receitas-por-conta':
    case 'despesas-por-conta': {
      const targetTipo = tipo.startsWith('receitas') ? 'RECEITA' : 'DESPESA';
      const res = await pool.query(
        `SELECT COALESCE(fc.nome, 'Sem Conta') AS conta,
                COUNT(*)::int AS quantidade,
                COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total
         FROM financeiro_transacoes t
         LEFT JOIN financeiro_contas fc ON fc.id = t.conta_id
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo = '${targetTipo}'
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY SUM(t.valor) DESC`,
        params
      );
      return {
        tipo,
        titulo: targetTipo === 'RECEITA' ? 'Receitas por Conta' : 'Despesas por Conta',
        moeda: 'BRL',
        colunas: ['conta', 'quantidade', 'total'],
        linhas: res.rows,
      };
    }

    case 'receitas-por-pessoa': {
      const res = await pool.query(
        `SELECT COALESCE(p.nome_completo, 'Não Vinculado') AS pessoa,
                COUNT(*)::int AS quantidade,
                COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total
         FROM financeiro_transacoes t
         LEFT JOIN pessoas p ON p.id = t.pessoa_id
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo = 'RECEITA'
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY SUM(t.valor) DESC`,
        params
      );
      return {
        tipo,
        titulo: 'Receitas por Pessoa',
        moeda: 'BRL',
        colunas: ['pessoa', 'quantidade', 'total'],
        linhas: res.rows,
      };
    }

    case 'despesas-por-contato': {
      const res = await pool.query(
        `SELECT COALESCE(c.nome, 'Sem Fornecedor') AS contato,
                COUNT(*)::int AS quantidade,
                COALESCE(SUM(t.valor), 0)::numeric(15,2)::text AS total
         FROM financeiro_transacoes t
         LEFT JOIN financeiro_contatos c ON c.id = t.contato_id
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo = 'DESPESA'
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY SUM(t.valor) DESC`,
        params
      );
      return {
        tipo,
        titulo: 'Despesas por Fornecedor/Contato',
        moeda: 'BRL',
        colunas: ['contato', 'quantidade', 'total'],
        linhas: res.rows,
      };
    }

    case 'receitas-pendentes':
    case 'despesas-pendentes': {
      const targetTipo = tipo.startsWith('receitas') ? 'RECEITA' : 'DESPESA';
      const res = await pool.query(
        `SELECT t.data_vencimento::text AS vencimento, t.descricao, t.valor::text
         FROM financeiro_transacoes t
         WHERE ${sw.clause} AND t.deleted_at IS NULL AND t.tipo = '${targetTipo}' AND t.status = 'PENDENTE'
           AND t.data_vencimento BETWEEN $2::date AND $3::date
         ORDER BY t.data_vencimento ASC`,
        params
      );
      return {
        tipo,
        titulo: targetTipo === 'RECEITA' ? 'Receitas Pendentes' : 'Despesas Pendentes',
        moeda: 'BRL',
        colunas: ['vencimento', 'descricao', 'valor'],
        linhas: res.rows,
      };
    }
  }
}

export function formatRelatorioCsv(colunas: string[], linhas: Array<Record<string, unknown>>): string {
  const header = colunas.join(';');
  const body = linhas
    .map((row) =>
      colunas
        .map((c) => `"${String(row[c] ?? '').replace(/"/g, '""')}"`)
        .join(';')
    )
    .join('\n');
  return `\uFEFF${header}\n${body}`;
}

export function formatRelatorioXlsxXml(
  titulo: string,
  colunas: string[],
  linhas: Array<Record<string, unknown>>
): string {
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const headerRow = `<Row>${colunas.map((c) => `<Cell><Data ss:Type="String">${esc(c)}</Data></Cell>`).join('')}</Row>`;
  const dataRows = linhas
    .map(
      (r) =>
        `<Row>${colunas.map((c) => `<Cell><Data ss:Type="String">${esc(r[c])}</Data></Cell>`).join('')}</Row>`
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${esc(titulo.slice(0, 30))}">
    <Table>${headerRow}${dataRows}</Table>
  </Worksheet>
</Workbook>`;
}

const WIN_ANSI_SPECIAL_MAP: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

function encodePdfWinAnsiLiteral(text: string): string {
  const normalized = text.replace(/\r?\n/g, ' ');
  let out = '';
  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0x20;
    let byte: number | null = null;
    if (code >= 0x20 && code <= 0x7e) {
      byte = code;
    } else if (code >= 0xa0 && code <= 0xff) {
      byte = code;
    } else if (WIN_ANSI_SPECIAL_MAP[code] !== undefined) {
      byte = WIN_ANSI_SPECIAL_MAP[code]!;
    } else {
      const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const fallbackCode = stripped.codePointAt(0);
      if (fallbackCode !== undefined && fallbackCode >= 0x20 && fallbackCode <= 0x7e) {
        byte = fallbackCode;
      } else {
        byte = 0x3f; // '?'
      }
    }

    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out += `\\${String.fromCharCode(byte)}`;
    } else if (byte >= 0x20 && byte <= 0x7e) {
      out += String.fromCharCode(byte);
    } else {
      out += `\\${byte.toString(8).padStart(3, '0')}`;
    }
  }
  return out;
}

export function formatRelatorioPdfBuffer(
  titulo: string,
  colunas: string[],
  linhas: Array<Record<string, unknown>>
): Buffer {
  const ROWS_PER_PAGE = 42;
  const formattedRows =
    linhas.length > 0
      ? linhas.map((r) => colunas.map((c) => String(r[c] ?? '')).join(' | '))
      : ['Nenhum registro encontrado no período.'];

  const totalPages = Math.max(1, Math.ceil(formattedRows.length / ROWS_PER_PAGE));
  const pageStreams: string[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const pageRows = formattedRows.slice(
      pageIdx * ROWS_PER_PAGE,
      (pageIdx + 1) * ROWS_PER_PAGE
    );
    const ops: string[] = [];
    const headerTitle = `Lighthouse Sistema de Gestão Ministerial - ${titulo}`;
    const pageLabel = `Página ${pageIdx + 1} de ${totalPages}`;
    const colHeader = colunas.join(' | ');

    ops.push(`BT /F2 11 Tf 40 800 Td (${encodePdfWinAnsiLiteral(headerTitle)}) Tj ET`);
    ops.push(`BT /F1 9 Tf 480 800 Td (${encodePdfWinAnsiLiteral(pageLabel)}) Tj ET`);
    ops.push(`BT /F2 9 Tf 40 778 Td (${encodePdfWinAnsiLiteral(colHeader)}) Tj ET`);

    pageRows.forEach((rowText, rowIdx) => {
      const y = 758 - rowIdx * 16;
      ops.push(`BT /F1 9 Tf 40 ${y} Td (${encodePdfWinAnsiLiteral(rowText)}) Tj ET`);
    });

    pageStreams.push(ops.join('\n'));
  }

  // Object layout:
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica WinAnsi), 4: Font F2 (Helvetica-Bold WinAnsi)
  // For page i (0..totalPages-1): pageObjId = 5 + i*2, contentObjId = 6 + i*2
  const pageObjIds = pageStreams.map((_, i) => 5 + i * 2);
  const objects: Array<{ id: number; body: string }> = [
    { id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    {
      id: 2,
      body: `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`,
    },
    {
      id: 3,
      body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    },
    {
      id: 4,
      body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    },
  ];

  pageStreams.forEach((stream, i) => {
    const pageObjId = 5 + i * 2;
    const contentObjId = 6 + i * 2;
    const streamLen = Buffer.byteLength(stream, 'ascii');
    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentObjId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`,
    });
    objects.push({
      id: contentObjId,
      body: `<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`,
    });
  });

  const chunks: Buffer[] = [];
  let offset = 0;
  const pushAscii = (str: string) => {
    const buf = Buffer.from(str, 'ascii');
    chunks.push(buf);
    offset += buf.length;
  };

  pushAscii('%PDF-1.4\n');
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets[obj.id] = offset;
    pushAscii(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
  }

  const xrefOffset = offset;
  const totalObjects = objects.length;
  pushAscii(`xref\n0 ${totalObjects + 1}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id += 1) {
    pushAscii(`${String(offsets[id]!).padStart(10, '0')} 00000 n \n`);
  }
  pushAscii(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.concat(chunks);
}
