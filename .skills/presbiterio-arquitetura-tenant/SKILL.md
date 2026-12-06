---
name: presbiterio-arquitetura-tenant
description: Regras arquiteturais inegociáveis de banco de dados PostgreSQL, multi-tenancy hierárquica (Presbitério -> 13 Igrejas -> Células), TenantGuard, escopo PRESBITERIO/LOCAL, precisão monetária NUMERIC(15,2) e auditoria imutável. Carregue SEMPRE antes de criar migrations, middlewares, repositórios ou queries SQL.
---

# Arquitetura Multi-Tenant, RBAC e Segurança de Dados (Presbitério)

Você está desenvolvendo o **Sistema Integrado de Gestão da Juventude do Presbitério** (1 Presbitério raiz + 13 Igrejas Locais/Juventudes + Células). Qualquer violação às regras abaixo representa risco crítico de vazamento de dados entre igrejas ou corrupção contábil.

## 1. Hierarquia Multi-Tenant e Identidade Global

1. **Hierarquia Estrita:**
   - **Nível Raiz:** `presbiterios` (nível global do presbitério).
   - **Tenants (13 unidades):** `igrejas_locais` (vinculadas a `presbiterio_id`).
   - **Sub-escopo:** `celulas` (vinculadas obrigatoriamente a `igreja_id`).
2. **Identidade Única Global (`pessoas` + `usuarios`):**
   - Cada jovem possui **um único registro** em `pessoas` (CPF único em todo o presbitério) e **uma única conta** em `usuarios` (`pessoa_id UNIQUE`, `email_login UNIQUE`).
   - Nunca duplique cadastros ao transferir um jovem entre as 13 igrejas: atualize `pessoas.igreja_id` e registre o histórico em `pessoa_transferencias`.
3. **Separação Autenticação vs. Autorização:**
   - Nunca armazene papel/role diretamente na tabela `usuarios`.
   - Toda permissão é atribuída em `usuario_papeis` ligando `usuario_id` + `papel_id` ao escopo correspondente (`presbiterio_id`, `igreja_id` ou `celula_id`), respeitando a constraint `chk_escopo_valido`.
   - Papéis padrão do sistema: `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO` e `MEMBRO`.

## 2. Regras de Ouro do `TenantGuard` (Middleware)

Todo endpoint protegido deve passar pelo `TenantGuard` **antes** de qualquer Controller ou Service, executando nesta ordem exata:

1. **Validação de Identidade:** Decodificar o JWT (`access_token`) contendo `sub` (`usuario_id`), `pessoa_id` e `is_global_admin`, e carregar os vínculos ativos de `usuario_papeis`.
2. **Contexto via Cabeçalhos HTTP:**
   - `Authorization: Bearer <token>`
   - `X-Context-Igreja-Id: <uuid>` (obrigatório para operações locais)
   - `X-Context-Modo: PRESBITERIO | LOCAL`
3. **Se o usuário possuir `ADMIN_GLOBAL` ativo:**
   - Se `X-Context-Modo === 'PRESBITERIO'`: libera consultas agregadas sem filtro restritivo de `igreja_id` (ou filtradas por `presbiterio_id`).
   - Se `X-Context-Igreja-Id` for informado: injeta `req.tenantIgrejaId = headerIgrejaId` para operação/suporte na igreja selecionada.
4. **Se o usuário for Local (`ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO`, `MEMBRO`):**
   - **IGNORE** qualquer `igreja_id` enviado no `body`, `params` ou `query` que não pertença aos vínculos ativos do usuário no banco.
   - Injete obrigatoriamente `req.tenantIgrejaId` com o ID da igreja validada em `usuario_papeis`.
   - Se o papel ativo for `LIDER_CELULA`, injete também `req.allowedCelulaIds = [...]` contendo apenas as células onde ele atua como líder/co-líder.
   - Qualquer tentativa de acesso a recurso de outro tenant deve retornar `403 Forbidden` (ou lista vazia em listagens filtradas).

## 3. Recursos Híbridos (`escopo = 'PRESBITERIO' | 'LOCAL'`)

Módulos compartilhados (**Agenda**, **Ensino** e **Financeiro**) e taxonomias configuráveis possuem a coluna `escopo` (`PRESBITERIO` ou `LOCAL`):

- **Leitura para usuários locais:** Toda consulta de listagem deve aplicar obrigatoriamente:
  ```sql
  WHERE (escopo = 'PRESBITERIO')
     OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)
Escrita (POST, PUT, PATCH, DELETE): Operações de escrita em registros com escopo = 'PRESBITERIO' devem retornar 403 Forbidden caso o usuário não possua papel de nível PRESBITERIO (ADMIN_GLOBAL ou DIRETORIA_PRESBITERIO conforme matriz de permissões).
Financeiro: O caixa do Presbitério (escopo = 'PRESBITERIO') é isolado do caixa de cada igreja local (escopo = 'LOCAL'). ADMIN_GLOBAL gerencia o caixa do Presbitério e visualiza relatórios consolidados das 13 igrejas; ADMIN_LOCAL e TESOUREIRO_LOCAL operam exclusivamente o caixa da própria igreja_id.
4. Precisão Monetária e Integridade Contábil
NUNCA use FLOAT, DOUBLE ou REAL para dinheiro. Todas as colunas monetárias no PostgreSQL devem usar estritamente NUMERIC(15,2) (com CHECK (valor >= 0) quando aplicável).
Transferências entre contas: Uma transferência gera duas pernas vinculadas (TRANSFER_OUT na conta origem e TRANSFER_IN na conta destino) conectadas por chave de pareamento, isoladas dos totais de Receitas e Despesas.
Imutabilidade financeira: Evite DELETE físico em lançamentos ou transferências; utilize estornos ou soft delete auditado.
5. Soft Delete e audit_logs Imutável
Soft Delete obrigatório: Nenhuma entidade crítica (pessoas, igrejas_locais, celulas, lançamentos financeiros, eventos, estudos/turmas) sofre DELETE físico. Utilize deleted_at TIMESTAMPTZ e filtre sempre WHERE deleted_at IS NULL nas queries operacionais e índices parciais.
Auditoria Imutável (audit_logs): Toda operação de escrita (CREATE, UPDATE, DELETE, TRANSFER, LOGIN, SWITCH_CONTEXT) deve gravar registro em audit_logs com usuario_id (ou NULL em jobs automáticos como push de aniversariantes), igreja_id, entidade, entidade_id, acao, dados_anteriores (JSONB), dados_novos (JSONB), ip_address e created_at.
LGPD: A trilha de auditoria é nativa (sem bloqueio por plano/paywall) e observações de pessoas devem separar anotacoes_publicas (visível ao titular) de anotacoes_privadas (restrita à liderança).