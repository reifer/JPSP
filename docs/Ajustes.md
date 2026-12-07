# Ajustes.md (v2) — Especificação Técnica e Plano em Fases (Login, Resend, Igrejas, Células e RBAC)

Este documento consolida os ajustes evolutivos do **Sistema Jovens PSP** em **fases sequenciais e independentes**, estruturadas para execução passo a passo na IDE (uma fase por prompt), mantendo conformidade total com a arquitetura multi-tenant (`TenantGuard`, `RoleGuard`, `audit_logs`), Prisma/PostgreSQL no backend e React/Vite/TailwindCSS no frontend.

---

## Resumo das Fases

| Fase | Nome | Status | Escopo Principal | Dependência |
| :--- | :--- | :--- | :--- | :--- |
| **Fase A1** | Banco de Dados (Prisma/SQL) e Variáveis de Ambiente | **Concluída** | Mapeamento `mustChangePassword`, coluna `senha_redefinida_em`, categorias padrão (`Pastor`, `Líder`, `Membro`) e validação Zod de `RESEND_*` | Nenhuma |
| **Fase A2** | Backend Auth — Recuperação via Resend e Troca Obrigatória | **Concluída** | `POST /auth/forgot-password` (rate limit, senha provisória segura, transação com Resend), `POST /auth/change-password` e bloqueio `PASSWORD_CHANGE_REQUIRED` | Fase A1 |
| **Fase A3** | Backend Core & Grupos — CRUD de Igrejas (`ADMIN_GLOBAL`) e Células por Igreja (`ADMIN_LOCAL` / `LIDER_CELULA`) | **Concluída** | Endpoints CRUD completo de `/api/v1/igrejas` (incluindo inativação/soft delete), criação/gestão de células por `ADMIN_LOCAL` e `LIDER_CELULA` e coluna `sem_celula` em `pessoas` | Fase A1 |
| **Fase A4** | Backend Pessoas — Categoria, Igreja, Célula Obrigatória e Hierarquia RBAC (`/pessoas/novo`) | **Concluída** | Validação estrita no servidor de `categoriaPessoa`, `perfilAcesso`, `igrejaId` obrigatório (`ADMIN_GLOBAL` escolhe; local herda `tenantIgrejaId`) e vínculo obrigatório de `celulaId` ou opção explícita `"Não possui célula/grupo"` | Fases A1 e A3 |
| **Fase A5** | Frontend — Login, Resend, Seletor Dinâmico, CRUD Igrejas, Células e `/pessoas/novo` | **Concluída** | Botão de olho acessível (`>= 44px`), `/esqueci-minha-senha`, `/alterar-senha-obrigatoria`, remoção de `"(13 Igrejas)"` no `TenantSwitcher`, tela de Gestão de Igrejas, criação de células e `/pessoas/novo` completo | Fases A2, A3 e A4 |
| **Fase A6** | Testes Automatizados e Validação Ponta a Ponta | Pendente | Suíte completa cobrindo Login/Resend, CRUD de Igrejas, criação de células por `LIDER_CELULA`, obrigatoriedade de igreja/célula e hierarquia RBAC (`T01` a `T16`) | Fases A2–A5 |

### Checklist de Acompanhamento (Fases A1 a A6)

- [x] **Fase A1** — Banco de Dados (Prisma/SQL) e Variáveis de Ambiente *(Concluída)*
- [x] **Fase A2** — Backend Auth: Recuperação via Resend e Troca Obrigatória *(Concluída)*
- [x] **Fase A3** — Backend Core & Grupos: CRUD de Igrejas e Células por Igreja *(Concluída)*
- [x] **Fase A4** — Backend Pessoas: Categoria, Igreja, Célula Obrigatória e Hierarquia RBAC (`/pessoas/novo`) *(Concluída)*
- [x] **Fase A5** — Frontend: Login, Resend, Seletor Dinâmico, CRUD Igrejas, Células e `/pessoas/novo` *(Concluída)*
- [ ] **Fase A6** — Testes Automatizados e Validação Ponta a Ponta *(Pendente)*

---

## Fase A1 — Banco de Dados (Prisma/SQL) e Variáveis de Ambiente *(Concluída)*

- Migration `006_ajustes_login_resend_categorias.sql` aplicada com `senha_redefinida_em TIMESTAMPTZ` em `usuarios`.
- Seed idempotente garantindo `Pastor`, `Líder` e `Membro` em `pessoa_categorias` (`PRESBITERIO`).
- Variáveis `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `APP_WEB_URL`, `FORGOT_PASSWORD_RATE_LIMIT_MAX` e `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS` validadas via Zod em `env.ts`.

---

## Fase A2 — Backend Auth: Recuperação via Resend e Troca Obrigatória

### Objetivo
Implementar a recuperação de senha exclusivamente via **Resend**, garantindo proteção contra enumeração de contas, geração criptográfica de senha provisória e bloqueio de acesso aos módulos enquanto `mustChangePassword === true`.

### Regras de Negócio e Segurança
1. **Rate Limiting Duplo:** Limitar requisições em `POST /api/v1/auth/forgot-password` por IP (padrão 5/15min) e aplicar janela de resfriamento por e-mail normalizado, retornando `429 Too Many Requests` ao exceder.
2. **Resposta Genérica:** Sempre retornar `200 OK` com a mesma mensagem neutra, existindo ou não o e-mail na base.
3. **Critério de Disparo:** Só gerar senha provisória se `usuarios.ativo = true` e `pessoas.deleted_at IS NULL`.
4. **Senha Provisória Segura:** Gerar com `crypto.randomInt` / `crypto.randomBytes` (mínimo 12 caracteres alfanuméricos + símbolos), gerar hash `bcrypt` (custo >= 10) e salvar `senha_hash`, `mustChangePassword = true` e `passwordResetAt = NOW()`. **Nunca** persistir ou logar a senha provisória em texto puro.
5. **Atomicidade com o Resend:** Executar a atualização no banco dentro de uma transação que só realiza `COMMIT` após o aceite da API do Resend; em falha do provedor, executar `ROLLBACK`.
6. **Bloqueio de Primeiro Acesso:** No `TenantGuard` / middleware de autenticação, se `mustChangePassword === true`, bloquear rotas de negócio com `403 Forbidden` (`PASSWORD_CHANGE_REQUIRED`), liberando apenas `POST /api/v1/auth/change-password`, `GET /api/v1/auth/me` e `POST /api/v1/auth/logout`.

### Contratos de API

#### `POST /api/v1/auth/forgot-password`
```json
// Requisição
{ "email": "lider.juventude@igreja01.org.br" }

// Resposta (200 OK — sempre genérica)
{
  "success": true,
  "message": "Se o e-mail informado estiver cadastrado, você receberá as instruções com uma senha provisória em instantes."
}
```

#### `POST /api/v1/auth/change-password`
```json
// Requisição
{
  "currentPassword": "Temp#9xK2!mQ4",
  "newPassword": "MinhaNovaSenha@2026",
  "confirmNewPassword": "MinhaNovaSenha@2026"
}

// Resposta (200 OK)
{
  "success": true,
  "message": "Senha atualizada com sucesso. Seu acesso completo foi liberado.",
  "data": { "mustChangePassword": false }
}
```

### Template de E-mail do Resend
- **SDK:** `resend` (`env.RESEND_API_KEY`, `env.RESEND_FROM_EMAIL`).
- **Assunto:** `Sua senha provisória de acesso — Sistema Jovens PSP`
- **Corpo:** informa `{{nomeCompleto}}`, `{{senhaProvisoria}}`, aviso de troca obrigatória no próximo login e link `{{appWebUrl}}/login`.

---

## Fase A3 — Backend Core & Grupos: CRUD de Igrejas (`ADMIN_GLOBAL`) e Células por Igreja

### Objetivo
Disponibilizar o CRUD completo de igrejas do presbitério exclusivamente para o `ADMIN_GLOBAL`, permitir que `ADMIN_LOCAL` e `LIDER_CELULA` criem e gerenciem células da sua respectiva igreja e preparar a coluna `sem_celula` na tabela `pessoas`.

### Alterações no Banco de Dados (Prisma & Migration `007`)
- **`pessoas` (`Pessoa`):** adicionar `sem_celula BOOLEAN NOT NULL DEFAULT FALSE` (`semCelula` no Prisma) para registrar explicitamente quando o operador seleciona `"Não possui célula/grupo"`.
- **`igrejas_locais` (`IgrejaLocal`):** garantir suporte a `ativo`, `deleted_at`, `nome_igreja`, `nome_juventude`, `slug`, `cidade`, `bairro`, `cor_primaria` e `logo_url`.
- **`celulas` (`Celula`):** garantir `igreja_id` obrigatório e vínculo automático de liderança em `celula_membros` + `usuario_papeis` quando criada por `LIDER_CELULA`.

```prisma
model Pessoa {
  // ...campos existentes
  igrejaId    String    @map("igreja_id") @db.Uuid
  semCelula   Boolean   @default(false) @map("sem_celula")
  // ...relações existentes
}
```

### Regras de Negócio e Permissões (RBAC por Igreja e Célula)

| Recurso / Ação | `ADMIN_GLOBAL` | `ADMIN_LOCAL` | `LIDER_CELULA` | `MEMBRO` |
| :--- | :--- | :--- | :--- | :--- |
| **Listar Igrejas (`GET /api/v1/igrejas`)** | Lista todas as igrejas ativas/inativas do presbitério | Apenas sua `igreja_id` | Apenas sua `igreja_id` | Apenas sua `igreja_id` |
| **Criar / Editar / Inativar-Excluir Igreja** | Permitido (`POST`, `PATCH`, `DELETE /igrejas/:id`) | `403 Forbidden` (exceto `PATCH` de branding da própria igreja, se permitido) | `403 Forbidden` | `403 Forbidden` |
| **Listar Células (`GET /api/v1/celulas`)** | Todas (ou filtradas pelo tenant selecionado) | Todas as células de `req.tenantIgrejaId` | Células de `req.tenantIgrejaId` (para seleção no cadastro de membro) | Apenas sua célula |
| **Criar Célula (`POST /api/v1/celulas`)** | Permitido na igreja selecionada | Permitido em `req.tenantIgrejaId` | Permitido em `req.tenantIgrejaId` (vincula-se automaticamente como `LIDER` + `usuario_papeis`) | `403 Forbidden` |
| **Editar / Inativar Célula** | Permitido | Todas de `req.tenantIgrejaId` | Apenas células em `req.allowedCelulaIds` | `403 Forbidden` |

### Contratos de API (Igrejas e Células)

#### `POST /api/v1/igrejas` *(Exclusivo `ADMIN_GLOBAL`)*
```json
// Requisição
{
  "nomeIgreja": "Igreja Presbiteriana Vila Nova",
  "nomeJuventude": "Juventude Vila Nova",
  "slug": "vila-nova",
  "corPrimaria": "#1E3A8A",
  "cidade": "São Paulo",
  "bairro": "Vila Nova"
}

// Resposta (201 Created)
{
  "success": true,
  "data": {
    "id": "11111111-1111-1111-1111-111111111114",
    "nomeIgreja": "Igreja Presbiteriana Vila Nova",
    "nomeJuventude": "Juventude Vila Nova",
    "slug": "vila-nova",
    "ativo": true
  }
}
```

#### `PATCH /api/v1/igrejas/:id` e `DELETE /api/v1/igrejas/:id` *(Exclusivo `ADMIN_GLOBAL`)*
- `PATCH /api/v1/igrejas/:id`: atualiza nome, `nomeJuventude`, `corPrimaria`, `cidade`, `bairro` ou `ativo`.
- `DELETE /api/v1/igrejas/:id`: executa **soft delete** (`ativo = false`, `deleted_at = NOW()`) e grava `audit_logs`; se houver pessoas/células ativas e o parâmetro `?force=false`, orienta inativação em vez de remoção física.

#### `POST /api/v1/celulas` *(`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`)*
```json
// Requisição
{
  "nome": "Célula Esperança",
  "diaSemana": "SEXTA",
  "horario": "19:30",
  "bairro": "Centro",
  "endereco": "Rua das Flores, 120"
}

// Resposta (201 Created)
{
  "success": true,
  "data": {
    "id": "22222222-2222-2222-2222-222222222299",
    "igrejaId": "11111111-1111-1111-1111-111111111101",
    "nome": "Célula Esperança",
    "ativo": true
  }
}
```
> **Regra de Continuidade:** Quando o criador for `LIDER_CELULA`, a transação insere automaticamente seu `pessoa_id` como `LIDER` em `celula_membros` e cria o registro `LIDER_CELULA` em `usuario_papeis` para a nova `celula_id`.

---

## Fase A4 — Backend Pessoas: Categoria, Igreja, Célula Obrigatória e Hierarquia RBAC

### Objetivo
Atualizar `POST /api/v1/pessoas` (e `PATCH /api/v1/pessoas/:id`) para impor no servidor as regras de **Categoria**, **Perfil de Acesso (RBAC)**, **Igreja Obrigatória** e **Célula/Grupo Obrigatório (ou opção explícita "Não possui célula/grupo")**.

### Regras de Validação no Backend
1. **Hierarquia RBAC de Perfis:**
   - `ADMIN_GLOBAL` cria `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`.
   - `ADMIN_LOCAL` cria apenas `LIDER_CELULA` e `MEMBRO` (`403 RBAC_HIERARCHY_VIOLATION` para perfis superiores).
   - `LIDER_CELULA` cria apenas `MEMBRO` (`403 RBAC_HIERARCHY_VIOLATION` para perfis superiores).
   - `MEMBRO` recebe `403 Forbidden`.
2. **Vínculo Obrigatório de Igreja:**
   - Para `ADMIN_GLOBAL`: `igrejaId` é obrigatório no body e deve existir ativa em `igrejas_locais` (retornar `400 VALIDATION_ERROR` se omitido).
   - Para `ADMIN_LOCAL` e `LIDER_CELULA`: o backend força `igrejaId = req.tenantIgrejaId`; se o body tentar enviar outro `igrejaId`, retorna `403 CROSS_TENANT_FORBIDDEN`.
3. **Vínculo Obrigatório com Célula/Grupo ao Criar Membro:**
   - Quando `perfilAcesso === 'MEMBRO'` ou `categoriaPessoa === 'MEMBRO'` (e obrigatoriamente quando o criador for `LIDER_CELULA`):
     - O payload deve informar **ou** `celulaId` (UUID válido pertencente à `igrejaId` do cadastro) **ou** `semCelula: true` (representando a seleção explícita `"Não possui célula/grupo"`).
     - Se ambos estiverem ausentes (`celulaId == null && semCelula !== true`), retornar `400 CELULA_REQUIRED`.
     - Se `celulaId` for enviado junto com `semCelula: true`, retornar `400 VALIDATION_ERROR`.
     - Se `celulaId` pertencer a outra `igreja_id`, retornar `403 CROSS_TENANT_FORBIDDEN`.
     - Se `celulaId` for válido, inserir vínculo ativo em `celula_membros` (`funcao = 'MEMBRO'`) na mesma transação.

### Contrato de API (`POST /api/v1/pessoas`)

#### Exemplo 1 — `Líder` criando `Membro` vinculado a uma célula:
```json
{
  "nomeCompleto": "Gabriel Ferreira",
  "email": "gabriel.ferreira@igreja01.org.br",
  "telefone": "+5511977776666",
  "genero": "MASCULINO",
  "categoriaPessoa": "MEMBRO",
  "igrejaId": "11111111-1111-1111-1111-111111111101",
  "celulaId": "22222222-2222-2222-2222-222222222201",
  "semCelula": false,
  "lgpdConsent": true,
  "criarAcesso": true,
  "perfilAcesso": "MEMBRO"
}
```

#### Exemplo 2 — Cadastro de `Membro` sem célula (seleção explícita):
```json
{
  "nomeCompleto": "Ana Beatriz Souza",
  "email": "ana.souza@igreja01.org.br",
  "telefone": "+5511966665555",
  "genero": "FEMININO",
  "categoriaPessoa": "MEMBRO",
  "igrejaId": "11111111-1111-1111-1111-111111111101",
  "celulaId": null,
  "semCelula": true,
  "lgpdConsent": true,
  "criarAcesso": true,
  "perfilAcesso": "MEMBRO"
}
```

#### Resposta de Sucesso (`201 Created`):
```json
{
  "success": true,
  "data": {
    "pessoa": {
      "id": "9f112233-4455-4666-8777-889900aabbcc",
      "igrejaId": "11111111-1111-1111-1111-111111111101",
      "nomeCompleto": "Ana Beatriz Souza",
      "categoriaPessoa": "MEMBRO",
      "semCelula": true,
      "celulaId": null,
      "status": "ATIVO"
    },
    "usuario": {
      "id": "7e001122-3344-4555-8666-778899aabbcc",
      "emailLogin": "ana.souza@igreja01.org.br",
      "perfilAcesso": "MEMBRO",
      "mustChangePassword": true
    }
  }
}
```

---

## Fase A5 — Frontend: Login, Resend, Seletor Dinâmico, Igrejas, Células e `/pessoas/novo`

### Ajustes de Interface (React + TailwindCSS + Mobile-First `>= 44px`)
1. **Tela de Login (`LoginPage`), `/esqueci-minha-senha` e `/alterar-senha-obrigatoria`:**
   - Botão de mostrar/ocultar senha (`Eye` / `EyeOff`, `min-h-[44px] min-w-[44px]`, `aria-label`, `aria-pressed`) + link **"Esqueci minha senha"**.
   - Fluxo de envio com mensagem genérica e redirecionamento automático quando `mustChangePassword === true`.
2. **Seletor do Cabeçalho (`TenantSwitcher`):**
   - Alterar o texto `"Visão Presbitério (13 Igrejas)"` para **`"Visão Presbitério"`**, removendo a contagem fixa e renderizando a lista dinâmica retornada por `GET /api/v1/igrejas`.
3. **Gestão de Igrejas (`IgrejasAdminPage` — exclusivo `ADMIN_GLOBAL`):**
   - Nova rota `/igrejas` visível na `Sidebar` apenas para `ADMIN_GLOBAL`.
   - Listagem, criação, edição e inativação/exclusão de igrejas, atualizando automaticamente a lista do `TenantSwitcher` após mutações.
4. **Criação e Gestão de Células/Grupos (`CelulasListPage` / `CelulaFormPage`):**
   - Garantir que o botão `[+ Nova Célula]` e a rota de criação/edição estejam habilitados no frontend tanto para `ADMIN_LOCAL` quanto para `LIDER_CELULA` (além de `ADMIN_GLOBAL`), vinculados à igreja ativa.
5. **Formulário `/pessoas/novo` (`PessoaFormPage`):**
   - **Campo Igreja (obrigatório):**
     - `ADMIN_GLOBAL`: `<select>` obrigatório com todas as igrejas ativas (sem opção vazia silenciosa).
     - `ADMIN_LOCAL` e `LIDER_CELULA`: exibido pré-preenchido e bloqueado (`disabled` / somente leitura) com a própria igreja do usuário.
   - **Campos Categoria e Perfil de Acesso:**
     - `Categoria`: `Pastor`, `Líder`, `Membro` (obrigatório).
     - `Perfil de Acesso`: filtrado pela matriz RBAC (`ADMIN_GLOBAL` vê 4; `ADMIN_LOCAL` vê `Líder` e `Membro`; `LIDER_CELULA` vê apenas `Membro`).
   - **Campo Célula/Grupo (obrigatório ao criar Membro):**
     - Carrega as células da igreja selecionada.
     - Inclui sempre a opção explícita **`"Não possui célula/grupo"`** (`SEM_CELULA`) ao lado das células disponíveis.
     - O formulário não permite submit enquanto nenhuma célula nem `"Não possui célula/grupo"` for selecionada explicitamente.

---

## Fase A6 — Testes Automatizados e Validação Ponta a Ponta

### Plano de Testes Consolidado (`T01` a `T16`)

| ID | Camada | Cenário | Resultado Esperado |
| :--- | :--- | :--- | :--- |
| `T01`–`T05` | Front / Back | Olho de senha acessível, `forgot-password` genérico, rate limit `429`, `mustChangePassword = true` e bloqueio `403 PASSWORD_CHANGE_REQUIRED` | Fluxo completo validado sem vazamento de senha |
| `T06`–`T10` | Front / Back | Hierarquia RBAC em `/pessoas/novo` (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`) | Escalonamento bloqueado com `403` + `audit_logs` |
| `T11` | Backend | `ADMIN_GLOBAL` cria, edita e inativa igreja via `/api/v1/igrejas`; `ADMIN_LOCAL` tenta criar igreja | `201`/`200` para `ADMIN_GLOBAL`; `403` para `ADMIN_LOCAL` |
| `T12` | Frontend | `TenantSwitcher` após criar nova igreja | Exibe `"Visão Presbitério"` (sem número fixo) e lista a nova igreja |
| `T13` | Backend | `ADMIN_GLOBAL` cria pessoa sem `igrejaId` vs. `ADMIN_LOCAL` tentando enviar `igrejaId` de outra igreja | `400` sem `igrejaId`; `403` em tentativa cross-tenant |
| `T14` | Backend | Criar `MEMBRO` sem `celulaId` e sem `semCelula: true` | Retorna `400 CELULA_REQUIRED` |
| `T15` | Backend | Criar `MEMBRO` com `semCelula: true` e criar `MEMBRO` com `celulaId` válido | Ambos retornam `201 Created`; segundo grava vínculo em `celula_membros` |
| `T16` | Backend | `LIDER_CELULA` cria nova célula na própria igreja | Retorna `201 Created`, vincula líder em `celula_membros` e `usuario_papeis` |
