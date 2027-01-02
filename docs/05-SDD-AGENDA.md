# SDD-05: Módulo de Agenda, Eventos e Mural de Avisos (Escopo Híbrido, Recorrência RFC 5545 e Check-in Offline-First)

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** `05 - Agenda, Eventos e Mural de Avisos`
- **Stack Alvo:** Node.js + TypeScript + PostgreSQL + React
- **Dependências Obrigatórias:** `sdd-core-arquitetura.md` (`SDD-00`), `00-DB-SCHEMA-GLOBAL.md`, `01-SDD-PESSOAS.md`, `02-SDD-GRUPOS.md`, `04-SDD-FINANCEIRO.md` e `06-UI-UX-FLUXOS.md`
- **Status:** Aprovado para Implementação

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Conforme `docs/Estruturacao_RBAC.md` (marca **Lighthouse Sistema de Gestão Ministerial**), os papéis extintos (`DIRETORIA_PRESBITERIO`, `PROFESSOR_ENSINO`, `TESOUREIRO_LOCAL`) deixam de existir no RBAC de Agenda; inscrições próprias em eventos `PUBLICADO` ficam liberadas para todos os membros autenticados (`LIDER_CELULA` e `MEMBRO`, com autoria e tenant validados); `LIDER_CELULA` possui leitura operacional de inscritos na portaria de eventos para check-in; `PATCH /agenda/atividades/:id` persiste alterações reais no PostgreSQL; o feed `.ics` público aplica escape RFC 5545 anti-CRLF; e o check-in offline utiliza `offline-db.ts` (`jpsp_offline_db` `DB_VERSION = 2`) com lock atômico `AND checkin_em IS NULL`.

---

## 1. Escopo e Regras de Negócio do Presbitério

O módulo de **Agenda** centraliza a programação institucional, os eventos com inscrição e credenciamento e o mural de comunicados da juventude. Diferentemente do legado analisado em `Agenda.md` — onde o calendário operava isolado sem exportação `.ics`, os eventos conviviam fragmentados entre `Versão antiga` e `Nova versão` e o mural não possuía agendamento de expiração —, esta especificação unifica o motor sob a arquitetura multi-tenant hierárquica do Presbitério (**1 Presbitério Global + 13 Igrejas Locais + Células**).

### 1.1. Escopo Híbrido (`PRESBITERIO` vs. `LOCAL`) e Matriz RBAC

Todos os submódulos principais (**Categorias de Agenda**, **Atividades de Calendário**, **Eventos** e **Mural de Avisos**) utilizam a coluna `escopo` (`PRESBITERIO | LOCAL`):

- **Visibilidade Híbrida para Usuários Locais:** Qualquer listagem de calendário, evento publicado ou aviso no mural para um usuário autenticado em uma das 13 igrejas deve aplicar obrigatoriamente:
  ```sql
  WHERE (escopo = 'PRESBITERIO')
     OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)
  ```
- **Bloqueio de Escrita Global:** Operações de criação, edição, clonagem, arquivamento ou exclusão em registros com `escopo = 'PRESBITERIO'` retornam **`403 Forbidden`** se o usuário não possuir papel de nível `PRESBITERIO` (`ADMIN_GLOBAL` ou `DIRETORIA_PRESBITERIO`).
- **Sub-escopo por Célula (`celula_id`):** Atividades do calendário (`agenda_atividades`) podem ser vinculadas opcionalmente a uma `celula_id` específica da mesma igreja, permitindo exibir reuniões de célula como camada no calendário local.

| **Funcionalidade / Submódulo** | **`ADMIN_GLOBAL` (Presbitério)** | **`ADMIN_LOCAL` (Igreja)** | **`TESOUREIRO_LOCAL`** | **`LIDER_CELULA`** | **`MEMBRO` (Jovem)** |
| --- | --- | --- | --- | --- | --- |
| **Calendário (Atividades)** | CRUD Global + Lê todas as 13 igrejas | CRUD Local + Lê Global | Lê Local e Global | Lê Local/Global + Confirma presença da célula | Lê Local e Global + Assina `.ics` |
| **Categorias de Calendário** | CRUD Global (`escopo = 'PRESBITERIO'`) + Lê Locais | CRUD Local + Lê Globais | Lê Local e Global | Lê Local e Global | Lê Local e Global |
| **Eventos (Gestão e Clonagem)** | CRUD Global + Consolida inscrições das 13 igrejas | CRUD Local + Inscreve jovens locais em Globais | Lê eventos locais/globais | Lê eventos locais/globais | Lê eventos publicados |
| **Inscrições e Check-in** | Lê todas as igrejas + Opera check-in global | Gerencia inscrições locais + Opera check-in | Lê transações de inscrições locais | Opera check-in quando autorizado | Inscreve-se + Acessa próprio QR Code |
| **Mural de Avisos** | CRUD Global + Lê Locais | CRUD Local + Lê Globais | Lê Local e Global | Lê Local e Global | Lê avisos ativos (não expirados) |

### 1.2. Separação entre Calendário Rotineiro e Motor Unificado de Eventos

1. **Calendário (`agenda_atividades`):** Destinado a atividades informativas e rotineiras (cultos, reuniões do GAAJ/juventude, encontros de célula). Suporta evento de dia inteiro (`dia_inteiro`), fuso horário explícito (`TIMESTAMPTZ`), regra de recorrência no padrão **RFC 5545 (`RRULE`)** e tabela de exceções pontuais (`agenda_atividade_excecoes`) para cancelar ou alterar uma única ocorrência sem duplicar linhas no banco.
2. **Camadas Unificadas no Calendário:** Além das atividades cadastradas diretamente, a API de consulta do calendário consolida dinamicamente **Eventos publicados** (`agenda_eventos` com `status = 'PUBLICADO'`) e **Reuniões de Células** (`celulas` / `celula_reunioes`), eliminando retrabalho de cadastro duplo.
3. **Motor Único de Eventos (`agenda_eventos`):** Elimina a convivência entre `Versão antiga` e `Nova versão` do legado. Todo evento segue o ciclo de vida `RASCUNHO -> PUBLICADO -> ARQUIVADO`.
4. **Clonagem de Eventos (`evento_origem_id`):** A ação `[Duplicar]` cria um novo evento copiando título, descrição, local, centro de custo, limite de vagas e flag `pago`, porém reiniciando obrigatoriamente `status = 'RASCUNHO'` e `evento_origem_id = :eventoOriginalId` sem copiar inscrições anteriores.

### 1.3. Regras de Inscrição, Vagas, Pagamento e Check-in

- **Controle de Vagas e Lista de Espera:** Quando `limite_vagas` está preenchido (`> 0`), o serviço contabiliza inscrições com `status_inscricao IN ('PENDENTE', 'CONFIRMADA')` sob lock transacional (`SELECT ... FOR UPDATE` no registro do evento). Ao atingir o teto, novas inscrições são gravadas automaticamente como `LISTA_ESPERA` (ou rejeitadas se o evento não aceitar espera).
- **Eventos Pagos e Integração Financeira (`Financeiro`):**
  - Quando `pago = TRUE`, o evento pode vincular-se a um `centro_custo_id` (`financeiro_centros_custos`, ex: `Peniel`, `Conferência`).
  - Ao confirmar pagamento digital (PIX, Cartão ou Boleto), a inscrição recebe `transacao_financeira_id` apontando para o lançamento correspondente em `financeiro_transacoes` (com `pessoa_id` preenchido) e transita `status_inscricao` de `PENDENTE` para `CONFIRMADA`.
  - Para eventos gratuitos (`pago = FALSE`), a inscrição pode ser criada diretamente como `CONFIRMADA`.
- **Consolidação Multi-Tenant em Eventos Globais:** Mesmo quando o evento possui `escopo = 'PRESBITERIO'`, cada registro em `agenda_evento_inscricoes` armazena obrigatoriamente `igreja_id` (a igreja de origem do jovem inscrito ou da inscrição realizada pelo `ADMIN_LOCAL`). Isso permite ao `ADMIN_GLOBAL` visualizar o total consolidado e o ranking de inscritos por igreja.
- **Check-in via QR Code (`codigo_checkin`) e Fila Offline-First:**
  - Cada inscrição gera um `codigo_checkin` único e criptograficamente aleatório no backend.
  - O endpoint de check-in valida se o código pertence ao `evento_id`, impede check-in duplicado (retornando `409 Conflict` com o timestamp anterior, exceto no modo de sincronização idempotente em lote) e grava `checkin_em`.
  - Para eventos em locais sem conectividade (ex.: sítios/acampamentos), o endpoint `POST /api/v1/agenda/eventos/:id/checkin/sync` aceita lotes offline armazenados em IndexedDB com `checkin_em` original do dispositivo.

### 1.4. Mural de Avisos e Feed iCal (`.ics`)

- **Mural de Avisos (`agenda_murais`):** Suporta itens do tipo `TEXTO` (`conteudo_texto` obrigatório) ou `IMAGEM` (`imagem_url` obrigatório), ordenados por `ordem_exibicao` e filtrados automaticamente por `(expira_em IS NULL OR expira_em > NOW())` na visão de membros.
- **Feed iCal Público (`.ics`):** Exposição de endpoint público somente leitura `GET /api/v1/public/:slug/agenda.ics` (opcionalmente filtrado por `categoria_id`), gerando arquivo RFC 5545 válido com atividades e eventos públicos daquela igreja somados aos do Presbitério, permitindo assinatura direta no Google Calendar e Apple Calendar.

---

## 2. Modelagem de Dados Específica (PostgreSQL)

As tabelas abaixo seguem integralmente o `00-DB-SCHEMA-GLOBAL.md`, acrescentando apenas a tabela auxiliar `agenda_atividade_excecoes` recomendada por `Agenda.md` para suportar alterações pontuais em séries `RRULE` sem duplicar atividades.

### 2.1. Enums de Domínio do Módulo

```sql
-- Reutiliza escopo_recurso_enum ('PRESBITERIO', 'LOCAL') do Core
CREATE TYPE status_evento_enum AS ENUM ('RASCUNHO', 'PUBLICADO', 'ARQUIVADO');
CREATE TYPE status_inscricao_enum AS ENUM ('PENDENTE', 'CONFIRMADA', 'CANCELADA', 'LISTA_ESPERA');
CREATE TYPE tipo_mural_enum AS ENUM ('IMAGEM', 'TEXTO');
```

### 2.2. Tabelas, Constraints e Índices

```sql
-- 1. Categorias de Calendário (Híbrido: PRESBITERIO | LOCAL)
CREATE TABLE agenda_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    cor_hex VARCHAR(7),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX uq_agenda_cat_local
    ON agenda_categorias(igreja_id, nome)
    WHERE escopo = 'LOCAL' AND deleted_at IS NULL;

CREATE UNIQUE INDEX uq_agenda_cat_presb
    ON agenda_categorias(presbiterio_id, nome)
    WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;

-- 2. Atividades de Calendário (Suporta Recorrência RFC 5545 e Sub-escopo de Célula)
CREATE TABLE agenda_atividades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    categoria_id UUID REFERENCES agenda_categorias(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    inicio_em TIMESTAMPTZ NOT NULL,
    fim_em TIMESTAMPTZ NOT NULL,
    dia_inteiro BOOLEAN NOT NULL DEFAULT FALSE,
    rrule TEXT,
    local VARCHAR(255),
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_datas CHECK (fim_em >= inicio_em),
    CONSTRAINT chk_agenda_ativ_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE INDEX idx_agenda_ativ_periodo
    ON agenda_atividades(escopo, igreja_id, inicio_em, fim_em)
    WHERE deleted_at IS NULL;

-- 3. Exceções de Recorrência (Cancelamento ou Remarcação de Ocorrência Única)
CREATE TABLE agenda_atividade_excecoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    atividade_id UUID NOT NULL REFERENCES agenda_atividades(id) ON DELETE CASCADE,
    data_ocorrencia_original TIMESTAMPTZ NOT NULL,
    cancelada BOOLEAN NOT NULL DEFAULT FALSE,
    novo_inicio_em TIMESTAMPTZ,
    novo_fim_em TIMESTAMPTZ,
    novo_local VARCHAR(255),
    motivo VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_atividade_excecao UNIQUE (atividade_id, data_ocorrencia_original),
    CONSTRAINT chk_excecao_datas CHECK (
        (cancelada = TRUE) OR (novo_inicio_em IS NOT NULL AND novo_fim_em IS NOT NULL AND novo_fim_em >= novo_inicio_em)
    )
);

-- 4. Eventos com Inscrição e Credenciamento (Motor Unificado)
CREATE TABLE agenda_eventos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    evento_origem_id UUID REFERENCES agenda_eventos(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    descricao TEXT,
    inicio_em TIMESTAMPTZ NOT NULL,
    fim_em TIMESTAMPTZ,
    local_nome VARCHAR(255),
    pago BOOLEAN NOT NULL DEFAULT FALSE,
    valor_inscricao NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (valor_inscricao >= 0),
    status status_evento_enum NOT NULL DEFAULT 'RASCUNHO',
    limite_vagas INTEGER CHECK (limite_vagas > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_evento_datas CHECK (fim_em IS NULL OR fim_em >= inicio_em),
    CONSTRAINT chk_agenda_evento_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE INDEX idx_agenda_eventos_escopo
    ON agenda_eventos(escopo, igreja_id, status, inicio_em)
    WHERE deleted_at IS NULL;

-- 5. Inscrições e Check-in de Eventos
CREATE TABLE agenda_evento_inscricoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evento_id UUID NOT NULL REFERENCES agenda_eventos(id) ON DELETE CASCADE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
    visitante_nome VARCHAR(180),
    visitante_email VARCHAR(255),
    visitante_telefone VARCHAR(30),
    transacao_financeira_id UUID REFERENCES financeiro_transacoes(id) ON DELETE SET NULL,
    status_inscricao status_inscricao_enum NOT NULL DEFAULT 'PENDENTE',
    codigo_checkin VARCHAR(64) NOT NULL UNIQUE,
    checkin_em TIMESTAMPTZ,
    checkin_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_inscricao_identidade CHECK (
        pessoa_id IS NOT NULL OR visitante_nome IS NOT NULL
    )
);

CREATE INDEX idx_agenda_inscricoes_evento
    ON agenda_evento_inscricoes(evento_id, igreja_id, status_inscricao);

CREATE UNIQUE INDEX uq_inscricao_evento_pessoa_ativa
    ON agenda_evento_inscricoes(evento_id, pessoa_id)
    WHERE pessoa_id IS NOT NULL AND status_inscricao <> 'CANCELADA';

-- 6. Mural de Avisos
CREATE TABLE agenda_murais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    tipo_item tipo_mural_enum NOT NULL,
    titulo VARCHAR(150),
    conteudo_texto TEXT,
    imagem_url TEXT,
    ordem_exibicao INTEGER NOT NULL DEFAULT 0,
    expira_em TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_mural_conteudo CHECK (
        (tipo_item = 'TEXTO' AND conteudo_texto IS NOT NULL) OR
        (tipo_item = 'IMAGEM' AND imagem_url IS NOT NULL)
    ),
    CONSTRAINT chk_agenda_mural_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);
```

### 2.3. Regras de Soft Delete e Auditoria

- **Soft Delete:** `agenda_categorias`, `agenda_atividades`, `agenda_eventos` e `agenda_murais` utilizam `deleted_at`. Eventos com inscrições confirmadas não devem ser excluídos fisicamente; recomenda-se transicionar `status = 'ARQUIVADO'` ou aplicar `deleted_at` preservando as inscrições e transações financeiras vinculadas.
- **Auditoria Imutável (`audit_logs`):** Toda criação, edição, clonagem, mudança de status de evento, inscrição, cancelamento, check-in (online ou sincronizado offline) e alteração no mural grava registro em `audit_logs` com `usuario_id`, `igreja_id` (ou `presbiterio_id`), `entidade`, `entidade_id`, `acao` (`CREATE`, `UPDATE`, `DELETE`, `CLONE`, `CHECKIN`), `dados_anteriores` e `dados_novos`.

---

## 3. Contratos de API (REST)

Todas as rotas autenticadas exigem `Authorization: Bearer <token>`, passam pelo `TenantGuard` (validando `X-Context-Igreja-Id` e `X-Context-Modo`) e pelo `RoleGuard`.

### 3.1. Catálogo de Endpoints

| **Método** | **Rota** | **Descrição** | **Papéis Permitidos** |
| --- | --- | --- | --- |
| `GET` | `/api/v1/agenda/categorias` | Lista categorias do escopo ativo (Presbitério + Local) | Todos autenticados |
| `POST` | `/api/v1/agenda/categorias` | Cria categoria (`PRESBITERIO` se global; `LOCAL` se igreja) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` |
| `PATCH` | `/api/v1/agenda/categorias/:id` | Atualiza nome ou `cor_hex` da categoria | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `DELETE` | `/api/v1/agenda/categorias/:id` | Soft delete de categoria | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `GET` | `/api/v1/agenda/calendario` | Lista unificada no período (`inicio`, `fim`): atividades expandidas via `RRULE` + eventos publicados + reuniões de células | Todos autenticados |
| `POST` | `/api/v1/agenda/atividades` | Cria atividade pontual ou recorrente (`RRULE`) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` |
| `PATCH` | `/api/v1/agenda/atividades/:id` | Atualiza atividade (ou cria exceção pontual em ocorrência `RRULE`) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `DELETE` | `/api/v1/agenda/atividades/:id` | Soft delete de atividade (ou cancela ocorrência única) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `GET` | `/api/v1/agenda/eventos` | Lista eventos filtrados por `status` (`RASCUNHO`, `PUBLICADO`, `ARQUIVADO`) e `escopo` | Todos autenticados (`MEMBRO` vê apenas `PUBLICADO`) |
| `GET` | `/api/v1/agenda/eventos/:id` | Detalhe do evento + métricas de vagas e inscritos por igreja | Todos autenticados |
| `POST` | `/api/v1/agenda/eventos` | Cria novo evento (`RASCUNHO` por padrão) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` |
| `PATCH` | `/api/v1/agenda/eventos/:id` | Atualiza dados ou altera `status` (`PUBLICADO`, `ARQUIVADO`) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `POST` | `/api/v1/agenda/eventos/:id/duplicar` | Clona evento gerando novo registro em `RASCUNHO` | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `GET` | `/api/v1/agenda/eventos/:id/inscricoes` | Lista inscrições do evento (global vê todas agrupadas por `igreja_id`; local vê apenas sua igreja) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` |
| `POST` | `/api/v1/agenda/eventos/:id/inscricoes` | Realiza inscrição individual ou em lote de jovens da igreja | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `MEMBRO` (própria inscrição) |
| `PATCH` | `/api/v1/agenda/eventos/:id/inscricoes/:inscricaoId/cancelar` | Cancela inscrição e libera vaga para lista de espera | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `MEMBRO` (própria) |
| `POST` | `/api/v1/agenda/eventos/:id/checkin` | Realiza check-in online via `codigo_checkin` (QR Code) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `LIDER_CELULA` |
| `POST` | `/api/v1/agenda/eventos/:id/checkin/sync` | Sincroniza lote de check-ins capturados offline (IndexedDB) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `LIDER_CELULA` |
| `GET` | `/api/v1/agenda/murais` | Lista avisos do mural (ativos/não expirados para membros; todos para admins) | Todos autenticados |
| `POST` | `/api/v1/agenda/murais` | Cria aviso de `TEXTO` ou `IMAGEM` com `expira_em` opcional | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` |
| `PATCH` | `/api/v1/agenda/murais/:id` | Edita aviso ou reordena `ordem_exibicao` | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `DELETE` | `/api/v1/agenda/murais/:id` | Soft delete de aviso no mural | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` (se `LOCAL`) |
| `GET` | `/api/v1/public/:slug/agenda.ics` | Feed iCal (RFC 5545) público por igreja (`?categoria_id=`) | Público (somente leitura) |

### 3.2. Schemas de Validação (Zod / TypeScript)

```typescript
import { z } from 'zod';

export const EscopoRecursoSchema = z.enum(['PRESBITERIO', 'LOCAL']);
export const StatusEventoSchema = z.enum(['RASCUNHO', 'PUBLICADO', 'ARQUIVADO']);
export const TipoMuralSchema = z.enum(['IMAGEM', 'TEXTO']);

export const CreateAgendaCategoriaSchema = z.object({
  nome: z.string().trim().min(2).max(100),
  cor_hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
  escopo: EscopoRecursoSchema.optional(),
});

export const CalendarioQuerySchema = z.object({
  inicio: z.string().datetime(),
  fim: z.string().datetime(),
  categoria_id: z.string().uuid().optional(),
  incluir_eventos: z.coerce.boolean().default(true),
  incluir_celulas: z.coerce.boolean().default(true),
});

export const CreateAtividadeSchema = z.object({
  titulo: z.string().trim().min(2).max(200),
  categoria_id: z.string().uuid().optional().nullable(),
  celula_id: z.string().uuid().optional().nullable(),
  inicio_em: z.string().datetime(),
  fim_em: z.string().datetime(),
  dia_inteiro: z.boolean().default(false),
  rrule: z.string().trim().max(500).optional().nullable(),
  local: z.string().trim().max(255).optional().nullable(),
  descricao: z.string().trim().max(2000).optional().nullable(),
  escopo: EscopoRecursoSchema.optional(),
}).refine((d) => new Date(d.fim_em) >= new Date(d.inicio_em), {
  message: 'fim_em deve ser maior ou igual a inicio_em',
  path: ['fim_em'],
});

export const CreateEventoSchema = z.object({
  titulo: z.string().trim().min(2).max(200),
  descricao: z.string().trim().max(5000).optional().nullable(),
  inicio_em: z.string().datetime(),
  fim_em: z.string().datetime().optional().nullable(),
  local_nome: z.string().trim().max(255).optional().nullable(),
  centro_custo_id: z.string().uuid().optional().nullable(),
  pago: z.boolean().default(false),
  valor_inscricao: z.number().min(0).max(999999.99).default(0),
  limite_vagas: z.number().int().positive().optional().nullable(),
  escopo: EscopoRecursoSchema.optional(),
}).refine((d) => !d.fim_em || new Date(d.fim_em) >= new Date(d.inicio_em), {
  message: 'fim_em deve ser maior ou igual a inicio_em',
  path: ['fim_em'],
}).refine((d) => !d.pago || d.valor_inscricao > 0, {
  message: 'valor_inscricao deve ser maior que zero quando pago = true',
  path: ['valor_inscricao'],
});

export const CreateInscricaoSchema = z.object({
  pessoa_ids: z.array(z.string().uuid()).min(1).max(100).optional(),
  visitante_nome: z.string().trim().min(2).max(180).optional(),
  visitante_email: z.string().email().optional(),
  visitante_telefone: z.string().trim().max(30).optional(),
}).refine((d) => (d.pessoa_ids && d.pessoa_ids.length > 0) || Boolean(d.visitante_nome), {
  message: 'Informe pessoa_ids ou visitante_nome',
});

export const CheckinOfflineSyncSchema = z.object({
  registros: z.array(z.object({
    codigo_checkin: z.string().trim().min(8).max(64),
    checkin_em: z.string().datetime(),
  })).min(1).max(500),
});

export const CreateMuralSchema = z.object({
  tipo_item: TipoMuralSchema,
  titulo: z.string().trim().max(150).optional().nullable(),
  conteudo_texto: z.string().trim().max(5000).optional().nullable(),
  imagem_url: z.string().url().optional().nullable(),
  ordem_exibicao: z.number().int().min(0).default(0),
  expira_em: z.string().datetime().optional().nullable(),
  escopo: EscopoRecursoSchema.optional(),
}).refine((d) => (d.tipo_item === 'TEXTO' ? Boolean(d.conteudo_texto) : Boolean(d.imagem_url)), {
  message: 'conteudo_texto é obrigatório para TEXTO e imagem_url é obrigatório para IMAGEM',
});
```

### 3.3. Padrão de Respostas de Sucesso e Erro

- **`200 OK` / `201 Created`:** Retorno padronizado com `{ data, meta? }` (para eventos, inclui `vagas_ocupadas`, `vagas_restantes` e `total_checkins`).
- **`400 Bad Request`:** Falha de validação Zod (ex.: `fim_em < inicio_em`, `RRULE` sintaticamente inválida ou `valor_inscricao = 0` em evento pago).
- **`403 Forbidden`:** Usuário local tentando criar/editar/excluir recurso com `escopo = 'PRESBITERIO'` ou acessar inscrição de outra `igreja_id`.
- **`404 Not Found`:** Evento, atividade, mural ou `codigo_checkin` inexistente/excluído.
- **`409 Conflict`:** Inscrição duplicada da mesma pessoa no mesmo evento ou tentativa de check-in online em código já utilizado.

---

## 4. Especificação de Frontend (UI/UX em React + TypeScript)

### 4.1. Mapa de Rotas e Abas do Módulo

1. **Calendário (`/agenda/calendario`):**
   - Modos de visualização: `[Mês]` (grade), `[Lista mensal]` e `[Lista semanal]`.
   - Barra lateral (desktop) ou *Bottom Sheet* (mobile) com filtro por categoria, toggles de camada (`Atividades`, `Eventos`, `Reuniões de Célula`), botão `[Assinar Calendário (.ics)]` e gestão de categorias.
   - Modal/Drawer de atividade com suporte a recorrência (`Não se repete`, `Semanal`, `Mensal`, `Personalizada RRULE`) e opção de editar/excluir *"apenas esta ocorrência"* ou *"toda a série"*.
2. **Eventos (`/agenda/eventos` e `/agenda/eventos/:id`):**
   - Abas de status: `[Publicados]`, `[Rascunhos]` e `[Arquivados]` (visão unificada sem `Versão antiga`).
   - Cards com data destacada, local (fallback `"Local ainda não definido"`), badges de status e cobrança (`Pago` / `Gratuito`), badge de origem (`Presbitério` vs. `Local`) e ação rápida `[Duplicar]`.
   - Tela interna `/agenda/eventos/:id` com sub-abas: **Visão Geral**, **Inscrições** (com inscrição em lote por igreja para `ADMIN_LOCAL`), **Financeiro** (link para centro de custo e pagamentos PIX/Cartão/Boleto) e **Credenciamento / Check-in**.
3. **Mural de Avisos (`/agenda/murais`):**
   - Cards em grade com ações `[+ Adicionar imagem]` e `[+ Adicionar texto]`, campo de data de expiração (`expira_em`) e reordenação visual.

### 4.2. Comportamento do Seletor de Contexto (`Presbitério` vs. `Igreja Local`)

- **No modo `Visão Presbitério` (`ADMIN_GLOBAL`):** O usuário cria atividades, eventos e avisos com `escopo = 'PRESBITERIO'` (visíveis a todas as 13 igrejas) e visualiza no detalhe do evento um painel consolidado de inscritos e check-ins segmentado por igreja local.
- **No modo `Igreja Local`:** O calendário e o mural exibem os itens locais somados aos itens do Presbitério (identificados pelo badge `Presbitério`, com botões de edição/exclusão ocultos). Ao abrir um evento global, o `ADMIN_LOCAL` pode clicar em `[Inscrever Jovens da Minha Igreja]` para matricular membros da sua `igreja_id` em lote.

### 4.3. Regras de Responsividade Mobile (`< 768px`)

- **Lista Semanal/Mensal Prioritária:** Em viewports `< 768px`, o calendário abre diretamente em `Lista semanal` (evitando grades mensais espremidas), mantendo o seletor de modo acessível no topo.
- **Cartão de Check-in do Jovem (`MEMBRO`):** Na tela do evento inscrito, exibe o **QR Code em destaque** com brilho de tela sugerido e código alfanumérico legível para apresentação na portaria.
- **Scanner de Check-in Offline-First (PWA):** A aba de credenciamento oferece leitura contínua de QR Code via câmera; quando offline (`navigator.onLine === false`), armazena os check-ins em fila local no **IndexedDB** com contador pendente (`X check-ins aguardando sincronização`) e dispara `POST /checkin/sync` automaticamente ao detectar reconexão.

---

## 5. Checklist de Tarefas Atômicas (Execução na IDE)

Execute as tarefas abaixo estritamente nesta ordem, validando compilação (`tsc --noEmit`) e testes ao final de cada bloco.

### Fase 1: Database (PostgreSQL Migrations & Seeds)

1. **Task 01 — Migration do Módulo Agenda:** Criar a migration `006_init_agenda_schema.sql` (após Core, Pessoas, Grupos, Ensino e Financeiro) com os enums `status_evento_enum`, `status_inscricao_enum`, `tipo_mural_enum` e as tabelas `agenda_categorias`, `agenda_atividades`, `agenda_atividade_excecoes`, `agenda_eventos`, `agenda_evento_inscricoes` e `agenda_murais`, incluindo todas as constraints de escopo e índices parciais.
2. **Task 02 — Seed de Categorias Padrão do Presbitério:** Atualizar o script de seed para inserir categorias globais iniciais (`escopo = 'PRESBITERIO'`) como `Culto`, `Evento`, `Célula` e `Reunião de Liderança` com suas respectivas cores hexadecimais.

### Fase 2: Repository (Camada de Acesso a Dados)

3. **Task 03 — AgendaCategoria e Atividade Repositories:** Implementar `agenda-categoria.repository.ts` e `agenda-atividade.repository.ts` aplicando obrigatoriamente `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)` e CRUD de `agenda_atividade_excecoes`.
4. **Task 04 — Evento, Inscricao e Mural Repositories:** Implementar `agenda-evento.repository.ts`, `agenda-inscricao.repository.ts` (com suporte a lock `FOR UPDATE` na verificação de vagas e agregação por `igreja_id`) e `agenda-mural.repository.ts`.

### Fase 3: Service (Regras de Negócio, RRULE e Offline Sync)

5. **Task 05 — CalendarioService e Motor RRULE + Feed `.ics`:** Implementar expansão de recorrências RFC 5545 no intervalo solicitado, aplicação de exceções pontuais, fusão com `agenda_eventos` publicados e reuniões de `celulas`, além do gerador de feed `.ics` público.
6. **Task 06 — EventoService e Clonagem:** Implementar ciclo de vida (`RASCUNHO` -> `PUBLICADO` -> `ARQUIVADO`), clonagem transacional (`evento_origem_id`), controle de vagas/lista de espera, integração opcional com `financeiro_transacoes` em eventos pagos e gravação em `audit_logs`.
7. **Task 07 — CheckinService (Online + Sync Offline) e MuralService:** Implementar geração de `codigo_checkin` único, validação online (`409` em duplicidade), processamento idempotente em lote do endpoint `/checkin/sync` e gestão do mural com filtro de expiração (`expira_em`).

### Fase 4: Controller & Routes (API REST + Zod + Guards)

8. **Task 08 — Schemas Zod e Controllers de Agenda:** Criar `agenda.schemas.ts` com todos os schemas da Seção 3.2 e implementar controllers/rotas para `/api/v1/agenda/categorias`, `/calendario`, `/atividades`, `/eventos`, `/inscricoes`, `/checkin`, `/murais` e rota pública `/api/v1/public/:slug/agenda.ics`, protegidos por `TenantGuard` e `RoleGuard`.

### Fase 5: Testes Automatizados (Unitários & Integração)

9. **Task 09 — Testes de Segurança Multi-Tenant e Escopo Híbrido:** Garantir que usuários locais vejam eventos/atividades `PRESBITERIO` + sua `igreja_id`, recebam `403` ao tentar editar/excluir itens `PRESBITERIO` ou de outra igreja, e que o `ADMIN_GLOBAL` visualize inscrições consolidadas das 13 unidades.
10. **Task 10 — Testes de Domínio (RRULE, Vagas, Clonagem e Check-in Offline):** Validar expansão de recorrências com exceções, bloqueio de vagas excedentes para `LISTA_ESPERA`, clonagem resetando para `RASCUNHO`, bloqueio de check-in duplicado e idempotência na sincronização em lote.

### Fase 6: Frontend (React + TypeScript + PWA Offline-First)

11. **Task 11 — API Client e Hooks React Query:** Implementar `agendaApi.ts` e hooks (`useCalendario`, `useEventos`, `useInscricoesEvento`, `useMurais`) integrados aos headers `X-Context-Igreja-Id` e `X-Context-Modo`.
12. **Task 12 — Tela de Calendário Responsivo e Feed `.ics`:** Implementar `/agenda/calendario` com modos `Mês`, `Lista mensal` e `Lista semanal` (padrão no mobile), filtros em *Bottom Sheet*, modal de atividade com seletor `RRULE` e botão de cópia do link `.ics`.
13. **Task 13 — Hub de Eventos, Clonagem e Inscrição em Lote:** Implementar `/agenda/eventos` (abas `Publicados`, `Rascunhos`, `Arquivados`), ação `[Duplicar]`, badge `Presbitério` e tela `/agenda/eventos/:id` com inscrição em lote por igreja.
14. **Task 14 — Check-in QR Code (Online + IndexedDB Offline-First) e Mural:** Implementar cartão de QR Code no portal do `MEMBRO`, leitor de check-in com fila offline em IndexedDB e sincronização automática, além da tela `/agenda/murais` com suporte a `TEXTO`, `IMAGEM` e `expira_em`.
