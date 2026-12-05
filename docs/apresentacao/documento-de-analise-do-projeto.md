# Documento de análise do projeto Nosso Teto

**Rascunho para adaptação ao modelo institucional da UTFPR**  
Projeto Final · Tecnologia em Desenvolvimento de Sistemas · UTFPR, Campus Santa Helena  
Autor: Caio Macedo Lima da Cruz · 2026

> Este arquivo organiza o conteúdo técnico e os requisitos da análise. Adeque a capa, estilos, identificação acadêmica, referências, paginação e redação ao template oficial da UTFPR antes da entrega.

## Resumo

Nosso Teto é uma aplicação web para pessoas que compartilham uma moradia. O sistema reúne busca de casas por compatibilidade, solicitação e votação para entrada, gestão de despesas e tarefas domésticas e compras colaborativas. A aplicação também registra pontos positivos por contribuições realizadas no prazo, histórico de residência e permissões administrativas. A solução é composta por uma interface de página única em React e uma API REST em Spring Boot, com persistência relacional e migrações de esquema controladas pelo Flyway. A qualidade é verificada por testes da API e da interface, testes de ponta a ponta contra a API real e integração contínua. Este documento apresenta o problema, os objetivos, os requisitos, os atores, a arquitetura, o modelo de dados, os mecanismos de segurança, os testes e os limites da solução.

**Palavras-chave:** moradia compartilhada; aplicação web; API REST; Spring Boot; React; MySQL.

## 1. Introdução

Dividir uma moradia envolve decisões recorrentes sobre convivência, pagamentos, tarefas e compras. Informações espalhadas por conversas e anotações dificultam saber quem deve pagar, quem ficou responsável por uma atividade e quais decisões foram aprovadas. Encontrar uma casa compatível também exige comparar hábitos e regras dos moradores.

Nosso Teto organiza esses processos em um sistema comum. Um candidato preenche uma ficha, explora casas e pode solicitar uma vaga. Os moradores votam no pedido. Após a entrada, a casa compartilha um espaço para despesas, tarefas, mercado, administração e acompanhamento das contribuições.

O sistema registra obrigações e confirmações, sem processar pagamentos ou manter uma carteira digital. A compatibilidade orienta a comparação e a decisão de entrada continua com os moradores da casa.

## 2. Problema

Moradores de repúblicas e de outras residências compartilhadas precisam coordenar informações que mudam em tempos diferentes. Uma despesa pode ter um credor, várias parcelas, uma divisão proposta e pagamentos ainda não recebidos. Uma tarefa pode se repetir várias vezes por semana, atrasar ou trocar temporariamente de responsável. Uma compra precisa sair da lista, gerar pontos em certas condições e continuar passível de desfazimento durante um prazo limitado.

O problema de projeto consiste em oferecer uma interface integrada para representar esses estados, controlar quem pode atuar em cada casa e preservar o histórico das decisões sem transformar o produto em um banco de pagamentos.

## 3. Objetivos

### 3.1 Objetivo geral

Desenvolver uma aplicação web que auxilie a encontrar moradias compartilhadas e organizar atividades financeiras e domésticas entre os residentes.

### 3.2 Objetivos específicos

- Cadastrar usuários, fichas e casas com regras de convivência.
- Calcular uma compatibilidade explicável e apresentar casas com vagas abertas.
- Registrar pedidos de entrada e decisões coletivas por votação.
- Apoiar despesas, propostas de divisão, confirmações de pagamento e comprovantes.
- Organizar tarefas fixas e rotativas, incluindo frequência, atrasos e trocas.
- Manter uma lista de mercado e associar contribuições a pontos positivos.
- Aplicar autorização por permissão, escopo e vínculo com a casa.
- Documentar o banco, a API, as migrações e os procedimentos de execução.
- Validar os fluxos com testes automatizados da API, interface e jornadas integradas.

## 4. Escopo e usuários

| Perfil | Responsabilidade no sistema |
|---|---|
| Visitante | Consultar as páginas públicas, criar uma conta, autenticar-se ou pedir recuperação de senha. |
| Candidato | Completar a ficha, buscar casas, comparar compatibilidade e acompanhar solicitações. Um morador também pode candidatar-se a uma nova casa. |
| Morador | Participar das votações da casa e registrar ações de convivência. Pode assumir tarefas e compras, acompanhar despesas e mudar de casa. |
| Administrador da casa | Morador que administra configurações e vagas, papéis de moradores, votações de remoção e ordem de tarefas. |
| Administrador da plataforma | Gerenciar permissões globais e consultar a relação de usuários. É independente do papel de administrador da casa. |

### 4.1 Fora do escopo

O sistema não transfere dinheiro, não oferece carteira digital e não conclui sozinho a aceitação de um candidato com base apenas na pontuação de compatibilidade. A recuperação de senha está simulada no modo de demonstração local, sem serviço de envio de e-mail. As demonstrações em vídeo e a adaptação deste texto ao template acadêmico são atividades de apresentação e documentação, não funcionalidades do produto.

## 5. Requisitos do sistema

A especificação detalhada está em [`../requirements.md`](../requirements.md). Os requisitos centrais são resumidos a seguir.

### 5.1 Requisitos funcionais

1. **Contas e fichas.** Cadastro com nome, e-mail e senha, seguido de ficha com orçamento, pets, tabagismo, organização, tolerância a visitas e informações complementares.
2. **Casas e busca.** Cadastro e configuração de residências, vagas, regras, preferências e disponibilidade para receber pedidos.
3. **Compatibilidade.** Pontuação calculada a partir de cinco critérios, em incrementos de cinco, sem resultado para ficha incompleta.
4. **Solicitação e votação.** Pedido de vaga, votos dos moradores e resolução conforme unanimidade ou maioria simples, com possibilidade de alterar o voto enquanto a solicitação permanece pendente.
5. **Entrada e mudança.** Boas-vindas para novos moradores e reserva de 72 horas para mudança de quem já mora em outra casa. Confirmação, recusa, retirada e expiração possuem estados distintos.
6. **Despesas.** Registro de valor, vencimento, credor e comprovante; rateio igualitário; divisão customizada em valores ou percentuais; decisão por votação; acompanhamento dos estados “Paguei”, “Recebi” e “Não recebi”.
7. **Recorrência.** Programação de despesas mensais entre os dias 1 e 31, respeitando o último dia de meses curtos.
8. **Tarefas.** Criação de tarefas fixas ou rotativas, com frequências semanais e quinzenais, fechamento do ciclo, atrasos, reabertura e troca temporária.
9. **Mercado.** Lista colaborativa com atribuição de compra, conclusão, reversão em até dez minutos e integração com o formulário de despesa.
10. **Pontos e histórico.** Registro de pontos por tarefas, pagamentos e compras elegíveis, com histórico de residência e sem classificação competitiva dos moradores.
11. **Administração.** Multi-administração da casa, sucessão do último administrador, remoção por votação e administração global das permissões.
12. **Dashboard e interface.** Apresentação das pendências da casa e navegação conforme sessão, ficha, estado de moradia e permissões.

### 5.2 Requisitos não funcionais

- **Plataforma.** API em Java 17 e Spring Boot 3.2, interface React/TypeScript, MySQL 8 e schema evoluído por Flyway. Testes da API e E2E podem utilizar H2 em modo de compatibilidade MySQL.
- **Arquitetura.** Separação entre camada HTTP, regras de negócio, persistência e interface. A API permanece a autoridade para regras e permissões.
- **Segurança.** Senhas armazenadas com BCrypt. JWT de acesso de curta duração, refresh token opaco rotativo, permissões e escopos. Biografia e alergias cifradas com AES-256-GCM.
- **Isolamento.** Recursos de convivência são validados em relação à casa do usuário. Acessos negados são representados por respostas HTTP e mensagens uniformes.
- **Usabilidade.** Interface responsiva, estados e ações identificados, controles acessíveis por teclado e suporte a movimento reduzido.
- **Verificação.** Testes unitários e integrados, testes de interface, caminhos E2E e jobs de CI para construção, interface e E2E.
- **Documentação.** README de execução, contrato de API, requisitos, esquema relacional, coleção Postman e migrações versionadas.

## 6. Arquitetura e tecnologias

O sistema separa interface e API. A interface React é servida pelo Vite durante o desenvolvimento. O proxy Vite encaminha chamadas de `/api` e `/oauth` para a API Spring Boot. A API implementa operações REST e persiste no MySQL. Flyway aplica as alterações versionadas ao schema antes de o Hibernate validar o mapeamento.

```mermaid
flowchart LR
    Pessoa[Visitante, candidato ou morador] --> SPA[Interface React e TypeScript]
    SPA -->|HTTP /api e /oauth| API[API REST Spring Boot]
    API --> Seguranca[JWT, refresh e permissões]
    API --> Servicos[Serviços e regras de negócio]
    Servicos --> JPA[Spring Data JPA e Hibernate]
    JPA --> DB[(MySQL 8)]
    Flyway[Flyway] --> DB
    SPA -. desenvolvimento .-> Proxy[Proxy Vite]
    Proxy -. encaminhamento .-> API
    Testes[Testes de integração e E2E] --> H2[(H2 em memória, modo MySQL)]
```

### 6.1 Tecnologias

| Camada | Tecnologias principais |
|---|---|
| Servidor | Java 17, Spring Boot 3.2, Spring Web, Spring Security, OAuth2 Resource Server |
| Persistência | Spring Data JPA, Hibernate, MySQL 8 e Flyway |
| Interface | React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router, TanStack Query e TanStack Table |
| Validação | Zod e React Hook Form |
| Testes do servidor | JUnit 5, Mockito, MockMvc, H2 e JaCoCo |
| Testes da interface | Vitest, Testing Library e MSW nos testes e no modo de demonstração |
| Testes integrados | Playwright/Chromium com API real e banco H2 isolado |
| API manual | Coleção Postman versionada no repositório |
| Automação | GitHub Actions com jobs `build`, `web` e `e2e` |

### 6.2 Organização da API

Os controllers recebem requisições HTTP e delegam aos serviços. Os serviços validam as regras de negócio e usam repositórios JPA para carregar ou alterar entidades. DTOs formam o contrato entre a API e a interface. O `GlobalExceptionHandler` converte erros conhecidos em respostas HTTP. `AppTime` concentra o tratamento temporal relevante a datas locais e instantes UTC.

### 6.3 Organização da interface

A interface agrupa rotas públicas, acesso, candidato, morador e administração. Clientes de API e schemas de validação ficam separados das telas. A sessão mantém o token de acesso em memória e renova a autenticação conforme o contrato do cookie de refresh. Os guards coordenam os estados de visitante, ficha incompleta, boas-vindas, moradia e permissões.

## 7. Modelo de dados

O modelo final possui 18 entidades JPA persistidas em 19 tabelas de domínio quando se conta a tabela associativa `user_permissions`. As entidades são distribuídas em quatro áreas:

| Área | Entidades |
|---|---|
| Acesso | `User`, `UserProfile`, `Permission`, `RefreshToken`, `PasswordResetToken` |
| Casa e match | `House`, `MatchRequest`, `MatchVote`, `HouseRemovalRequest`, `HouseRemovalVote` |
| Convivência | `Expense`, `ExpenseSplit`, `ExpenseSplitVote`, `Chore`, `ChoreSwap`, `Grocery` |
| Pontos e histórico | `PointLedgerEntry`, `ResidenceHistory` |

Usuários podem ter uma ficha de perfil e vincular-se a uma casa. Casas possuem membros, pedidos e votações. Despesas possuem parcelas e votos de divisão. Tarefas possuem ordem de rotação e trocas. A tabela associativa conecta usuários e permissões. O ledger registra créditos e estornos de pontos. O histórico registra os períodos de residência.

O diagrama entidade-relacionamento completo, o catálogo de colunas e as chaves estão em [`../database-schema.md`](../database-schema.md). Algumas relações, como identificadores de origem de créditos ou de recorrência, são referências interpretadas pela aplicação e não chaves estrangeiras declaradas pelo banco.

### 7.1 Evolução do schema

O Flyway mantém 13 versões, de V1 a V13. Elas introduzem usuários e casas, convivência, permissões, recuperação de senha, pontos, histórico, vagas e boas-vindas, remoções votadas, reserva de mudança, melhorias financeiras, ciclos e trocas de tarefas e dados de compra. O Hibernate valida o schema; as migrations são a fonte de criação e alteração das tabelas.

## 8. Fluxos e regras de negócio

### 8.1 Busca e entrada em uma casa

O candidato completa a ficha e consulta casas disponíveis. A aplicação apresenta a pontuação de compatibilidade e os detalhes da residência. O pedido passa a `PENDING`. Moradores elegíveis votam conforme `UNANIMITY` ou `MAJORITY`. Se o candidato ainda não mora em outra casa, a aceitação registra a entrada e ativa as boas-vindas. Caso já resida em outra casa, o sistema reserva a vaga por 72 horas e mantém o vínculo original até a confirmação da mudança.

### 8.2 Despesas e parcelas

Uma despesa inclui valor, vencimento e credor, além de um comprovante opcional. A divisão inicial é igualitária em centavos; o resíduo é atribuído de forma que as parcelas totalizem a despesa. A parcela do credor já é considerada paga e confirmada. Propostas posteriores podem ser fixas ou percentuais. Elas permanecem pendentes até obter aprovação segundo a regra da casa.

O sistema registra a declaração de pagamento de cada devedor e a confirmação do credor. Uma contestação reabre a parcela e desfaz os pontos correspondentes. Não há transferência financeira dentro da plataforma.

### 8.3 Tarefas

Tarefas podem ter responsáveis fixos ou integrar uma roda rotativa. Frequências determinam quantas conclusões são esperadas no ciclo, incluindo ciclos quinzenais. No fechamento semanal, tarefas pendentes podem ser registradas como atrasadas. A troca de tarefa exige a participação do responsável alvo e se aplica ao ciclo corrente.

### 8.4 Mercado e pontuação

Moradores registram os itens de que a casa precisa e podem atribuir a si mesmos a compra. Uma compra elegível feita por outro morador pode adicionar cinco pontos. O comprador pode desfazer a operação em até dez minutos, restaurando o estado permitido e estornando o crédito. Itens comprados podem iniciar uma despesa com o título e a descrição dos produtos preenchidos.

## 9. Segurança e autorização

A API combina permissões globais com escopos de acesso e validação contextual da casa. O client público da interface utiliza o escopo necessário para leitura e escrita. O client móvel de demonstração dispõe somente de leitura. O token de acesso é um JWT de curta duração. O refresh é opaco, rotativo, guardado em cookie `HttpOnly` e armazenado no banco como hash. A reutilização de um refresh já consumido revoga sua família.

Senhas são processadas com BCrypt. Biografia e alergias são protegidas por AES-256-GCM. O acesso a comprovantes depende de autorização na casa e na despesa. A autorização da API continua necessária mesmo quando a interface oculta uma rota ou ação.

## 10. Verificação e resultados

O repositório implementa testes unitários e de integração da API, testes automatizados da interface, uma matriz de autorização para as rotas da API e seis caminhos E2E em Chromium contra a aplicação real com H2. O workflow de CI define jobs para API, frontend e E2E.

Na verificação registrada para a ponta F13, o resultado foi de 784 testes da API aprovados, 336 testes web aprovados em 15 arquivos e 6 de 6 caminhos E2E aprovados. O gate de cobertura JaCoCo foi atendido em 141 classes, e o Checkstyle registrou zero violações. Esses números descrevem a verificação daquela ponta. Os jobs atuais de GitHub Actions e o estado da branch de documentação devem ser conferidos novamente no momento da entrega final.

Além dos testes automatizados, a coleção Postman contém 74 requisições organizadas em nove pastas e cobre 63 combinações únicas de método e caminho, incluindo 61 rotas `/api/**` e duas operações OAuth.

## 11. Entregáveis acadêmicos

| Entregável | Localização ou estado |
|---|---|
| Código-fonte completo | Repositório GitHub `maiocacedo/tds-projetofinal`, com API e SPA. |
| Documento de análise | Este rascunho, a ser adequado ao template da UTFPR e complementado conforme as orientações da disciplina. |
| Scripts de versionamento do banco | `src/main/resources/db/migration/`, versões Flyway V1–V13. |
| Testes dos endpoints | `NossoTeto.postman_collection.json`, com preparação descrita em `video-2-testes-e-debug.md`. |
| Vídeo 1 | Gravação ainda a ser realizada pelo autor usando o deck de `docs/apresentacao/`. |
| Vídeo 2 | Gravação ainda a ser realizada pelo autor usando o roteiro Postman e os fluxos de debug. |
| Vídeo 3 | Gravação ainda a ser realizada pelo autor seguindo a jornada demonstrativa e o seed da aplicação. |
| README de execução | README raiz; conferir a versão na `main`, pois a branch de documentação atualiza o roteiro do Collection Runner. |

## 12. Limitações e trabalhos futuros

A recuperação de senha de demonstração fornece o token de redefinição localmente. Uma implantação real requer um serviço de envio e configuração operacional de e-mail. A aplicação registra pagamentos declarados e recebidos, mas não liquida valores. A pontuação mede contribuições positivas e não procura ordenar moradores. A cobertura E2E está limitada aos seis caminhos automatizados, enquanto demonstrações completas podem percorrer telas e combinações adicionais.

Como trabalho futuro, podem ser avaliados o envio real de recuperação por e-mail, implantação de demonstração com configuração segura, testes de acessibilidade em navegadores adicionais e estudo de uso com moradores de residências compartilhadas.

## 13. Conclusão

Nosso Teto reúne o processo de busca por moradia e a coordenação de tarefas e contas em uma interface integrada. A votação mantém as decisões de entrada com os moradores. As regras de mudança preservam a moradia atual até a confirmação, e os recursos de convivência acompanham decisões e estados sem processar dinheiro. A separação entre a SPA, a API, a persistência e as permissões torna explícitas as responsabilidades de cada camada. Os testes e as migrations oferecem uma base verificável para a evolução do sistema.

## Referências técnicas do projeto

- Especificação de requisitos e casos de uso. [`../requirements.md`](../requirements.md).
- Modelo do banco de dados e migrações. [`../database-schema.md`](../database-schema.md).
- Contrato da API e matriz de autorização. [`../api-routes.md`](../api-routes.md).
- Design system da interface. [`../frontend/design-system.md`](../frontend/design-system.md).
- Código-fonte e migrations. [`../../src/main/`](../../src/main/) e [`../../src/main/resources/db/migration/`](../../src/main/resources/db/migration/).
- Repositório do projeto. [maiocacedo/tds-projetofinal](https://github.com/maiocacedo/tds-projetofinal).
