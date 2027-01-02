# SDD-04: Módulo Financeiro (Tesouraria, Orçamento Anual, Caixa Híbrido e Auditoria)

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** Financeiro (`/financeiro` — Tesouraria, Fluxo de Caixa, Plano de Contas, Orçamentos e Auditoria)
- **Stack Alvo:** Node.js + TypeScript + PostgreSQL + React + Zod
- **Dependências Core:** `sdd-core-arquitetura.md`, `00-DB-SCHEMA-GLOBAL.md` (`presbiterios`, `igrejas_locais`, `celulas`, `pessoas`, `usuarios`, `usuario_papeis`, `audit_logs`) e `06-UI-UX-FLUXOS.md`
- **Status:** Pronto para Implementação em IDE

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Conforme regra vigente (`docs/Estruturacao_RBAC.md`, marca **Lighthouse Sistema de Gestão Ministerial**, até Migration `025`), todas as rotas `/api/v1/financeiro/*` são restritas exclusivamente a **`ADMIN_LOCAL`** e designados locais **`FINANCEIRO`** na própria `igreja_id` (extinguindo `TESOUREIRO_LOCAL`), **com exceção** de `GET /api/v1/financeiro/transacoes/meus-comprovantes`, liberado aos 4 papéis estritamente para os próprios lançamentos (`pessoa_id = req.user.pessoa_id`). O **`ADMIN_GLOBAL`** recebe **`403 Forbidden`** nas rotas financeiras (endpoint `/consolidado-presbiterio` removido). Inclui `import_hash` único para idempotência de importações CSV/OFX, índice único em `financeiro_orcamento_linhas`, download autenticado via `Blob` e exportação PDF multipágina WinAnsi (`PR-05`, `PR-08`).

---

## 1. Escopo e Regras de Negócio do Presbitério

O módulo **Financeiro** gerencia a tesouraria, o fluxo de caixa, o planejamento orçamentário anual e a trilha de auditoria financeira sob uma arquitetura **multi-tenant estritamente segregada** entre o **Caixa do Presbitério** (`escopo = 'PRESBITERIO'`) e os **13 Caixas Locais das Igrejas** (`escopo = 'LOCAL'`, identificados por `igreja_id`). Diferentemente dos módulos de Agenda e Ensino — em que recursos do Presbitério são exibidos nas listagens locais —, o módulo Financeiro garante sigilo contábil absoluto: nenhuma igreja local visualiza o caixa do Presbitério ou o caixa de outra igreja.

### 1.1. Matriz de Visibilidade e Permissões por Papel

As permissões são validadas pelo middleware `TenantGuard` + `RoleGuard` a partir de `usuario_papeis` e dos cabeçalhos `X-Context-Igreja-Id` e `X-Context-Modo`:

| **Papel (`papeis.codigo`)** | **Escopo de Acesso** | **Contas, Categorias, Centros de Custos e Contatos** | **Transações, Transferências e Orçamentos** | **Relatórios e Auditoria (`audit_logs`)** |
| --- | --- | --- | --- | --- |
| **`ADMIN_GLOBAL`** *(Pastor do Presbitério)* | `PRESBITERIO` + 13 `igrejas_locais` | CRUD completo no caixa do Presbitério (`escopo = 'PRESBITERIO'`) e suporte quando alterna para uma `igreja_id`. | CRUD completo no caixa do Presbitério; leitura e auditoria nos caixas das 13 igrejas; visualização consolidada agregada. | Acessa os 15 relatórios do Presbitério, o consolidado das 13 igrejas e o histórico completo de ações. |
| **`DIRETORIA_PRESBITERIO`** | `PRESBITERIO` | Leitura e apoio administrativo no escopo do Presbitério (sem alterar configurações críticas de tenant). | Leitura de relatórios e apoio operacional conforme permissões granulares em `papeis.permissoes`. | Leitura de relatórios e histórico do escopo `PRESBITERIO`. |
| **`ADMIN_LOCAL`** *(Líder Geral Local)* | Apenas sua `igreja_id` | CRUD completo de contas, categorias, centros de custos e contatos da própria `igreja_id`. | CRUD completo de receitas, despesas, transferências e orçamentos da própria `igreja_id`. | Acessa todos os 15 relatórios e o histórico completo da própria `igreja_id`. |
| **`TESOUREIRO_LOCAL`** | Apenas sua `igreja_id` | CRUD completo no módulo Financeiro da própria `igreja_id` + leitura básica de `pessoas` para vincular contribuições. | CRUD completo de transações, transferências, importação e orçamentos da própria `igreja_id`. | Acessa todos os 15 relatórios e o histórico completo da própria `igreja_id`. |
| **`LIDER_CELULA`** | Sem acesso financeiro | Sem acesso (`403 Forbidden`). | Sem acesso (`403 Forbidden`). | Sem acesso (`403 Forbidden`). |
| **`PROFESSOR_ENSINO`** | Sem acesso financeiro | Sem acesso (`403 Forbidden`). | Sem acesso (`403 Forbidden`). | Sem acesso (`403 Forbidden`). |
| **`MEMBRO`** *(Jovem)* | Apenas próprio `pessoa_id` | Sem acesso administrativo (`403 Forbidden`). | Sem acesso de escrita; visualiza apenas seus próprios comprovantes, dízimos/ofertas vinculados ao seu `pessoa_id` e inscrições pagas. | Sem acesso a relatórios ou logs administrativos (`403 Forbidden`). |

### 1.2. Segregação Estrita de Caixas (`PRESBITERIO` vs. `LOCAL`) e Visão Consolidada

1. **Caixa do Presbitério (`escopo = 'PRESBITERIO'`):** Armazena receitas de inscrições em eventos globais, repasses, patrocínios e despesas do Presbitério com `presbiterio_id` preenchido e `igreja_id IS NULL`. Apenas papéis de nível `PRESBITERIO` podem ler ou escrever nesses registros.
2. **Caixas das 13 Igrejas (`escopo = 'LOCAL'`):** Cada igreja possui suas próprias contas bancárias/caixas, plano de contas, centros de custos, contatos, transações e orçamentos isolados por `WHERE escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId`.
3. **Visão Consolidada do `ADMIN_GLOBAL`:** Quando `X-Context-Modo = 'PRESBITERIO'`, o `ADMIN_GLOBAL` acessa o painel consolidado que soma saldos atuais, receitas realizadas, despesas pagas e execução orçamentária por unidade das 13 igrejas (sem misturar lançamentos individuais na mesma lista operacional, mantendo filtro explícito por unidade).
4. **Sub-escopo Opcional por Célula (`celula_id`):** Uma transação local pode opcionalmente referenciar uma `celula_id` (da mesma `igreja_id`) para rastrear ofertas ou despesas de atividades de célula sem expor o caixa da igreja ao `LIDER_CELULA`.

### 1.3. Precisão Monetária, Saldo Inicial e Transferências em Duas Pernas

- **Tipo Monetário Obrigatório:** Todos os valores monetários em banco e backend utilizam estritamente `NUMERIC(15,2)` (nunca `FLOAT` ou `DOUBLE`) e exibição padronizada em Reais (`R$`), corrigindo a falha de localização (`US$`) observada na tela legada de Orçamentos Anuais.
- **Saldo Inicial Estruturado:** Cada conta em `financeiro_contas` possui a coluna `saldo_inicial NUMERIC(15,2) NOT NULL DEFAULT 0.00`, eliminando a prática legada de lançar despesas artificiais de ajuste (como *"Ajuste de Saldo Inicial"*), que distorcem o resultado operacional anual. O saldo atual de uma conta é calculado como `saldo_inicial + SUM(receitas_pagas) + SUM(transf_recebidas_pagas) - SUM(despesas_pagas) - SUM(transf_enviadas_pagas)`.
- **Transferências entre Contas (`TRANSF_ENVIADA` e `TRANSF_RECEBIDA`):** Toda transferência entre duas contas da mesma unidade (`igreja_id` ou `presbiterio_id`) é executada em transação atômica criando dois registros espelhados em `financeiro_transacoes` ligados reciprocamente por `transacao_par_id`:
  - Perna de saída (`tipo = 'TRANSF_ENVIADA'`, `conta_id = conta_origem_id`).
  - Perna de entrada (`tipo = 'TRANSF_RECEBIDA'`, `conta_id = conta_destino_id`).
  - Ambas ficam isoladas dos somatórios de `RECEITA` e `DESPESA` nos KPIs operacionais e no orçamento, aparecendo exclusivamente no saldo das contas e no relatório de Transferências.

### 1.4. Regimes Contábeis, Orçamentos Anuais e Lançamentos Órfãos

- **Status e Datas da Transação:** Cada lançamento possui `status` (`PAGO` ou `PENDENTE`) e três datas explícitas: `data_competencia`, `data_vencimento` e `data_pagamento` (`NULL` quando `PENDENTE`).
  - Registros `PAGO` compõem o **Saldo Atual**, **Total Recebido** e **Total Pago**.
  - Registros `PENDENTE` compõem **A Receber** e **A Pagar**, gerando alerta de **atraso** quando `data_vencimento < CURRENT_DATE`.
- **Orçamentos Anuais Versionados (`financeiro_orcamentos`):**
  - Liberado nativamente para `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` e `ADMIN_GLOBAL` (sem paywall de plano).
  - Suporta escolha explícita do `metodo_contabil` (`CAIXA` apura realizado por `data_pagamento` com `status = 'PAGO'`; `COMPETENCIA` apura por `data_competencia`), `versao_rotulo` (ex.: `Versão inicial`, `Revisão Semestral`) e ciclo de vida (`RASCUNHO` → `APROVADO` → `ENCERRADO` ou `CANCELADO`).
  - Os KPIs orçamentários exibem Planejado vs. Realizado, Execução %, Desvio do Saldo, Saldo Projetado (baseado na média de meses decorridos) e **Não Classificado** (transações sem categoria).
- **Prevenção de Lançamentos Órfãos:** Embora o banco aceite `conta_id`, `categoria_id` e `centro_custo_id` anuláveis (`Sem conta`, `Sem categoria`, `Sem centro de custo`) para flexibilidade na importação inicial, o formulário de lançamento incentiva classificação obrigatória para reduzir distorções no indicador `NÃO CLASSIFICADO`.

### 1.5. Integrações com Pessoas, Agenda e Auditoria Nativa (Sem Paywall)

- **Contatos Financeiros vs. Pessoas:** Fornecedores e parceiros (`PF` ou `PJ`) são gerenciados em `financeiro_contatos` (segmentados por `financeiro_contato_categorias`), enquanto dízimos, ofertas nominais e taxas pagas por jovens vinculam `pessoa_id` à tabela `pessoas` (permitindo ao `TESOUREIRO_LOCAL` leitura restrita de `pessoas` e ao `MEMBRO` consultar seus próprios recibos).
- **Eventos Pagos (`Agenda ↔ Financeiro`):** Inscrições confirmadas em eventos pagos (`agenda_evento_inscricoes`) geram ou vinculam uma receita em `financeiro_transacoes` (`transacao_financeira_id`) associada ao `centro_custo_id` do evento (ex.: *Peniel*, *Conferência*).
- **Auditoria Imutável e Estorno:** Diferentemente do sistema legado — que bloqueava o `Histórico de ações` no plano Diamante e permitia exclusão física de transferências —, toda criação, edição, baixa em lote, estorno e arquivamento grava registro imutável em `audit_logs` com `dados_anteriores`, `dados_novos`, `usuario_id`, `igreja_id` e `ip_address`. Transações pagas já conciliadas não devem ser apagadas fisicamente; utiliza-se *soft delete* (`deleted_at`) ou lançamento de estorno rastreável.

---

## 2. Modelagem de Dados Específica (PostgreSQL)

As definições abaixo seguem exatamente o schema unificado em `00-DB-SCHEMA-GLOBAL.md`, adotando UUIDs gerados por `pgcrypto` e precisão monetária `NUMERIC(15,2)`.

### 2.1. Enums de Domínio do Módulo

```sql
-- Reutiliza escopo_recurso_enum ('PRESBITERIO', 'LOCAL') do Core
CREATE TYPE tipo_categoria_financeira_enum AS ENUM ('RECEITA', 'DESPESA');
CREATE TYPE tipo_pessoa_contato_enum AS ENUM ('PF', 'PJ');
CREATE TYPE tipo_transacao_enum AS ENUM ('RECEITA', 'DESPESA', 'TRANSF_ENVIADA', 'TRANSF_RECEBIDA');
CREATE TYPE status_transacao_enum AS ENUM ('PAGO', 'PENDENTE');
CREATE TYPE metodo_contabil_enum AS ENUM ('CAIXA', 'COMPETENCIA');
CREATE TYPE status_orcamento_enum AS ENUM ('RASCUNHO', 'APROVADO', 'ENCERRADO', 'CANCELADO');
```

### 2.2. Tabelas, Constraints e Índices

```sql
-- 1. Contas Bancárias e Caixas Físicos
CREATE TABLE financeiro_contas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL,
    descricao VARCHAR(255),
    saldo_inicial NUMERIC(15,2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_conta_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 2. Categorias Financeiras (Plano de Contas)
CREATE TABLE financeiro_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL,
    descricao TEXT,
    tipo tipo_categoria_financeira_enum NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 3. Centros de Custos (Projetos, Eventos, Ministérios)
CREATE TABLE financeiro_centros_custos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_cc_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 4. Categorias de Contatos (Fornecedores / Parceiros)
CREATE TABLE financeiro_contato_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_contato_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 5. Contatos Financeiros (PF/PJ)
CREATE TABLE financeiro_contatos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES financeiro_contato_categorias(id) ON DELETE SET NULL,
    tipo_pessoa tipo_pessoa_contato_enum NOT NULL DEFAULT 'PF',
    nome VARCHAR(180) NOT NULL,
    email VARCHAR(255),
    telefone_1 VARCHAR(30),
    telefone_2 VARCHAR(30),
    anotacoes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_contato_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 6. Transações Financeiras (Receitas, Despesas e Pernas de Transferência)
CREATE TABLE financeiro_transacoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    conta_id UUID REFERENCES financeiro_contas(id) ON DELETE SET NULL,
    categoria_id UUID REFERENCES financeiro_categorias(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    contato_id UUID REFERENCES financeiro_contatos(id) ON DELETE SET NULL,
    pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
    transacao_par_id UUID REFERENCES financeiro_transacoes(id) ON DELETE SET NULL,
    tipo tipo_transacao_enum NOT NULL,
    status status_transacao_enum NOT NULL DEFAULT 'PAGO',
    descricao VARCHAR(255) NOT NULL,
    valor NUMERIC(15,2) NOT NULL CHECK (valor >= 0),
    data_competencia DATE NOT NULL,
    data_vencimento DATE NOT NULL,
    data_pagamento DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_transacao_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 7. Orçamentos Anuais Versionados
CREATE TABLE financeiro_orcamentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    ano_fiscal SMALLINT NOT NULL,
    nome VARCHAR(150) NOT NULL,
    metodo_contabil metodo_contabil_enum NOT NULL DEFAULT 'CAIXA',
    versao_rotulo VARCHAR(50) NOT NULL DEFAULT 'Versão inicial',
    status status_orcamento_enum NOT NULL DEFAULT 'RASCUNHO',
    observacoes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_orc_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- 8. Linhas Mensais do Orçamento
CREATE TABLE financeiro_orcamento_linhas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    orcamento_id UUID NOT NULL REFERENCES financeiro_orcamentos(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES financeiro_categorias(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    mes SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
    valor_planejado NUMERIC(15,2) NOT NULL DEFAULT 0.00
);

-- Índices Parciais e de Unicidade
CREATE UNIQUE INDEX uq_fin_cat_local ON financeiro_categorias(igreja_id, tipo, nome) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cat_presb ON financeiro_categorias(presbiterio_id, tipo, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cc_local ON financeiro_centros_custos(igreja_id, nome) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cc_presb ON financeiro_centros_custos(presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE INDEX idx_fin_contas_escopo ON financeiro_contas(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_tenant_datas ON financeiro_transacoes(escopo, igreja_id, status, data_vencimento) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_competencia ON financeiro_transacoes(igreja_id, data_competencia) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_pessoa ON financeiro_transacoes(pessoa_id) WHERE deleted_at IS NULL;
```

### 2.3. Regras de Soft Delete, Integridade Contábil e Auditoria

1. **Unicidade por Tipo no Plano de Contas:** Os índices `uq_fin_cat_local` e `uq_fin_cat_presb` incluem `tipo`, permitindo que o mesmo nome (ex.: `Lighthouse` ou `Conferência`) exista tanto em `RECEITA` quanto em `DESPESA`.
2. **Soft Delete Coordenado em Transferências:** Ao cancelar/excluir logicamente uma perna de transferência (`TRANSF_ENVIADA` ou `TRANSF_RECEBIDA`), o serviço deve preencher `deleted_at = NOW()` nas **duas** pontas ligadas por `transacao_par_id` dentro da mesma transação SQL, garantindo que o saldo não fique desbalanceado.
3. **Trilha Imutável em `audit_logs`:** Toda mutação em contas, categorias, centros de custos, contatos, transações, transferências e orçamentos grava `entidade`, `entidade_id`, `acao`, `dados_anteriores`, `dados_novos` (incluindo o valor monetário e descrição), `usuario_id`, `igreja_id` e `presbiterio_id` em `audit_logs`.

---

## 3. Contratos de API (REST)

Todas as rotas exigem `Authorization: Bearer <jwt>`, passam pelo `TenantGuard` e aplicam validação estrita de DTOs via **Zod**.

### 3.1. Catálogo de Endpoints

| **Método** | **Rota (`/api/v1/financeiro/...`)** | **Descrição** | **Papéis Permitidos** |
| --- | --- | --- | --- |
| `GET` | `/visao-geral` | KPIs diários/mensais, saldos por conta e resumo anual/mensal | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET` | `/consolidado-presbiterio` | KPIs agregados das 13 igrejas + caixa do Presbitério (apenas modo global) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO` |
| `GET` | `/transacoes` | Listagem paginada com filtros (`periodo`, `tipo[]`, `status[]`, `conta_ids[]`, `centro_custo_ids[]`, `categoria_ids[]`, `q`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET` | `/transacoes/meus-comprovantes` | Lista contribuições e pagamentos vinculados ao `pessoa_id` autenticado | `MEMBRO` (e qualquer papel para seu próprio perfil) |
| `POST` | `/transacoes` | Cria receita ou despesa (`201 Created`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `POST` | `/transacoes/transferencia` | Cria transferência atômica em duas pernas (`TRANSF_ENVIADA` + `TRANSF_RECEBIDA`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `POST` | `/transacoes/importar` | Importa lote OFX/CSV com prévia e detecção de duplicidade | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `PATCH` | `/transacoes/:id` | Atualiza lançamento (bloqueia mudança de escopo) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `PATCH` | `/transacoes/lote/status` | Baixa ou reabre múltiplas transações selecionadas (`PAGO` / `PENDENTE`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `DELETE` | `/transacoes/:id` | Soft delete (e do par vinculado em caso de transferência) + log em `audit_logs` | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET`/`POST`/`PATCH`/`DELETE` | `/contas`, `/contas/:id` | CRUD de contas bancárias/caixas (com `saldo_inicial`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET`/`POST`/`PATCH`/`DELETE` | `/categorias`, `/categorias/:id` | CRUD de plano de contas (`RECEITA` / `DESPESA`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET`/`POST`/`PATCH`/`DELETE` | `/centros-custos`, `/centros-custos/:id` | CRUD de centros de custos | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET`/`POST`/`PATCH`/`DELETE` | `/contatos`, `/contatos/:id`, `/contato-categorias` | CRUD de fornecedores/parceiros PF/PJ e suas categorias | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET`/`POST`/`PATCH` | `/orcamentos`, `/orcamentos/:id`, `/orcamentos/:id/linhas` | CRUD de orçamentos anuais versionados, linhas mensais e cálculo de execução | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET` | `/relatorios/:tipo` | Gera um dos 15 relatórios (`fluxo-caixa/*`, `receitas/*`, `despesas/*`) ou exporta (`CSV`/`XLSX`/`PDF`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `GET` | `/historico` | Consulta logs financeiros de `audit_logs` com filtro por período, tipo e ação | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |

### 3.2. Schemas de Validação (Zod / TypeScript)

```typescript
import { z } from 'zod';

const moneySchema = z
  .number({ invalid_type_error: 'Valor deve ser numérico' })
  .nonnegative('Valor não pode ser negativo')
  .multipleOf(0.01, 'Valor deve ter no máximo 2 casas decimais');

export const CreateContaSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(255).optional().nullable(),
  saldo_inicial: moneySchema.default(0),
});

export const CreateCategoriaFinanceiraSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(500).optional().nullable(),
  tipo: z.enum(['RECEITA', 'DESPESA']),
});

export const CreateTransacaoSchema = z.object({
  tipo: z.enum(['RECEITA', 'DESPESA']),
  status: z.enum(['PAGO', 'PENDENTE']).default('PAGO'),
  descricao: z.string().trim().min(2).max(255),
  valor: moneySchema.positive('O valor do lançamento deve ser maior que zero'),
  data_competencia: z.string().date(),
  data_vencimento: z.string().date(),
  data_pagamento: z.string().date().optional().nullable(),
  conta_id: z.string().uuid().optional().nullable(),
  categoria_id: z.string().uuid().optional().nullable(),
  centro_custo_id: z.string().uuid().optional().nullable(),
  contato_id: z.string().uuid().optional().nullable(),
  pessoa_id: z.string().uuid().optional().nullable(),
  celula_id: z.string().uuid().optional().nullable(),
}).refine(
  (data) => data.status !== 'PAGO' || Boolean(data.data_pagamento),
  { message: 'data_pagamento é obrigatória quando status = PAGO', path: ['data_pagamento'] }
);

export const CreateTransferenciaSchema = z.object({
  conta_origem_id: z.string().uuid(),
  conta_destino_id: z.string().uuid(),
  valor: moneySchema.positive('Valor da transferência deve ser maior que zero'),
  data_transferencia: z.string().date(),
  descricao: z.string().trim().min(2).max(255).default('Transferência entre contas'),
}).refine(
  (data) => data.conta_origem_id !== data.conta_destino_id,
  { message: 'Conta de origem e destino devem ser diferentes', path: ['conta_destino_id'] }
);

export const ListTransacoesQuerySchema = z.object({
  data_inicio: z.string().date(),
  data_fim: z.string().date(),
  tipos: z.array(z.enum(['RECEITA', 'DESPESA', 'TRANSF_ENVIADA', 'TRANSF_RECEBIDA'])).optional(),
  status: z.array(z.enum(['PAGO', 'PENDENTE'])).optional(),
  conta_ids: z.array(z.string().uuid().or(z.literal('SEM_CONTA'))).optional(),
  centro_custo_ids: z.array(z.string().uuid().or(z.literal('SEM_CENTRO_CUSTO'))).optional(),
  categoria_ids: z.array(z.string().uuid().or(z.literal('SEM_CATEGORIA'))).optional(),
  q: z.string().trim().max(120).optional(),
  sort_by: z.enum(['data_vencimento', 'descricao', 'valor']).default('data_vencimento'),
  sort_dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().refine((n) => [10, 20, 50, 100, 200].includes(n)).default(100),
});

export const CreateOrcamentoSchema = z.object({
  ano_fiscal: z.number().int().min(2017).max(2100),
  nome: z.string().trim().min(3).max(150),
  metodo_contabil: z.enum(['CAIXA', 'COMPETENCIA']).default('CAIXA'),
  versao_rotulo: z.string().trim().min(2).max(50).default('Versão inicial'),
  observacoes: z.string().trim().max(2000).optional().nullable(),
});
```

### 3.3. Padrão de Respostas de Sucesso e Erro

- **`200 OK` / `201 Created`:** Retorno em `{ data, meta? }` com todos os valores monetários formatados como string decimal fixa ou número decimal preciso acompanhados de metadados de moeda (`BRL`), evitando arredondamentos em JS.
- **`400 Bad Request`:** Erro de validação Zod (ex.: `data_pagamento` ausente para lançamento `PAGO`, contas iguais em transferência, valor negativo).
- **`403 Forbidden`:** Tentativa de `LIDER_CELULA`, `PROFESSOR_ENSINO` ou `MEMBRO` acessar rotas de tesouraria; tentativa de usuário local acessar/alterar `escopo = 'PRESBITERIO'` ou dados de outra `igreja_id`.
- **`409 Conflict`:** Violação de unicidade (`uq_fin_cat_local`, `uq_fin_cc_local`) ou tentativa de modificar orçamento com status `ENCERRADO`.

---

## 4. Especificação de Frontend (UI/UX em React + TypeScript)

### 4.1. Mapa de Rotas e Abas do Módulo

1. **`/financeiro/visao-geral`:** 6 cards de KPIs operacionais (`Recebido hoje`, `Pago hoje`, `A receber hoje`, `A pagar hoje`, `Recebimentos em atraso`, `Pagamentos em atraso`) com atalhos de janela temporal (`Hoje`, `+7 Dias`, `+1 Mês`, `+3 Meses`, `Mês Atual`, `Todo o Período`), painel **Saldo atual** discriminado por conta (`R$`), busca rápida de transações, gráficos **Resumo Anual** e **Resumo Mensal**.
2. **`/financeiro/transacoes`:** Barra de previsão do período (`Total recebido`, `Total pago`, `A receber`, `A pagar`), ações `[Importar]`, `[Transferência]`, `[+ Adicionar receita]`, `[+ Adicionar despesa]`, filtros combinados (`Período`, `Tipo`, `Status`, `Contas`, `Centros de custos`, `Categorias`, `Pesquisar`), tabela com seleção em lote (`[ ]`), paginação (`10`, `20`, `50`, `100`, `200`), seletor de colunas e exportação.
3. **`/financeiro/orcamentos`:** Filtro por `Ano` e `Status`, formulário de criação/versionamento (`CAIXA` vs. `COMPETENCIA`), grade de KPIs orçamentários em **`R$`** (`Receitas/Despesas/Saldo Planejado vs. Realizado`, `Execução %`, `Desvio`, `Saldo Projetado`, `Não Classificado`) e editor de linhas mensais.
4. **`/financeiro/categorias`**, **`/financeiro/contas`**, **`/financeiro/centros-custos`**, **`/financeiro/contatos`:** Telas com listagem tabular + formulário lateral de criação rápida (`Criar conta` inclui `Saldo inicial`; `Categorias` separa abas/tabelas `Receitas` e `Despesas`; `Contatos` traz abas por categoria e `Tipo: PF/PJ`).
5. **`/financeiro/relatorios`:** Menu lateral com 15 relatórios agrupados em **Fluxo de caixa** (5), **Receitas** (5) e **Despesas** (5), com filtro global de período e exportação CSV/XLSX/PDF.
6. **`/financeiro/historico`:** Auditoria nativa (sem paywall) filtrável por período, tipo e ação, exibindo ícone, descrição, valor em `R$`, usuário ator e data/hora.
7. **`/financeiro/meus-comprovantes` (exclusivo `MEMBRO`):** Lista simplificada dos próprios dízimos, ofertas e inscrições pagas com download de recibo.

### 4.2. Comportamento do Seletor de Contexto (`Presbitério` vs. `Igreja Local`)

- **`ADMIN_GLOBAL` em `Visão Presbitério`:** Exibe alternância clara entre **Caixa Próprio do Presbitério** (`escopo = 'PRESBITERIO'`) e **Painel Consolidado das 13 Igrejas** (tabela comparativa com saldo atual, receitas, despesas e % de execução orçamentária por igreja).
- **`ADMIN_GLOBAL` com Igreja selecionada ou `ADMIN_LOCAL` / `TESOUREIRO_LOCAL`:** Opera exclusivamente no caixa da `igreja_id` ativa, aplicando a cor primária e o logo daquela juventude no cabeçalho.

### 4.3. Regras de Responsividade Mobile (`< 768px`)

- **Tabela-para-Card em Transações:** Cada linha transforma-se em cartão compacto exibindo **Data**, **Descrição**, **Valor (`R$`)** (verde para receita, vermelho para despesa) e **Status (`Pago`/`Pendente`)**, com expansão por toque para ver Conta, Categoria, Centro de Custo e Contato.
- **Drawer de Filtros Combinados:** O painel de filtros recolhe para o botão `[Filtros (N ativos)]`, abrindo em *Bottom Sheet* com chips removíveis no topo da listagem.
- **Barra Flutuante de Ações em Lote:** Ao marcar checkboxes de transações no desktop ou mobile, uma barra inferior fixa oferece ações rápidas (`Marcar como Pago`, `Alterar Categoria`, `Exportar Selecionados`).

---

## 5. Checklist de Tarefas Atômicas (Execução na IDE)

Execute as tarefas abaixo estritamente nesta ordem, validando compilação e testes ao final de cada fase:

### Fase 1: Database (PostgreSQL Migrations & Seeds)
1. **Task 01 — Migration do Módulo Financeiro:** Criar `005_init_financeiro_schema.sql` (após Core, Pessoas, Grupos e Ensino) com os 6 novos enums financeiros, as 8 tabelas (`financeiro_contas`, `financeiro_categorias`, `financeiro_centros_custos`, `financeiro_contato_categorias`, `financeiro_contatos`, `financeiro_transacoes`, `financeiro_orcamentos`, `financeiro_orcamento_linhas`) e os índices parciais/únicos da Seção 2.2.
2. **Task 02 — Seed Inicial Financeiro:** Atualizar script de seed para criar plano de contas padrão (`RECEITA` e `DESPESA`) e centros de custos iniciais no escopo `PRESBITERIO` e para as 13 `igrejas_locais`.

### Fase 2: Repository (Camada de Acesso a Dados)
3. **Task 03 — Cadastros Auxiliares Repository (`conta`, `categoria`, `centroCusto`, `contato`):** Implementar queries tipadas filtrando obrigatoriamente por `(escopo = :escopo AND igreja_id = :tenantIgrejaId)` ou `presbiterio_id` quando global, sempre com `deleted_at IS NULL`.
4. **Task 04 — TransacaoRepository e OrcamentoRepository:** Implementar queries de listagem paginada com filtros combinados, cálculo SQL de saldos por conta (considerando `saldo_inicial`), agregação de KPIs do dashboard, apuração orçamentária por regime (`CAIXA` vs. `COMPETENCIA`) e consultas consolidadas para `ADMIN_GLOBAL`.

### Fase 3: Service (Regras de Negócio, Transações Atômicas e Auditoria)
5. **Task 05 — TransacaoService e TransferenciaService:** Implementar criação/edição/baixa em lote com precisão `NUMERIC(15,2)`, criação atômica de transferências em duas pernas (`transacao_par_id`), soft delete coordenado do par de transferência e gravação automática em `audit_logs`.
6. **Task 06 — OrcamentoService, ImportacaoService e RelatoriosService:** Implementar criação e versionamento de orçamentos anuais, parser/prévia de importação OFX/CSV com detecção de duplicidade, geração dos 15 relatórios e exportação CSV/XLSX/PDF.

### Fase 4: Controller & Routes (API REST + Zod + Guards)
7. **Task 07 — Schemas Zod e Controllers Financeiros:** Criar `financeiro.schemas.ts` e expor todas as rotas `/api/v1/financeiro/*` protegidas por `TenantGuard` e `RoleGuard` (bloqueando `LIDER_CELULA`, `PROFESSOR_ENSINO` e restringindo `MEMBRO` a `/transacoes/meus-comprovantes`).

### Fase 5: Testes Automatizados (Unitários & Integração)
8. **Task 08 — Testes de Isolamento Multi-Tenant e RBAC:** Garantir que `ADMIN_LOCAL` e `TESOUREIRO_LOCAL` da Igreja A recebam `403` ao tentar acessar o caixa do Presbitério ou da Igreja B, que `LIDER_CELULA` receba `403` em todas as rotas financeiras, e que `MEMBRO` veja apenas seus próprios comprovantes.
9. **Task 09 — Testes Contábeis e de Transferência:** Validar atomicidade da transferência em duas pernas, soft delete conjunto de ambas as pontas, cálculo de saldo com `saldo_inicial`, exclusão de transferências dos totais de receita/despesa e apuração `CAIXA` vs. `COMPETENCIA`.

### Fase 6: Frontend (React + TypeScript + Responsividade)
10. **Task 10 — API Client e Hooks React Query:** Criar `financeiroApi.ts`, formatador centralizado `formatBRL` (`R$`) e hooks para visão geral, transações, cadastros auxiliares, orçamentos e histórico.
11. **Task 11 — Visão Geral, Consolidado do Presbitério e Meus Comprovantes:** Implementar `/financeiro/visao-geral` (6 KPIs, saldo por conta, gráficos anual/mensal), visão consolidada das 13 igrejas para `ADMIN_GLOBAL` e `/financeiro/meus-comprovantes` para `MEMBRO`.
12. **Task 12 — Transações, Modais e Responsividade Mobile:** Implementar `/financeiro/transacoes` com filtros combinados em drawer mobile, tabela-para-card em `< 768px`, seleção em lote, modais de Receita, Despesa, Transferência e Importação OFX/CSV.
13. **Task 13 — Orçamentos, Cadastros Auxiliares, Relatórios e Histórico:** Implementar `/financeiro/orcamentos` (100% em `R$`), `/financeiro/categorias`, `/financeiro/contas`, `/financeiro/centros-custos`, `/financeiro/contatos`, os 15 relatórios em `/financeiro/relatorios` e a auditoria nativa em `/financeiro/historico`.
