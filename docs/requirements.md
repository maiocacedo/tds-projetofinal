# Requisitos e casos de uso — Nosso Teto

O Nosso Teto reúne busca de moradia compartilhada e organização da convivência. A entrega inclui uma SPA React, uma API REST Spring Boot e migrações Flyway para o MySQL.

## Atores

| Ator | O que faz |
| --- | --- |
| Visitante | Consulta as páginas públicas, cria conta, entra ou solicita recuperação de senha. |
| Candidato | Mantém a ficha, explora casas e acompanha pedidos de vaga. Um morador também pode se candidatar a outra casa. |
| Morador | Participa dos votos e da convivência na própria casa, acompanha pontos e pode sair ou confirmar uma mudança. |
| Admin de casa | É um morador que pode configurar a casa, gerir os papéis dos membros, propor remoções e ajustar a roda de tarefas. |
| Admin de plataforma | Lista usuários e altera permissões globais. A autorização de plataforma e o papel de admin de casa são independentes. |

## Requisitos funcionais

### Perfil, casa e match

| ID | Comportamento |
| --- | --- |
| RF01 | Cadastrar conta com nome, e-mail único e senha; atualizar ficha com orçamento, pets, tabagismo, organização e tolerância a visitas, além de profissão, biografia, alergias e mobília. Os cinco primeiros campos da ficha determinam `profileComplete`. |
| RF02 | Criar e configurar casa com aluguel, preferências, regras, mobília, vagas e abertura para pedidos. A busca filtra por teto de aluguel, aceitação de pets e fumantes e lista casas abertas com vaga. |
| RF03 | Calcular compatibilidade de 0 a 100 em cinco critérios de até 20 pontos: orçamento, pets, tabagismo, organização e visitas. Organização e visitas perdem 5 pontos por nível de diferença. O resultado é nulo para ficha incompleta. |
| RF04 | Solicitar vaga em casa elegível, acompanhar a situação e desistir de pedido pendente. A SPA exige ficha completa para acessar a busca. A API exige casa aberta com vaga, diferente da casa atual, e ausência de pedido pendente ou reserva do mesmo usuário para o destino. |
| RF05 | Moradores atuais votam `APPROVE` ou `REJECT` e podem trocar o voto enquanto o pedido está pendente. A regra da casa, `UNANIMITY` ou `MAJORITY` (mais da metade dos elegíveis), determina a decisão. O aceite de quem está sem casa consome a vaga e registra a entrada. |
| RF06 | Após o aceite, deixar o novo morador manter ou cancelar os outros pedidos pendentes. Cancelar em lote altera esses pedidos para `CANCELLED`; desistência individual registra `WITHDRAWN`. |

### Despesas

| ID | Comportamento |
| --- | --- |
| RF07 | Lançar despesa com título, valor, vencimento, credor e comprovante opcional; listar despesas e consultar saldos. Edição e exclusão exigem que o ator seja o autor, ou admin da casa para despesa antiga sem autor registrado, e que nenhuma parcela de terceiro esteja paga. |
| RF08 | Dividir igualmente entre os moradores na criação, truncando em centavos e atribuindo o resíduo ao pagador. A parcela do credor já nasce paga e confirmada. |
| RF09 | Propor divisão em valores fixos que somem o total ou percentuais com tolerância de ±0,01 ponto percentual. Aceitar participação zero; no percentual, truncar a duas casas e atribuir o resíduo ao pagador ou à primeira participação positiva se o pagador tiver zero. |
| RF10 | Manter a divisão vigente durante `CUSTOM_PENDING`, aplicar os valores propostos ao atingir aprovação pela regra da casa e limpar a proposta se rejeitada. |
| RF11 | Permitir “Paguei” ao devedor, “Recebi” e “Não recebi” ao credor. A contestação reabre a parcela e estorna os pontos daquele pagamento. O registro acompanha obrigações entre pessoas. |

### Tarefas e mercado

| ID | Comportamento |
| --- | --- |
| RF12 | Criar tarefas fixas ou rotativas, com roda padrão por ordem de entrada (`joined_at`) e ajuste por admin. |
| RF13 | Disponibilizar frequências `ONCE`, `TWICE`, `THRICE`, `DAILY` (1, 2, 3 e 7 conclusões por semana) e `BIWEEKLY` (1 em duas semanas). Fechar a semana domingo à meia-noite em São Paulo ou por comando do admin, uma vez por semana. |
| RF14 | Contabilizar atrasos no fechamento e girar as tarefas rotativas elegíveis. O responsável pode desfazer a última conclusão; outro morador pode reabrir uma tarefa concluída. Duas atribuições rotativas da mesma casa podem ser trocadas temporariamente mediante aceite do responsável alvo. |
| RF15 | Manter lista colaborativa com inclusão, edição e exclusão conforme situação e autorização, exibindo pendências e compras dos últimos sete dias. |
| RF16 | Permitir ao morador assumir um item ou desistir da própria atribuição. |

### Funcionalidades da entrega final

| ID | Comportamento |
| --- | --- |
| RF17 | Solicitar recuperação com resposta 202 uniforme. Redefinir senha com token de uso único, prazo de validade e revogação dos refresh tokens. O modo de demonstração local devolve `demoToken` quando habilitado. |
| RF18 | No aceite de morador de outra casa, reservar a vaga por 72 h (`AWAITING_MOVE`) e manter o vínculo de origem até a confirmação. Confirmar antes do prazo muda o vínculo e o histórico na mesma transação. Recusa, retirada pelo admin do destino e expiração liberam a vaga. |
| RF19 | Exibir boas-vindas quando `pendingWelcome` estiver ativo. A confirmação preserva os demais pedidos pendentes; o cancelamento em lote também encerra as boas-vindas. |
| RF20 | Permitir múltiplos admins da casa. Impedir o rebaixamento do último admin e exigir um sucessor quando o último admin sai ou muda deixando outros moradores. |
| RF21 | Abrir, listar, votar e cancelar processos de remoção. O alvo fica fora do eleitorado, e a remoção segue a regra de votação da casa e a exigência de manter admin. |
| RF22 | Consultar pontos e tempo de residência. O ledger credita +20 por tarefa no prazo, +10 por pagamento no prazo e +5 por compra elegível, com estornos por origem e sem ranking. Registrar entrada e saída da casa no histórico. |
| RF23 | Programar despesas mensais para os dias 1–31, ajustando para o último dia de meses curtos. Gerar no máximo uma ocorrência por origem e mês e permitir pausar ou alterar o dia. |
| RF24 | Marcar compra e creditar +5 quando o item foi criado por outra pessoa. Permitir desfazer a própria compra em até dez minutos, restaurando a atribuição quando válida e estornando o crédito. O item comprado pode preencher uma nova despesa na SPA. |
| RF25 | Listar usuários e consultar as nove permissões globais; substituir as permissões do usuário com revogação dos refresh tokens. Impedir que o admin remova a própria `ROLE_ADMIN_USERS`. |
| RF26 | Exibir mural da casa com despesas, tarefas, atrasos, pontos do mês, mercado e pedidos. Navegar conforme sessão, boas-vindas, ficha, vínculo e permissões, com tela “Sem acesso” para rota sem permissão e exceção de onboarding na área de admin de plataforma. |

## Requisitos não funcionais

| ID | Critério |
| --- | --- |
| RNF01 | API Java 17 e Spring Boot, persistência JPA em MySQL 8 com schema Flyway e SPA React/TypeScript/Vite. Usar H2 em modo MySQL nos testes locais da API e E2E. |
| RNF02 | Executar os jobs `build` (Maven, JaCoCo e Checkstyle), `web` (lint, tipos, testes e build) e `e2e` (Chromium/Playwright contra API real em H2). |
| RNF03 | Cobrir regras com testes unitários e de integração, escopos e permissões com a matriz de autorização e jornadas da SPA com testes web e E2E. |
| RNF04 | Versionar o contrato de API, a coleção Postman e as migrações. O catálogo descreve métodos, corpos, status e permissões. |
| RNF05 | Adaptar a interface para celular e desktop, com foco visível, controles identificáveis e respeito à preferência por movimento reduzido. |
| RNF06 | Consolidar as pendências no endpoint de mural e usar cache de consultas na SPA. O projeto não define um SLA de latência. |
| RNF07 | Usar JWT de acesso com validade padrão de 15 min e refresh opaco rotativo. Para o client público, manter refresh em cookie `HttpOnly`/`SameSite=Strict` e access token em memória na SPA. Detectar reuso e revogar a família. O perfil `basic-security` oferece Basic Auth alternativo. |
| RNF08 | Verificar permissão global e escopo `read`/`write` conforme contrato, além de vínculo com a casa e papel exigido pelo recurso. Guardas da SPA controlam navegação; a API aplica a autorização. |
| RNF09 | Armazenar hash BCrypt das senhas e cifrar biografia e alergias com AES-256-GCM. Restringir acesso ao comprovante pela autorização da despesa na casa. |

## Casos de uso

| Caso | Caminho principal e guardas observáveis |
| --- | --- |
| UC01 · Encontrar moradia | Candidato completa a ficha, filtra casas, compara a compatibilidade e solicita vaga. O morador vota. No primeiro aceite, o candidato entra, vê boas-vindas e decide sobre os outros pedidos. Casa fechada ou sem vaga bloqueia o pedido. |
| UC02 · Registrar conta | Morador cria despesa com credor e comprovante, confere as parcelas iguais e marca a própria dívida como paga. O credor confirma ou contesta, reabrindo a parcela neste último caso. |
| UC03 · Alterar divisão | Morador registra divisão completa em R$ ou %. Os valores permanecem propostos até a aprovação; após quórum, as parcelas são atualizadas. |
| UC04 · Cumprir rotina | Morador conclui até a meta da frequência, pode desfazer a última conclusão e outro morador pode reabrir. Admin pode fechar a semana; fechamento repetido da mesma semana não gira a roda de novo. |
| UC05 · Mudar de casa | Morador pede vaga em outro endereço. Após o aceite, há uma reserva de 72 h. O morador confirma a tempo, indica sucessor se necessário e passa ao destino; recusa, retirada ou expiração mantém seu vínculo anterior. |
| UC06 · Recuperar senha | Visitante informa e-mail, recebe 202 e confirma com token válido, obtendo 204. Token inválido, expirado ou reapresentado retorna 400. O login seguinte usa a nova senha. |
| UC07 · Comprar item | Um morador cria o item e outro pode assumir, desistir ou comprar. Compra elegível aumenta pontos; o comprador pode desfazer em dez minutos e ver a reversão. |
| UC08 · Gerir casa | Admin promove e rebaixa membros ou abre votação de remoção. Os elegíveis decidem e o proponente pode cancelar processo aberto. Saída do último admin com moradores remanescentes requer sucessor. |
| UC09 · Administrar permissões | Admin de plataforma remove uma permissão de módulo. O usuário perde acesso após renovar a sessão por novo login, e a tentativa de renovar a sessão anterior falha. |
| UC10 · Trocar tarefa | O responsável propõe troca de duas tarefas rotativas da casa com responsáveis distintos. Apenas o alvo pode aceitar ou recusar. O aceite vale no ciclo vigente. |

## Fontes e evidências

- [Spec da entrega final](superpowers/specs/2026-11-26-entrega-final-frontend-e-api-design.md), [contrato da API](api-routes.md), [coleção Postman](../NossoTeto.postman_collection.json) e [esquema físico](database-schema.md).
- [Serviços da API](../src/main/java/com/nossoteto/service), [guardas da SPA](../web/src/routes/guards.tsx) e [paths e permissões de rota](../web/src/routes/paths.ts).
- [Workflow de CI](../.github/workflows/ci.yml), [matriz de autorização](../src/test/java/com/nossoteto/integration/AuthorizationMatrixIntegrationTest.java), [testes de integração](../src/test/java/com/nossoteto/integration) e [jornadas E2E](../web/e2e/golden-paths.spec.ts).
