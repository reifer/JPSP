---
name: presbiterio-workflow-sdd
description: Protocolo obrigatório de execução passo a passo na IDE para implementar qualquer módulo do Sistema do Presbitério. Exige leitura prévia do SDD e do schema global, validação estrita de DTOs (Zod), aderência aos contratos REST e execução sequencial do checklist de tarefas.
---

# Protocolo Obrigatório de Execução SDD na IDE

Siga este fluxo rigorosamente em todas as sessões de codificação. Nunca pule etapas nem escreva código antes de validar os contratos da especificação.

## 1. Fase de Leitura Obrigatória (Antes de Codar)

Antes de criar ou modificar qualquer arquivo de um módulo:
1. Leia **`sdd-core-arquitetura.md`** e **`00-DB-SCHEMA-GLOBAL.md`** para confirmar nomes exatos de tabelas, enums, FKs e índices.
2. Leia o **SDD específico do módulo** alvo (ex: `01-SDD-PESSOAS.md`) e **`06-UI-UX-FLUXOS.md`** (quando envolver telas, fluxos ou permissões de UI).
3. Verifique se as tabelas/migrations do Core (`presbiterios`, `igrejas_locais`, `celulas`, `pessoas`, `usuarios`, `papeis`, `usuario_papeis`, `audit_logs`) já existem antes de criar dependências.

## 2. Ordem Estrita de Implementação por Camadas

Implemente cada funcionalidade ou módulo seguindo estritamente esta sequência:

1. **Database (Migrations & Seeds):**
   - Crie migrations SQL ordenadas com Enums, PKs (`UUID DEFAULT gen_random_uuid()`), FKs explícitas, `CHECK` constraints, `deleted_at` e índices parciais (`WHERE deleted_at IS NULL`).
   - Garanta `NUMERIC(15,2)` para qualquer campo monetário e `igreja_id NOT NULL` em entidades operacionais locais.
2. **Repository (Acesso a Dados):**
   - Toda query de entidade local deve receber `tenantIgrejaId` (ou `allowedCelulaIds` para `LIDER_CELULA`) como parâmetro obrigatório da assinatura do método.
   - Consultas de módulos híbridos (`Agenda`, `Ensino`, `Financeiro`) devem aplicar explicitamente o filtro `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`.
   - Nunca execute `DELETE` físico em entidades auditáveis — implemente `softDelete` atualizando `deleted_at = NOW()`.
3. **Service (Regras de Negócio & Transações):**
   - Execute operações multi-tabela (ex: transferência de jovem entre igrejas, criação de pessoa + usuário, lançamento de transferência bancária em duas pernas) dentro de **transações atômicas** (`BEGIN ... COMMIT / ROLLBACK`).
   - Garanta o registro em `audit_logs` com `dados_anteriores` e `dados_novos` em toda mutação.
   - Valide regras de ciclo de vida e escopo (ex: impedir escrita em recurso `PRESBITERIO` por usuário local -> `403`).
4. **Controller & Validação de DTOs (Zod / TypeScript):**
   - Valide 100% dos payloads (`body`, `query`, `params`) com schemas **Zod** antes de chamar o Service.
   - Rejeite payloads malformados com `400 Bad Request` detalhando os campos inválidos.
   - Respeite rigorosamente os caminhos `/api/v1/...`, métodos HTTP, parâmetros de paginação/ordenação e códigos de status definidos no SDD (`200`, `201`, `400`, `401`, `403`, `404`, `409`).
   - Aplique `TenantGuard` e `RoleGuard` em todas as rotas protegidas.
5. **Testes Automatizados (Obrigatório antes do Frontend):**
   - Escreva testes de unidade para regras de Service/Zod e **testes de integração de segurança multi-tenant**:
     - Comprove que um `ADMIN_LOCAL` da Igreja A recebe `403 Forbidden` ou lista vazia ao tentar ler/editar/excluir registros da Igreja B.
     - Comprove que um `LIDER_CELULA` não acessa membros de outra célula.
     - Comprove que usuário local recebe `403` ao tentar alterar recurso com `escopo = 'PRESBITERIO'`.
6. **Frontend (React + TypeScript):**
   - Consuma o `AuthContext` e o `TenantSwitcher` (enviando `X-Context-Igreja-Id` e `X-Context-Modo`).
   - Oculte ações sem permissão conforme matriz RBAC (lembrando que a segurança real está no backend).
   - Aplique responsividade **Mobile-First** (alvos de toque >= 44px, listas em cards no mobile, lançamento rápido de frequência e check-in offline-first).

## 3. Protocolo de Checklist Atômico

1. Ao iniciar um SDD, localize a seção **Checklist de Implementação Atômica** (`Task 01`, `Task 02`, ...).
2. Trabalhe em **uma tarefa por vez**, na ordem exata definida.
3. Antes de marcar uma tarefa como concluída (`[x]`):
   - Verifique compilação TypeScript (`tsc --noEmit`) sem erros.
   - Execute os testes pertinentes à camada implementada.
   - Confirme que nenhum contrato REST ou regra de `TenantGuard` foi violado.
4. Só avance para a próxima tarefa após a validação da tarefa atual.

## 4. Protocolo de Atualização Obrigatória do `ROADMAP.md`

Ao concluir **qualquer micro-tarefa** (após validar `tsc --noEmit`, build e testes pertinentes), você DEVE atualizar o arquivo `ROADMAP.md` na raiz do repositório antes de responder ao usuário:

1. **Marcar a tarefa concluída:** Altere o checkbox da tarefa finalizada de `- [ ]` para `- [x]`.
2. **Atualizar o quadro `Resumo de Status` no topo do arquivo:**
   - **Fase Atual:** Nome da fase em execução (ex: `Fase 0: Setup & PWA`).
   - **Última Tarefa Concluída:** Código, camada e título da tarefa recém-finalizada (ex: `0.1 [BACK/FRONT] — Inicializar Monorepo, Docker PostgreSQL e Fundação PWA`).
   - **Próxima Tarefa:** Código e título da próxima tarefa `- [ ]` na sequência do roadmap.
   - **Progresso Geral:** Atualize o contador `X / 63 tarefas concluídas`.
3. **Regra de parada:** Após atualizar o `ROADMAP.md`, apresente um resumo curto dos arquivos criados/alterados e dos testes executados, e **pare aguardando confirmação** antes de iniciar a próxima tarefa.