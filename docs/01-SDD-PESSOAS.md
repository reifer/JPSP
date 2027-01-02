# SDD-01: Módulo de Pessoas (MDM Global, Multi-Tenancy e Governança LGPD)

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** `01 — Pessoas` (Master Data Management — MDM)
- **Stack Alvo:** Node.js + TypeScript + React + PostgreSQL
- **Dependência Obrigatória:** `SDD-00` (`sdd-core-arquitetura.md`, `SDD.md` e `00-DB-SCHEMA-GLOBAL.md`)
- **Status:** Especificação Técnica para Implementação

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Na `main` consolidada (até a Migration `025` em `docs/00-DB-SCHEMA-GLOBAL.md`), prevalecem: marca **Lighthouse Sistema de Gestão Ministerial**, RBAC de **4 papéis** + designações `FINANCEIRO`/`ESTUDOS` (`docs/Estruturacao_RBAC.md`), `id UUID PRIMARY KEY` + `codigo BIGSERIAL NOT NULL UNIQUE`, `cpf` opcional sem constraint `UNIQUE`, igrejas locais dinâmicas, `LIDER_CELULA` impedido de alterar `email`/`cpf`/`cargo_ids` de terceiros ou editar papéis `>= ADMIN_LOCAL`, autoedição universal do próprio cadastro (exceto o próprio grupo), remoção de PII/duplicatas do autocadastro público (duplicatas exclusivas de `GET /pessoas/pendentes`), `hardDeletePessoa` bloqueado quando há histórico operacional e limpeza automática de `usuario_papeis`/`igreja_designacoes` na transferência entre igrejas.

Este documento especifica a arquitetura funcional, a modelagem relacional PostgreSQL, os contratos REST com validação Zod, os requisitos de interface React responsiva e o plano de execução atômica do módulo de **Pessoas**. O módulo atua como núcleo cadastral único para as 13 igrejas locais do presbitério e provê identidades para os módulos de **Grupos (Células)**, **Ensino**, **Financeiro** e **Agenda**.

---

## 1. Escopo e Regras de Negócio do Presbitério

O módulo de Pessoas opera sob o princípio de **Identidade Única Global com Isolamento Estrito por Tenant**. Embora cada uma das 13 igrejas locais administre exclusivamente o seu rol de membros e visitantes, o registro civil de cada jovem pertence ao ecossistema do presbitério para preservar histórico espiritual, acadêmico e financeiro em eventuais transferências.

### 1.1. Matriz de Visibilidade e Permissões por Papel

A aplicação das regras de negócio é mediada pelo `TenantGuard` e pelo `RoleGuard` definidos no núcleo arquitetural. A tabela a seguir detalha o comportamento operacional exigido para cada papel do sistema no módulo de Pessoas.

| **Papel (`papeis.codigo`)** | **Escopo de Dados (`WHERE`)** | **Operações Permitidas** | **Restrições e Regras Específicas** |
| --- | --- | --- | --- |
| `ADMIN_GLOBAL` | `PRESBITERIO` (13 igrejas) ou `igreja_id` selecionada no `TenantSwitcher` | Leitura consolidada, edição, arquivamento, exportação, relatórios globais e transferência inter-igrejas | No modo **Visão Presbitério**, enxerga todas as 13 unidades e pode filtrar por `igreja_id`. Pode criar taxonomias com `escopo = 'PRESBITERIO'`. |
| `DIRETORIA_PRESBITERIO` | `PRESBITERIO` (13 igrejas) | Leitura consolidada, relatórios, aniversariantes e apoio administrativo global | Não executa exclusão/arquivamento crítico nem altera configurações de tenant das igrejas locais. |
| `ADMIN_LOCAL` | Estritamente `igreja_id = :tenantIgrejaId` | CRUD completo de pessoas, aprovação de autocadastro, categorias, cargos, campos adicionais e vínculos familiares locais | Qualquer tentativa de leitura ou escrita com `igreja_id` diferente do token retorna `403 Forbidden` ou lista vazia. |
| `TESOUREIRO_LOCAL` | Estritamente `igreja_id = :tenantIgrejaId` | Somente leitura de `pessoas` (listagem básica e busca para vincular dízimos, ofertas e inscrições) | Sem acesso a `anotacoes_privadas`, edição cadastral, arquivamento ou gestão de taxonomias. |
| `PROFESSOR_ENSINO` | Estritamente `igreja_id = :tenantIgrejaId` | Somente leitura de dados básicos de alunos matriculados nas suas turmas | Sem acesso à listagem geral administrativa ou `anotacoes_privadas`. |
| `LIDER_CELULA` | Estritamente `celula_id IN (:allowedCelulaIds)` dentro da `igreja_id` | Lê membros vinculados à(s) sua(s) célula(s) e cadastra novos registros com `status = 'VISITANTE'` já vinculados à sua célula | Não visualiza membros de outras células nem pessoas sem célula; não altera `status` para `ATIVO` nem acessa `anotacoes_privadas`. |
| `MEMBRO` | Estritamente `id = :pessoaIdDoUsuario` | Lê seu perfil completo (exceto notas privadas) e edita apenas seus dados de contato, endereço e foto | Não pode alterar `status`, `igreja_id`, `cpf`, `categorias`, `cargos` ou `anotacoes_privadas`. |

### 1.2. Identidade Única Global e Transferência entre Igrejas

Para eliminar cadastros duplicados identificados no legado e preservar a continuidade de certificados e histórico de participação, o sistema adota três regras estruturais de identidade:

1. **Unicidade Global por CPF e E-mail de Login:** A coluna `pessoas.cpf` possui restrição `UNIQUE` em toda a base (armazenando 11 dígitos numéricos padronizados após validação por dígito verificador), e `usuarios.email_login` é único globalmente na relação `1:1` com `pessoas`.
2. **Fluxo de Transferência (`pessoa_transferencias`):** Quando um jovem muda da Igreja A para a Igreja B dentro do presbitério, nunca se cria um novo registro em `pessoas`. Uma transação atômica executada por `ADMIN_GLOBAL` (ou `ADMIN_LOCAL` de origem com aceite) atualiza `pessoas.igreja_id` para a igreja de destino, desativa vínculos ativos em `celula_membros` da igreja de origem (`ativo = FALSE`, `data_saida = CURRENT_DATE`), grava o registro imutável em `pessoa_transferencias` e registra o evento `TRANSFER` em `audit_logs`.
3. **Preservação de Histórico:** Matrículas e certificados no módulo de Ensino, recibos no Financeiro e check-ins na Agenda permanecem intactos sob o mesmo `pessoa_id`.

### 1.3. Entrada de Dados, Normalização e Motor de Deduplicação

O módulo corrige as falhas de qualidade de dados mapeadas no sistema de origem aplicando validações estritas na camada de API (Zod) e no frontend:

- **Gênero sem Viés Silencioso:** Diferentemente do legado que iniciava o formulário como `Masculino`, o valor padrão obrigatório passa a ser `NAO_INFORMADO` (`genero_pessoa_enum`), exigindo seleção consciente quando informado.
- **Normalização de Contatos e Endereço:** Os campos `telefone` e `telefone_2` são normalizados para o padrão E.164 (ex.: `+5511999999999`) antes da persistência. O endereço utiliza consulta automática por CEP (ViaCEP no frontend) mantendo os padrões `Brazil`, `São Paulo` e `São Paulo` apenas como sugestão inicial editável.
- **Validação de E-mail e Coerência Temporal:** O campo `email` passa por validação sintática estrita. A `data_nascimento` não pode ser futura e dispara validação de coerência com `estado_civil` (impedindo, por exemplo, estado civil `CASADO` para menores de 14 anos sem erro de validação).
- **Campos Calculados em Leitura:** `idade` e `faixa_etaria` (`CRIANCA`, `ADOLESCENTE`, `JOVEM`, `ADULTO`, `IDOSO`) são computados dinamicamente a partir de `data_nascimento` nas consultas de listagem e relatórios, nunca armazenados como colunas estáticas redundantes.
- **Autocadastro Público e Staging (`PENDENTE_REVISAO`):** O link público por igreja (`/cadastro/:slug`) permite que jovens e visitantes se cadastrem mediante aceite obrigatório de `lgpd_consent = true`. Antes de efetivar o cadastro, o backend executa *fuzzy matching* por nome + telefone/e-mail/CPF: se houver indício de duplicidade ou se a igreja exigir moderação, o registro entra com status pendente de revisão para aprovação ou mesclagem pelo `ADMIN_LOCAL`.

### 1.4. Privacidade, Anotações e LGPD-by-Design

O módulo substitui o campo único de anotações (que expunha observações pastorais ao próprio membro) e remove travas comerciais de auditoria:

- **Separação de Anotações:** `anotacoes_publicas` contém observações visíveis ao titular no portal do membro; `anotacoes_privadas` armazena notas pastorais e de acompanhamento restritas a `ADMIN_GLOBAL` e `ADMIN_LOCAL`, jamais serializadas nos endpoints acessados por `MEMBRO`, `LIDER_CELULA`, `TESOUREIRO_LOCAL` ou `PROFESSOR_ENSINO`.
- **Auditoria Nativa Irrestrita:** Todas as ações (`CREATE`, `UPDATE`, `ARCHIVE`, `RESTORE`, `TRANSFER`, `BIRTHDAY_PUSH_SENT`) são gravadas na tabela imutável `audit_logs` com `usuario_id` (ou `NULL` para jobs automáticos), `igreja_id`, `presbiterio_id`, `dados_anteriores`, `dados_novos`, `ip_address` e timestamp, disponíveis sem paywall para governança LGPD.
- **Consentimento Obrigatório:** Nenhum cadastro administrativo ou público é persistido com `lgpd_consent = false`.

### 1.5. Taxonomias Híbridas (`PRESBITERIO` vs. `LOCAL`) e Grafo Familiar

As estruturas de classificação e relacionamento do módulo são projetadas para equilibrar padronização presbiterial e autonomia local:

- **Escopo Híbrido de Categorias, Cargos e Campos Adicionais:** As tabelas `pessoa_categorias`, `pessoa_cargos` e `pessoa_campos_adicionais` possuem a coluna `escopo` (`PRESBITERIO` ou `LOCAL`). Itens `PRESBITERIO` (ex.: categoria `Líder Ministerial`, cargo `Membro`) são definidos pelo `ADMIN_GLOBAL` e ficam visíveis em leitura para todas as 13 igrejas; itens `LOCAL` pertencem exclusivamente à `igreja_id` criadora.
- **Suporte Completo a Campos Adicionais:** Os 6 tipos de campos customizados (`ANEXO` com suporte a imagens, PDF, DOC e XLS; `DATA`; `SELECAO_MULTIPLA`; `ESCOLHA_UNICA`; `TEXTO_CURTO`; `TEXTO_LONGO`) são suportados nativamente para todas as igrejas, sem bloqueio por plano.
- **Grafo Familiar Relacional:** O campo textual legado `Nome do cônjuge` é substituído pela tabela `pessoa_vinculos_familiares` (`SPOUSE`, `PARENT`, `CHILD`, `SIBLING`), permitindo navegação bidirecional entre perfis da mesma igreja.

### 1.6. Rotina Automática de Aniversariantes e Relatórios Analíticos

Para automatizar o cuidado pastoral e a análise demográfica nas 13 unidades, o módulo incorpora rotinas agendadas e visões gerenciais nativas:

- **Job Diário de Aniversariantes:** Um cron job diário executado entre `06:10` e `07:30` consulta `pessoas` ativas cujo mês/dia de `data_nascimento` coincide com a data corrente (agrupado por `igreja_id`), dispara notificações push para a liderança da igreja local/célula e registra o evento `BIRTHDAY_PUSH_SENT` em `audit_logs` com `usuario_id = NULL`.
- **Os 10 Relatórios Analíticos:** O módulo entrega nativamente os 10 relatórios temáticos com suporte a filtro por igreja local (para `ADMIN_LOCAL`) ou consolidado/segmentado por unidade (para `ADMIN_GLOBAL`): `cargos`, `campos_adicionais`, `faixa_etaria`, `aniversarios`, `sexo` (gênero), `estado_civil`, `batismo`, `data_conversao`, `bairro` e `permissoes`.

---

## 2. Modelagem de Dados Específica (PostgreSQL)

As definições abaixo seguem estritamente o schema unificado em `00-DB-SCHEMA-GLOBAL.md`, herdando `presbiterios`, `igrejas_locais`, `celulas`, `usuarios`, `papeis`, `usuario_papeis` e `audit_logs` do núcleo (`SDD-00`).

### 2.1. Enums de Domínio do Módulo

Estes tipos enumerados garantem integridade referencial de domínio em nível de banco de dados e devem existir antes da criação das tabelas.

```sql
CREATE TYPE escopo_recurso_enum AS ENUM ('PRESBITERIO', 'LOCAL');

CREATE TYPE status_pessoa_enum AS ENUM (
    'ATIVO',
    'INATIVO',
    'VISITANTE',
    'TRANSFERIDO',
    'PENDENTE_REVISAO'
);

CREATE TYPE genero_pessoa_enum AS ENUM (
    'MASCULINO',
    'FEMININO',
    'NAO_INFORMADO'
);

CREATE TYPE escolaridade_enum AS ENUM (
    'MATERNAL',
    'EDUCACAO_INFANTIL',
    'FUNDAMENTAL',
    'MEDIO',
    'SUPERIOR_TECNOLOGO',
    'SUPERIOR_BACHAREL',
    'SUPERIOR_LICENCIATURA',
    'MESTRADO',
    'DOUTORADO',
    'OUTRO',
    'NENHUM'
);

CREATE TYPE estado_civil_enum AS ENUM (
    'SOLTEIRO',
    'CASADO',
    'VIUVO',
    'DIVORCIADO',
    'OUTRO'
);

CREATE TYPE tipo_campo_adicional_enum AS ENUM (
    'ANEXO',
    'DATA',
    'SELECAO_MULTIPLA',
    'ESCOLHA_UNICA',
    'TEXTO_CURTO',
    'TEXTO_LONGO'
);

CREATE TYPE tipo_vinculo_familiar_enum AS ENUM (
    'SPOUSE',
    'PARENT',
    'CHILD',
    'SIBLING'
);
```

### 2.2. Tabelas, Constraints e Índices

O DDL a seguir define a tabela principal `pessoas`, o histórico de transferências, as taxonomias híbridas (`N:N`), os campos dinâmicos e os vínculos familiares em total conformidade com `00-DB-SCHEMA-GLOBAL.md`.

```sql
-- 1. Cadastro Único Global de Pessoas (vinculado à Igreja Local atual)
CREATE TABLE pessoas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    foto_url TEXT,
    nome_completo VARCHAR(180) NOT NULL,
    nome_social VARCHAR(100),
    cpf VARCHAR(14) UNIQUE, -- Armazenar apenas 11 dígitos padronizados
    documento_2 VARCHAR(50),
    email VARCHAR(255),
    telefone VARCHAR(30), -- Formato E.164 (ex: +5511999999999)
    telefone_2 VARCHAR(30),
    data_nascimento DATE,
    genero genero_pessoa_enum NOT NULL DEFAULT 'NAO_INFORMADO',
    escolaridade escolaridade_enum NOT NULL DEFAULT 'NENHUM',
    estado_civil estado_civil_enum NOT NULL DEFAULT 'SOLTEIRO',
    data_conversao DATE,
    batizado BOOLEAN,
    data_batismo DATE,
    endereco_logradouro VARCHAR(255),
    endereco_numero VARCHAR(20),
    endereco_bairro VARCHAR(100),
    endereco_cep VARCHAR(20),
    endereco_cidade VARCHAR(100) DEFAULT 'São Paulo',
    endereco_estado VARCHAR(80) DEFAULT 'São Paulo',
    endereco_pais VARCHAR(80) DEFAULT 'Brazil',
    anotacoes_publicas TEXT,
    anotacoes_privadas TEXT, -- Restrito a ADMIN_GLOBAL e ADMIN_LOCAL
    lgpd_consent BOOLEAN NOT NULL DEFAULT FALSE,
    status status_pessoa_enum NOT NULL DEFAULT 'ATIVO',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_pessoas_lgpd CHECK (lgpd_consent = TRUE),
    CONSTRAINT chk_pessoas_nascimento_valido CHECK (data_nascimento IS NULL OR data_nascimento <= CURRENT_DATE)
);

-- 2. Histórico Imutável de Transferências entre as 13 Igrejas
CREATE TABLE pessoa_transferencias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE RESTRICT,
    igreja_origem_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    igreja_destino_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    autorizado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    motivo TEXT,
    data_transferencia TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_transferencia_igrejas_distintas CHECK (igreja_origem_id <> igreja_destino_id)
);

-- 3. Categorias de Pessoas (Escopo Híbrido: PRESBITERIO ou LOCAL)
CREATE TABLE pessoa_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_pessoa_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE pessoa_categoria_vinculos (
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    categoria_id UUID NOT NULL REFERENCES pessoa_categorias(id) ON DELETE CASCADE,
    atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (pessoa_id, categoria_id)
);

-- 4. Cargos Ministeriais/Organizacionais (Separados de papeis RBAC)
CREATE TABLE pessoa_cargos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_pessoa_cargo_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE pessoa_cargo_vinculos (
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    cargo_id UUID NOT NULL REFERENCES pessoa_cargos(id) ON DELETE CASCADE,
    atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (pessoa_id, cargo_id)
);

-- 5. Campos Adicionais Dinâmicos (Extrafields)
CREATE TABLE pessoa_campos_adicionais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    rotulo VARCHAR(120) NOT NULL,
    tipo_campo tipo_campo_adicional_enum NOT NULL,
    opcoes_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_campo_adicional_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE pessoa_valores_campos_adicionais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    campo_id UUID NOT NULL REFERENCES pessoa_campos_adicionais(id) ON DELETE CASCADE,
    valor_texto TEXT,
    valor_data DATE,
    valor_json JSONB,
    arquivo_url TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_pessoa_campo_adicional UNIQUE (pessoa_id, campo_id)
);

-- 6. Grafo Familiar Relacional (Substitui spouse_name em texto livre)
CREATE TABLE pessoa_vinculos_familiares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    pessoa_relacionada_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    tipo_vinculo tipo_vinculo_familiar_enum NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_vinculo_familiar_distinto CHECK (pessoa_id <> pessoa_relacionada_id),
    CONSTRAINT uq_vinculo_familiar UNIQUE (pessoa_id, pessoa_relacionada_id, tipo_vinculo)
);

-- Índices de Performance e Multi-Tenancy
CREATE INDEX idx_pessoas_igreja ON pessoas(igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_status ON pessoas(igreja_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_aniversario ON pessoas(EXTRACT(MONTH FROM data_nascimento), EXTRACT(DAY FROM data_nascimento))
    WHERE deleted_at IS NULL AND status = 'ATIVO' AND data_nascimento IS NOT NULL;
CREATE INDEX idx_pessoas_busca_nome ON pessoas USING gin(to_tsvector('portuguese', nome_completo)) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoa_cat_escopo ON pessoa_categorias(escopo, igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoa_cargo_escopo ON pessoa_cargos(escopo, igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoa_campo_escopo ON pessoa_campos_adicionais(escopo, igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoa_transf_pessoa ON pessoa_transferencias(pessoa_id, data_transferencia DESC);
```

### 2.3. Regras de Soft Delete, Arquivamento e Auditoria

O ciclo de vida dos registros de Pessoas exige preservação histórica absoluta para não corromper referências financeiras, acadêmicas e de células:

1. **Arquivamento Lógico vs. Exclusão:** Nunca há `DELETE` físico em `pessoas`. A ação de arquivar define `deleted_at = NOW()` e `status = 'INATIVO'`, preservando integridade referencial com `pessoa_transferencias`, `celula_membros`, `matriculas_turma`, `transacoes_financeiras` e `inscricoes_eventos`. A restauração limpa `deleted_at = NULL` e restaura `status = 'ATIVO'`.
2. **Desativação de Acesso Vinculado:** Ao arquivar uma pessoa que possui registro em `usuarios`, o serviço deve marcar `usuarios.ativo = FALSE` na mesma transação para revogar imediatamente novas emissões de `refresh_token`.
3. **Auditoria Automática (`audit_logs`):** Todo repositório/serviço de escrita (`CREATE`, `UPDATE`, `ARCHIVE`, `RESTORE`, `TRANSFER`) deve emitir entrada na tabela global `audit_logs` (`entidade = 'pessoas'`, `entidade_id = pessoa.id`) contendo `dados_anteriores` e `dados_novos` em JSONB, mascarando eventuais campos sensíveis de credencial.

---

## 3. Contratos de API (REST)

Todos os endpoints autenticados exigem `Authorization: Bearer <access_token>` e passam pelo middleware `TenantGuard`, que injeta `req.tenantIgrejaId`, `req.contextModo` (`PRESBITERIO | LOCAL`) e `req.allowedCelulaIds`.

### 3.1. Catálogo de Endpoints

A tabela a seguir mapeia todas as rotas do módulo, os métodos HTTP e a matriz de permissões exigida pelo `RoleGuard`.

| **Método e Rota** | **Finalidade** | **Papéis Permitidos** | **Regra de Isolamento** |
| --- | --- | --- | --- |
| `GET /api/v1/pessoas` | Listagem paginada com filtros combinados e ordenação | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO` | `ADMIN_GLOBAL`/`DIRETORIA` no modo `PRESBITERIO` veem todas; `LIDER_CELULA` vê apenas `celula_id IN allowedCelulaIds`; demais restritos a `tenantIgrejaId`. |
| `POST /api/v1/pessoas` | Cadastro administrativo de nova pessoa | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` | `LIDER_CELULA` só cria `status = 'VISITANTE'` vinculado à sua célula. |
| `GET /api/v1/pessoas/:id` | Detalhe completo da pessoa, vínculos, categorias, cargos e campos adicionais | Todos (com filtro de escopo) | `MEMBRO` acessa apenas `:id === req.user.pessoaId`; `anotacoes_privadas` omitido se papel não for `ADMIN_GLOBAL` ou `ADMIN_LOCAL`. |
| `PATCH /api/v1/pessoas/:id` | Atualização parcial de dados cadastrais | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `MEMBRO` | `MEMBRO` altera apenas contato, endereço e foto do próprio perfil. |
| `PATCH /api/v1/pessoas/:id/arquivar` | Arquivamento lógico (*soft delete*) ou restauração | `ADMIN_GLOBAL`, `ADMIN_LOCAL` | Exige `tenantIgrejaId` correspondente (ou modo global). |
| `POST /api/v1/pessoas/:id/transferir` | Transferência de jovem entre igrejas do presbitério | `ADMIN_GLOBAL`, `ADMIN_LOCAL` (origem) | Atualiza `pessoas.igreja_id`, encerra `celula_membros` e grava `pessoa_transferencias`. |
| `POST /api/v1/public/igrejas/:slug/autocadastro` | Autocadastro público via link externo com deduplicação | Público (Rate-limited) | Vincula à igreja do `:slug`; verifica similaridade e cria como `PENDENTE_REVISAO`. |
| `GET /api/v1/pessoas/pendentes` | Fila de revisão e deduplicação de autocadastros | `ADMIN_GLOBAL`, `ADMIN_LOCAL` | Lista registros `status = 'PENDENTE_REVISAO'` do tenant. |
| `POST /api/v1/pessoas/pendentes/:id/aprovar` | Aprova novo cadastro ou mescla com registro existente | `ADMIN_GLOBAL`, `ADMIN_LOCAL` | Aceita `acao: 'APROVAR_NOVO' | 'MESCLAR'` com `targetPessoaId`. |
| `GET /api/v1/pessoas/exportar` | Exportação CSV/XLSX/PDF respeitando filtros e `colunas[]` | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` | Omite `anotacoes_privadas` se não explicitamente autorizado; respeita tenant. |
| `GET /api/v1/pessoas/aniversariantes` | Listagem mensal de aniversariantes + contadores jan–dez | Todos os papéis autenticados | `LIDER_CELULA` vê apenas membros de suas células; demais veem igreja/presbitério. |
| `GET /api/v1/pessoas/relatorios/:tipo` | 10 relatórios analíticos (`cargos`, `campos_adicionais`, `faixa_etaria`, `aniversarios`, `sexo`, `estado_civil`, `batismo`, `data_conversao`, `bairro`, `permissoes`) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` | Agregação por `tenantIgrejaId` ou consolidado das 13 igrejas no modo `PRESBITERIO`. |
| `GET /api/v1/pessoas/historico` | Trilha de auditoria (`audit_logs` filtrada para `pessoas`) | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL` | Acesso nativo sem paywall, isolado por `igreja_id` (ou global). |
| `GET/POST/PATCH/DELETE /api/v1/pessoas/categorias` | CRUD de categorias de pessoas (`PRESBITERIO` ou `LOCAL`) | Leitura: todos; Escrita: `ADMIN_GLOBAL`, `ADMIN_LOCAL` | `ADMIN_LOCAL` só edita/remove categorias com `escopo = 'LOCAL'` da sua igreja. |
| `GET/POST/PATCH/DELETE /api/v1/pessoas/cargos` | CRUD de cargos ministeriais (`PRESBITERIO` ou `LOCAL`) | Leitura: todos; Escrita: `ADMIN_GLOBAL`, `ADMIN_LOCAL` | `ADMIN_LOCAL` só edita/remove cargos com `escopo = 'LOCAL'` da sua igreja. |
| `GET/POST/PATCH/DELETE /api/v1/pessoas/campos-adicionais` | Construtor de campos dinâmicos (6 tipos) | Leitura: todos; Escrita: `ADMIN_GLOBAL`, `ADMIN_LOCAL` | `ADMIN_LOCAL` só gerencia campos `LOCAL` da sua igreja. |
| `POST/DELETE /api/v1/pessoas/:id/vinculos-familiares` | Criação e remoção de vínculos familiares (`SPOUSE`, `PARENT`, `CHILD`, `SIBLING`) | `ADMIN_GLOBAL`, `ADMIN_LOCAL` | Exige que ambas as pessoas pertençam ao mesmo tenant. |

### 3.2. Schemas de Validação (Zod / TypeScript)

Os schemas abaixo padronizam a validação de entrada na camada de Controller/Middleware e servem como fonte única de tipagem (`z.infer`).

```typescript
import { z } from 'zod';

const cpfSchema = z
  .string()
  .transform((val) => val.replace(/\D/g, ''))
  .refine((val) => val.length === 11 && !/^(\d)\1{10}$/.test(val), {
    message: 'CPF inválido',
  });

const phoneE164Schema = z
  .string()
  .transform((val) => {
    const digits = val.replace(/\D/g, '');
    return digits.startsWith('55') ? `+${digits}` : `+55${digits}`;
  })
  .refine((val) => /^\+\d{12,15}$/.test(val), {
    message: 'Telefone deve conter DDD e número válido',
  });

export const listPessoasQuerySchema = z.object({
  status: z.enum(['ATIVO', 'INATIVO', 'VISITANTE', 'TRANSFERIDO', 'PENDENTE_REVISAO']).default('ATIVO'),
  q: z.string().trim().max(120).optional(),
  igrejaIdFilter: z.string().uuid().optional(),
  categoriaIds: z.array(z.string().uuid()).optional(),
  cargoIds: z.array(z.string().uuid()).optional(),
  genero: z.array(z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO'])).optional(),
  estadoCivil: z.array(z.enum(['SOLTEIRO', 'CASADO', 'VIUVO', 'DIVORCIADO', 'OUTRO'])).optional(),
  escolaridade: z.array(z.string()).optional(),
  batizado: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  faixaEtaria: z.array(z.enum(['CRIANCA', 'ADOLESCENTE', 'JOVEM', 'ADULTO', 'IDOSO'])).optional(),
  sortBy: z.string().default('nome_completo'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().refine((n) => [10, 25, 50, 100, 250, 500, 1000].includes(n)).default(100),
  colunas: z.array(z.string()).optional(),
});

export const createPessoaSchema = z
  .object({
    nome_completo: z.string().trim().min(3).max(180),
    nome_social: z.string().trim().max(100).nullable().optional(),
    cpf: cpfSchema.nullable().optional(),
    documento_2: z.string().trim().max(50).nullable().optional(),
    email: z.string().trim().email('E-mail inválido').max(255).nullable().optional(),
    telefone: phoneE164Schema.nullable().optional(),
    telefone_2: phoneE164Schema.nullable().optional(),
    data_nascimento: z.coerce.date().max(new Date(), 'Data de nascimento não pode ser futura').nullable().optional(),
    genero: z.enum(['MASCULINO', 'FEMININO', 'NAO_INFORMADO']).default('NAO_INFORMADO'),
    escolaridade: z
      .enum([
        'MATERNAL', 'EDUCACAO_INFANTIL', 'FUNDAMENTAL', 'MEDIO',
        'SUPERIOR_TECNOLOGO', 'SUPERIOR_BACHAREL', 'SUPERIOR_LICENCIATURA',
        'MESTRADO', 'DOUTORADO', 'OUTRO', 'NENHUM',
      ])
      .default('NENHUM'),
    estado_civil: z.enum(['SOLTEIRO', 'CASADO', 'VIUVO', 'DIVORCIADO', 'OUTRO']).default('SOLTEIRO'),
    data_conversao: z.coerce.date().nullable().optional(),
    batizado: z.boolean().nullable().optional(),
    data_batismo: z.coerce.date().nullable().optional(),
    endereco_logradouro: z.string().max(255).nullable().optional(),
    endereco_numero: z.string().max(20).nullable().optional(),
    endereco_bairro: z.string().max(100).nullable().optional(),
    endereco_cep: z.string().max(20).nullable().optional(),
    endereco_cidade: z.string().max(100).default('São Paulo'),
    endereco_estado: z.string().max(80).default('São Paulo'),
    endereco_pais: z.string().max(80).default('Brazil'),
    anotacoes_publicas: z.string().nullable().optional(),
    anotacoes_privadas: z.string().nullable().optional(),
    lgpd_consent: z.literal(true, { errorMap: () => ({ message: 'Aceite LGPD obrigatório' }) }),
    status: z.enum(['ATIVO', 'INATIVO', 'VISITANTE']).default('ATIVO'),
    celula_id: z.string().uuid().nullable().optional(),
    categoria_ids: z.array(z.string().uuid()).default([]),
    cargo_ids: z.array(z.string().uuid()).default([]),
    campos_adicionais: z
      .array(
        z.object({
          campo_id: z.string().uuid(),
          valor_texto: z.string().nullable().optional(),
          valor_data: z.coerce.date().nullable().optional(),
          valor_json: z.unknown().nullable().optional(),
          arquivo_url: z.string().url().nullable().optional(),
        })
      )
      .default([]),
    criar_usuario: z.boolean().default(false),
    senha_inicial: z.string().min(8).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.data_nascimento && data.estado_civil === 'CASADO') {
      const age = new Date().getFullYear() - data.data_nascimento.getFullYear();
      if (age < 14) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['estado_civil'],
          message: 'Estado civil CASADO inconsistente com data de nascimento informada',
        });
      }
    }
    if (data.criar_usuario && (!data.email || !data.senha_inicial)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'E-mail e senha inicial são obrigatórios para criar acesso de usuário',
      });
    }
  });

export const updatePessoaSchema = createPessoaSchema.innerType().partial();

export const transferirPessoaSchema = z.object({
  igreja_destino_id: z.string().uuid(),
  motivo: z.string().trim().min(5).max(500),
});

export const createCampoAdicionalSchema = z.object({
  escopo: z.enum(['PRESBITERIO', 'LOCAL']).default('LOCAL'),
  rotulo: z.string().trim().min(2).max(120),
  tipo_campo: z.enum(['ANEXO', 'DATA', 'SELECAO_MULTIPLA', 'ESCOLHA_UNICA', 'TEXTO_CURTO', 'TEXTO_LONGO']),
  opcoes_json: z.array(z.string()).nullable().optional(),
});
```

### 3.3. Padrão de Respostas de Sucesso e Erro

Todas as rotas seguem um envelope JSON padronizado para facilitar o consumo tipado no frontend React:

- **`200 OK` / `201 Created`:** Retornam `{ data: ..., meta?: { total, page, perPage, totalPages } }`. Na listagem de `/pessoas`, `meta.countsByStatus` inclui os contadores de `ATIVO`, `INATIVO`, `VISITANTE` e `PENDENTE_REVISAO` para alimentar as abas da UI.
- **`400 Bad Request` / `422 Unprocessable Entity`:** Retornam `{ error: 'VALIDATION_ERROR', details: [{ path, message }] }` para falhas do Zod ou inconsistência de domínio (ex.: `lgpd_consent = false` ou idade incompatível).
- **`403 Forbidden`:** Retornado pelo `TenantGuard` ou `RoleGuard` quando um usuário local tenta acessar `igreja_id` de outro tenant, quando um `LIDER_CELULA` tenta editar membro fora de sua célula ou quando um usuário sem nível `PRESBITERIO` tenta editar recurso `escopo = 'PRESBITERIO'`.
- **`409 Conflict`:** Retornado quando há tentativa de cadastro com `cpf` ou `email_login` já existente no presbitério; o payload inclui `{ error: 'DUPLICATE_IDENTITY', existingIgrejaNome }` para orientar o fluxo de transferência inter-igrejas em vez de recadastro.

---

## 4. Especificação de Frontend (UI/UX em React + TypeScript)

A interface do módulo de Pessoas consome o `AuthContext` e o `TenantSwitcher` globais definidos no `SDD-00`, adaptando dinamicamente rotas, colunas, filtros e formulários conforme o contexto ativo.

### 4.1. Mapa de Rotas e Abas do Módulo

O módulo é organizado em rotas aninhadas sob `/pessoas` com barra de subnavegação persistente:

1. **`/pessoas/todos` (Listagem Geral):**
   - **Abas de Status:** `Ativos`, `Visitantes`, `Pendentes de Revisão` *(badge com contador)* e `Arquivados`.
   - **Controles de Tabela:** Paginação (`10`, `25`, `50`, `100` [padrão], `250`, `500`, `1000`), seletor dinâmico de **22 colunas ordenáveis** (incluindo `Igreja Local` quando `ADMIN_GLOBAL` está no modo `Visão Presbitério`), exportação (`CSV`, `XLSX`, `PDF`), impressão e botão primário `[+ Adicionar pessoa]`.
   - **Ações em Lote:** Checkbox master permitindo arquivamento em massa ou atribuição em lote de categorias/cargos (restrito a `ADMIN_GLOBAL` e `ADMIN_LOCAL`).
   - **Painel Lateral de Filtros Combinados:** Busca textual (`q`), `Categorias`, `Gênero`, `Estado civil`, `Escolaridade`, `Batizado`, `Cargos`, `Faixa etária` e `Igreja Local` (visível apenas no modo `PRESBITERIO`).
2. **`/pessoas/novo` e `/pessoas/:id/editar` (Cadastro e Perfil):**
   - Blocos estruturados: *Dados Pessoais* (upload/crop de foto, CPF com máscara e checagem de duplicidade em tempo real, Nome Completo, Nome Social, Gênero iniciando em `Não informado`, Escolaridade, Estado Civil, Data de Nascimento), *Vida Ministerial e Vínculos* (Célula, Categorias `N:N`, Cargos `N:N`, Batismo, Conversão), *Contatos* (Telefone E.164, E-mail), *Endereço* (busca automática por CEP via ViaCEP), *Vínculos Familiares* (seletor relacional de cônjuge/pais/filhos/irmãos), *Anotações* (dois campos separados: `Anotações Públicas` com aviso de visibilidade ao membro e `Anotações Privadas` visível apenas para `ADMIN_GLOBAL`/`ADMIN_LOCAL`), *Campos Adicionais Dinâmicos* (suportando upload de anexos em imagens, PDF, DOC e XLS) e checkbox obrigatório de *Aceite LGPD*.
3. **`/pessoas/aniversariantes`:** Seletor mensal (`Jan` a `Dez`) com contadores por mês, paginação (`50` [padrão], `100`, `200`) e exportação.
4. **`/pessoas/categorias`, `/pessoas/cargos` e `/pessoas/campos-adicionais`:** Gestão de taxonomias com badge diferenciando itens `Presbitério` (somente leitura para locais, com ícone de cadeado) e itens `Local` (editáveis pela igreja).
5. **`/pessoas/relatorios`:** Painel com os 10 relatórios analíticos e gráficos exportáveis.
6. **`/pessoas/historico`:** Tabela de auditoria filtrável por período, tipo de entidade e ação, exibindo o *diff* de campos alterados e indicador de sistema para disparos automáticos de aniversariantes.
7. **`/cadastro/:slug` (Rota Pública):** Formulário simplificado de autocadastro da igreja local sem exigir login, com aceite LGPD obrigatório e envio para a fila `PENDENTE_REVISAO`.

### 4.2. Comportamento do Seletor de Contexto (`Presbitério` vs. `Igreja Local`)

A experiência de navegação se adapta automaticamente ao contexto selecionado no `TenantSwitcher` e ao papel efetivo do usuário logado:

- **Modo `Visão Presbitério` (`ADMIN_GLOBAL` / `DIRETORIA_PRESBITERIO`):** O `TenantSwitcher` no cabeçalho exibe `"Visão Presbitério (13 Igrejas)"`. A listagem `/pessoas/todos` habilita a coluna `Igreja` e o filtro por unidade, e exibe o botão `[Transferir]` nos perfis para movimentação inter-igrejas. Ao clicar em `[+ Adicionar pessoa]` no modo global, o formulário exige a seleção explícita da `igreja_id` de destino.
- **Modo `Igreja Local` (`ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `ADMIN_GLOBAL` em modo suporte):** O `TenantSwitcher` fixa a igreja selecionada. Todas as requisições enviam `X-Context-Igreja-Id: <uuid>` e `X-Context-Modo: LOCAL`. A coluna `Igreja` é ocultada da grade para reduzir ruído visual.
- **Adaptação para `LIDER_CELULA` e `MEMBRO`:** Para `LIDER_CELULA`, a interface oculta abas administrativas (`Categorias`, `Cargos`, `Relatórios`, `Histórico`), restringe a listagem aos membros da célula e pré-vincula o botão `[+ Visitante]` à célula liderada. Para `MEMBRO`, a rota `/pessoas` redireciona diretamente para `/pessoas/meu-perfil`, exibindo apenas dados editáveis de contato/endereço e `anotacoes_publicas`.

### 4.3. Regras de Responsividade Mobile (`< 768px`)

Para garantir usabilidade plena em dispositivos móveis utilizados por líderes de célula e secretários em campo, a interface aplica três adaptações obrigatórias abaixo de `768px`:

1. **Substituição da Tabela por Lista de Cards:** Em viewports abaixo de `768px` (`md`), a tabela de 22 colunas é substituída automaticamente por cards empilhados exibindo avatar, nome completo, status (badge), telefone clicável (`tel:`) e botão de ação rápida.
2. **Filtros em Gaveta Inferior (Bottom Sheet / Drawer):** O painel lateral de filtros converte-se em um botão fixo `[Filtrar]` com contador de filtros ativos que abre um drawer sobreposto em tela cheia.
3. **Alvos de Toque e Barra Fixa de Ações:** Todos os botões interativos mantêm área mínima de `44x44px`. Nos formulários de cadastro/edição, os botões `[Voltar]` e `[Salvar]` permanecem fixos em uma barra inferior (*sticky footer*) para evitar rolagem excessiva no mobile.

---

## 5. Checklist de Tarefas Atômicas (Execução na IDE)

Execute as tarefas abaixo estritamente em sequência, validando testes e tipagem ao final de cada bloco antes de avançar para a camada seguinte.

### Fase 1: Database (PostgreSQL Migrations & Seeds)

1. **Task 01 — Migration de Enums e Tabelas de Pessoas:** Criar a migration `002_init_pessoas_schema.sql` (após `001_init_core_schema.sql` do `SDD-00`) contendo os 7 enums de domínio e as tabelas `pessoas`, `pessoa_transferencias`, `pessoa_categorias`, `pessoa_categoria_vinculos`, `pessoa_cargos`, `pessoa_cargo_vinculos`, `pessoa_campos_adicionais`, `pessoa_valores_campos_adicionais` e `pessoa_vinculos_familiares`, além dos índices parciais e GIN.
2. **Task 02 — Seed de Taxonomias Globais:** Atualizar `seed_core.ts` para inserir categorias e cargos padrão com `escopo = 'PRESBITERIO'` (ex.: `Membro`, `Líder Ministerial`, `Visitante`).

### Fase 2: Repository (Camada de Acesso a Dados)

3. **Task 03 — PessoaRepository (`src/modules/pessoas/repositories/pessoa.repository.ts`):** Implementar queries tipadas com filtro obrigatório de `igreja_id` (ou `presbiterio_id` quando em modo global), filtro `celula_id IN (:allowedCelulaIds)` para `LIDER_CELULA`, paginação, ordenação dinâmica segura (*whitelist* de 22 colunas) e cálculo SQL de `idade` e `faixa_etaria`.
4. **Task 04 — Taxonomia, Campos Adicionais e Grafo Familiar Repositories:** Implementar repositórios para `pessoa_categorias`, `pessoa_cargos`, `pessoa_campos_adicionais` (aplicando `WHERE (escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`), `pessoa_vinculos_familiares` e `pessoa_transferencias`.

### Fase 3: Service (Regras de Negócio, LGPD e Jobs)

5. **Task 05 — PessoaService (`src/modules/pessoas/services/pessoa.service.ts`):** Implementar criação/edição com normalização E.164, checagem de duplicidade de CPF (`409 Conflict`), remoção de `anotacoes_privadas` para papéis não administrativos, criação opcional de `usuarios` (`1:1`), arquivamento lógico com desativação de login e gravação automática em `audit_logs`.
6. **Task 06 — TransferenciaService e DeduplicacaoService:** Implementar transação atômica de transferência inter-igrejas (`pessoas.igreja_id` + encerramento de `celula_membros` + `pessoa_transferencias` + `audit_logs`) e serviço de *fuzzy matching* (nome + telefone/e-mail) para fila `PENDENTE_REVISAO` do autocadastro público.
7. **Task 07 — RelatoriosService e AniversariantesCronJob:** Implementar agregações dos 10 relatórios analíticos, exportação CSV/XLSX/PDF respeitando `colunas[]`, e job agendado diário (`06:30`) para push de aniversariantes com log `BIRTHDAY_PUSH_SENT`.

### Fase 4: Controller & Routes (API REST + Zod + Guards)

8. **Task 08 — Schemas Zod e PessoaController:** Criar `pessoa.schemas.ts` com todos os DTOs da Seção 3.2 e implementar `PessoaController` conectando rotas `/api/v1/pessoas/*` e `/api/v1/public/igrejas/:slug/autocadastro` com `TenantGuard` e `RoleGuard`.
9. **Task 09 — Taxonomias, Relatórios e Histórico Controllers:** Expor rotas de categorias, cargos, campos adicionais, vínculos familiares, relatórios (`:tipo`) e auditoria (`/historico`).

### Fase 5: Testes Automatizados (Unitários & Integração)

10. **Task 10 — Testes de Isolamento Multi-Tenant e RBAC:** Escrever testes de integração garantindo que `ADMIN_LOCAL` da Igreja A receba `403` ao tentar ler/editar pessoa da Igreja B, que `LIDER_CELULA` veja apenas sua célula, e que `MEMBRO` nunca receba `anotacoes_privadas` no payload.
11. **Task 11 — Testes de Regras de Domínio:** Validar bloqueio de `cpf` duplicado entre igrejas (`409`), fluxo completo de transferência preservando `pessoa_id` e histórico, validação Zod de coerência idade/estado civil e deduplicação no autocadastro público.

### Fase 6: Frontend (React + TypeScript + Responsividade)

12. **Task 12 — Serviços API e Hooks React Query:** Criar `pessoasApi.ts` e hooks (`usePessoasList`, `usePessoaDetail`, `useTransferirPessoa`, `useAniversariantes`) integrados aos headers `X-Context-Igreja-Id` e `X-Context-Modo`.
13. **Task 13 — Tela de Listagem, Filtros e Visão Mobile:** Implementar `/pessoas/todos` com abas de status, seletor de 22 colunas, paginação, ações em lote, painel de filtros combinados, adaptação ao `TenantSwitcher` e layout de cards + drawer em `< 768px`.
14. **Task 14 — Formulário Completo, Vínculos e Autocadastro Público:** Implementar `/pessoas/novo` e `/pessoas/:id/editar` com integração ViaCEP, máscara E.164, checagem de CPF, separação de anotações públicas/privadas, campos adicionais dinâmicos, grafo familiar e rota pública `/cadastro/:slug` com fila de revisão.
15. **Task 15 — Aniversariantes, Taxonomias, Relatórios e Histórico:** Implementar as telas `/pessoas/aniversariantes`, `/pessoas/categorias`, `/pessoas/cargos`, `/pessoas/campos-adicionais`, `/pessoas/relatorios` (10 visões) e `/pessoas/historico`.
