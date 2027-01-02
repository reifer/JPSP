# SDD-02: Módulo de Grupos e Células (Multiplicação, Frequência e Cuidado Pastoral)

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** Grupos / Células (`/grupos`)
- **Stack Alvo:** Node.js + TypeScript + React + PostgreSQL
- **Dependências Obrigatórias:** `sdd-core-arquitetura.md`, `00-DB-SCHEMA-GLOBAL.md`, `01-SDD-PESSOAS.md`, `06-UI-UX-FLUXOS.md`
- **Status:** Aprovado para Implementação
- **Versão:** 1.0.0

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Na `main` consolidada (até a Migration `025`), prevalecem: marca **Lighthouse Sistema de Gestão Ministerial**, RBAC de **4 papéis** (`DIRETORIA_PRESBITERIO` extinto), criação/exclusão de grupos restrita a `ADMIN_GLOBAL` e `ADMIN_LOCAL` (com `LIDER_CELULA` restrito aos grupos de `allowedCelulaIds`), múltiplos líderes filtrados por igreja, `codigo BIGSERIAL`, `avatar_url`, `descricao`, índice único parcial em `celula_membros` (migration `013`), `valor_total`, `celula_reuniao_visitantes`, painel de assiduidade (migration `014`), vínculo opcional `estudo_id` (migration `015`), sincronização offline idempotente (`ON CONFLICT (offline_local_id) DO NOTHING`) via `offline-db.ts` (`DB_VERSION = 2`) e sincronia automática de `pessoas.sem_celula`.

---

## 1. Escopo e Regras de Negócio do Presbitério

O módulo de **Grupos e Células** gerencia as células, pequenos grupos e núcleos comunitários das **13 igrejas locais** do Presbitério. Diferentemente de módulos híbridos como Agenda ou Ensino, uma célula pertence estritamente a uma única `igreja_id` (tenant local), garantindo isolamento operacional entre congregações enquanto expõe métricas consolidadas de saúde, multiplicação e frequência ao Pastor do Presbitério (`ADMIN_GLOBAL`).

### 1.1. Matriz de Visibilidade e Permissões por Papel

A autorização é aplicada pelo `TenantGuard` e `RoleGuard` no backend antes de qualquer controller, combinando `igreja_id` e `req.allowedCelulaIds` conforme a matriz de papéis do Core:

| Papel (`papeis.codigo`) | Escopo de Acesso | Operações Permitidas em Células | Restrições Explícitas |
| :--- | :--- | :--- | :--- |
| **`ADMIN_GLOBAL`** *(Pastor do Presbitério)* | Todas as 13 igrejas + Presbitério | Visualiza todas as células e os relatórios consolidados no modo `PRESBITERIO`; cria/edita categorias customizadas de nível `PRESBITERIO`; opera qualquer igreja ao selecionar `X-Context-Igreja-Id`. | Alterações diretas em células locais exigem seleção explícita de uma igreja no `TenantSwitcher`. |
| **`DIRETORIA_PRESBITERIO`** | Todas as 13 igrejas | Leitura consolidada de células, frequência e relatórios de crescimento. | Sem permissão de escrita em células locais (`403 Forbidden`). |
| **`ADMIN_LOCAL`** *(Líder da Juventude Local)* | Apenas sua `igreja_id` | CRUD completo de células, categorias locais, vínculos de membros/liderança e reuniões/frequência da sua igreja. | Proibido acessar outras igrejas (`403`) ou editar categorias nativas do sistema (`is_sistema = TRUE`). |
| **`LIDER_CELULA`** *(Líder / Co-Líder)* | Apenas `req.allowedCelulaIds` | Edita dados operacionais da sua célula (endereço, horário, capa, anotações); cadastra visitantes vinculados à célula; lança e edita frequência em `celula_reunioes`. | Bloqueado para células não vinculadas ao seu usuário (`403`); não pode criar ou arquivar células nem editar categorias. |
| **`MEMBRO`** *(Jovem)* | Apenas células onde possui vínculo ativo | Visualiza detalhes, endereço e cronograma da sua célula; consulta seu próprio histórico de presença. | Não visualiza lista de ausências de outros membros nem relatórios gerenciais. |
| **`TESOUREIRO_LOCAL`** / **`PROFESSOR_ENSINO`** | Sem acesso ao módulo | — | Qualquer rota de `/api/v1/celulas` retorna `403 Forbidden` (exceto leitura básica se acumular `MEMBRO` ou `LIDER_CELULA`). |

### 1.2. Linhagem de Multiplicação (`celula_origem_id`)

O cadastro de células suporta rastreamento genealógico de multiplicação por meio do autorrelacionamento `celula_origem_id` (célula-mãe para célula-filha):

1. **Restrição de Tenant:** A `celula_origem_id` deve pertencer obrigatoriamente à mesma `igreja_id` da célula filha e não pode estar arquivada (`deleted_at IS NULL`).
2. **Prevenção de Ciclos:** O serviço deve validar que `celula_origem_id !== id` e que a atribuição não cria referência circular na árvore de multiplicação da igreja.
3. **Preservação Histórica:** Caso a célula-mãe seja inativada ou arquivada posteriormente, a referência `celula_origem_id` é preservada (com `ON DELETE SET NULL` apenas em exclusão técnica extrema) para manter intactos os gráficos de multiplicação.

### 1.3. Liderança Normalizada e Busca Assíncrona de Pessoas

Para eliminar os gargalos estruturais mapeados na arquitetura legada — especificamente os quatro slots rígidos (`Líder 1` a `Líder 4`) e os seletores `<select>` planos que carregavam 100% da base de `pessoas` no HTML — o módulo adota duas regras obrigatórias:

1. **Papéis Semânticos em `celula_membros`:** Toda liderança é armazenada na tabela associativa `celula_membros` utilizando o enum `funcao_celula_enum` (`LIDER`, `CO_LIDER`, `ANFITRIAO`, `MEMBRO`, `VISITANTE`), mantendo `data_entrada`, `data_saida` e `ativo`. Um jovem pode assumir papel de liderança em uma célula sem perder seu vínculo de membro na igreja.
2. **Seleção via Autocomplete Paginado:** A atribuição de líderes, anfitriões e membros consome `GET /api/v1/pessoas?q=...&status=ATIVO&per_page=20` filtrado estritamente pela `igreja_id` do tenant, impedindo vazamento de nomes entre as 13 igrejas e evitando sobrecarga no navegador.
3. **Sincronização com Transferências de Igreja:** Conforme a regra de identidade única do Core, quando um jovem é transferido entre duas igrejas (`POST /api/v1/pessoas/:id/transferir`), todos os seus vínculos ativos em `celula_membros` na igreja de origem são encerrados automaticamente (`ativo = FALSE`, `data_saida = CURRENT_DATE`), preservando seu histórico passado em `celula_reuniao_presencas`.

### 1.4. Ciclo de Vida de 30 Dias, Alertas Preventivos e Cuidado Pastoral

A saúde operacional das células é calculada automaticamente a partir dos lançamentos de reunião em `celula_reunioes`:

1. **Atualização Transacional de `ultima_reuniao_em`:** Sempre que uma reunião é registrada ou editada em `celula_reunioes`, o sistema recalcula `celulas.ultima_reuniao_em` como a maior `data_reuniao` registrada para aquela célula.
2. **Regra Automática de Inativação (30 Dias):** Um job diário (`cron` às `02:00`) verifica células com `status = 'ATIVO'` cuja `ultima_reuniao_em` (ou `created_at`, caso nunca tenha havido reunião) seja anterior a `NOW() - INTERVAL '30 days'` e altera automaticamente para `status = 'INATIVO'`. Ao lançar uma nova reunião, a célula retorna automaticamente para `status = 'ATIVO'`.
3. **Alerta Preventivo (21 Dias):** O mesmo job identifica células ativas sem lançamento há **21 dias** e dispara notificação para o `LIDER_CELULA` e o `ADMIN_LOCAL` antes que a célula seja classificada como inativa.
4. **Alerta de Evasão Pastoral (3 Ausências Consecutivas):** Um job semanal analisa `celula_reuniao_presencas` ordenado pelas últimas 3 reuniões da célula; quando um membro ativo acumula 3 registros consecutivos com `presente = FALSE`, gera alerta pastoral para o líder da célula realizar contato.

### 1.5. Taxonomia Híbrida de Categorias (`celula_categorias`)

O sistema combina categorias nativas imutáveis com categorias personalizadas:

1. **Categorias Nativas do Sistema (`is_sistema = TRUE`, `igreja_id = NULL`):** Seis categorias padrão (*Famílias*, *Casais*, *Adultos*, *Jovens*, *Adolescentes*, *Crianças*) são inseridas via seed. Nenhuma API de edição ou exclusão pode modificá-las (retorna `403 Forbidden`), e a interface exibe ícone de cadeado.
2. **Categorias Customizadas (`is_sistema = FALSE`):** Podem ser criadas no escopo do Presbitério (`presbiterio_id IS NOT NULL`, visível às 13 igrejas) pelo `ADMIN_GLOBAL`, ou no escopo local (`igreja_id IS NOT NULL`) pelo `ADMIN_LOCAL` (ex.: *Lighthouse*, *Líderes*, *Connect*).
3. **Vínculo N:N:** Uma célula pode receber múltiplas categorias via `celula_categoria_vinculos`.

### 1.6. Padronização Cadastral, Reuniões e Relatórios Analíticos

1. **Fim dos Padrões Silenciosos e Unificação Terminológica:** Os campos `dia_semana` e `perfil_genero` (`MASCULINO`, `FEMININO`, `AMBOS`) não devem vir pré-selecionados como `TERCA` ou `MASCULINO` no formulário de criação da UI, evitando distorções estatísticas. O termo `Perfil de Gênero` é usado de forma idêntica no cadastro e nos filtros (eliminando a divergência `Perfil` vs. `Sexo`).
2. **Horário Exato + Turno + Geocodificação:** A tabela `celulas` suporta `horario` (`TIME`, ex: `19:30`) em conjunto com `turno` (`MANHA`, `TARDE`, `NOITE`, `NAO_DEFINIDO`). O endereço estruturado (`endereco`, `numero`, `bairro`, `cidade`, `estado`, `pais`) alimenta geocodificação assíncrona para preencher `latitude` e `longitude` para o relatório `Mapa de grupos`.
3. **Membros vs. Visitantes na Frequência:** Em cada reunião (`celula_reunioes`), o líder marca a presença nominal dos membros vinculados (`celula_reuniao_presencas`) e informa `qtd_visitantes` (podendo também cadastrar novos visitantes diretamente em `pessoas` com `status = 'VISITANTE'` e vinculá-los à célula para revisão posterior do `ADMIN_LOCAL`).
4. **Suíte de Relatórios Gerenciais (14 tipos evoluídos dos 15 relatórios legados):** O módulo provê endpoints dedicados distribuídos em quatro blocos, substituindo os antigos `Líder 1..4` pelos papéis semânticos de liderança:
   - **Frequências:** `reunioes`, `pessoas_vs_visitantes`, `pessoas_ausentes`, `pessoas_presentes`, `pessoas_sem_grupos`.
   - **Crescimento:** `categorias`, `novos_grupos` (baseado em `data_abertura`), `grupos_ativos`, `grupos_inativos`.
   - **Liderança:** `lideres`, `co_lideres`, `anfitrioes`.
   - **Outros:** `mapa_grupos` (coordenadas `latitude`/`longitude`), `dias_horarios`.

---

## 2. Modelagem de Dados Específica (PostgreSQL)

Todas as tabelas abaixo seguem rigorosamente o **`00-DB-SCHEMA-GLOBAL.md`**, utilizando `UUID` como chave primária (`gen_random_uuid()`), `igreja_id` como chave de isolamento multi-tenant, timestamps em `TIMESTAMPTZ` e exclusão lógica (`deleted_at`).

### 2.1. Enums de Domínio do Módulo

Os cinco enums abaixo definem os domínios fechados de papel na célula, periodicidade, turno, perfil demográfico e ciclo de vida operacional:

```sql
CREATE TYPE funcao_celula_enum AS ENUM (
    'LIDER',
    'CO_LIDER',
    'ANFITRIAO',
    'MEMBRO',
    'VISITANTE'
);

CREATE TYPE dia_semana_enum AS ENUM (
    'DOMINGO',
    'SEGUNDA',
    'TERCA',
    'QUARTA',
    'QUINTA',
    'SEXTA',
    'SABADO'
);

CREATE TYPE turno_enum AS ENUM (
    'NAO_DEFINIDO',
    'MANHA',
    'TARDE',
    'NOITE'
);

CREATE TYPE perfil_genero_celula_enum AS ENUM (
    'MASCULINO',
    'FEMININO',
    'AMBOS'
);

CREATE TYPE status_celula_enum AS ENUM (
    'ATIVO',
    'INATIVO',
    'ARQUIVADO'
);
```

### 2.2. Tabelas, Constraints e Índices

O DDL a seguir detalha as seis tabelas do módulo, incluindo índices parciais para registros ativos (`WHERE deleted_at IS NULL` e `WHERE ativo = TRUE`) e restrições de integridade referencial:

```sql
-- 1. Células (Entidade Principal - Isolada por igreja_id)
CREATE TABLE celulas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    celula_origem_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    nome VARCHAR(150) NOT NULL,
    capa_url TEXT,
    data_abertura DATE,
    dia_semana dia_semana_enum NOT NULL DEFAULT 'TERCA',
    horario TIME,
    turno turno_enum DEFAULT 'NOITE',
    perfil_genero perfil_genero_celula_enum NOT NULL DEFAULT 'AMBOS',
    endereco VARCHAR(255),
    numero VARCHAR(30),
    bairro VARCHAR(120),
    cidade VARCHAR(120) DEFAULT 'São Paulo',
    estado VARCHAR(80) DEFAULT 'São Paulo',
    pais VARCHAR(80) DEFAULT 'Brazil',
    latitude DECIMAL(9,6),
    longitude DECIMAL(9,6),
    anotacoes TEXT,
    ultima_reuniao_em TIMESTAMPTZ,
    status status_celula_enum NOT NULL DEFAULT 'ATIVO',
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_celula_origem_nao_propria CHECK (celula_origem_id <> id)
);

CREATE INDEX idx_celulas_igreja ON celulas(igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_celulas_ultima_reuniao ON celulas(igreja_id, ultima_reuniao_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_celulas_filtros ON celulas(igreja_id, status, dia_semana, turno, perfil_genero) WHERE deleted_at IS NULL;

-- 2. Membros e Liderança da Célula (Substitui slots rígidos Líder 1..4)
CREATE TABLE celula_membros (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    funcao funcao_celula_enum NOT NULL DEFAULT 'MEMBRO',
    data_entrada DATE NOT NULL DEFAULT CURRENT_DATE,
    data_saida DATE,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_celula_pessoa_ativa UNIQUE (celula_id, pessoa_id, ativo)
);

CREATE INDEX idx_celula_membros_celula ON celula_membros(celula_id) WHERE ativo = TRUE;
CREATE INDEX idx_celula_membros_pessoa ON celula_membros(pessoa_id) WHERE ativo = TRUE;
CREATE INDEX idx_celula_membros_igreja ON celula_membros(igreja_id, funcao) WHERE ativo = TRUE;

-- 3. Categorias de Células (Nativas do Sistema + Presbitério + Locais)
CREATE TABLE celula_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    descricao VARCHAR(255),
    is_sistema BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_celula_cat_sistema CHECK (
        (is_sistema = TRUE AND igreja_id IS NULL) OR
        (is_sistema = FALSE AND (presbiterio_id IS NOT NULL OR igreja_id IS NOT NULL))
    )
);

CREATE INDEX idx_celula_categorias_tenant ON celula_categorias(igreja_id, presbiterio_id) WHERE deleted_at IS NULL;

-- 4. Associação N:N entre Células e Categorias
CREATE TABLE celula_categoria_vinculos (
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    categoria_id UUID NOT NULL REFERENCES celula_categorias(id) ON DELETE CASCADE,
    PRIMARY KEY (celula_id, categoria_id)
);

-- 5. Reuniões / Encontros Realizados
CREATE TABLE celula_reunioes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    data_reuniao DATE NOT NULL,
    tema VARCHAR(200),
    qtd_visitantes INTEGER NOT NULL DEFAULT 0 CHECK (qtd_visitantes >= 0),
    registrado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_celula_reunioes_data ON celula_reunioes(celula_id, data_reuniao DESC);
CREATE INDEX idx_celula_reunioes_igreja_data ON celula_reunioes(igreja_id, data_reuniao DESC);

-- 6. Lista de Presença Nominal por Reunião
CREATE TABLE celula_reuniao_presencas (
    reuniao_id UUID NOT NULL REFERENCES celula_reunioes(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    presente BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (reuniao_id, pessoa_id)
);

CREATE INDEX idx_presencas_pessoa ON celula_reuniao_presencas(pessoa_id, presente);
```

### 2.3. Regras de Soft Delete, Arquivamento e Auditoria

1. **Arquivamento de Célula:** A exclusão de uma célula nunca executa `DELETE FROM celulas`. O endpoint `DELETE /api/v1/celulas/:id` define `status = 'ARQUIVADO'`, `ativo = FALSE`, `deleted_at = NOW()`, preservando integralmente o histórico de reuniões, presenças e linhagem de multiplicação.
2. **Saída de Membro da Célula:** Ao remover um jovem de uma célula, não se apaga a linha em `celula_membros`; atualiza-se `ativo = FALSE` e `data_saida = CURRENT_DATE` para preservar o histórico de participação.
3. **Auditoria em `audit_logs`:** Toda criação, edição, arquivamento de célula, alteração de liderança, lançamento/edição de reunião ou criação de visitante grava evento imutável em `audit_logs` contendo `usuario_id`, `igreja_id`, `entidade` (`'celulas'`, `'celula_membros'`, `'celula_reunioes'`), `entidade_id`, `acao`, `dados_anteriores` e `dados_novos`.

---

## 3. Contratos de API (REST)

Todas as rotas exigem `Authorization: Bearer <access_token>` e passam pelo `TenantGuard`, que injeta `req.tenantIgrejaId` (ou libera visão consolidada se `ADMIN_GLOBAL` com `X-Context-Modo: PRESBITERIO`) e `req.allowedCelulaIds` (para `LIDER_CELULA`).

### 3.1. Catálogo de Endpoints

A tabela abaixo consolida todas as rotas REST do módulo de Células, seus respectivos verbos HTTP, responsabilidades e perfis autorizados:

| Método | Rota | Descrição | Papéis Permitidos |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/celulas` | Listagem paginada em cards/tabela com filtros combinados (`q`, `categoria_ids[]`, `perfil_genero[]`, `dia_semana[]`, `turno[]`, `status[]`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `LIDER_CELULA` (apenas suas células), `MEMBRO` (apenas sua célula) |
| `POST` | `/api/v1/celulas` | Cria nova célula na `igreja_id` ativa, vinculando categorias e liderança inicial. | `ADMIN_GLOBAL` (em contexto local), `ADMIN_LOCAL` |
| `GET` | `/api/v1/celulas/:id` | Retorna detalhes completos da célula, liderança, contagem de membros e última reunião. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`), `MEMBRO` (se membro ativo) |
| `PATCH` | `/api/v1/celulas/:id` | Atualiza dados cadastrais, endereço, horário ou capa da célula. | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`) |
| `DELETE` | `/api/v1/celulas/:id` | Arquiva logicamente a célula (`status = 'ARQUIVADO'`, `deleted_at = NOW()`). | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL` |
| `GET` | `/api/v1/celulas/:id/membros` | Lista membros e líderes ativos (ou histórico com `?incluir_inativos=true`). | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`), `MEMBRO` (dados básicos) |
| `POST` | `/api/v1/celulas/:id/membros` | Vincula pessoa existente da mesma `igreja_id` à célula com papel definido (`funcao`). | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`) |
| `PATCH` | `/api/v1/celulas/:id/membros/:membroId` | Altera função (`LIDER`, `CO_LIDER`, `ANFITRIAO`, `MEMBRO`) ou encerra vínculo (`ativo = false`). | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL` |
| `POST` | `/api/v1/celulas/:id/visitantes` | Cadastra novo visitante em `pessoas` (`status = 'VISITANTE'`) e vincula à célula em transação única. | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`) |
| `GET` | `/api/v1/celulas/:id/reunioes` | Lista histórico de reuniões da célula com total de presentes e visitantes. | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`), `MEMBRO` (apenas próprias presenças) |
| `POST` | `/api/v1/celulas/:id/reunioes` | Lança nova reunião + lista de presenças nominais + `qtd_visitantes` e atualiza `ultima_reuniao_em`. | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`) |
| `PATCH` | `/api/v1/celulas/:id/reunioes/:reuniaoId` | Atualiza tema, `qtd_visitantes` ou presenças de uma reunião já lançada. | `ADMIN_GLOBAL` (contexto local), `ADMIN_LOCAL`, `LIDER_CELULA` (se em `allowedCelulaIds`) |
| `GET` | `/api/v1/celula-categorias` | Lista categorias nativas do sistema + Presbitério + locais da `igreja_id` com contagem de células. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO` |
| `POST` | `/api/v1/celula-categorias` | Cria categoria customizada (`PRESBITERIO` para `ADMIN_GLOBAL` ou `LOCAL` para `ADMIN_LOCAL`). | `ADMIN_GLOBAL`, `ADMIN_LOCAL` |
| `PATCH` | `/api/v1/celula-categorias/:id` | Edita categoria customizada (bloqueia com `403` se `is_sistema = TRUE`). | `ADMIN_GLOBAL` (globais/suporte), `ADMIN_LOCAL` (locais) |
| `DELETE` | `/api/v1/celula-categorias/:id` | Remove logicamente categoria customizada (bloqueia com `403` se `is_sistema = TRUE`). | `ADMIN_GLOBAL` (globais/suporte), `ADMIN_LOCAL` (locais) |
| `GET` | `/api/v1/celulas/relatorios/:tipo` | Gera os 14 relatórios analíticos (`reunioes`, `pessoas_vs_visitantes`, `pessoas_ausentes`, `pessoas_presentes`, `pessoas_sem_grupos`, `categorias`, `novos_grupos`, `grupos_ativos`, `grupos_inativos`, `lideres`, `co_lideres`, `anfitrioes`, `mapa_grupos`, `dias_horarios`). | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` |

### 3.2. Schemas de Validação (Zod / TypeScript)

Todos os payloads e parâmetros de consulta devem ser validados com os schemas Zod abaixo antes de atingir a camada de serviço:

```typescript
import { z } from 'zod';

export const DiaSemanaSchema = z.enum([
  'DOMINGO', 'SEGUNDA', 'TERCA', 'QUARTA', 'QUINTA', 'SEXTA', 'SABADO'
]);

export const TurnoSchema = z.enum([
  'NAO_DEFINIDO', 'MANHA', 'TARDE', 'NOITE'
]);

export const PerfilGeneroCelulaSchema = z.enum([
  'MASCULINO', 'FEMININO', 'AMBOS'
]);

export const StatusCelulaSchema = z.enum([
  'ATIVO', 'INATIVO', 'ARQUIVADO'
]);

export const FuncaoCelulaSchema = z.enum([
  'LIDER', 'CO_LIDER', 'ANFITRIAO', 'MEMBRO', 'VISITANTE'
]);

export const ListCelulasQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  categoria_ids: z.array(z.string().uuid()).optional(),
  perfil_genero: z.array(PerfilGeneroCelulaSchema).optional(),
  dia_semana: z.array(DiaSemanaSchema).optional(),
  turno: z.array(TurnoSchema).optional(),
  status: z.array(StatusCelulaSchema).default(['ATIVO', 'INATIVO']),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
});

export const CreateCelulaSchema = z.object({
  nome: z.string().trim().min(3, 'Nome deve ter ao menos 3 caracteres').max(150),
  celula_origem_id: z.string().uuid().nullable().optional(),
  capa_url: z.string().url().nullable().optional(),
  data_abertura: z.string().date().nullable().optional(),
  dia_semana: DiaSemanaSchema,
  horario: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Formato HH:MM').nullable().optional(),
  turno: TurnoSchema.default('NAO_DEFINIDO'),
  perfil_genero: PerfilGeneroCelulaSchema,
  endereco: z.string().trim().max(255).nullable().optional(),
  numero: z.string().trim().max(30).nullable().optional(),
  bairro: z.string().trim().max(120).nullable().optional(),
  cidade: z.string().trim().max(120).default('São Paulo'),
  estado: z.string().trim().max(80).default('São Paulo'),
  pais: z.string().trim().max(80).default('Brazil'),
  anotacoes: z.string().max(4000).nullable().optional(),
  categoria_ids: z.array(z.string().uuid()).default([]),
  membros_iniciais: z.array(z.object({
    pessoa_id: z.string().uuid(),
    funcao: FuncaoCelulaSchema.default('MEMBRO'),
  })).default([]),
});

export const UpdateCelulaSchema = CreateCelulaSchema.partial();

export const AddMembroCelulaSchema = z.object({
  pessoa_id: z.string().uuid(),
  funcao: FuncaoCelulaSchema.default('MEMBRO'),
  data_entrada: z.string().date().optional(),
});

export const UpdateMembroCelulaSchema = z.object({
  funcao: FuncaoCelulaSchema.optional(),
  ativo: z.boolean().optional(),
  data_saida: z.string().date().nullable().optional(),
});

export const CreateVisitanteCelulaSchema = z.object({
  nome_completo: z.string().trim().min(3).max(180),
  telefone: z.string().trim().min(10).max(30),
  email: z.string().email().nullable().optional(),
  data_nascimento: z.string().date().nullable().optional(),
  genero: z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO']).default('NAO_INFORMADO'),
  lgpd_consent: z.literal(true, {
    errorMap: () => ({ message: 'Aceite LGPD obrigatório para cadastro de visitante' }),
  }),
});

export const CreateReuniaoCelulaSchema = z.object({
  data_reuniao: z.string().date(),
  tema: z.string().trim().max(200).nullable().optional(),
  qtd_visitantes: z.number().int().min(0).default(0),
  presencas: z.array(z.object({
    pessoa_id: z.string().uuid(),
    presente: z.boolean(),
  })).min(1, 'Informe ao menos um membro na lista de presença'),
});

export const CreateCategoriaCelulaSchema = z.object({
  nome: z.string().trim().min(2).max(100),
  descricao: z.string().trim().max(255).nullable().optional(),
});

export const RelatorioCelulaQuerySchema = z.object({
  data_inicio: z.string().date().optional(),
  data_fim: z.string().date().optional(),
  celula_id: z.string().uuid().optional(),
  categoria_id: z.string().uuid().optional(),
});
```

### 3.3. Padrão de Respostas de Sucesso e Erro

- **`200 OK` / `201 Created`:** Retorno padronizado `{ data, meta: { page, per_page, total, total_pages } }` para listagens e `{ data }` para item único.
- **`400 Bad Request`:** Erro de validação Zod com detalhes por campo (`{ error: 'VALIDATION_ERROR', details: [...] }`).
- **`403 Forbidden`:** Tentativa de acesso cross-tenant, acesso por `LIDER_CELULA` a célula fora de `allowedCelulaIds`, ou tentativa de editar/remover categoria nativa (`is_sistema = TRUE`).
- **`409 Conflict`:** Tentativa de vincular pessoa já ativa na mesma célula (`uq_celula_pessoa_ativa`) ou referência circular em `celula_origem_id`.

---

## 4. Especificação de Frontend (UI/UX em React + TypeScript)

### 4.1. Mapa de Rotas e Abas do Módulo

A interface React organiza o módulo de Grupos e Células em cinco rotas principais, adaptando ações e dados exibidos conforme o papel autenticado:

| Rota | Componente / Tela | Acesso Principal | Elementos e Funcionalidades Chave |
| :--- | :--- | :--- | :--- |
| `/grupos` | `CelulasListPage` | Todos (filtrado por escopo) | Visão em cards (capa, nome, contador de membros ativos, avatares dos líderes, badge `ATIVO`/`INATIVO`, último encontro) + painel lateral de filtros (`Pesquisar`, `Categorias`, `Perfil de Gênero`, `Dia da semana`, `Turno`, `Status`). |
| `/grupos/nova` | `CelulaFormPage` | `ADMIN_LOCAL`, `ADMIN_GLOBAL` (suporte) | Formulário dividido em: *Informações* (sem defaults silenciosos), *Liderança & Multiplicação* (autocomplete assíncrono para `celula_origem_id` e líderes), *Endereço* (busca CEP automática) e *Anotações*. |
| `/grupos/:id` | `CelulaDetailPage` | Todos com permissão na célula | Cabeçalho com resumo da célula + 4 abas: **1. Visão Geral** (horário, endereço, célula-mãe/filhas), **2. Participantes & Liderança** (tabela com papéis semânticos + botão *+ Adicionar Visitante*), **3. Reuniões & Frequência** (histórico e botão *Lançar Chamada*), **4. Mapa** (pin geolocalizado). |
| `/grupos/categorias` | `CelulaCategoriasPage` | `ADMIN_LOCAL`, `ADMIN_GLOBAL` | Tabela listando categorias nativas (com ícone de cadeado e sem ações de edição), categorias do Presbitério e categorias locais, com contador clicável *"Visualizar X células"*. |
| `/grupos/relatorios` | `CelulaRelatoriosPage` | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` | Menu lateral com os 4 grupos de relatórios (Frequências, Crescimento, Liderança, Outros), gráficos interativos (incluindo `Mapa de grupos` com pins) e exportação CSV/PDF. |

### 4.2. Comportamento do Seletor de Contexto (`Presbitério` vs. `Igreja Local`)

1. **Modo `PRESBITERIO` (`ADMIN_GLOBAL`):**
   - A listagem `/grupos` exibe badge identificando a **Igreja Local** de cada card e adiciona o filtro `Igreja` no painel lateral.
   - O botão `[+ Adicionar célula]` fica desabilitado com tooltip orientativo (*"Selecione uma igreja específica no seletor superior para criar uma célula"*), pois toda célula pertence a uma `igreja_id`.
   - Os relatórios consolidam os números das 13 igrejas (ex.: taxa de cobertura de jovens em células por igreja e mapa completo do presbitério).
2. **Modo `Igreja Local` (`ADMIN_LOCAL` ou `ADMIN_GLOBAL` em suporte):**
   - Filtra automaticamente todas as telas para `req.tenantIgrejaId`, exibindo apenas as células, pessoas (no autocomplete) e métricas da igreja selecionada.

### 4.3. Regras de Responsividade Mobile (`< 768px`)

1. **Lançamento de Frequência em 1 Toque (`CelulaChamadaDrawer`):**
   - Desenhado prioritariamente para o `LIDER_CELULA` no celular logo após a reunião.
   - Lista vertical com avatar, nome do jovem e toggle grande de **Presente / Ausente** com área de toque mínima de `44x44px`.
   - Botão flutuante inferior fixo (`Salvar Chamada`) acompanhado de contador rápido de visitantes (`- [ 0 ] +`) e campo opcional de tema.
2. **Cards e Filtros Colapsáveis:**
   - Em telas `< 768px`, a grade de cards passa a 1 coluna e o painel lateral de filtros converte-se em drawer inferior acionado pelo botão `[Filtros]`.
3. **Acesso Rápido do Membro:**
   - O `MEMBRO` visualiza um card limpo da sua célula com link direto para abrir o endereço no aplicativo de mapas nativo e indicador visual da sua frequência recente.

---

## 5. Checklist de Tarefas Atômicas (Execução na IDE)

Execute as tarefas abaixo estritamente nesta ordem, validando compilação (`tsc --noEmit`) e testes antes de avançar para a camada seguinte.

### Fase 1: Database (PostgreSQL Migrations & Seeds)

1. **Task 01 — Migration de Enums e Tabelas de Células:** Criar a migration `003_init_grupos_schema.sql` contendo os 5 enums (`funcao_celula_enum`, `dia_semana_enum`, `turno_enum`, `perfil_genero_celula_enum`, `status_celula_enum`) e as 6 tabelas (`celulas`, `celula_membros`, `celula_categorias`, `celula_categoria_vinculos`, `celula_reunioes`, `celula_reuniao_presencas`) com todas as FKs, constraints e índices parciais.
2. **Task 02 — Seed de Categorias Nativas e Globais:** Criar seed idempotente inserindo as 6 categorias nativas de sistema (`is_sistema = TRUE`: *Famílias, Casais, Adultos, Jovens, Adolescentes, Crianças*) e categorias de exemplo para o Presbitério.

### Fase 2: Repository (Camada de Acesso a Dados)

3. **Task 03 — CelulaRepository:** Implementar queries tipadas garantindo filtro obrigatório `WHERE igreja_id = :tenantIgrejaId AND deleted_at IS NULL` (ou filtro condicional quando `ADMIN_GLOBAL` em modo `PRESBITERIO`) e suporte a paginação/filtros combinados.
4. **Task 04 — CelulaMembroRepository:** Implementar vinculação, alteração de função e encerramento lógico (`ativo = FALSE, data_saida = CURRENT_DATE`), além da query cruzada de `pessoas_sem_grupos`.
5. **Task 05 — CelulaReuniaoRepository:** Implementar inserção em lote de `celula_reuniao_presencas` e atualização atômica de `celulas.ultima_reuniao_em`.
6. **Task 06 — CelulaCategoriaRepository e CelulaRelatorioRepository:** Implementar CRUD de categorias híbridas e queries agregadas para os 14 tipos de relatórios analíticos e mapa geográfico.

### Fase 3: Service (Regras de Negócio, Jobs e Auditoria)

7. **Task 07 — CelulaService:** Implementar validação de árvore de multiplicação (mesma `igreja_id` + detecção de ciclos em `celula_origem_id`), soft delete e gravação automática em `audit_logs`.
8. **Task 08 — CelulaReuniaoService:** Implementar reativação automática de célula `INATIVO` para `ATIVO` ao lançar reunião e criação transacional de visitante (`pessoas` + `celula_membros`).
9. **Task 09 — CelulaCategoriaService:** Implementar regras de escopo (`PRESBITERIO` vs. `LOCAL`) bloqueando com `403` qualquer tentativa de alteração/exclusão quando `is_sistema = TRUE`.
10. **Task 10 — CelulaHealthJob:** Implementar cron diário para regra de 30 dias de inatividade + alerta preventivo de 21 dias, e cron semanal para alerta pastoral de 3 ausências consecutivas.

### Fase 4: Controller & Routes (API REST + Zod + Guards)

11. **Task 11 — Schemas Zod e Validadores:** Criar `celula.schemas.ts` com todos os DTOs da Seção 3.2 e middlewares de validação de payload/query.
12. **Task 12 — Controllers e Rotas Protegidas:** Implementar `CelulaController`, `CelulaReuniaoController`, `CelulaCategoriaController` e `CelulaRelatorioController` acoplados ao `TenantGuard` e `RoleGuard` (validando `req.allowedCelulaIds` para `LIDER_CELULA`).

### Fase 5: Testes Automatizados (Unitários & Integração)

13. **Task 13 — Testes Unitários de Domínio:** Validar detecção de ciclo em `celula_origem_id`, regra de 30 dias / 21 dias e cálculo de 3 ausências consecutivas.
14. **Task 14 — Testes de Segurança Multi-Tenant e RBAC:** Garantir via testes de integração que: (a) `ADMIN_LOCAL` da Igreja A recebe `403` ao acessar célula da Igreja B; (b) `LIDER_CELULA` recebe `403` ao lançar frequência em outra célula da mesma igreja; (c) edição de categoria `is_sistema = TRUE` retorna `403`.

### Fase 6: Frontend (React + TypeScript + Responsividade)

15. **Task 15 — CelulasListPage:** Implementar grade de cards responsivos, drawer de filtros no mobile e adaptação ao `TenantSwitcher`.
16. **Task 16 — CelulaFormPage:** Implementar formulário sem valores padrão silenciosos, autocomplete assíncrono paginado de pessoas da igreja e busca de CEP/geocodificação.
17. **Task 17 — CelulaDetailPage e CelulaChamadaDrawer:** Implementar as 4 abas da célula, modal de cadastro rápido de visitante e componente mobile-first de chamada em 1 toque (alvos >= 44px).
18. **Task 18 — CelulaCategoriasPage e CelulaRelatoriosPage:** Implementar gestão de categorias (cadeado em categorias nativas) e visualização dos 14 relatórios e mapa geográfico.
