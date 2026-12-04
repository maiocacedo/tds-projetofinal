# Mapeamento da API REST - Nosso Teto

Este documento define o contrato completo da API REST implementada no backend (Spring Boot) para a entrega final (Checkpoints 1, 2, 3 e lacunas da entrega final).
Todas as rotas de `/api/**` — exceto `POST /api/auth/register`, `POST /api/auth/password-reset`, `POST /api/auth/password-reset/confirm` e `/error` — exigem autenticação via JWT OAuth 2 no header `Authorization: Bearer <access_token>` (ou HTTP Basic quando o profile `basic-security` estiver ativo).

**Convenção de campos e aliases:** todos os DTOs serializam em `camelCase` inglês; endpoints de entrada mantêm `@JsonAlias` em português onde indicado para retrocompatibilidade.

**Fuso horário de negócio:** `America/Sao_Paulo` para datas locais (vencimentos, recorrência mensal, pontos do mês, semana ISO e jobs agendados); timestamps persistidos em UTC.

**Códigos de erro da API (`/api/**`, corpo `{ "error": "<mensagem estável em inglês>" }`):**
- `400 Bad Request` — regra de negócio violada, JSON malformado ou valor inválido. Mensagens estáveis principais:
  - Auth/Cadastro: `"name is required"`, `"invalid email"`, `"password must have at least 8 characters"`, `"Email already exists"`, `"invalid or expired token"`.
  - Casa/Match: `"house is not accepting requests"`, `"request is not pending"`, `"house must keep at least one admin"`, `"new admin required"`.
  - Despesas: `"split must add up to the total"`, `"split is not marked as paid"`.
  - Tarefas: `"rotation order must match current house members"`, `"invalid chore swap"`, `"chore already completed for this cycle"`, `"chore has no completions to undo"`, `"chore is not completed"`.
  - Mercado: `"unpurchase window expired"`.
- `401 Unauthorized` — sem token ou token inválido/expirado (`{"error":"Authentication required"}`, com `WWW-Authenticate: Bearer` / `Bearer error="invalid_token"` no modo OAuth, ou `WWW-Authenticate: Basic realm="nosso-teto"` no profile `basic-security`).
- `403 Forbidden` — usuário autenticado sem a permissão/scope necessária (`{"error":"Insufficient permission"}`) ou violação de posse/acesso da casa: `"only the owner can perform this action"`, `"target member cannot vote on own removal"`, `"only the payer can confirm payment"`, `"only the creator can modify this expense"`, `"only the assignee can complete"`, `"assignee cannot reopen own chore"`, `"only the target resident can answer the swap"`, `"only the buyer can unpurchase"`, `"only the assignee can unassign"`.
- `404 Not Found` — recurso inexistente (ou pertencente a outra casa).
- `409 Conflict` — conflito de estado/concorrência: `"house has no available vacancies"`, `"removal already open for this member"`, `"expense already has payments"`, `"item already purchased"`, `"item already assigned"`.

**Códigos de erro OAuth 2 (`/oauth/token` e `/oauth/token/revoke`, corpo `{ "error": "<code>", "error_description": "..." }`):**
- `401 Unauthorized` (`invalid_client`; inclui `WWW-Authenticate: Basic realm="nosso-teto"` quando `Authorization` foi enviado) — client inexistente, client público usando Basic, ou client confidencial sem Basic válido.
- `400 Bad Request`:
  - `invalid_request` — envio simultâneo de `Authorization: Basic` e `client_id` no corpo, parâmetros via query string, parâmetros repetidos no formulário ou `grant_type` ausente.
  - `invalid_grant` — credenciais do usuário inválidas ou refresh token ausente, expirado, revogado, reusado (revoga toda a família) ou emitido para outro client.
  - `invalid_scope` — `scope` solicitado fora dos scopes permitidos para o client.
  - `unsupported_grant_type` — `grant_type` diferente de `password` ou `refresh_token`.

**Variáveis de ambiente principais:** `JWT_SECRET` (mínimo 32 bytes, obrigatório), `APP_CRYPTO_KEY` (32 bytes em Base64, obrigatório), `JWT_ACCESS_TTL` (padrão `PT15M`), `JWT_REFRESH_TTL` (padrão `P7D`), `COOKIE_SECURE` (padrão `false`), `CORS_ALLOWED_ORIGINS` (padrão `http://localhost:5173`), `MOBILE_CLIENT_SECRET` (padrão `mobile-dev-secret`), `DEMO_PASSWORD_RESET` (`app.auth.demo-password-reset`, padrão `false`), `ADMIN_EMAIL` / `ADMIN_PASSWORD` e `SPRING_PROFILES_ACTIVE=basic-security` (opcional).

---

## 1. Autenticação (OAuth 2 e Recuperação de Senha)

- `POST /api/auth/register` (público)
  - **Payload:** `{ "name" | "nome", "email", "password" | "senha" }`
  - **Validações:** nome obrigatório (`"name is required"`), e-mail válido (`"invalid email"`), senha com pelo menos 8 caracteres (`"password must have at least 8 characters"`), e-mail único (`"Email already exists"`).
  - **Retorno:** `201 Created` com `{ "id", "name", "email", "createdAt" }` (hash nunca exposto). Atribui automaticamente as 8 permissões padrão (todas exceto `ROLE_ADMIN_USERS`).

- `POST /api/auth/password-reset` (público)
  - **Payload:** `{ "email" }`
  - **Ação:** Gera token de uso único (32 bytes aleatórios, armazenado como hash SHA-256, validade de 15 min) sem revelar se o e-mail existe.
  - **Retorno:** `202 Accepted` com `{}` quando `DEMO_PASSWORD_RESET=false` (padrão) ou quando o e-mail não existe; com `DEMO_PASSWORD_RESET=true` e usuário existente, retorna `202 Accepted` com `{ "demoToken": "..." }`.

- `POST /api/auth/password-reset/confirm` (público)
  - **Payload:** `{ "token", "newPassword" | "novaSenha" }`
  - **Ação:** Valida senha ≥ 8 caracteres e token válido/não expirado/não usado, atualiza a senha, invalida os demais tokens pendentes e **revoga todos os refresh tokens** do usuário.
  - **Retorno:** `204 No Content`. Erros `400`: `"password must have at least 8 characters"`, `"invalid or expired token"`.

- `POST /oauth/token`
  - **Clients registrados:**
    - `nosso-teto-web` (**público**, sem secret, scopes `read write`): envia `client_id=nosso-teto-web` no corpo `application/x-www-form-urlencoded`, **sem** header `Authorization`.
    - `nosso-teto-mobile` (**confidencial**, scopes `read`): envia `Authorization: Basic base64(nosso-teto-mobile:<MOBILE_CLIENT_SECRET>)`, **sem** `client_id` no corpo.
    - Enviar `Authorization` e `client_id` juntos retorna `400 invalid_request`; client público via Basic ou confidencial sem Basic retorna `401 invalid_client`.
  - **Content-Type:** `application/x-www-form-urlencoded` com parâmetros **exclusivamente no corpo** (query string ou parâmetros repetidos retornam `400 invalid_request`).
  - **Grant `password`:** `grant_type=password`, `username` (e-mail), `password`, `scope` (opcional), mais `client_id=nosso-teto-web` (se público).
  - **Grant `refresh_token`:** `grant_type=refresh_token` (mais `client_id=nosso-teto-web` se público); o refresh token é lido do **cookie** `refresh_token`. Rotaciona atomicamente e revoga toda a família em caso de reuso (`400 invalid_grant`).
  - **Retorno `200 OK`** (`Cache-Control: no-store`):
    - **Corpo:** `{ "access_token", "token_type": "Bearer", "expires_in": 900, "scope", "user_id" }`. O refresh token **nunca** aparece no corpo.
    - **Cookie:** `Set-Cookie: refresh_token=<valor>; HttpOnly; SameSite=Strict; Path=/oauth/token; Max-Age=<refresh TTL>` (com `Secure` quando `COOKIE_SECURE=true`).
  - **Claims do JWT (`HS256`):** `sub` (`user_id`), `scope`, `authorities`, `client_id`, `iat`, `exp`.

- `DELETE /oauth/token/revoke` (Logout)
  - **Autenticação do client:** `client_id=nosso-teto-web` no corpo `application/x-www-form-urlencoded` (client público) ou `Authorization: Basic` (client confidencial); query parameters não são permitidos (`400 invalid_request`).
  - **Ação:** Revoga a família do refresh token presente no cookie `refresh_token` (se emitido para aquele client) e limpa o cookie (`Max-Age=0`, `Path=/oauth/token`). Idempotente: sempre retorna `204 No Content`.

- **Profile alternativo `basic-security`:** ao iniciar com `SPRING_PROFILES_ACTIVE=basic-security`, `/oauth/**` é desativado e `/api/**` aceita `Authorization: Basic base64(email:senha)`.

---

## 2. Usuários, Perfis e Pontos

- `GET /api/users/me` (`ROLE_MANAGE_PROFILE` + `SCOPE_read`)
  - **Retorno `200 OK`:** `{ "id", "name", "email", "houseId", "isHouseAdmin", "houseName", "profile": { ... }, "profileComplete", "permissions": [...], "points": { "total", "thisMonth" }, "residenceMonths", "pendingWelcome" }`.
  - `profileComplete` é `true` quando os 5 critérios do match (`budget`, `hasPets`, `isSmoker`, `organizationLevel`, `visitorTolerance`) estão preenchidos; `residenceMonths` soma o histórico em todas as casas (`null` para quem nunca morou); `pendingWelcome` indica comemoração de boas-vindas pendente (RF06).

- `GET /api/users/me/points` (`ROLE_MANAGE_PROFILE` + `SCOPE_read`)
  - **Retorno `200 OK`:** `{ "total", "thisMonth", "history": [{ "id", "reason": "CHORE_ON_TIME" | "EXPENSE_ON_TIME" | "GROCERY_BOUGHT", "amount", "createdAt", "description" }] }`. Pontos só somam (estornos removem o lançamento de origem).

- `PUT /api/users/me/profile` (`ROLE_MANAGE_PROFILE` + `SCOPE_write`)
  - **Payload:** `{ "budget" | "orcamentoMensal", "hasPets" | "possuiPets", "isSmoker" | "fumante", "profession" | "profissao", "bio" | "biografia", "allergies" | "alergias", "organizationLevel" | "nivelOrganizacao", "visitorTolerance" | "toleranciaVisitas", "hasFurniture" | "mobiliaPropria" }`
  - **Retorno:** `200 OK` com o perfil atualizado (`allergies` e `bio` cifrados em repouso com AES-256-GCM).

- `POST /api/users/me/welcome-ack` (apenas `SCOPE_write`)
  - **Ação:** Limpa a flag `pendingWelcome` do usuário logado.
  - **Retorno:** `204 No Content`.

---

## 3. Casas / Repúblicas e Gestão de Moradores

- `POST /api/houses` (`ROLE_MANAGE_HOUSE` + `SCOPE_write`)
  - **Payload:** `{ "name" | "nome", "address" | "endereco", "description" | "descricao", "basicRules" | "regrasBasicas", "rentAmount" | "valorAluguel" | "orcamentoMensal", "allowsPets" | "aceitaPets", "allowsSmokers" | "aceitaFumantes", "expectedOrganizationLevel" | "nivelOrganizacaoEsperado", "visitorTolerance" | "toleranciaVisitas", "hasFurniture" | "mobiliaExistente", "votingRule" | "regraVotacao": "UNANIMITY" | "MAJORITY", "isAcceptingMatches" | "aceitandoMatches", "vacancies" | "vagas" }`
  - **Ação:** Cria a casa (`201 Created`), vincula o criador como admin e grava entrada em `residence_history`. Retorna `400` se o usuário já mora em uma casa ou se níveis estiverem fora de `1..5`.

- `GET /api/houses` (`ROLE_SEARCH_HOUSES` + `SCOPE_read`)
  - **Query Params (Opcionais):** `maxRent`/`orcamentoMaximo`, `allowsPets`/`aceitaPets`, `allowsSmokers`/`aceitaFumantes`.
  - **Ação:** Lista apenas casas com `isAcceptingMatches = true` e `vacancies > 0`. Retorna `HouseResponse` com `compatibilityScore` (`0..100`, ou `null` quando `profileComplete == false`), `vacancies` e `members`.

- `GET /api/houses/{id}` (`ROLE_SEARCH_HOUSES` + `SCOPE_read`)
  - **Retorno `200 OK`:** `HouseResponse` (`id`, `name`, `address`, `description`, `basicRules`, `rentAmount`, `allowsPets`, `allowsSmokers`, `expectedOrganizationLevel`, `visitorTolerance`, `hasFurniture`, `votingRule`, `isAcceptingMatches`, `vacancies`, `compatibilityScore`, `members: [{ id, name, email?, isHouseAdmin }]`).
  - **Privacidade:** `email` dos moradores só é exibido para quem mora na casa.

- `PUT /api/houses/{id}` (`ROLE_MANAGE_HOUSE` + `SCOPE_write`)
  - **Payload:** mesmos campos do `POST` (todos opcionais), incluindo `vacancies` (`>= 0`) e `isAcceptingMatches` (permite pausar pedidos sem zerar vagas).
  - **Ação:** Atualização parcial restrita a admins da casa (`403` para não-admins).

- `PUT /api/houses/{id}/members/{memberId}/admin` (`ROLE_MANAGE_HOUSE` + `SCOPE_write`)
  - **Payload:** `{ "isAdmin": true | false }`
  - **Ação:** Admin promove ou rebaixa um morador (`200 OK` com `HouseMemberSummaryDto`). Bloqueia rebaixar o último admin (`400 "house must keep at least one admin"`).

- `POST /api/houses/{id}/leave` (apenas `SCOPE_write`)
  - **Payload (opcional):** `{ "newAdminId": "..." }`
  - **Ação:** Morador sai voluntariamente da casa (`204 No Content`), registra saída em `residence_history`, repassa tarefas órfãs e libera itens de mercado não comprados. Se for o último admin e houver outros moradores, exige `newAdminId` válido (`400 "new admin required"`). Se a casa ficar vazia, pausa matches e cancela solicitações/remoções abertas. Parcelas de despesas em aberto continuam devidas na casa antiga.

- **Remoção por votação** *(substitui o antigo `DELETE /api/houses/{id}/members/{memberId}`, removido da API)*:
  - `POST /api/houses/{id}/removals` (`ROLE_MANAGE_HOUSE` + `SCOPE_write`)
    - **Payload:** `{ "memberId", "reason"? }` (motivo opcional, máximo 500 caracteres).
    - **Ação:** Admin abre processo de remoção (`201 Created` com `RemovalRequestResponse`). Não pode propor remoção de si mesmo (`400`); só um processo `OPEN` por morador (`409 "removal already open for this member"`).
  - `GET /api/houses/{id}/removals` (`ROLE_MANAGE_HOUSE` + `SCOPE_read`)
    - **Retorno `200 OK`:** Lista de processos `OPEN` com `targetUserId`, `targetUserName`, `proposedById`, `proposedByName`, `reason`, `status`, `createdAt`, `resolvedAt`, `voters: [{ id, name }]` (sem direção), `myVote` (`"APPROVE" | "REJECT" | null`), `votesCast`, `votersTotal`.
  - `POST /api/houses/{id}/removals/{removalId}/vote` (apenas `SCOPE_write`)
    - **Payload:** `{ "vote" | "voto": "APPROVE" | "REJECT" | "APROVAR" | "REJEITAR" }`
    - **Ação:** Morador elegível vota (pode alterar enquanto `OPEN`; o alvo recebe `403 "target member cannot vote on own removal"`). Ao atingir a `votingRule` da casa, transita para `APPROVED` (executando a saída com as mesmas regras de repasse do `leave`) ou `REJECTED`. Retorna `200 OK` com `RemovalRequestResponse`.
  - `DELETE /api/houses/{id}/removals/{removalId}` (`ROLE_MANAGE_HOUSE` + `SCOPE_write`)
    - **Ação:** Apenas quem propôs cancela o processo `OPEN` (`403 "only the owner can perform this action"`). Retorna `204 No Content`.

---

## 4. Match, Votação e Mudança de Casa (72 h)

Status possíveis de solicitação: `PENDING | ACCEPTED | REJECTED | CANCELLED | WITHDRAWN | AWAITING_MOVE | EXPIRED`.

- `POST /api/matches/requests` (`ROLE_MATCH` + `SCOPE_write`)
  - **Payload:** `{ "houseId" | "casaId" }`
  - **Ação:** Candidato (com ou sem casa atual — moradores podem pedir vaga em outra casa) solicita entrada (`201 Created`). Retorna `400 "house is not accepting requests"` se a casa estiver pausada ou com `vacancies == 0`, e `400` se pedir para a própria casa ou já houver pedido aberto.

- `GET /api/matches/requests/mine` (`ROLE_MATCH` + `SCOPE_read`)
  - **Retorno `200 OK`:** Lista de solicitações do usuário em todos os status (mais recentes primeiro): `[{ "id", "houseId", "houseName", "status", "createdAt", "votesCast", "votersTotal", "moveDeadline" }]`.

- `DELETE /api/matches/requests/{id}` (`ROLE_MATCH` + `SCOPE_write`)
  - **Ação:** O solicitante desiste de uma solicitação `PENDING` (status vira `WITHDRAWN`, vagas intactas). Retorna `204 No Content`; `403 "only the owner can perform this action"`; `400 "request is not pending"`.

- `GET /api/houses/{id}/matches` (`ROLE_MATCH` + `SCOPE_read`)
  - **Ação:** Lista solicitações abertas (`PENDING` e `AWAITING_MOVE`) da casa (restrito a moradores). Cada item inclui `candidate: { id, name, compatibilityScore, points, residenceMonths }`, `userProfile`, `voters: [{ id, name }]` (sem direção), `myVote` e `moveDeadline`.

- `POST /api/matches/requests/{requestId}/vote` (`ROLE_MATCH` + `SCOPE_write`)
  - **Payload:** `{ "vote" | "voto": "APPROVE" | "REJECT" | "APROVAR" | "REJEITAR" }`
  - **Ação:** Morador vota (pode alterar o voto enquanto `PENDING`). Ao aprovar conforme `votingRule`:
    - Desconta 1 vaga (`409 "house has no available vacancies"` se zerou).
    - Se o candidato não tem casa: entra imediatamente (`ACCEPTED`), `pendingWelcome = true`, grava `residence_history`, informa `hasOtherPendingRequests` e `otherPendingRequestIds`.
    - Se o candidato já mora em outra casa: reserva a vaga por 72 h (`AWAITING_MOVE` com `moveDeadline`).
  - **Retorno:** `200 OK` com `VoteMatchResponse`.

- `POST /api/matches/requests/cancel-others` (`ROLE_MATCH` + `SCOPE_write`)
  - **Ação:** Cancela outras solicitações `PENDING` do usuário após ingressar em uma casa e limpa `pendingWelcome` (RF06). Retorna `200 OK` com `{ "cancelledCount": N }`.

- `POST /api/matches/requests/{id}/confirm-move` (apenas `SCOPE_write`)
  - **Payload (opcional):** `{ "newAdminId": "..." }` (obrigatório se o usuário for o último admin da casa antiga com outros moradores → `400 "new admin required"`).
  - **Ação:** Executa a saída da casa antiga e entrada na casa nova em **uma única transação** (`ACCEPTED`), gravando saída e entrada em `residence_history`. Retorna `200 OK` com `UserMeResponse` atualizado.

- `POST /api/matches/requests/{id}/decline-move` (apenas `SCOPE_write`)
  - **Ação:** O candidato recusa a mudança em `AWAITING_MOVE` → status `WITHDRAWN` e a vaga é devolvida à casa de destino. Retorna `204 No Content`.

- `POST /api/matches/requests/{id}/retract` (`ROLE_MATCH` + `SCOPE_write`)
  - **Ação:** Admin da casa de destino retira uma reserva em `AWAITING_MOVE` antes da confirmação → status `CANCELLED` e a vaga é devolvida. Retorna `204 No Content`.

- **Expiração automática:** reservas `AWAITING_MOVE` com `moveDeadline` vencido viram `EXPIRED` e devolvem a vaga (job periódico e verificação nas leituras/operações de match).

---

## 5. Financeiro (Despesas e Recorrência)

- `POST /api/houses/{houseId}/expenses` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Payload:** `{ "title" | "titulo", "totalAmount" | "valorTotal", "dueDate" | "vencimento", "attachmentBase64" | "anexoBase64"?, "paidById" | "pagoPorId"?, "recurringDay" | "diaRecorrencia"? (1..31), "recurrenceActive" | "recorrenciaAtiva"? }`
  - **Ação:** Cria despesa (`201 Created`) dividida igualmente entre os moradores atuais. `paidById` assume o criador se omitido; a parcela de quem pagou já nasce paga e confirmada.

- `GET /api/houses/{houseId}/expenses` (`ROLE_MANAGE_EXPENSES` + `SCOPE_read`)
  - **Retorno `200 OK`:** Lista de `ExpenseResponse` com `paidBy: { id, name }`, `createdById`, `recurringDay`, `recurrenceActive`, `hasAttachment`, `splitType` e `splits: [{ id, userId, userName, amountDue, proposedAmountDue, isPaid, paidAt, receivedConfirmedAt }]`.

- `GET /api/houses/{houseId}/expenses/summary` (`ROLE_MANAGE_EXPENSES` + `SCOPE_read`)
  - **Retorno `200 OK`:** `{ "myDebts": [{ "creditorId", "creditorName", "amount" }], "owedToMe": [{ "debtorId", "debtorName", "amount" }], "members": [{ "userId", "name", "paidCount", "totalCount", "openAmount" }] }`.

- `PUT /api/houses/{houseId}/expenses/{expenseId}` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Payload:** `{ "title" | "titulo"?, "totalAmount" | "valorTotal"?, "dueDate" | "vencimento"?, "paidById" | "pagoPorId"?, "recurringDay" | "diaRecorrencia"?, "recurrenceActive" | "recorrenciaAtiva"? }`
  - **Ação:** Atualização parcial restrita ao criador (`403 "only the creator can modify this expense"`) e apenas enquanto nenhuma parcela de outro morador foi paga (`409 "expense already has payments"`). Retorna `200 OK`.

- `DELETE /api/houses/{houseId}/expenses/{expenseId}` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Ação:** Exclui a despesa (mesmas regras do `PUT`: só criador e sem pagamentos de terceiros → `403`/`409`). Retorna `204 No Content`.

- `GET /api/houses/{houseId}/expenses/{expenseId}/attachment` (`ROLE_MANAGE_EXPENSES` + `SCOPE_read`)
  - **Retorno `200 OK`:** `application/octet-stream` com o comprovante (restrito a moradores).

- `POST /api/houses/{houseId}/expenses/{expenseId}/propose-split` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Payload:** `{ "splitMode" | "tipoDivisao": "AMOUNT" | "VALOR" | "PERCENTAGE" | "PORCENTAGEM", "splits" | "divisoes": [{ "userId" | "usuarioId", "amountOrPercentage" | "valorOuPorcentagem" | "amount" | "percentage" }] }`
  - **Ação:** Propõe divisão customizada (`CUSTOM_PENDING`). Aceita valor `0` (morador fora da conta) e exige que a soma feche o total (`400 "split must add up to the total"`).

- `POST /api/houses/{houseId}/expenses/{expenseId}/vote-split` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Payload:** `{ "vote" | "voto": "APPROVE" | "REJECT" | "APROVAR" | "REJEITAR" }`
  - **Ação:** Morador vota na divisão customizada; aprovada pela regra da casa, aplica os valores (`CUSTOM_APPROVED`).

- `PUT /api/houses/{houseId}/expenses/{expenseId}/pay` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Ação:** Devedor marca sua parcela como paga (`isPaid = true`, `paidAt`). Se pago até o fim do dia do vencimento (`America/Sao_Paulo`), credita **+10 pontos** (`EXPENSE_ON_TIME`).

- `PUT /api/houses/{houseId}/expenses/{expenseId}/splits/{splitId}/confirm-received` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Ação:** Credor (`paidById`) confirma recebimento (`receivedConfirmedAt`). Erros: `403 "only the payer can confirm payment"`, `400 "split is not marked as paid"`.

- `PUT /api/houses/{houseId}/expenses/{expenseId}/splits/{splitId}/not-received` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Ação:** Credor contesta pagamento → reabre a parcela (`isPaid = false`, grava `reopenedById`/`reopenedAt`) e **remove** eventual crédito de pontos daquela parcela.

- `PUT /api/houses/{houseId}/expenses/{expenseId}/recurrence` (`ROLE_MANAGE_EXPENSES` + `SCOPE_write`)
  - **Payload:** `{ "active" | "ativa" | "recorrenciaAtiva" | "recurrenceActive", "day" | "dia" | "diaRecorrencia" | "recurringDay"? (1..31) }`
  - **Ação:** Pausa, retoma ou altera o dia de recorrência (vale para os próximos meses). Permitido ao criador ou admin da casa mesmo com parcelas já pagas. Job diário (`America/Sao_Paulo`) gera as despesas recorrentes de forma idempotente (dias 29–31 ajustados ao último dia em meses curtos).

---

## 6. Tarefas Domésticas

Frequências suportadas (`frequency`): `ONCE` (1×), `TWICE` (2×), `THRICE` (3×), `DAILY` (7×), `BIWEEKLY` (1× a cada 2 semanas).

- `POST /api/houses/{houseId}/chores` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Payload:** `{ "description" | "descricao", "choreType" | "tipo": "ROTATIONAL" | "ROTATIVA" | "FIXED" | "FIXA", "assigneeId" | "responsavelId" | "currentAssigneeId"?, "frequency" | "frequencia"?, "rotationOrder" | "ordemRoda"?, "linkedToGroceries" | "atalhoMercado"? }`
  - **Ação:** Cria tarefa (`201 Created`). Quando `rotationOrder` não é informado, usa a ordem padrão de entrada na casa (`residence_history.joined_at ASC`, com desempate determinístico por `user.id ASC`); se informado, precisa ser permutação exata dos moradores atuais (`400 "rotation order must match current house members"`).

- `GET /api/houses/{houseId}/chores` (`ROLE_MANAGE_CHORES` + `SCOPE_read`)
  - **Retorno `200 OK`:** Lista de `ChoreResponse` com `currentAssigneeId`/`Name`, `effectiveAssigneeId`/`Name`, `temporaryAssigneeId`/`Name`, `nextAssigneeId`/`Name`, `status`, `frequency`, `requiredCompletions`, `completionsThisCycle`, `delayedThisCycle`, `linkedToGroceries`, `rotationOrder`, `cycleNumber`, `reopenedById`/`Name`, `reopenedAt`, `pendingSwap` e `pendingSwaps`.

- `PUT /api/houses/{houseId}/chores/{choreId}/complete` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Ação:** Registra uma conclusão no ciclo atual (somente pelo responsável efetivo → `403 "only the assignee can complete"`). Muda para `COMPLETED` ao atingir `requiredCompletions`.

- `PUT /api/houses/{houseId}/chores/{choreId}/uncomplete` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Ação:** Responsável efetivo desfaz a última conclusão do ciclo (`403 "only the assignee can complete"`, `400 "chore has no completions to undo"`).

- `PUT /api/houses/{houseId}/chores/{choreId}/reopen` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Ação:** Outro morador (nunca o próprio responsável → `403 "assignee cannot reopen own chore"`) reabre uma tarefa `COMPLETED` (`400 "chore is not completed"`): status vai imediatamente para `DELAYED`, `delayedThisCycle = true` e grava `reopenedById`/`reopenedAt`.

- `PUT /api/houses/{houseId}/chores/{choreId}/rotation` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Payload:** `{ "order" | "ordem" | "rotationOrder": ["userId1", ...] }`
  - **Ação:** Restrito a admin da casa; valida permutação exata dos moradores atuais (`400 "rotation order must match current house members"`).

- `GET /api/houses/{houseId}/chores/swaps` (`ROLE_MANAGE_CHORES` + `SCOPE_read`)
  - **Retorno `200 OK`:** Lista de trocas `PENDING` ativas na casa (`ChoreSwapDto`). Trocas envolvendo ex-moradores não são expostas.

- `POST /api/houses/{houseId}/chores/{choreId}/swaps` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Payload:** `{ "targetChoreId" | "tarefaAlvoId" }`
  - **Ação:** Responsável efetivo propõe troca de sua tarefa no ciclo atual com a tarefa de outro morador (`201 Created`). Erro `400 "invalid chore swap"` se inválida ou já houver troca ativa.

- `PUT /api/houses/{houseId}/chores/swaps/{swapId}/accept` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Ação:** Responsável pela tarefa alvo aceita a troca (`403 "only the target resident can answer the swap"`). Define `temporaryAssigneeId` em ambas as tarefas apenas para o ciclo atual, preservando `currentAssigneeId` (posição na roda).

- `PUT /api/houses/{houseId}/chores/swaps/{swapId}/reject` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Ação:** Responsável pela tarefa alvo recusa a troca (`status = REJECTED`).

- `POST /api/houses/{houseId}/chores/rotate` (`ROLE_MANAGE_CHORES` + `SCOPE_write`)
  - **Ação:** Fecha o ciclo da casa (restrito a admin; o mesmo processo roda automaticamente todo domingo às 00:00 `America/Sao_Paulo`, sem duplicar fechamento na mesma semana ISO).
  - **Regras:** `BIWEEKLY` só fecha a cada 2 semanas; tarefas não concluídas viram `DELAYED` com o mesmo responsável (RF14); tarefas `COMPLETED` sem atraso creditam **+20 pontos** (`CHORE_ON_TIME`) a quem executou (`effectiveAssignee`), cancelam trocas pendentes, limpam `temporaryAssigneeId` e giram `ROTATIONAL` para o próximo na `rotationOrder` efetiva.

---

## 7. Mercado

- `POST /api/houses/{houseId}/groceries` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Payload:** `{ "itemName" | "nomeItem", "quantity" | "quantidade" }`
  - **Retorno:** `201 Created` com `GroceryResponse` (`id`, `houseId`, `itemName`, `quantity`, `assigneeId`, `isPurchased`, `createdById`, `purchasedById`, `createdBy`, `assignee`, `purchasedBy`, `purchasedAt`).

- `GET /api/houses/{houseId}/groceries` (`ROLE_MANAGE_GROCERIES` + `SCOPE_read`)
  - **Retorno `200 OK`:** Lista itens não comprados e itens comprados nos últimos 7 dias.

- `PUT /api/houses/{houseId}/groceries/{itemId}` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Payload:** `{ "itemName" | "nomeItem", "quantity" | "quantidade" }`
  - **Ação:** Qualquer morador edita item ainda não comprado (`409 "item already purchased"`).

- `DELETE /api/houses/{houseId}/groceries/{itemId}` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Ação:** Qualquer morador exclui item ainda não comprado (`409 "item already purchased"`). Retorna `204 No Content`.

- `PUT /api/houses/{houseId}/groceries/{itemId}/assign` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Ação:** Morador assume item livre (`409 "item already assigned"`, `409 "item already purchased"`).

- `DELETE /api/houses/{houseId}/groceries/{itemId}/assign` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Ação:** Apenas quem assumiu desiste do item (`403 "only the assignee can unassign"`). Retorna `200 OK` com `GroceryResponse`.

- `PUT /api/houses/{houseId}/groceries/{itemId}/purchase` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Ação:** Marca como comprado ("Comprei" ou "Comprei mesmo assim", assumindo `assignee` e `purchasedBy`). Credita **+5 pontos** (`GROCERY_BOUGHT`) quando `createdById` for diferente de quem comprou. Rejeita se já comprado (`409 "item already purchased"`).

- `PUT /api/houses/{houseId}/groceries/{itemId}/unpurchase` (`ROLE_MANAGE_GROCERIES` + `SCOPE_write`)
  - **Ação:** Apenas quem comprou (`403 "only the buyer can unpurchase"`), em até 10 minutos (`400 "unpurchase window expired"`), desfaz a compra, restaura o estado anterior e **remove** o crédito de pontos.

---

## 8. Dashboard da Casa

- `GET /api/houses/{houseId}/dashboard` (`ROLE_VIEW_DASHBOARD` + `SCOPE_read`)
  - **Retorno `200 OK`:** `{ "houseId", "houseName", "totalPendingAmountForUser", "pendingSplitsForUser": [{ "id", "userId", "amountDue", "isPaid", "expenseId", "dueDate", "expenseTitle", ... }], "houseChores": [...], "delayedChores": [{ "id", "description", "assigneeName" }], "points": { "mineThisMonth", "houseThisMonth" }, "pendingGroceries": [...], "pendingMatchRequestsCount" }`.

---

## 9. Administração

- `GET /api/admin/users` (`ROLE_ADMIN_USERS` + `SCOPE_read`)
  - **Retorno `200 OK`:** `[{ "id", "name", "email", "houseId", "houseName", "permissions": [...] }]`.

- `GET /api/admin/permissions` (`ROLE_ADMIN_USERS` + `SCOPE_read`)
  - **Retorno `200 OK`:** Catálogo das 9 permissões `[{ "name", "description" }]` com descrição em português.

- `PUT /api/admin/users/{id}/permissions` (`ROLE_ADMIN_USERS` + `SCOPE_write`)
  - **Payload:** `{ "permissions" | "permissoes": ["ROLE_MANAGE_PROFILE", ...] }`
  - **Ação:** Substitui integralmente o conjunto de permissões do usuário e **revoga todos os seus refresh tokens** (forçando nova sessão em até 15 min). O admin não pode remover a própria `ROLE_ADMIN_USERS` (`400`); permissões inválidas retornam `400`; usuário inexistente retorna `404`.
  - **Bootstrap (`AdminBootstrap`):** cria o admin na inicialização apenas quando `ADMIN_PASSWORD` está definido; nunca promove conta pré-existente sem `ROLE_ADMIN_USERS`.

---

## 10. Matriz Completa de Permissões e Scopes

Catálogo (`id`, `name`): 1 `ROLE_MANAGE_PROFILE` · 2 `ROLE_SEARCH_HOUSES` · 3 `ROLE_MANAGE_HOUSE` · 4 `ROLE_MATCH` · 5 `ROLE_MANAGE_EXPENSES` · 6 `ROLE_MANAGE_CHORES` · 7 `ROLE_MANAGE_GROCERIES` · 8 `ROLE_VIEW_DASHBOARD` · 9 `ROLE_ADMIN_USERS`.

Novo usuário (registro): 1–8. Admin da plataforma: 1–9.

| Endpoint | Permissão | Scope |
|---|---|---|
| `POST /oauth/token`, `DELETE /oauth/token/revoke` | autenticação de client (`client_id` público ou Basic confidencial) | — |
| `POST /api/auth/register`, `POST /api/auth/password-reset`, `POST /api/auth/password-reset/confirm` | público | — |
| `GET /api/users/me`, `GET /api/users/me/points` | `ROLE_MANAGE_PROFILE` | `read` |
| `PUT /api/users/me/profile` | `ROLE_MANAGE_PROFILE` | `write` |
| `POST /api/users/me/welcome-ack` | (apenas autenticado) | `write` |
| `GET /api/houses`, `GET /api/houses/{id}` | `ROLE_SEARCH_HOUSES` | `read` |
| `POST /api/houses`, `PUT /api/houses/{id}`, `PUT /api/houses/{id}/members/{memberId}/admin` | `ROLE_MANAGE_HOUSE` | `write` |
| `POST /api/houses/{id}/removals`, `DELETE /api/houses/{id}/removals/{removalId}` | `ROLE_MANAGE_HOUSE` | `write` |
| `GET /api/houses/{id}/removals` | `ROLE_MANAGE_HOUSE` | `read` |
| `POST /api/houses/{id}/leave`, `POST /api/houses/{id}/removals/{removalId}/vote` | (apenas autenticado) | `write` |
| `GET /api/matches/requests/mine`, `GET /api/houses/{id}/matches` | `ROLE_MATCH` | `read` |
| `POST /api/matches/requests`, `DELETE /api/matches/requests/{id}`, `POST /api/matches/requests/{requestId}/vote`, `POST /api/matches/requests/cancel-others`, `POST /api/matches/requests/{id}/retract` | `ROLE_MATCH` | `write` |
| `POST /api/matches/requests/{id}/confirm-move`, `POST /api/matches/requests/{id}/decline-move` | (apenas autenticado) | `write` |
| `GET /api/houses/{h}/expenses`, `GET …/expenses/summary`, `GET …/{e}/attachment` | `ROLE_MANAGE_EXPENSES` | `read` |
| `POST /api/houses/{h}/expenses`, `PUT …/{e}`, `DELETE …/{e}`, `POST …/propose-split`, `POST …/vote-split`, `PUT …/pay`, `PUT …/splits/{s}/confirm-received`, `PUT …/splits/{s}/not-received`, `PUT …/{e}/recurrence` | `ROLE_MANAGE_EXPENSES` | `write` |
| `GET /api/houses/{h}/chores`, `GET /api/houses/{h}/chores/swaps` | `ROLE_MANAGE_CHORES` | `read` |
| `POST /api/houses/{h}/chores`, `PUT …/{c}/complete`, `PUT …/{c}/uncomplete`, `PUT …/{c}/reopen`, `PUT …/{c}/rotation`, `POST …/{c}/swaps`, `PUT …/swaps/{s}/accept`, `PUT …/swaps/{s}/reject`, `POST …/chores/rotate` | `ROLE_MANAGE_CHORES` | `write` |
| `GET /api/houses/{h}/groceries` | `ROLE_MANAGE_GROCERIES` | `read` |
| `POST /api/houses/{h}/groceries`, `PUT …/{i}`, `DELETE …/{i}`, `PUT …/{i}/assign`, `DELETE …/{i}/assign`, `PUT …/{i}/purchase`, `PUT …/{i}/unpurchase` | `ROLE_MANAGE_GROCERIES` | `write` |
| `GET /api/houses/{h}/dashboard` | `ROLE_VIEW_DASHBOARD` | `read` |
| `GET /api/admin/users`, `GET /api/admin/permissions` | `ROLE_ADMIN_USERS` | `read` |
| `PUT /api/admin/users/{id}/permissions` | `ROLE_ADMIN_USERS` | `write` |

Expressão padrão: `@PreAuthorize("hasAuthority('<PERM>') and hasAuthority('SCOPE_<scope>')")`. Checagens contextuais de casa (morador/admin/dono) permanecem nos services.

> **Criptografia em repouso:** os campos `allergies` (`alergias`) e `bio` (`biografia`) de `user_profiles` são armazenados cifrados com AES-256-GCM (`APP_CRYPTO_KEY`) e retornados em texto claro pela API.
> **CORS:** configurado para aceitar credenciais a partir das origens definidas em `CORS_ALLOWED_ORIGINS` (padrão `http://localhost:5173`).
