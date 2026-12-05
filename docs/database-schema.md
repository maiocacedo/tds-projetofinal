# Esquema de dados — Nosso Teto

O Flyway mantém o esquema MySQL 8 de V1 a V13. O Hibernate verifica o mapeamento com `ddl-auto=validate`. Testes e E2E usam H2 em memória com `MODE=MySQL`. São **18 entidades JPA** e **19 tabelas de domínio** com a junção `user_permissions` (PK composta, sem entidade própria). O Flyway mantém ainda sua tabela de metadados.

## Diagrama entidade–relacionamento

As 32 linhas representam chaves estrangeiras declaradas no SQL. Cada linha descreve a relação do registro pai com os registros filhos. Linhas sólidas ligam FKs que fazem parte da PK (ficha e junção). Linhas pontilhadas ligam as demais FKs. O vínculo atual de um usuário com casa e a atribuição atual de um item de mercado são opcionais; a ficha compartilha a chave primária do usuário.

```mermaid
erDiagram
    direction LR
    HOUSES o|..o{ USERS : abriga
    USERS ||--o| USER_PROFILES : vincula
    USERS ||..o{ MATCH_REQUESTS : vincula
    HOUSES ||..o{ MATCH_REQUESTS : abriga
    MATCH_REQUESTS ||..o{ MATCH_VOTES : recebe
    USERS ||..o{ MATCH_VOTES : vota
    HOUSES ||..o{ EXPENSES : abriga
    EXPENSES ||..o{ EXPENSE_SPLITS : recebe
    USERS ||..o{ EXPENSE_SPLITS : vincula
    EXPENSES ||..o{ EXPENSE_SPLIT_VOTES : recebe
    USERS ||..o{ EXPENSE_SPLIT_VOTES : vota
    HOUSES ||..o{ CHORES : abriga
    USERS ||..o{ CHORES : atribuicao_atual
    HOUSES ||..o{ GROCERIES : abriga
    USERS o|..o{ GROCERIES : responsavel
    USERS ||--o{ USER_PERMISSIONS : vincula
    PERMISSIONS ||--o{ USER_PERMISSIONS : concede
    USERS ||..o{ REFRESH_TOKENS : vincula
    USERS ||..o{ PASSWORD_RESET_TOKENS : vincula
    USERS ||..o{ POINT_LEDGER : vincula
    USERS ||..o{ RESIDENCE_HISTORY : vincula
    HOUSES ||..o{ RESIDENCE_HISTORY : abriga
    HOUSES ||..o{ HOUSE_REMOVAL_REQUESTS : abriga
    USERS ||..o{ HOUSE_REMOVAL_REQUESTS : alvo
    USERS ||..o{ HOUSE_REMOVAL_REQUESTS : proponente
    HOUSE_REMOVAL_REQUESTS ||..o{ HOUSE_REMOVAL_VOTES : recebe
    USERS ||..o{ HOUSE_REMOVAL_VOTES : vota
    HOUSES ||..o{ CHORE_SWAPS : abriga
    CHORES ||..o{ CHORE_SWAPS : tarefa_ofertada
    CHORES ||..o{ CHORE_SWAPS : tarefa_solicitada
    USERS ||..o{ CHORE_SWAPS : solicitante
    USERS ||..o{ CHORE_SWAPS : alvo
```

## Catálogo físico

O sufixo **?** indica coluna que admite `NULL` no SQL, inclusive quando a aplicação exige preenchimento. As tabelas usam PK `VARCHAR(36)`, com exceção de `permissions.id` (`INT`), `residence_history.id` (`VARCHAR(64)`) e a chave de dois campos de `user_permissions`. A coluna de restrições inclui índices explícitos e marca FKs com `ON DELETE CASCADE`.

### Acesso

| Tabela / mapeamento | Colunas físicas | Restrições e índices |
| --- | --- | --- |
| `users` / User | `id`, `email`, `password_hash`, `house_id`?, `is_house_admin`?, `created_at`?, `updated_at`?, `name`?, `pending_welcome` | PK `id` · UNIQUE `email` · FK `house_id` → `houses` |
| `user_profiles` / UserProfile | `user_id`, `budget`?, `has_pets`?, `is_smoker`?, `profession`?, `bio`?, `allergies`?, `organization_level`?, `visitor_tolerance`?, `has_furniture`? | PK `user_id` · FK `user_id` → `users` (cascade) |
| `permissions` / Permission | `id`, `name`, `description`? | PK `id` · UNIQUE `name` |
| `user_permissions` / junção JPA | `user_id`, `permission_id` | PK `user_id, permission_id` · FK `user_id` → `users` (cascade) · FK `permission_id` → `permissions` |
| `refresh_tokens` / RefreshToken | `id`, `token_hash`, `family_id`, `user_id`, `client_id`, `scope`, `expires_at`, `used_at`?, `revoked_at`?, `created_at` | PK `id` · UNIQUE `token_hash` · FK `user_id` → `users` (cascade) · índice `idx_refresh_tokens_family` (`family_id`) |
| `password_reset_tokens` / PasswordResetToken | `id`, `user_id`, `token_hash`, `expires_at`, `used_at`?, `created_at` | PK `id` · UNIQUE `token_hash` · FK `user_id` → `users` (cascade) · índice `idx_password_reset_user` (`user_id`) |

### Casa e match

| Tabela / mapeamento | Colunas físicas | Restrições e índices |
| --- | --- | --- |
| `houses` / House | `id`, `name`, `address`?, `description`?, `is_accepting_matches`?, `rent_amount`?, `allows_pets`?, `allows_smokers`?, `expected_organization_level`?, `visitor_tolerance`?, `has_furniture`?, `basic_rules`?, `voting_rule`, `vacancies` | PK `id` |
| `match_requests` / MatchRequest | `id`, `user_id`, `house_id`, `status`, `created_at`?, `move_deadline`? | PK `id` · FK `user_id` → `users` · FK `house_id` → `houses` · índice `idx_match_requests_status_deadline` (`status, move_deadline`) |
| `match_votes` / MatchVote | `id`, `request_id`, `voter_id`, `vote` | PK `id` · FK `request_id` → `match_requests` (cascade) · FK `voter_id` → `users` · UNIQUE `(request_id, voter_id)` |
| `house_removal_requests` / HouseRemovalRequest | `id`, `house_id`, `target_user_id`, `proposed_by_id`, `reason`?, `status`, `created_at`, `resolved_at`? | PK `id` · FK `house_id` → `houses` · FK `target_user_id` → `users` · FK `proposed_by_id` → `users` · índice `idx_removal_req_house_status` (`house_id, status`) · índice `idx_removal_req_target_status` (`target_user_id, status`) |
| `house_removal_votes` / HouseRemovalVote | `id`, `removal_id`, `voter_id`, `vote`, `created_at` | PK `id` · FK `removal_id` → `house_removal_requests` (cascade) · FK `voter_id` → `users` · UNIQUE `(removal_id, voter_id)` · índice `idx_removal_vote_voter` (`voter_id`) |

### Convivência

| Tabela / mapeamento | Colunas físicas | Restrições e índices |
| --- | --- | --- |
| `expenses` / Expense | `id`, `house_id`, `title`, `total_amount`, `due_date`, `attachment_url`?, `split_type`, `paid_by_id`?, `created_by_id`?, `recurring_day`?, `recurrence_active`, `recurrence_source_id`?, `recurrence_month`? | PK `id` · FK `house_id` → `houses` · UNIQUE `(recurrence_source_id, recurrence_month)` |
| `expense_splits` / ExpenseSplit | `id`, `expense_id`, `user_id`, `amount_due`, `proposed_amount_due`?, `is_paid`, `paid_at`?, `received_confirmed_at`?, `reopened_by_id`?, `reopened_at`? | PK `id` · FK `expense_id` → `expenses` (cascade) · FK `user_id` → `users` |
| `expense_split_votes` / ExpenseSplitVote | `id`, `expense_id`, `voter_id`, `vote` | PK `id` · FK `expense_id` → `expenses` (cascade) · FK `voter_id` → `users` · UNIQUE `(expense_id, voter_id)` |
| `chores` / Chore | `id`, `house_id`, `description`, `chore_type`, `current_assignee_id`, `status`, `last_reset_date`, `frequency`, `completions_this_cycle`, `delayed_this_cycle`, `linked_to_groceries`, `rotation_order`?, `cycle_number`, `weeks_in_cycle`, `last_closed_week`?, `reopened_by_id`?, `reopened_at`?, `temporary_assignee_id`? | PK `id` · FK `house_id` → `houses` · FK `current_assignee_id` → `users` |
| `chore_swaps` / ChoreSwap | `id`, `house_id`, `requester_chore_id`, `target_chore_id`, `requester_id`, `target_user_id`, `status`, `cycle_number`, `created_at` | PK `id` · FK `house_id` → `houses` · FK `requester_chore_id` → `chores` (cascade) · FK `target_chore_id` → `chores` (cascade) · FK `requester_id` → `users` · FK `target_user_id` → `users` · índice `idx_chore_swaps_house_status` (`house_id, status`) · índice `idx_chore_swaps_requester_chore` (`requester_chore_id`) · índice `idx_chore_swaps_target_chore` (`target_chore_id`) |
| `groceries` / Grocery | `id`, `house_id`, `item_name`, `quantity`, `assignee_id`?, `is_purchased`, `created_by_id`?, `purchased_by_id`?, `purchased_at`?, `previous_assignee_id`? | PK `id` · FK `house_id` → `houses` · FK `assignee_id` → `users` |

### Pontos e histórico

| Tabela / mapeamento | Colunas físicas | Restrições e índices |
| --- | --- | --- |
| `point_ledger` / PointLedgerEntry | `id`, `user_id`, `house_id`?, `reason`, `amount`, `source_type`, `source_id`, `cycle_key`, `description`?, `created_at` | PK `id` · FK `user_id` → `users` (cascade) · UNIQUE `(source_type, source_id, cycle_key)` · índice `idx_point_ledger_user_created` (`user_id, created_at`) · índice `idx_point_ledger_house_created` (`house_id, created_at`) |
| `residence_history` / ResidenceHistory | `id`, `user_id`, `house_id`, `joined_at`, `left_at`? | PK `id` · FK `user_id` → `users` (cascade) · FK `house_id` → `houses` · índice `idx_residence_history_user` (`user_id`) |

### Referências lógicas

| Coluna | Destino interpretado pela aplicação |
| --- | --- |
| `point_ledger.house_id` | Casa de origem do crédito, quando conhecida. |
| `point_ledger.source_id` | Tarefa, parcela de despesa ou item, conforme `source_type`. |
| `expenses.paid_by_id`, `created_by_id` | Usuários credor e autor, respectivamente. |
| `expenses.recurrence_source_id` | Despesa de origem da ocorrência mensal. |
| `expense_splits.reopened_by_id` | Usuário que contestou o recebimento. |
| `chores.reopened_by_id`, `temporary_assignee_id`, `rotation_order` | Autor da reabertura, responsável temporário e sequência serializada de usuários. |
| `groceries.created_by_id`, `purchased_by_id`, `previous_assignee_id` | Autor, comprador e responsável anterior. |
| `refresh_tokens.family_id`, `client_id` | Agrupamento de tokens da sessão e identificação do client OAuth configurado. |

### Estados e calendário

- `houses.voting_rule`: `UNANIMITY`, `MAJORITY`. Colunas de voto: `APPROVE`, `REJECT`. `match_requests.status`: `PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `WITHDRAWN`, `AWAITING_MOVE`, `EXPIRED`. `house_removal_requests.status`: `OPEN`, `APPROVED`, `REJECTED`, `CANCELLED`.
- `expenses.split_type`: `EQUAL`, `CUSTOM_PENDING`, `CUSTOM_APPROVED`. Aluguel, orçamento, total da despesa e valores vigente e proposto das parcelas usam `DECIMAL(10,2)`; a API calcula com `BigDecimal`. O vencimento é `DATE`; recorrência usa dias 1–31 com truncamento para o último dia do mês e chave única por origem e mês (`YYYY-MM`). O job roda às 00:05 em São Paulo.
- `chores.chore_type`: `FIXED`, `ROTATIONAL`. Status: `PENDING`, `COMPLETED`, `DELAYED`. Frequências: `ONCE`, `TWICE`, `THRICE`, `DAILY`, `BIWEEKLY`. O fechamento automático ocorre no domingo às 00:00 em São Paulo, usando `last_closed_week` para evitar repetição na semana ISO. O ciclo quinzenal contabiliza duas semanas. `chore_swaps.status`: `PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`.
- No ledger, `reason` aceita `CHORE_ON_TIME`, `EXPENSE_ON_TIME`, `GROCERY_BOUGHT` e `source_type` aceita `CHORE`, `EXPENSE_SPLIT`, `GROCERY`. As compras combinam `is_purchased` com comprador e horário. Os enums são persistidos como texto.
- A aplicação usa calendários locais em `America/Sao_Paulo` para vencimentos, ciclos e total mensal de pontos. Instantes de eventos usam colunas `TIMESTAMP`; a reserva usa `AppTime.nowUtc(clock).plusHours(72)` em `move_deadline`, separado das datas locais. `left_at` nulo identifica um vínculo histórico ainda aberto.

## Migrações

| Versão | Alteração |
| --- | --- |
| [V1](../src/main/resources/db/migration/V1__Create_users_and_houses.sql) | Usuários e casas. |
| [V2](../src/main/resources/db/migration/V2__Checkpoint2_full_schema.sql) | Ficha, match e votos, despesas e parcelas, tarefas e mercado. |
| [V3](../src/main/resources/db/migration/V3__Security_permissions_and_refresh_tokens.sql) | Permissões, junção de usuários e refresh tokens. |
| [V4](../src/main/resources/db/migration/V4__Widen_encrypted_profile_columns.sql) | Ampliação de `bio` e `allergies` cifrados para `MEDIUMTEXT`. |
| [V5](../src/main/resources/db/migration/V5__Password_reset_tokens.sql) | Tokens de recuperação de senha. |
| [V6](../src/main/resources/db/migration/V6__Point_ledger.sql) | Ledger de pontos e unicidade por origem. |
| [V7](../src/main/resources/db/migration/V7__Residence_history.sql) | Histórico de moradia e preenchimento de vínculos existentes. |
| [V8](../src/main/resources/db/migration/V8__Match_vacancies_and_welcome.sql) | Vagas e boas-vindas; estados de match continuam em coluna textual. |
| [V9](../src/main/resources/db/migration/V9__House_removal_votes.sql) | Processos e votos de remoção de moradores. |
| [V10](../src/main/resources/db/migration/V10__Move_reservation.sql) | Prazo de reserva e índice de expiração. |
| [V11](../src/main/resources/db/migration/V11__Expenses_enhancements.sql) | Credor, autoria, recorrência e confirmação de recebimento. |
| [V12](../src/main/resources/db/migration/V12__Chores_enhancements.sql) | Frequências, roda, fechamento semanal, reabertura e trocas. |
| [V13](../src/main/resources/db/migration/V13__Groceries_enhancements.sql) | Autoria, compra e restauração de atribuição no mercado. |

Fontes: [entidades JPA](../src/main/java/com/nossoteto/model), [enums](../src/main/java/com/nossoteto/model/enums), [configuração da API](../src/main/resources/application.properties), [configuração E2E](../src/e2e/resources/application-e2e.properties) e [AppTime](../src/main/java/com/nossoteto/util/AppTime.java).
