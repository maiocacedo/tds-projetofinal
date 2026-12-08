# Nosso Teto — Gestão e Match de Moradias Compartilhadas

Aplicação web (SPA React + API REST Spring Boot) para quem divide moradia (repúblicas, apartamentos compartilhados). Ela ataca as duas principais fontes de atrito:

1. **Encontrar com quem morar.** Perfis detalhados, busca de casas com cálculo de compatibilidade, fluxo de *match* (pedido de entrada + votação dos moradores), reserva de mudança de 72 h e boas-vindas.
2. **Organizar a casa.** Despesas com credor, confirmação de recebimento, recorrência mensal e divisões votadas, tarefas domésticas com frequência/reabertura/trocas/ordem da roda, lista de mercado colaborativa, pontuação positiva (ledger), histórico de moradia e mural (dashboard) da casa.

Quem já mora junto pode usar só a parte de gestão.

> Projeto final da disciplina **Tecnologia em Desenvolvimento de Sistemas** — UTFPR, Campus Santa Helena (2026.2).

---

## Sumário

- [Funcionalidades](#funcionalidades)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Autenticação e segurança](#autenticação-e-segurança)
- [Principais decisões](#principais-decisões)
- [Como executar](#como-executar)
  - [Banco de dados](#banco-de-dados)
  - [Usuário e senha iniciais](#usuário-e-senha-iniciais)
- [Testes e CI](#testes-e-ci)
- [Testando a API com o Postman](#testando-a-api-com-o-postman)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Documentação complementar](#documentação-complementar)
- [Processo de desenvolvimento](#processo-de-desenvolvimento)

---

## Funcionalidades

| Módulo | O que faz |
|---|---|
| **Autenticação e senha** | Cadastro com validações de nome/e-mail/senha ≥ 8, OAuth 2 com client público (`nosso-teto-web`) e confidencial (`nosso-teto-mobile`), refresh por cookie `HttpOnly`, logout com revogação e recuperação de senha por token de uso único (com modo demo desligado por padrão). |
| **Usuários, perfis e pontos** | Ficha de hábitos (`profileComplete`), histórico de tempo de moradia (`residenceMonths`), pontuação positiva (`CHORE_ON_TIME` +20, `EXPENSE_ON_TIME` +10, `GROCERY_BOUGHT` +5) e confirmação de boas-vindas (`welcome-ack`). |
| **Casas, vagas e gestão** | Cadastro e edição de casas com `vacancies` e interruptor `isAcceptingMatches`, busca com filtros e compatibilidade (`null` se ficha incompleta), múltiplos admins (`PUT /members/{memberId}/admin`), saída com escolha de herdeiro (`leave`) e remoção de morador por votação (`/removals`). |
| **Match e mudança de casa** | Solicitações (`mine`, desistência `WITHDRAWN`), votação configurável (`MAJORITY` ou `UNANIMITY`) com troca de voto enquanto `PENDING`, reserva de vaga por 72 h (`AWAITING_MOVE`) para quem já mora em outra casa, confirmação transacional (`confirm-move`), recusa (`decline-move`), retirada (`retract`) e expiração automática (`EXPIRED`). |
| **Despesas e recorrência** | Lançamento com credor (`paidById`), comprovante, edição/exclusão antes de pagamentos de terceiros, resumo de saldos (`/summary`), divisões customizadas votadas (aceitando valor `0`), pagamento (+10 pts no prazo), confirmação (`confirm-received`) ou contestação (`not-received`, removendo pontos) e recorrência mensal automática (dias 1–31). |
| **Tarefas domésticas** | Fixas ou rotativas, frequências (`ONCE`, `TWICE`, `THRICE`, `DAILY`, `BIWEEKLY`), ordem da roda padrão por entrada na casa (`residence_history.joined_at ASC`) e configurável pelo admin, desfazer conclusão (`uncomplete`), reabertura por outro morador (`reopen`), trocas temporárias no ciclo (`/swaps`) e fechamento semanal (manual ou domingo 00:00 `America/Sao_Paulo`) com +20 pts no prazo. |
| **Mercado** | Lista colaborativa (pendentes + comprados nos últimos 7 dias): criar, editar, excluir, assumir/desistir, comprar ("Comprei mesmo assim" com +5 pts quando adicionado por outro morador) e desfazer compra em até 10 min (`unpurchase`). |
| **Dashboard** | Mural consolidado da casa: pendências financeiras com vencimento, tarefas da semana, tarefas atrasadas, pontos do mês (meus e da casa, sem ranking), itens pendentes do mercado e contagem de pedidos de match. |
| **Administração** | Listagem de usuários (com `houseName`), catálogo de permissões em português (`/api/admin/permissions`) e substituição de permissões com revogação imediata de todos os refresh tokens do usuário editado. |

A lista completa de rotas, payloads, erros e matriz de permissões está em [`docs/api-routes.md`](docs/api-routes.md).

---

## Stack

| Camada | Tecnologia |
|---|---|
| Linguagem | Java 17 |
| Framework | Spring Boot 3.2 (Web, Data JPA, Security, OAuth2 Resource Server) |
| Banco de dados | MySQL 8, com migrations versionadas pelo **Flyway** (`V1`–`V13`) |
| Persistência | Hibernate / JPA (`ddl-auto=validate`: o schema vem só das migrations) |
| Autenticação | OAuth 2 (Password Flow + Refresh Token) com **JWT** HS256 |
| Testes (API) | JUnit 5, Mockito, MockMvc, spring-security-test, H2 (modo MySQL) |
| Qualidade (API) | JaCoCo (gate de 80% de linhas), Checkstyle (Google, modo aviso) |
| Frontend (`web/`) | Node 22 LTS (`.nvmrc`), Vite 6, React 19, TypeScript 5, Tailwind CSS v4, Radix UI, React Router 7, TanStack Query v5, TanStack Table v8, React Hook Form + Zod |
| Testes (Web) | Vitest, Testing Library, MSW (offline/testes), Playwright (E2E) |
| CI | GitHub Actions |
| Testes de API | Postman (collection versionada no repositório) |

---

## Arquitetura

API REST em camadas MVC:

```
controller  →  service  →  repository  →  model (entidades JPA)
    ↑             ↑
   dto      HouseAccessValidator (o usuário pertence à casa?)
```

- **`controller`**: endpoints REST (9 controllers em `com.nossoteto.controller` + `TokenController` em `com.nossoteto.security`). Recebem DTOs, extraem o usuário autenticado (`authentication.getName()`) e delegam ao service.
- **`service`**: regras de negócio (votação, divisão e recorrência de despesas, rotação/trocas de tarefas, mercado, pontos, histórico de moradia, compatibilidade, recuperação de senha).
- **`repository`**: Spring Data JPA.
- **`security`**: OAuth 2 (client público e confidencial), JWT, refresh token, permissões, CORS e criptografia de campos.
- **`exception`**: `GlobalExceptionHandler` padroniza os erros como `{"error": "..."}` (`400`, `401`, `403`, `404` e `409`).
- **`util`**: `AppTime` fixa `ZoneId.of("America/Sao_Paulo")` para todas as regras de data local e agendamentos (`@Scheduled`).

O banco evolui por migrations Flyway em `src/main/resources/db/migration`:

| Migration | Conteúdo |
|---|---|
| `V1` | Usuários e casas |
| `V2` | Perfis, match, votos, despesas, divisões, tarefas e mercado |
| `V3` | Permissões (`permissions`, `user_permissions`) e refresh tokens |
| `V4` | `allergies` e `bio` em `MEDIUMTEXT` (comportam o texto cifrado) |
| `V5` | Tokens de recuperação de senha (`password_reset_tokens`) |
| `V6` | Ledger de pontos (`point_ledger`) com unicidade por origem |
| `V7` | Histórico de moradia (`residence_history`) |
| `V8` | Vagas da casa (`vacancies`), novos status de match e `pending_welcome` |
| `V9` | Remoção de moradores por votação (`house_removal_requests`, `house_removal_votes`) |
| `V10` | Reserva de mudança de casa 72 h (`move_deadline`) |
| `V11` | Melhorias de despesas (`paid_by_id`, `created_by_id`, recorrência e confirmação de parcelas) |
| `V12` | Melhorias de tarefas (frequência, `rotation_order`, reabertura e `chore_swaps`) |
| `V13` | Melhorias de mercado (`created_by_id`, `purchased_by_id`, `purchased_at`) |

---

## Autenticação e segurança

A API autentica com **OAuth 2 + token JWT**: o cliente obtém um *access token* em `POST /oauth/token` e o envia em `Authorization: Bearer <token>`. Como alternativa, o profile `basic-security` aceita **HTTP Basic** (veja [Alternativa: profile Basic Auth](#alternativa-profile-basic-auth)).

A autorização tem **duas camadas**, que operam juntas:

1. **O que você pode fazer.** Permissões globais no banco combinadas com o *scope* do token. Cada endpoint exige a permissão do módulo e `SCOPE_read` ou `SCOPE_write` (ações pessoais essenciais como `leave`, `welcome-ack`, `confirm-move`, `decline-move` e `removals/{r}/vote` exigem apenas `SCOPE_write`):
   ```java
   @PreAuthorize("hasAuthority('ROLE_MANAGE_EXPENSES') and hasAuthority('SCOPE_write')")
   ```
2. **Em qual casa.** O `HouseAccessValidator` garante que o usuário só acesse dados da casa onde mora. Os papéis de morador, admin da casa e dono/credor do recurso são checados no service.

### Fluxo de autenticação

```
POST /oauth/token  (client_id=nosso-teto-web no corpo + grant_type=password, username, password)
   → 200 { access_token, token_type: "Bearer", expires_in: 900, scope, user_id }
   → Set-Cookie: refresh_token=...; HttpOnly; SameSite=Strict; Path=/oauth/token

GET /api/...  (Authorization: Bearer <access_token>)

POST /oauth/token  (client_id=nosso-teto-web + grant_type=refresh_token; refresh lido do cookie)
   → novo access token + novo refresh no cookie (rotação)

DELETE /oauth/token/revoke  (client_id=nosso-teto-web no corpo)
   → logout: revoga a sessão e apaga o cookie
```

| Item | Como funciona |
|---|---|
| **Access token** | JWT HS256 de 15 min. Carrega `sub` (id do usuário), `scope` e `authorities` (permissões). |
| **Refresh token** | Opaco e aleatório (32 bytes), válido por 7 dias. Só o hash SHA-256 vai para o banco; o token vive apenas no cookie `HttpOnly`. |
| **Rotação e reuso** | Cada refresh gera um novo token e invalida o anterior com um UPDATE atômico. Se um token já usado for reapresentado (sinal de roubo), **todas** as sessões daquela família são revogadas. |
| **Logout e revogação** | Logout revoga a família no banco. Troca de senha (`password-reset/confirm`) e edição de permissões pelo admin revogam todos os refresh tokens do usuário. |
| **Clients OAuth** | `nosso-teto-web` (**público**, sem secret, scopes `read write`, identificado por `client_id` no corpo) e `nosso-teto-mobile` (**confidencial**, Basic Auth, apenas `read`). |
| **Recuperação de senha** | `POST /api/auth/password-reset` sempre retorna `202` sem revelar existência do e-mail. A flag `DEMO_PASSWORD_RESET` (`app.auth.demo-password-reset`) nasce **`false`** por padrão; apenas na demo local pode ser ligada para devolver `demoToken`. |
| **Permissões** | 9 permissões por módulo. Usuário novo recebe 8; só o admin tem `ROLE_ADMIN_USERS`. |
| **Basic Auth** | Disponível pelo profile `basic-security`, alternativo ao OAuth. |
| **CORS** | Lista explícita de origens com credenciais (padrão: `http://localhost:5173`, o frontend React). |
| **Senhas** | BCrypt (mínimo 8 caracteres). |
| **Dados sensíveis** | `allergies` e `bio` cifradas no banco com **AES-256-GCM**. |
| **Erros** | `401` + `WWW-Authenticate` sem token válido; `403 {"error":"Insufficient permission"}` sem permissão ou scope. |

A matriz completa de permissões por endpoint está em [`docs/api-routes.md`](docs/api-routes.md#10-matriz-completa-de-permissões-e-scopes).

---

## Principais decisões

| Decisão | Por quê |
|---|---|
| **Client público `nosso-teto-web` sem secret** | Um SPA no navegador não guarda segredo; o client web se identifica por `client_id` no corpo, enquanto `nosso-teto-mobile` permanece confidencial via Basic Auth. O startup falha se um client público tiver secret ou um confidencial não tiver. |
| **OAuth 2 com Resource Server do Spring + endpoint `/oauth/token` próprio** | Mantém o fluxo completo (clients, grant types, scopes, rotação de refresh) sobre Spring Boot 3. |
| **Refresh token opaco em cookie `HttpOnly` + `SameSite=Strict`** | Permite logout real, revogação imediata ao mudar senha/permissões e detecção de reuso, mantendo o token inacessível ao JavaScript. |
| **Autorização em duas camadas** | Permissão global + scope no `@PreAuthorize`; pertencimento e papel na casa no service. |
| **Admin criado na inicialização (`ADMIN_PASSWORD`), não por migration** | Migration SQL não gera BCrypt com variável de ambiente; o bootstrap **nunca** promove uma conta pré-existente. |
| **Segredos sem valor padrão** | Sem `JWT_SECRET` (≥ 32 bytes) e `APP_CRYPTO_KEY`, a API não sobe. |
| **AES-256-GCM com prefixo de versão (`v1:`)** | Atende ao RNF09 (dados pessoais sensíveis) com IV aleatório e tag autenticada. |
| **Ledger de pontos positivo e idempotente** | Restrição de unicidade por origem (`source_type`, `source_id`, `cycle_key`); estornos removem o lançamento em vez de gravar pontos negativos. |
| **Fuso `America/Sao_Paulo` em `AppTime`** | Evita deslocamento de vencimentos, recorrência mensal, pontos do mês e semana ISO entre UTC e horário local. |

---

## Como executar

### Pré-requisitos

- **JDK 17 ou superior** (`java -version`)
- **Maven 3.9+** (`mvn -v`)
- **Node.js 22 LTS** (`node -v`, versão fixada em [`.nvmrc`](.nvmrc)) — para rodar o frontend em `web/`
- **MySQL 8** rodando em `localhost:3306`. O banco `nossoteto_db` é criado automaticamente.

### Banco de dados

A API usa **MySQL 8**. Não é preciso criar tabelas nem rodar scripts à mão:

| Item | Configuração |
|---|---|
| Conexão | `jdbc:mysql://localhost:3306/nossoteto_db?createDatabaseIfNotExist=true` (em [`application.properties`](src/main/resources/application.properties)) |
| Banco | `nossoteto_db`, criado automaticamente na primeira conexão |
| Usuário / senha do MySQL | `root` / `root` por padrão |
| Tabelas | Criadas pelo **Flyway** na primeira subida da API, com as migrations `V1` a `V13` de [`src/main/resources/db/migration`](src/main/resources/db/migration) |
| Hibernate | `ddl-auto=validate`: só confere se as entidades batem com o schema, nunca altera tabelas |

Não tem MySQL instalado? Suba um com Docker, já com o usuário `root` / `root`:

```bash
docker run -d --name nossoteto-mysql -p 3306:3306 -e MYSQL_ROOT_PASSWORD=root mysql:8.0
```

Se o seu MySQL usa outro usuário ou senha, acrescente ao `.env` (passo 2) as chaves do Spring, que têm prioridade sobre o `application.properties`:

```properties
spring.datasource.username=meu_usuario
spring.datasource.password=minha_senha
```

Variáveis de ambiente do sistema com o mesmo nome também funcionam e têm prioridade sobre o `.env`.

Os testes (`mvn verify`) não usam o MySQL: rodam em H2 em memória no modo MySQL, aplicando as mesmas migrations.

#### Limpar o banco

Para recomeçar do zero (por exemplo, antes de rodar a coleção do Postman de novo), apague o banco e deixe a API recriá-lo. ⚠️ **Isso apaga todos os dados.**

1. Pare a API.
2. Apague o banco, usando o usuário e a senha do seu MySQL:
   ```bash
   mysql -u root -p -e "DROP DATABASE nossoteto_db;"
   ```
   Se o MySQL roda no Docker, use `docker exec -it nossoteto-mysql mysql -uroot -p -e "DROP DATABASE nossoteto_db;"`. No Windows, se `mysql` não estiver no `PATH`, o executável fica em `C:\Program Files\MySQL\MySQL Server <versão>\bin\mysql.exe`. Também dá para rodar o `DROP DATABASE nossoteto_db;` pelo MySQL Workbench.
3. Apague os comprovantes de despesas salvos em disco, que pertenciam ao banco antigo: a pasta `uploads/expenses/` (ignorada pelo Git).
4. Suba a API de novo. O banco é recriado na primeira conexão, o Flyway cria as tabelas (`V1` a `V13`) e o admin volta a ser criado se `ADMIN_PASSWORD` estiver no `.env`.

Na API com H2 do perfil `e2e` (veja [Testando a API com o Postman](#testando-a-api-com-o-postman)), basta parar e subir a API: o banco fica só em memória.

### 1. Clonar

```bash
git clone https://github.com/maiocacedo/tds-projetofinal.git
cd tds-projetofinal
```

### 2. Criar o `.env`

A API lê os segredos de um arquivo `.env` na **raiz do projeto**. Esse arquivo é ignorado pelo Git. Copie o modelo:

```powershell
# Windows (PowerShell)
Copy-Item .env.example .env
```

```bash
# Linux / macOS / Git Bash
cp .env.example .env
```

Depois **preencha** as variáveis no `.env`:

| Variável | Obrigatória | Padrão | O que é |
|---|---|---|---|
| `JWT_SECRET` | **Sim** | — | Segredo do JWT, com **32 bytes ou mais**. Pode ser trocado depois; só invalida os tokens já emitidos. |
| `APP_CRYPTO_KEY` | **Sim** | — | Chave AES-256 em base64, com **exatamente 32 bytes**. ⚠️ **Nunca troque depois do primeiro uso**: alergias e biografias já gravadas ficariam ilegíveis. |
| `ADMIN_PASSWORD` | Não | *(vazio)* | Senha do admin da plataforma (`admin@nossoteto.local`). Sem ela, não existe admin. |
| `ADMIN_EMAIL` | Não | `admin@nossoteto.local` | E-mail do admin da plataforma. |
| `CORS_ALLOWED_ORIGINS` | Não | `http://localhost:5173` | Origens permitidas para o frontend (aceita credenciais/cookie). |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | Não | `PT15M` / `P7D` | Duração do access token e do refresh token. |
| `COOKIE_SECURE` | Não | `false` | `false` em desenvolvimento local (`http`); `true` em produção (`https`). |
| `MOBILE_CLIENT_SECRET` | Não | `mobile-dev-secret` | Secret do client confidencial `nosso-teto-mobile`. *(O client `nosso-teto-web` é público e não possui secret.)* |
| `DEMO_PASSWORD_RESET` | Não | `false` | Liga `app.auth.demo-password-reset` para devolver `demoToken` em `POST /api/auth/password-reset`. ⚠️ **Somente para demo local**; manter `false` por padrão. |

**Gerando os valores:**

```powershell
# Windows (PowerShell): copie cada saída para o .env
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)   # JWT_SECRET
$k = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($k); [Convert]::ToBase64String($k)   # APP_CRYPTO_KEY
```

```bash
# Linux / macOS / Git Bash
openssl rand -base64 48   # JWT_SECRET
openssl rand -base64 32   # APP_CRYPTO_KEY
```

Um `.env` preenchido fica assim (valores **ilustrativos**, gere os seus):

```properties
JWT_SECRET=q3V0b2RlLXNlZ3JlZG8tYWxlYXRvcmlvLWNvbS1tYWlzLWRlLTMyLWJ5dGVzLWFxdWk=
APP_CRYPTO_KEY=Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmE=
ADMIN_PASSWORD=MinhaSenhaDeAdmin123
```

### 3. Rodar a API

A partir da **raiz do projeto**, que é onde fica o `.env`:

```bash
mvn spring-boot:run
```

Ou gere o jar e execute:

```bash
mvn -DskipTests package
java -jar target/nosso-teto-api-0.0.1-SNAPSHOT.jar
```

A API sobe em **http://localhost:8080**. Na primeira execução em um banco novo, o Flyway cria todas as tabelas (`V1` a `V13`) e, se `ADMIN_PASSWORD` estiver definido, o admin é criado. O log mostra `Platform admin created for admin@nossoteto.local`.

> **⚠️ Atenção — banco local já existente que aplicou `V6` sem `V5`:**
> Se o seu MySQL local já tiver aplicado a migração `V6` antes de a `V5` (`V5__Password_reset_tokens.sql`) entrar na branch principal, o Flyway rejeitará `V5` na inicialização por estar fora de ordem. Nesse caso específico, suba a API **temporariamente** com `SPRING_FLYWAY_OUT_OF_ORDER=true` **apenas na primeira execução** para aplicar `V5` (e as demais pendentes até `V13`), e depois remova a variável:
> ```powershell
> # Windows (PowerShell) — apenas na primeira subida sobre banco legado com V6 sem V5
> $env:SPRING_FLYWAY_OUT_OF_ORDER="true"; mvn spring-boot:run
> Remove-Item Env:\SPRING_FLYWAY_OUT_OF_ORDER
> ```
> ```bash
> # Linux / macOS / Git Bash — apenas na primeira subida sobre banco legado com V6 sem V5
> SPRING_FLYWAY_OUT_OF_ORDER=true mvn spring-boot:run
> ```
> **Nunca** deixe `spring.flyway.out-of-order=true` habilitado por padrão no `application.properties` nem no `.env`.

> Rodando pela IDE (IntelliJ/VS Code), confira se o *working directory* da configuração de execução é a raiz do projeto, senão o `.env` não é encontrado.

### 4. Rodar o frontend (demo completa)

Com a API rodando em `http://localhost:8080`, abra **outro terminal** na raiz do projeto e suba o SPA React:

```bash
cd web
npm install
npm run dev
```

Acesse a aplicação em **http://localhost:5173**.

- O servidor de desenvolvimento do Vite faz proxy de `/api` e `/oauth` para `http://localhost:8080`, preservando o cookie `HttpOnly` de refresh (`Path=/oauth/token`) em mesma origem.
- O **MSW fica desligado por padrão** no `npm run dev` (todas as telas falam com a API Spring Boot real) e nunca entra no bundle de produção (`npm run build`).
- Para acessar a área de administração (`/admin/usuarios`), entre com o e-mail/senha configurados em `ADMIN_EMAIL` / `ADMIN_PASSWORD` no `.env`.

#### Flags opcionais da demo

| Flag | Onde definir | Padrão | Para que serve |
|---|---|---|---|
| `VITE_USE_MSW=true` | Terminal do frontend (`web/`) | *(desligado)* | Habilita o **modo offline com mocks MSW** no `vite dev`, permitindo navegar pelas telas sem subir a API nem o MySQL. |
| `DEMO_PASSWORD_RESET=true` | `.env` ou ambiente da API (`app.auth.demo-password-reset`) | `false` | Devolve `demoToken` em `POST /api/auth/password-reset` para demonstrar o fluxo completo de "Esqueci minha senha" localmente sem servidor SMTP. ⚠️ **Somente para demo local**; manter `false` fora da demo. |

Exemplos para ligar o modo offline com mocks (sem API):

```powershell
# Windows (PowerShell)
cd web
$env:VITE_USE_MSW="true"; npm run dev
```

```bash
# Linux / macOS / Git Bash
cd web
VITE_USE_MSW=true npm run dev
```

### 5. Primeira requisição direta na API (opcional)

```bash
# 1. Cadastrar um usuário (senha com 8+ caracteres)
curl -X POST http://localhost:8080/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Ana","email":"ana@exemplo.com","password":"senha12345"}'

# 2. Obter o token com o client público nosso-teto-web (sem header Authorization)
curl -X POST http://localhost:8080/oauth/token \
  -d client_id=nosso-teto-web \
  -d grant_type=password -d username=ana@exemplo.com -d password=senha12345

# 3. Usar o access_token retornado
curl http://localhost:8080/api/users/me -H "Authorization: Bearer <access_token>"
```

### Alternativa: profile Basic Auth

Para usar HTTP Basic (e-mail e senha em cada requisição) em vez do OAuth:

```bash
mvn spring-boot:run -Dspring-boot.run.profiles=basic-security
curl http://localhost:8080/api/users/me -u ana@exemplo.com:senha12345
```

### Usuário e senha iniciais

O sistema não tem senha padrão de fábrica. A única conta criada automaticamente é a do admin da plataforma, e só quando `ADMIN_PASSWORD` está no `.env`:

| Conta | E-mail | Senha | Como é criada |
|---|---|---|---|
| Admin da plataforma | `admin@nossoteto.local` (ou o valor de `ADMIN_EMAIL`) | O valor de `ADMIN_PASSWORD` no `.env` (no exemplo acima, `MinhaSenhaDeAdmin123`) | Na primeira subida da API. Recebe as 9 permissões, incluindo `ROLE_ADMIN_USERS`, que libera a área `/admin/usuarios`. |
| Moradores | Os que você cadastrar | A escolhida no cadastro (mínimo de 8 caracteres) | Pela tela **Criar conta** do frontend ou por `POST /api/auth/register`. Recebem 8 permissões (todas menos a de administração). |

Na API com H2 do perfil `e2e` (veja [Testando a API com o Postman](#testando-a-api-com-o-postman)), o admin é `admin@e2e.local` com a senha `admin-e2e-pass`.

---

## Testes e CI

```bash
mvn verify
```

Esse comando roda os testes unitários e de integração (H2 em modo MySQL, sem precisar de banco nem de `.env`), gera o relatório de cobertura em `target/site/jacoco/index.html` e **falha se a cobertura de linhas ficar abaixo de 80%**. O relatório do Checkstyle sai em `target/checkstyle-result.xml` (apenas aviso).

Para rodar uma classe específica:

```bash
mvn test -Dtest=RefreshTokenServiceTest
```

No frontend (`web/`):

```bash
cd web
npm run lint
npm run typecheck
npm test
npm run build
```

**CI:** o workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) roda em todo push para `main` e em todo pull request, com três jobs: `build` (`mvn -B verify` com JDK 17, publicando os relatórios de cobertura e Checkstyle como artifacts), `web` (lint, typecheck, testes e build do frontend) e `e2e` (API em H2 + frontend, com os testes Playwright de ponta a ponta). A branch `main` é protegida: só aceita merge com o check `build` verde.

---

## Testando a API com o Postman

1. Importe [`NossoTeto.postman_collection.json`](NossoTeto.postman_collection.json). A coleção tem 74 requisições em 9 pastas, e os scripts de teste salvam tokens e IDs nas variáveis da coleção.
2. Suba a API em um **banco limpo**, porque a coleção cadastra usuários com e-mails fixos (`caio@nossoteto.com` e `ana@nossoteto.com`). Para rodar de novo, [limpe o banco](#limpar-o-banco) e, no Postman, apague os valores atuais das variáveis (`token`, `houseId`, `matchRequestId`…) e os cookies de `localhost`. Para as requisições 1.5 e 1.6 (recuperação de senha), ligue `DEMO_PASSWORD_RESET=true`.
3. Confira as variáveis da coleção. Os padrões já servem para a API local com MySQL:

   | Variável | Valor |
   |---|---|
   | `baseUrl` | `http://localhost:8080` |
   | `clientId` | `nosso-teto-web` |
   | `mobileClientId` / `mobileClientSecret` | `nosso-teto-mobile` / `mobile-dev-secret` (ou o valor de `MOBILE_CLIENT_SECRET`) |
   | `adminEmail` / `adminPassword` | `admin@nossoteto.local` / o valor de `ADMIN_PASSWORD` do `.env` |

4. Execute as pastas em ordem, levando em conta as dependências de estado abaixo.
   - **Pasta 2:** rode 2.5 (`welcome-ack`) antes de 4.5 (`cancel-others`), porque cancelar os outros pedidos também limpa as boas-vindas.
   - **Pasta 3:**
     - 3.5–3.9 exigem que Ana já seja moradora, ou seja, que 4.1–4.4 já tenham rodado. Antes disso, o serviço responde 404.
     - Deixe 3.10 (`leave`) para o final: Caio sai da casa e Ana herda a administração.
   - **Pasta 4:** a mudança de casa (4.7–4.9) precisa de outra casa com vaga e de um pedido aprovado pelo admin dela. Cada ação consome a própria reserva de 72 h.
   - **Pasta 5:** em 5.1, use como `dueDate` a data de amanhã (`YYYY-MM-DD`).
   - **Pasta 9:** quatro requisições falham de propósito. São os testes de segurança:
     - 9.2 responde **401**;
     - 9.4 responde **403** (o client mobile é somente leitura);
     - 9.5 responde **400**;
     - 9.6 responde **401**.

Para não usar o MySQL local, a API também sobe com H2 em memória pelo perfil `e2e`. O banco some quando a API para, então cada execução começa limpa. No PowerShell, a partir da raiz:

```powershell
$db = 'jdbc:h2:mem:nossoteto_postman;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE'
$h2Args = "--spring.datasource.url=$db --spring.datasource.driver-class-name=org.h2.Driver --spring.datasource.username=sa --spring.datasource.password= --spring.flyway.url=$db --spring.flyway.user=sa --spring.flyway.password= --app.auth.demo-password-reset=true"
mvn -B -Pe2e spring-boot:run '-Dspring-boot.run.profiles=e2e' "-Dspring-boot.run.arguments=$h2Args"
```

Nesse modo, use `mobileClientSecret=mobile-e2e-secret`, `adminEmail=admin@e2e.local` e `adminPassword=admin-e2e-pass`, definidos em [`src/e2e/resources/application-e2e.properties`](src/e2e/resources/application-e2e.properties).

| Pasta | Conteúdo |
|---|---|
| 1 | Cadastro, token OAuth (client público `nosso-teto-web`) e recuperação de senha (`password-reset` + `confirm`) |
| 2 | Usuários, perfis, pontos (`/users/me/points`) e boas-vindas (`welcome-ack`) |
| 3 | Casas, vagas, admins (`members/{memberId}/admin`), saída (`leave`) e remoção por votação (`/removals`) |
| 4 | Match, solicitações (`mine`, `DELETE`), votação, mudança de casa 72 h (`confirm-move`, `decline-move`, `retract`) e `cancel-others` |
| 5 | Despesas, resumo (`/summary`), edição/exclusão, divisões votadas, `pay`, `confirm-received`, `not-received` e `recurrence` |
| 6 | Tarefas domésticas, `complete`/`uncomplete`/`reopen`, `rotation`, trocas (`/swaps`) e fechamento de ciclo (`rotate`) |
| 7 | Mercado: criar, listar, editar, excluir, `assign`/`unassign`, `purchase` e `unpurchase` |
| 8 | Dashboard consolidado da casa |
| 9 | Administração (`/api/admin/users`, `/api/admin/permissions`, substituição de permissões) e testes de segurança (refresh por cookie, 401/403, client mobile somente leitura, logout e revogação) |

---

## Estrutura do projeto

```
.
├── .github/workflows/ci.yml          # pipeline de CI
├── .env.example                      # modelo das variáveis (copie para .env)
├── .nvmrc                            # versão do Node.js (22)
├── NossoTeto.postman_collection.json # collection do Postman
├── docs/                             # requisitos, rotas, schema, segurança, specs e planos
├── pom.xml
├── web/                              # frontend SPA (Vite + React + TypeScript + Tailwind v4)
│   ├── vite.config.ts                # proxy /api e /oauth → http://localhost:8080
│   └── src/
│       ├── api/                      # clientes HTTP, schemas Zod, hooks TanStack Query e erros pt-BR
│       ├── auth/                     # apiClient (token em memória + refresh single-flight) e SessionContext
│       ├── components/               # design system OKLCH + motion
│       ├── mocks/                    # handlers MSW (somente testes e VITE_USE_MSW=true)
│       └── routes/                   # telas público, acesso, candidato, morador e admin
└── src
    ├── main
    │   ├── java/com/nossoteto
    │   │   ├── controller/           # endpoints REST (9 controllers)
    │   │   ├── dto/                  # objetos de entrada/saída
    │   │   ├── exception/            # exceções (400/401/403/404/409) e handler global
    │   │   ├── model/                # 18 entidades JPA e enums
    │   │   ├── repository/           # Spring Data JPA
    │   │   ├── security/             # OAuth 2, JWT, refresh, permissões, CORS
    │   │   │   └── crypto/           # AES-256-GCM dos campos sensíveis
    │   │   ├── service/              # regras de negócio
    │   │   └── util/                 # AppTime (America/Sao_Paulo)
    │   └── resources
    │       ├── application.properties
    │       └── db/migration/         # migrations Flyway V1–V13
    └── test                          # testes unitários e de integração (H2)
```

---

## Documentação complementar

| Documento | Conteúdo |
|---|---|
| [`docs/requirements.md`](docs/requirements.md) | Requisitos funcionais e não funcionais, casos de uso |
| [`docs/api-routes.md`](docs/api-routes.md) | Todas as rotas, contrato OAuth e matriz completa de permissões |
| [`docs/database-schema.md`](docs/database-schema.md) | Modelo de dados |
| [`docs/security-ci-strategy.md`](docs/security-ci-strategy.md) | Estratégia de segurança, CI e variáveis de ambiente |
| [`docs/superpowers/specs/`](docs/superpowers/specs/) | Especificações de design de cada checkpoint |
| [`docs/superpowers/plans/`](docs/superpowers/plans/) | Planos de implementação de cada checkpoint |
| [`docs/frontend/`](docs/frontend/) | Frontend da entrega final: design system, decisões e arquitetura |
| [`CONTEXT.md`](CONTEXT.md) | Glossário do domínio |

---

## Processo de desenvolvimento

- **Spec antes do código.** Cada checkpoint começa com uma especificação de design e um plano de implementação em tarefas pequenas, versionados em `docs/superpowers/`.
- **TDD.** Cada tarefa escreve primeiro os testes que falham e só depois a implementação.
- **Conventional Commits** e **pull requests** revisados antes do merge na `main` protegida.
- **Revisão adversarial (Gauntlet Loop).** As tarefas críticas são implementadas em worktrees isolados e revisadas por um crítico independente antes do merge na `main` protegida.

---

**Autor:** Caio Macedo Lima da Cruz — equipe MaioCacedo · Professor: Giuvane Conti
