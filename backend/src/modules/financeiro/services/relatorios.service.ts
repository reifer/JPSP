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

export function formatRelatorioPdfBuffer(
  titulo: string,
  colunas: string[],
  linhas: Array<Record<string, unknown>>
): Buffer {
  const textLines = [
    `Lighthouse Sistema de Gestão Ministerial - ${titulo}`,
    colunas.join(' | '),
    ...linhas.slice(0, 45).map((r) => colunas.map((c) => String(r[c] ?? '')).join(' | ')),
  ];
  const escaped = textLines
    .map((line, idx) => `BT /F1 10 Tf 40 ${780 - idx * 15} Td (${line.replace(/[()\\]/g, '')}) Tj ET`)
    .join('\n');
  const stream = escaped;
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream
${stream}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
${320 + Buffer.byteLength(stream)}
%%EOF`;
  return Buffer.from(pdf, 'utf-8');
}
