import { NextFunction, Request, Response } from 'express';
import * as cadastrosService from '../services/cadastros.service';
import * as historicoService from '../services/historico.service';
import * as importacaoService from '../services/importacao.service';
import * as orcamentoService from '../services/orcamento.service';
import * as relatoriosService from '../services/relatorios.service';
import * as transacaoService from '../services/transacao.service';
import * as transferenciaService from '../services/transferencia.service';
import {
  HistoricoQuerySchema,
  ListTransacoesQuerySchema,
  RelatorioQuerySchema,
} from '../schemas/financeiro.schemas';

export async function visaoGeral(req: Request, res: Response, next: NextFunction) {
  try {
    const janela = typeof req.query.janela === 'string' ? req.query.janela : undefined;
    const data = await transacaoService.getVisaoGeral(req, janela);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function consolidadoPresbiterio(req: Request, res: Response, next: NextFunction) {
  try {
    const ano = req.query.ano_fiscal ? Number(req.query.ano_fiscal) : undefined;
    const data = await transacaoService.getConsolidadoPresbiterio(req, ano);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function listTransacoes(req: Request, res: Response, next: NextFunction) {
  try {
    const query = ListTransacoesQuerySchema.parse(req.query);
    const result = await transacaoService.listTransacoes(req, query);
    res.json({ data: result.items, resumo: result.resumo, meta: result.meta });
  } catch (err) {
    next(err);
  }
}

export async function meusComprovantes(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await transacaoService.listMeusComprovantes(req);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createTransacao(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await transacaoService.createTransacao(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createTransferencia(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await transferenciaService.createTransferencia(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function importarTransacoes(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await importacaoService.importarTransacoes(req, req.body);
    res.status(data.confirmado ? 201 : 200).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateTransacao(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await transacaoService.updateTransacao(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function batchUpdateStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await transacaoService.batchUpdateStatus(req, req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteTransacao(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await transacaoService.deleteTransacao(req, String(req.params.id));
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

// --- Contas ---
export async function listContas(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.listContas(req);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createConta(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.createConta(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateConta(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.updateConta(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteConta(req: Request, res: Response, next: NextFunction) {
  try {
    await cadastrosService.deleteConta(req, String(req.params.id));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

// --- Categorias ---
export async function listCategorias(req: Request, res: Response, next: NextFunction) {
  try {
    const tipo =
      req.query.tipo === 'RECEITA' || req.query.tipo === 'DESPESA' ? req.query.tipo : undefined;
    const data = await cadastrosService.listCategorias(req, tipo);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createCategoria(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.createCategoria(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateCategoria(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.updateCategoria(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteCategoria(req: Request, res: Response, next: NextFunction) {
  try {
    await cadastrosService.deleteCategoria(req, String(req.params.id));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

// --- Centros de Custos ---
export async function listCentrosCustos(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.listCentrosCustos(req);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createCentroCusto(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.createCentroCusto(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateCentroCusto(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.updateCentroCusto(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteCentroCusto(req: Request, res: Response, next: NextFunction) {
  try {
    await cadastrosService.deleteCentroCusto(req, String(req.params.id));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

// --- Contatos ---
export async function listContatoCategorias(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.listContatoCategorias(req);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createContatoCategoria(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.createContatoCategoria(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function listContatos(req: Request, res: Response, next: NextFunction) {
  try {
    const categoriaId = typeof req.query.categoria_id === 'string' ? req.query.categoria_id : undefined;
    const data = await cadastrosService.listContatos(req, categoriaId);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createContato(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.createContato(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateContato(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await cadastrosService.updateContato(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteContato(req: Request, res: Response, next: NextFunction) {
  try {
    await cadastrosService.deleteContato(req, String(req.params.id));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

// --- Orçamentos ---
export async function listOrcamentos(req: Request, res: Response, next: NextFunction) {
  try {
    const ano_fiscal = req.query.ano_fiscal ? Number(req.query.ano_fiscal) : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const data = await orcamentoService.listOrcamentos(req, { ano_fiscal, status });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function getOrcamentoDetalhado(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await orcamentoService.getOrcamentoDetalhado(req, String(req.params.id));
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createOrcamento(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await orcamentoService.createOrcamento(req, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateOrcamento(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await orcamentoService.updateOrcamento(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function upsertOrcamentoLinhas(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await orcamentoService.upsertOrcamentoLinhas(req, String(req.params.id), req.body);
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteOrcamento(req: Request, res: Response, next: NextFunction) {
  try {
    await orcamentoService.deleteOrcamento(req, String(req.params.id));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

// --- Relatórios & Histórico ---
export async function gerarRelatorio(req: Request, res: Response, next: NextFunction) {
  try {
    const query = RelatorioQuerySchema.parse(req.query);
    const report = await relatoriosService.gerarRelatorio(req, String(req.params.tipo), query);

    if (query.formato === 'csv') {
      const csv = relatoriosService.formatRelatorioCsv(report.colunas, report.linhas);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${report.tipo}.csv"`);
      res.send(csv);
      return;
    }

    if (query.formato === 'xlsx') {
      const xml = relatoriosService.formatRelatorioXlsxXml(report.titulo, report.colunas, report.linhas);
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${report.tipo}.xls"`);
      res.send(xml);
      return;
    }

    if (query.formato === 'pdf') {
      const pdf = relatoriosService.formatRelatorioPdfBuffer(report.titulo, report.colunas, report.linhas);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${report.tipo}.pdf"`);
      res.send(pdf);
      return;
    }

    res.json({ data: report });
  } catch (err) {
    next(err);
  }
}

export async function listHistorico(req: Request, res: Response, next: NextFunction) {
  try {
    const query = HistoricoQuerySchema.parse(req.query);
    const result = await historicoService.listHistoricoFinanceiro(req, query);
    res.json({ data: result.items, meta: result.meta });
  } catch (err) {
    next(err);
  }
}
