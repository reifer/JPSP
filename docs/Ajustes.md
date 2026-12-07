# Ajustes.md — Especificação Técnica e Plano em Fases (Login, Resend e RBAC)

Este documento consolida os ajustes evolutivos do **Sistema Jovens PSP** em **fases sequenciais e independentes**, estruturadas para execução passo a passo na IDE (uma fase por prompt), mantendo conformidade total com a arquitetura multi-tenant (`TenantGuard`, `RoleGuard`, `audit_logs`), Prisma/PostgreSQL no backend e React/Vite/TailwindCSS no frontend.

---

## Resumo das Fases

| Fase | Nome | Escopo Principal | Dependência |
| :--- | :--- | :--- | :--- |
| **Fase A1** | Banco de Dados (Prisma/SQL) e Variáveis de Ambiente | Mapeamento `mustChangePassword`, coluna `senha_redefinida_em`, categorias padrão (`Pastor`, `Líder`, `Membro`) e validação Zod de `RESEND_*` | Nenhuma |
| **Fase A2** | Backend Auth — Recuperação via Resend e Troca Obrigatória | `POST /auth/forgot-password` (rate limit, senha provisória segura, transação com Resend), `POST /auth/change-password` e bloqueio `PASSWORD_CHANGE_REQUIRED` | Fase A1 |
| **Fase A3** | Backend Pessoas — Categoria e Hierarquia RBAC (`/pessoas/novo`) | Regras de criação por perfil (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`), vínculo de categoria e erro `403` + `audit_logs` em violações | Fase A1 |
| **Fase A4** | Frontend — Login, Esqueci Minha Senha, Troca Obrigatória e `/pessoas/novo` | Ícone de olho acessível (`>= 44px`), fluxo de recuperação, redirecionamento por `mustChangePassword` e seletores filtrados por RBAC | Fases A2 e A3 |
| **Fase A5** | Testes Automatizados e Validação Ponta a Ponta | Suíte de testes (`T01` a `T10`), `typecheck` e builds de backend/frontend | Fases A2, A3 e A4 |

---

## Fase A1 — Banco de Dados (Prisma/SQL) e Variáveis de Ambiente

### Objetivo
Preparar a camada de dados e a configuração multi-ambiente (`dev`, `hom`, `prd`) para suportar o registro temporal de redefinição de senha, o mapeamento de `mustChangePassword`, as categorias padrão de pessoas e o provedor exclusivo **Resend**.

### Alterações no Banco de Dados (Prisma & PostgreSQL)
1. **Tabela `usuarios` (`Usuario` no Prisma):**
   - Mapear `precisa_trocar_senha` para `mustChangePassword` (`Boolean @default(false)`).
   - Adicionar a coluna `senha_redefinida_em` (`DateTime? @db.Timestamptz`, mapeada como `passwordResetAt`).
2. **Categorias Padrão (`pessoa_categorias`):**
   - Garantir via migration/seed idempotente a existência das 3 categorias no escopo `PRESBITERIO`:
     - `Pastor` (`PASTOR`)
     - `Líder` (`LIDER`)
     - `Membro` (`MEMBRO`)
3. **Papéis RBAC (`papeis`):**
   - Confirmar os códigos utilizados no formulário `/pessoas/novo`: `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` e `MEMBRO`.

```prisma
enum CategoriaPadraoPessoa {
  PASTOR
  LIDER
  MEMBRO
}

model Usuario {
  id                 String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  pessoaId           String    @unique @map("pessoa_id") @db.Uuid
  emailLogin         String    @unique @map("email_login") @db.VarChar(180)
  senhaHash          String    @map("senha_hash")
  ativo              Boolean   @default(true)
  mustChangePassword Boolean   @default(false) @map("precisa_trocar_senha")
  passwordResetAt    DateTime? @map("senha_redefinida_em") @db.Timestamptz
  ultimoAcesso       DateTime? @map("ultimo_acesso") @db.Timestamptz
  createdAt          DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt          DateTime  @updatedAt @map("updated_at") @db.Timestamptz

  pessoa             Pessoa         @relation(fields: [pessoaId], references: [id], onDelete: Restrict)
  papeis             UsuarioPapel[]

  @@map("usuarios")
}
```

### Variáveis de Ambiente e Validação (`env.ts` / `.env.example`)
Adicionar e validar via Zod na inicialização do backend (falhando o boot caso as obrigatórias estejam ausentes, sem credenciais fixas no código):

| Variável | Obrigatória | Exemplo / Padrão | Descrição |
| :--- | :--- | :--- | :--- |
| `RESEND_API_KEY` | Sim | `re_xxxxxxxxx` | Chave da API do Resend por ambiente (`dev`, `hom`, `prd`) |
| `RESEND_FROM_EMAIL` | Sim | `Sistema Jovens PSP <no-reply@jovenspsp.org.br>` | Remetente verificado no painel do Resend |
| `APP_WEB_URL` | Sim | `http://localhost:5173` | URL base do frontend para o link no e-mail |
| `FORGOT_PASSWORD_RATE_LIMIT_MAX` | Não | `5` | Máximo de tentativas por IP na janela |
| `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS` | Não | `900000` | Janela do rate limit em ms (15 minutos) |

### Critérios de Aceite da Fase A1
- Migration/Prisma aplicada sem erros e de forma idempotente.
- Seed garantindo `Pastor`, `Líder` e `Membro` em `pessoa_categorias`.
- `npm run typecheck` passando no backend.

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
- **Requisição:**
```json
{
  "email": "lider.juventude@igreja01.org.br"
}
```
- **Resposta (`200 OK`):**
```json
{
  "success": true,
  "message": "Se o e-mail informado estiver cadastrado, você receberá as instruções com uma senha provisória em instantes."
}
```
- **Erro Rate Limit (`429 Too Many Requests`):**
```json
{
  "success": false,
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "Muitas solicitações de recuperação de senha. Aguarde alguns minutos antes de tentar novamente."
  }
}
```

#### `POST /api/v1/auth/login` (Ajuste no Payload)
Retornar `mustChangePassword` dentro de `data.user`:
```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "8a4f2d10-1122-4c33-9a44-556677889900",
      "pessoaId": "3b9e1c20-4455-4d66-8b77-112233445566",
      "nomeCompleto": "Lucas Almeida",
      "emailLogin": "lider.juventude@igreja01.org.br",
      "mustChangePassword": true
    },
    "contextosDisponiveis": [
      {
        "papelCodigo": "LIDER_CELULA",
        "papelNome": "Líder / Co-Líder de Célula",
        "nivelEscopo": "CELULA",
        "igrejaId": "11111111-1111-1111-1111-111111111101",
        "celulaId": "22222222-2222-2222-2222-222222222201"
      }
    ]
  }
}
```

#### `POST /api/v1/auth/change-password`
- **Requisição:**
```json
{
  "currentPassword": "Temp#9xK2!mQ4",
  "newPassword": "MinhaNovaSenha@2026",
  "confirmNewPassword": "MinhaNovaSenha@2026"
}
```
- **Resposta (`200 OK`):**
```json
{
  "success": true,
  "message": "Senha atualizada com sucesso. Seu acesso completo foi liberado.",
  "data": {
    "mustChangePassword": false
  }
}
```

### Template de E-mail do Resend
- **SDK:** `resend` (exclusivo, sem SMTP alternativo).
- **Remetente:** `env.RESEND_FROM_EMAIL`
- **Assunto:** `Sua senha provisória de acesso — Sistema Jovens PSP`
- **Corpo:**
```text
Olá, {{nomeCompleto}},

Recebemos uma solicitação de recuperação de acesso para a sua conta no Sistema Jovens PSP.

Use a senha provisória abaixo para entrar no aplicativo:

Senha provisória: {{senhaProvisoria}}

Por segurança, ao fazer login com esta senha, o sistema solicitará automaticamente que você cadastre uma nova senha pessoal.

Acessar o sistema: {{appWebUrl}}/login

Se você não solicitou esta alteração, ignore este e-mail ou comunique a liderança da sua igreja.
```

### Critérios de Aceite da Fase A2
- Serviço `ResendEmailService` implementado sem chaves hardcoded.
- `forgot-password` nunca expõe existência do e-mail e nunca loga senha em texto puro.
- Rotas protegidas retornam `403 PASSWORD_CHANGE_REQUIRED` até a conclusão de `/auth/change-password`.

---

## Fase A3 — Backend Pessoas: Categoria e Hierarquia RBAC (`/pessoas/novo`)

### Objetivo
Atualizar o endpoint `POST /api/v1/pessoas` para receber `categoriaPessoa` (`PASTOR | LIDER | MEMBRO`) e `perfilAcesso` (`ADMIN_GLOBAL | ADMIN_LOCAL | LIDER_CELULA | MEMBRO`), impondo a hierarquia RBAC no servidor.

### Matriz de Hierarquia RBAC (Validação Obrigatória no Backend)

| Perfil do Criador | Perfis Permitidos na Criação | Escopo Permitido | Violação |
| :--- | :--- | :--- | :--- |
| `ADMIN_GLOBAL` | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO` | `PRESBITERIO`, qualquer `igreja_id` ou `celula_id` | — |
| `ADMIN_LOCAL` | `LIDER_CELULA`, `MEMBRO` | Apenas `req.tenantIgrejaId` (ou células dela) | `403 RBAC_HIERARCHY_VIOLATION` + `audit_logs` |
| `LIDER_CELULA` | `MEMBRO` | Apenas `req.tenantIgrejaId` e `req.allowedCelulaIds` | `403 RBAC_HIERARCHY_VIOLATION` + `audit_logs` |
| `MEMBRO` | Nenhum | — | `403 Forbidden` |

### Regras de Persistência
1. A **Categoria** (`Pastor`, `Líder`, `Membro`) é obrigatória no cadastro e deve ser vinculada em `pessoa_categoria_vinculos` (sem conceder privilégios técnicos de acesso).
2. Ao criar acesso (`criarAcesso = true`), criar `usuarios` com `mustChangePassword = true` e vincular o papel em `usuario_papeis` dentro do escopo validado.
3. Toda tentativa de escalonamento de privilégio (ex.: `ADMIN_LOCAL` tentando criar `ADMIN_GLOBAL` ou `ADMIN_LOCAL`; `LIDER_CELULA` tentando criar `LIDER_CELULA`) deve retornar `403` antes de qualquer gravação de pessoa/usuário e registrar tentativa em `audit_logs` (omitindo `senha_hash`).

### Contrato de API (`POST /api/v1/pessoas`)
- **Requisição:**
```json
{
  "nomeCompleto": "Mariana Costa Silva",
  "email": "mariana.costa@igreja01.org.br",
  "telefone": "+5511988887777",
  "genero": "FEMININO",
  "categoriaPessoa": "LIDER",
  "lgpdConsent": true,
  "criarAcesso": true,
  "perfilAcesso": "LIDER_CELULA",
  "celulaId": "22222222-2222-2222-2222-222222222201"
}
```
- **Resposta de Sucesso (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "pessoa": {
      "id": "9f112233-4455-4666-8777-889900aabbcc",
      "igrejaId": "11111111-1111-1111-1111-111111111101",
      "nomeCompleto": "Mariana Costa Silva",
      "categoriaPessoa": "LIDER",
      "status": "ATIVO"
    },
    "usuario": {
      "id": "7e001122-3344-4555-8666-778899aabbcc",
      "emailLogin": "mariana.costa@igreja01.org.br",
      "perfilAcesso": "LIDER_CELULA",
      "mustChangePassword": true
    }
  }
}
```
- **Resposta de Violação (`403 Forbidden`):**
```json
{
  "success": false,
  "error": {
    "code": "RBAC_HIERARCHY_VIOLATION",
    "message": "Seu perfil atual não possui permissão para criar usuários com o nível de acesso solicitado."
  }
}
```

### Critérios de Aceite da Fase A3
- Validação Zod de `categoriaPessoa` e `perfilAcesso`.
- Bloqueio `403` estrito no backend para qualquer tentativa fora da matriz RBAC.
- Gravação em `audit_logs` sem exposição de credenciais.

---

## Fase A4 — Frontend: Login, Esqueci Minha Senha, Troca Obrigatória e `/pessoas/novo`

### Objetivo
Atualizar as interfaces React/TailwindCSS com foco em acessibilidade, mobile-first (`>= 44px` de área de toque) e coerência com as regras de autenticação e RBAC do backend.

### Entregas de Interface
1. **Tela de Login (`LoginPage`):**
   - Botão `type="button"` dentro/ao lado do input de senha com área mínima `44px × 44px` (`min-h-[44px] min-w-[44px]`), ícones `Eye` / `EyeOff` (`lucide-react`), `aria-label` dinâmico (`"Mostrar senha"` / `"Ocultar senha"`) e `aria-pressed`.
   - Link/botão **"Esqueci minha senha"** direcionando para `/esqueci-minha-senha`.
2. **Tela `/esqueci-minha-senha` (`ForgotPasswordPage`):**
   - Formulário com validação de e-mail, estado de carregamento (evitando duplo clique) e exibição exclusiva da mensagem genérica retornada pelo backend.
3. **Tela `/alterar-senha-obrigatoria` (`ForceChangePasswordPage`) e `AuthContext`:**
   - Interceptar `user.mustChangePassword === true` no login e no `/auth/me`, redirecionando obrigatoriamente para `/alterar-senha-obrigatoria` e bloqueando a navegação para os demais módulos até `POST /api/v1/auth/change-password` retornar sucesso.
4. **Formulário `/pessoas/novo` (`PessoaFormPage`):**
   - Adicionar campo **Categoria** obrigatório (`Pastor`, `Líder`, `Membro`).
   - Adicionar campo **Perfil de Acesso** filtrado dinamicamente pelo papel ativo do usuário logado:
     - `ADMIN_GLOBAL`: `Admin Global`, `Admin Local`, `Líder`, `Membro`.
     - `ADMIN_LOCAL`: `Líder`, `Membro`.
     - `LIDER_CELULA`: `Membro`.

### Critérios de Aceite da Fase A4
- Acessibilidade de teclado e leitores de tela no botão de mostrar/ocultar senha.
- Usuário com `mustChangePassword = true` não consegue acessar rotas protegidas sem redefinir a senha.
- `npm run typecheck` e `npm run build:frontend` passando sem erros.

---

## Fase A5 — Testes Automatizados e Validação Ponta a Ponta

### Objetivo
Garantir cobertura automatizada de todos os cenários críticos de segurança, e-mail transacional (mock do SDK Resend em testes), troca obrigatória de senha e hierarquia RBAC.

### Plano de Testes (`T01` a `T10`)

| ID | Camada | Cenário de Teste | Resultado Esperado |
| :--- | :--- | :--- | :--- |
| `T01` | Frontend | Clicar no ícone de olho na tela de login | Alterna input entre `password` e `text` e atualiza `aria-label` e `aria-pressed` |
| `T02` | Backend | `POST /auth/forgot-password` com e-mail inexistente vs. ativo | Ambos retornam `200 OK` com mensagem genérica; Resend é chamado só para o ativo |
| `T03` | Backend | Auditoria de banco e logs após `forgot-password` | `senha_hash` atualizado com bcrypt, `mustChangePassword = true` e zero senhas em texto puro |
| `T04` | Backend | Exceder limite de requisições em `/auth/forgot-password` | Retorna `429 Too Many Requests` sem acionar o Resend |
| `T05` | Back / Front | Login com senha provisória e tentativa de acesso a `/api/v1/pessoas` | Login retorna `mustChangePassword: true`; rotas retornam `403 PASSWORD_CHANGE_REQUIRED` até a troca |
| `T06` | Backend | `ADMIN_GLOBAL` cria usuários `Admin Global`, `Admin Local`, `Líder` e `Membro` | Todas as criações retornam `201 Created` |
| `T07` | Backend | `ADMIN_LOCAL` tenta criar `Admin Global` ou `Admin Local` | Retorna `403 RBAC_HIERARCHY_VIOLATION` sem persistir dados |
| `T08` | Backend | `ADMIN_LOCAL` cria `Líder` e `Membro`; `LIDER_CELULA` cria `Membro` | Retornam `201 Created` restritos à `igreja_id` (e `celula_id` para o líder) |
| `T09` | Backend | `LIDER_CELULA` tenta criar usuário com perfil `Líder` ou `Admin Local` | Retorna `403 RBAC_HIERARCHY_VIOLATION` e grava tentativa em `audit_logs` |
| `T10` | Frontend | Acessar `/pessoas/novo` como `Admin Local` e como `Líder` | O seletor Perfil de Acesso exibe somente os perfis permitidos pela hierarquia do criador |

### Critérios de Aceite da Fase A5
- `npm run typecheck` com 0 erros em `@jpsp/backend` e `@jpsp/frontend`.
- `npm run test:backend` com 100% de aprovação (incluindo os novos testes de `forgot-password`, `mustChangePassword` e hierarquia RBAC).
- `npm run build:frontend` e `npm run build:backend` concluídos sem erros.
