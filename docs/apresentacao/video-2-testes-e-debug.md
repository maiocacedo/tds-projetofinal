# Vídeo 2 — Testes e debug da API

A coleção versionada tem **74 requisições salvas em 9 pastas**, correspondentes a **63 rotas** únicas por método e caminho (61 em `/api/**` e 2 de OAuth: `POST /oauth/token` e `DELETE /oauth/token/revoke`). A numeração abaixo é a da coleção. As chamadas de preparação repetem rotas existentes e ficam fora dessa contagem. [Coleção Postman](../../NossoTeto.postman_collection.json) · [Contrato da API](../api-routes.md)

## Preparar o ambiente

Suba a API na raiz do worktree, sem importar o `.env` do checkout principal. Reserve a porta 18080 para o Vídeo 2 e use a mesma instância tanto para a coleção quanto para a preparação de suas fixtures. Pare a API e reinicie para obter banco novo nas sessões independentes. Confira no log o perfil `e2e`, as duas conexões em `jdbc:h2:mem:nossoteto_video2` e o Flyway em V13.

```powershell
$demoDb = 'jdbc:h2:mem:nossoteto_video2;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE'
$demoArgs = "--server.address=127.0.0.1 --server.port=18080 --spring.datasource.url=$demoDb --spring.datasource.driver-class-name=org.h2.Driver --spring.datasource.username=sa --spring.datasource.password= --spring.flyway.url=$demoDb --spring.flyway.user=sa --spring.flyway.password= --app.upload.dir=target/video2-uploads --app.auth.demo-password-reset=true"
mvn -B -Pe2e spring-boot:run '-Dspring-boot.run.profiles=e2e' "-Dspring-boot.run.arguments=$demoArgs"
```

Importe a coleção no Postman e use `baseUrl=http://localhost:18080` em todos os requests da sessão. Use o cookie jar para o host escolhido. Preencha `clientId=nosso-teto-web`, `mobileClientId=nosso-teto-mobile`, `mobileClientSecret=mobile-e2e-secret`, `adminEmail=admin@e2e.local` e `adminPassword=admin-e2e-pass` conforme o [perfil de teste](../../src/e2e/resources/application-e2e.properties). Os valores são exclusivos do ambiente descartável.

- O bearer herdado `token` é de Caio (`caio@nossoteto.com`, senha inicial `senha12345`). `candidateToken` é de Ana (`ana@nossoteto.com`, senha `senha12345` antes do reset e `novaSenha12345` depois). `adminToken` é do admin de plataforma e `mobileToken` é o acesso de leitura de Caio.
- Para login de outro ator, copie 1.2 localmente, troque `username`/`password` e remova o script que sobrescreve `token` e `userId`. Guarde o bearer e os IDs apenas na sessão local. Em cópias de outros requests, substitua explicitamente os IDs locais e o bearer conforme a tabela. Os nomes nas chaves de rota (`{{houseId}}` e similares) são variáveis do Postman.
- Ao alternar logins no mesmo host, o cookie público passa a pertencer ao último login/refresh público. Bearers por ator continuam independentes. Refazer o login do ator antes de testar sua sessão por cookie; renovar os bearers quando perto de expirar. Limpe o cookie jar ao reiniciar o banco. Use a coleção importada e cópias locais, sem exportar tokens ou persistir alterações na coleção versionada.

## Ordem de gravação e preparação

1. **Cadastre e autentique.** Execute 1.1–1.6, refaça 1.4 com a nova senha de Ana e execute 2.1–2.4. Exija 204 em 1.6 nesta gravação. O 400 que o script de 1.6 também admite corresponde a token ausente ou inválido e não demonstra o reset bem-sucedido.
2. **Crie a casa principal.** Rode 3.1–3.4. Guarde o `houseId` da República Sol Nascente e mantenha Caio como seu admin. Prepare os destinos auxiliares abaixo. Antes de aceitar Ana na principal, crie um pedido pendente de Ana para Dália com cópia de 4.1, guardando o ID fora de `matchRequestId`. Rode 4.1–4.4 para a casa principal. Confirme `pendingWelcome=true` de Ana com cópia de 2.3 e rode **2.5 antes de 4.5**, pois cancelar em lote também limpa boas-vindas. Rode 4.5 e confirme que o pedido de Dália foi cancelado. Abra outro pedido para Cedro, guarde o ID em `matchRequestId` e rode 4.6.
3. **Gerencie os membros.** Rode 3.5–3.9. Em 3.8, Caio vota `REJECT` para manter Ana na casa. Abra novo processo para demonstrar 3.9. Reserve 3.10 para o final. A ordem numérica simples tenta 3.5 antes do aceite de Ana, e o serviço devolve 404 por ela ainda não ser membro.
4. **Use uma reserva independente para cada saída.** Rode 4.7 com Marina e Bruno, 4.8 com Ana e Rafael, e 4.9 com Ana e Helena. Abra um pedido novo para cada destino e aplique voto `APPROVE` do respectivo anfitrião. Confira `AWAITING_MOVE`, `moveDeadline` e vaga reservada antes da ação e confira estado e casa após a ação. Atualize `moveRequestId` pelo ID de cada pedido. Mantenha o `houseId` da Sol Nascente nas variáveis principais.
5. **Rode o financeiro.** Use 5.1–5.12 na principal. Em 5.1 substitua a data salva por amanhã em São Paulo (`YYYY-MM-DD`), mantendo os demais campos e o anexo. Exemplo para obter a data no PowerShell.

   ```powershell
   [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::UtcNow, 'E. South America Standard Time').AddDays(1).ToString('yyyy-MM-dd')
   ```

   Recapture `splitId` em 5.4 pela parcela cujo `userId` é `candidateId`. Em 5.7 são dois votos de aprovação em sequência. Observe a variação de pontos de Ana após 5.8 e 5.10. Se 5.12 retornar 409 por pagamento de terceiro, crie uma despesa limpa como Caio com título `Conta para exclusão`, `totalAmount:20`, `dueDate` igual à anterior e `paidById` de Caio. Execute a cópia de 5.12 com o ID limpo e registre a mudança na tomada.
6. **Rode tarefas.** Em 6.4 complete a mesma tarefa duas vezes. Após 6.5, complete-a de novo antes de 6.6. Depois de 6.10, crie o segundo par com cópias de 6.1/6.2, ambas `ROTATIONAL` e `ONCE`: `Varrer corredor` atribuída a Caio e `Organizar armário` a Ana. Proponha 6.8 com esses dois IDs, use o novo `choreSwapId` para 6.11 e, depois da recusa, Ana conclui `Organizar armário` com cópia de 6.4. Feche com 6.12 como Caio e confira os +20 de Ana, a troca temporária limpa e a roda. Mantenha o ensaio na mesma semana ISO, sem fechamento manual anterior.
7. **Rode mercado e mural.** Execute 7.1–7.8. Confira o saldo de Ana antes/depois de 7.6–7.7. Faça o desfazer em menos de dez minutos. Grave 8.1 com Caio ainda vinculado.
8. **Rode segurança e finalize a casa.** Reautentique Caio em 1.2 para 9.1; use o bearer mobile de 9.3 em 9.4. As negativas intencionais são 9.2 **401**, 9.4 **403**, 9.5 **400** e 9.6 **401**. Após 9.7–9.9, faça 1.4 com a nova senha para deixar o cookie de Ana no jar. Envie 9.10 com o bearer do admin já salvo, sem trocar o cookie. Use cópia local de 9.1 sem script de sucesso para comprovar 400 `invalid_grant` no refresh de Ana. Faça 1.4 novamente e consulte o mercado como Ana para comprovar o 403 sem a permissão. Faça 9.7 de novo para revogar a sessão do admin em 9.11 e verifique o 204. Por último, use o bearer de Caio (renove se necessário) em 3.10 e confira em /me que Ana virou admin e Caio saiu.

### Destinos auxiliares

Execute `node docs/apresentacao/demo/seed.mjs video2-match` uma vez na API do ensaio. O script usa `127.0.0.1:18080` e imprime os IDs para a sessão. No Postman, faça login no mesmo host que já adotou, com a senha `NossoTetoDemo2026!` de `marina@demo.local` e `bruno@demo.local`. Marina parte da Casa Ipê Debug (Luiza é admin), Bruno é o único eleitor de Jabuticaba Debug e o pedido de 4.7 será o primeiro de Marina para lá.

Crie Rafael (`rafael-v2@nossoteto.com`) e Helena (`helena-v2@nossoteto.com`), ambos com `senha12345`, com cópias de 1.1 e login conforme acima. Complete as fichas usando o corpo de 2.1. Crie **Casa Cedro V2** como Rafael e **Casa Dália V2** como Helena com cópias de 3.1, alterando `name`, `votingRule:"UNANIMITY"` e `vacancies:1`, mantendo `isAcceptingMatches:true`. Guarde os IDs individuais de cada casa. Pedidos cancelados ou retirados anteriormente permitem um pedido novo no mesmo destino; use o novo ID antes de votar como anfitrião para 4.8/4.9. A vaga do destino deve voltar a 1 após cada recusa ou retirada.

## Mapa das 74 requisições

### 1. Autenticacao (OAuth 2 e Recuperacao de Senha)

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 1.1 | `POST` | `/api/auth/register` | Público | Banco novo; cadastra Caio e salva `userId`. | 201, conta criada. |
| 1.2 | `POST` | `/oauth/token` | Caio via grant | Após 1.1; e-mail de Caio e senha inicial, sem Basic. | 200, `token` e cookie público. |
| 1.3 | `POST` | `/api/auth/register` | Público | Cadastra Ana e salva `candidateId`. | 201, conta criada. |
| 1.4 | `POST` | `/oauth/token` | Ana via grant | Após 1.3; senha inicial na primeira vez, nova senha após 1.6. | 200, `candidateToken` e cookie de Ana. |
| 1.5 | `POST` | `/api/auth/password-reset` | Público | E-mail de Ana e modo demo ligado. | 202, salva `demoResetToken`. |
| 1.6 | `POST` | `/api/auth/password-reset/confirm` | Público | Token de 1.5 e `newPassword: novaSenha12345`. | 204, token consumido e refresh anterior revogado. |

### 2. Usuarios, Perfis e Pontos

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 2.1 | `PUT` | `/api/users/me/profile` | Caio | `token` de 1.2; enviar ficha salva. | 200, ficha preenchida. |
| 2.2 | `PUT` | `/api/users/me/profile` | Ana | `candidateToken` do login pós-reset; enviar ficha salva. | 200, ficha preenchida. |
| 2.3 | `GET` | `/api/users/me` | Caio | Após 2.1 e antes de criar casa. | 200, `profileComplete=true`, sem casa. |
| 2.4 | `GET` | `/api/users/me/points` | Caio | Após 1.2; use uma cópia com Ana para medir os pontos nos fluxos seguintes. | 200, saldo e histórico iniciais vazios de créditos. |
| 2.5 | `POST` | `/api/users/me/welcome-ack` | Ana | Imediatamente após 4.4 principal; verificar `pendingWelcome` em /me antes e depois. | 204, `pendingWelcome=false`. |

### 3. Casas, Vagas, Admins e Remocao por Votacao

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 3.1 | `POST` | `/api/houses` | Caio | Ainda sem casa; corpo salvo (maioria, duas vagas). | 201, `houseId`, Caio admin. |
| 3.2 | `GET` | `/api/houses?maxRent=1500&allowsPets=true&allowsSmokers=false` | Ana | Ficha de 2.2 e casa aberta de 3.1. | 200, Sol Nascente incluída, com compatibilidade. |
| 3.3 | `GET` | `/api/houses/{{houseId}}` | Caio | `houseId` de 3.1; Caio é membro. | 200, detalhes, vagas e membros. |
| 3.4 | `PUT` | `/api/houses/{{houseId}}` | Caio | `houseId`, corpo salvo após 3.1. | 200, regras alteradas, duas vagas e aberta. |
| 3.5 | `PUT` | `/api/houses/{{houseId}}/members/{{candidateId}}/admin` | Caio | Depois de 4.4; `candidateId` é membro. Primeiro `isAdmin:true`, depois repetir com `false`. | 200 nas duas, Ana promovida e em seguida rebaixada. |
| 3.6 | `POST` | `/api/houses/{{houseId}}/removals` | Caio | Ana moradora; `candidateId` como alvo. | 201, `OPEN`, salva `removalId`. |
| 3.7 | `GET` | `/api/houses/{{houseId}}/removals` | Caio | Processo de 3.6 ainda aberto. | 200, processo listado, um eleitor e alvo Ana. |
| 3.8 | `POST` | `/api/houses/{{houseId}}/removals/{{removalId}}/vote` | Caio | `removalId`; substituir corpo por `{"vote":"REJECT"}`. | 200, `REJECTED`, mantém Ana. |
| 3.9 | `DELETE` | `/api/houses/{{houseId}}/removals/{{removalId}}` | Caio | Reabrir com cópia de 3.6 e salvar o ID novo. | 204, novo processo cancelado. |
| 3.10 | `POST` | `/api/houses/{{houseId}}/leave` | Caio | Depois da pasta 9; Caio é último admin e `newAdminId=candidateId`. | 204, Caio sem casa e Ana admin. |

### 4. Match, Votacao e Mudanca de Casa (72h)

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 4.1 | `POST` | `/api/matches/requests` | Ana | `houseId` principal na tomada; depois clonar com destinos auxiliares. | 201, `PENDING`, salva `matchRequestId`. |
| 4.2 | `GET` | `/api/matches/requests/mine` | Ana | Pedido principal aberto; executar de novo com o solicitante de cada reserva. | 200, pedido e estado por ID. |
| 4.3 | `GET` | `/api/houses/{{houseId}}/matches` | Caio | Caio mora em `houseId` e o pedido de 4.1 está aberto. | 200, pedido de Ana listado. |
| 4.4 | `POST` | `/api/matches/requests/{{matchRequestId}}/vote` | Caio | `matchRequestId` principal; corpo `APPROVE`. Nos auxiliares, usar o anfitrião do destino. | 200, principal `ACCEPTED`, Ana entra; pedidos auxiliares aprovados de moradores ficam `AWAITING_MOVE`. |
| 4.5 | `POST` | `/api/matches/requests/cancel-others` | Ana | Pedido auxiliar Dália pendente e 2.5 concluído. | 200, `cancelledCount=1`; pedido Dália `CANCELLED`. |
| 4.6 | `DELETE` | `/api/matches/requests/{{matchRequestId}}` | Ana | Abrir novo pedido em Cedro e apontar `matchRequestId` para ele. | 204, `WITHDRAWN` em 4.2. |
| 4.7 | `POST` | `/api/matches/requests/{{moveRequestId}}/confirm-move` | Marina | Cópia local com bearer de Marina e ID da reserva Jabuticaba em `moveRequestId`; corpo `{}`. | 200, /me no destino; 4.2 mostra `ACCEPTED`. |
| 4.8 | `POST` | `/api/matches/requests/{{moveRequestId}}/decline-move` | Ana | `moveRequestId` da nova reserva Cedro. | 204, vaga devolvida e `WITHDRAWN` em 4.2. |
| 4.9 | `POST` | `/api/matches/requests/{{moveRequestId}}/retract` | Helena | Cópia com bearer da admin da casa Dália e `moveRequestId` da nova reserva dali. | 204, vaga devolvida, `CANCELLED` em 4.2 de Ana. |

### 5. Financeiro (Despesas e Recorrencia)

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 5.1 | `POST` | `/api/houses/{{houseId}}/expenses` | Caio | Casa principal com dois membros; data de amanhã no corpo e `paidById=userId`. | 201, R$ 1.200,00, comprovante, recorrência e duas parcelas; salva `expenseId`. |
| 5.2 | `GET` | `/api/houses/{{houseId}}/expenses` | Caio | `houseId`, após 5.1. | 200, credor Caio, `EQUAL`, parcelas de R$ 600,00. |
| 5.3 | `GET` | `/api/houses/{{houseId}}/expenses/summary` | Caio | Após 5.1, antes dos pagamentos. | 200, R$ 600,00 de Ana em `owedToMe`. |
| 5.4 | `PUT` | `/api/houses/{{houseId}}/expenses/{{expenseId}}` | Caio | `expenseId`, nenhum pagamento de terceiro; enviar total 1250; salvar `splitId` de Ana da resposta. | 200, R$ 1.250,00 e parcelas de R$ 625,00. |
| 5.5 | `GET` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/attachment` | Caio | `expenseId` com comprovante de 5.1. | 200, bytes do comprovante em `application/octet-stream`. |
| 5.6 | `POST` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/propose-split` | Caio | `userId` e `candidateId` são os dois participantes; corpo `AMOUNT` de 750 e 500. | 200, `CUSTOM_PENDING`, mantém valores vigentes. |
| 5.7 | `POST` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/vote-split` | Caio e Ana | `expenseId` com proposta; votar `APPROVE` como Caio e repetir em cópia com Ana. | 200 em ambos; primeiro `CUSTOM_PENDING`, depois `CUSTOM_APPROVED` (R$ 750,00 + R$ 500,00). |
| 5.8 | `PUT` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/pay` | Ana | Após 5.7, no prazo; `expenseId` e `candidateToken`. | 200, parcela de Ana paga, +10. |
| 5.9 | `PUT` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/splits/{{splitId}}/confirm-received` | Caio | Credor; `expenseId` e `splitId` de Ana, paga. | 200, `receivedConfirmedAt` preenchido. |
| 5.10 | `PUT` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/splits/{{splitId}}/not-received` | Caio | Mesmo `expenseId` e `splitId`. | 200, parcela reaberta, crédito de Ana removido. |
| 5.11 | `PUT` | `/api/houses/{{houseId}}/expenses/{{expenseId}}/recurrence` | Caio | Despesa original; corpo `active:false, day:15`. | 200, recorrência pausada, dia 15. |
| 5.12 | `DELETE` | `/api/houses/{{houseId}}/expenses/{{expenseId}}` | Caio | Excluir a despesa após 5.10; se houver 409 por pagamento, usar a despesa limpa preparada abaixo. | 204, despesa excluída. |

### 6. Tarefas Domesticas

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 6.1 | `POST` | `/api/houses/{{houseId}}/chores` | Caio | Casa principal, corpo salvo `TWICE` sem assignee; responsável inicial Caio. | 201, salva `choreId`, roda por entrada. |
| 6.2 | `POST` | `/api/houses/{{houseId}}/chores` | Caio | Casa principal, corpo salvo `ONCE` com `assigneeId=candidateId`. | 201, salva `secondChoreId`, responsável Ana. |
| 6.3 | `GET` | `/api/houses/{{houseId}}/chores` | Caio | Depois das duas criações. | 200, ambas na lista, responsáveis diferentes. |
| 6.4 | `PUT` | `/api/houses/{{houseId}}/chores/{{choreId}}/complete` | Caio | `choreId`, é o responsável efetivo; executar duas vezes. | 200 em ambas, 1/2 e depois 2/2 `COMPLETED`. |
| 6.5 | `PUT` | `/api/houses/{{houseId}}/chores/{{choreId}}/uncomplete` | Caio | `choreId` concluída em 6.4. | 200, 1/2; repetir 6.4 para repor 2/2. |
| 6.6 | `PUT` | `/api/houses/{{houseId}}/chores/{{choreId}}/reopen` | Ana | `choreId` completa e Ana não é a responsável. | 200, `DELAYED` e dados da reabertura. |
| 6.7 | `PUT` | `/api/houses/{{houseId}}/chores/{{choreId}}/rotation` | Caio | Admin; `choreId` e ordem `[userId,candidateId]`. | 200, roda aplicada. |
| 6.8 | `POST` | `/api/houses/{{houseId}}/chores/{{choreId}}/swaps` | Caio | `choreId` de Caio e `secondChoreId` de Ana; repetir também com o par novo para 6.11. | 201, `PENDING`, salva o `choreSwapId` de cada par. |
| 6.9 | `GET` | `/api/houses/{{houseId}}/chores/swaps` | Caio | Primeira troca pendente. | 200, troca de 6.8 listada. |
| 6.10 | `PUT` | `/api/houses/{{houseId}}/chores/swaps/{{choreSwapId}}/accept` | Ana | Alvo do primeiro `choreSwapId`. | 200, `ACCEPTED`, responsáveis temporários. |
| 6.11 | `PUT` | `/api/houses/{{houseId}}/chores/swaps/{{choreSwapId}}/reject` | Ana | Alvo do segundo `choreSwapId` (novo par). | 200, `REJECTED`, preserva responsáveis. |
| 6.12 | `POST` | `/api/houses/{{houseId}}/chores/rotate` | Caio | Admin; ciclo aberto; Ana concluiu a tarefa ONCE limpa do segundo par. | 200, fecha a semana, gira tarefas elegíveis e credita +20 para Ana. |

### 7. Mercado

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 7.1 | `POST` | `/api/houses/{{houseId}}/groceries` | Caio | `houseId` principal; corpo salvo para Café. | 201, pendente, salva `groceryId`. |
| 7.2 | `GET` | `/api/houses/{{houseId}}/groceries` | Caio | Após 7.1. | 200, item aparece na lista. |
| 7.3 | `PUT` | `/api/houses/{{houseId}}/groceries/{{groceryId}}` | Caio | `groceryId` pendente; corpo salvo. | 200, nome e quantidade atualizados. |
| 7.4 | `PUT` | `/api/houses/{{houseId}}/groceries/{{groceryId}}/assign` | Ana | Item livre de 7.1, `groceryId`. | 200, Ana responsável. |
| 7.5 | `DELETE` | `/api/houses/{{houseId}}/groceries/{{groceryId}}/assign` | Ana | Item atribuído a ela em 7.4. | 200, item livre. |
| 7.6 | `PUT` | `/api/houses/{{houseId}}/groceries/{{groceryId}}/purchase` | Ana | Item de Caio ainda pendente, mesmo `groceryId`. | 200, comprador Ana, crédito +5. |
| 7.7 | `PUT` | `/api/houses/{{houseId}}/groceries/{{groceryId}}/unpurchase` | Ana | Mesmo ID e compradora, em até dez minutos. | 200, volta a pendente e livre, estorna +5. |
| 7.8 | `DELETE` | `/api/houses/{{houseId}}/groceries/{{groceryId}}` | Caio | `groceryId` pendente novamente após 7.7. | 204, excluído. |

### 8. Dashboard da Casa

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 8.1 | `GET` | `/api/houses/{{houseId}}/dashboard` | Caio | `houseId` com os dois membros, antes de 3.10. | 200, mural consolidado. |

### 9. Administracao e Seguranca (OAuth 2)

| Item | Método | Rota | Ator | Variáveis e dependências | Resultado esperado |
| --- | --- | --- | --- | --- | --- |
| 9.1 | `POST` | `/oauth/token` | Caio via cookie | Refazer 1.2 imediatamente antes; usar `clientId` público e cookie de Caio. | 200, cookie rotacionado e `token` atualizado. |
| 9.2 | `GET` | `/api/users/me` | Público | `No Auth`, sem bearer. | 401 esperado. |
| 9.3 | `POST` | `/oauth/token` | Caio via mobile | Basic de `mobileClientId`/`mobileClientSecret`, senha de Caio no formulário. | 200, apenas `read`, salva `mobileToken`. |
| 9.4 | `POST` | `/api/houses/{{houseId}}/groceries` | Caio via mobile | `mobileToken` e `houseId` com vínculo ativo. | 403 esperado por falta de `write`. |
| 9.5 | `POST` | `/oauth/token` | Caio via mobile | Cliente confidencial correto, formulário com `scope=write`. | 400 `invalid_scope` esperado. |
| 9.6 | `POST` | `/oauth/token` | Caio via cliente público em Basic | Request salvo usa Basic com `clientId` público. | 401 `invalid_client` esperado. |
| 9.7 | `POST` | `/oauth/token` | Admin de plataforma via grant | `adminEmail` e `adminPassword` do E2E. | 200, salva `adminToken`. |
| 9.8 | `GET` | `/api/admin/users` | Admin de plataforma | `adminToken`, logins e casa já preparados. | 200, Caio e Ana com `houseName`. |
| 9.9 | `GET` | `/api/admin/permissions` | Admin de plataforma | `adminToken`. | 200, nove permissões. |
| 9.10 | `PUT` | `/api/admin/users/{{candidateId}}/permissions` | Admin de plataforma | `adminToken` + `candidateId`; Ana relogada antes da edição para obter seu refresh. | 200, permissões de Ana sem Mercado; seu cookie anterior falha no refresh. |
| 9.11 | `DELETE` | `/oauth/token/revoke` | Admin de plataforma via cookie | Refazer 9.7 para gravar cookie da sessão a revogar; `clientId` no formulário. | 204, cookie limpo e família revogada. |

## Debug 1 — Match e reserva de mudança

1. Reinicie a API com banco novo usando o comando anterior acrescido do argumento JVM abaixo. Na IDE conecte o debugger Java remoto em `127.0.0.1:5005`. Inicie a preparação ainda sem breakpoints ativos; o seed também usa a votação normal da API.

   ```powershell
   mvn -B -Pe2e spring-boot:run '-Dspring-boot.run.profiles=e2e' "-Dspring-boot.run.arguments=$demoArgs" '-Dspring-boot.run.jvmArguments=-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:5005'
   ```

2. Rode `node docs/apresentacao/demo/seed.mjs video2-match`. Use os IDs emitidos, autentique Marina e Bruno conforme a preparação anterior e confirme `GET /api/users/me` de Marina na Casa Ipê Debug.
3. Marina envia `POST /api/matches/requests` com `{"houseId":"<id de Jabuticaba Debug>"}` (201, `PENDING`). Bruno envia `POST /api/matches/requests/<id>/vote` com `{"vote":"APPROVE"}` (200, `AWAITING_MOVE`). Marina consulta `GET /api/matches/requests/mine` e confere prazo UTC, ainda morando na origem.
4. Marina envia `POST /api/matches/requests/<id>/confirm-move` com `{}` (200). Ela não é admin da origem; Luiza permanece responsável. Confirme Jabuticaba em `GET /api/users/me` e `ACCEPTED` em `GET /api/matches/requests/mine`. No debugger, acompanhe a saída/entrada registradas no histórico na mesma transação.

| Breakpoint em [MatchService.java](../../src/main/java/com/nossoteto/service/MatchService.java) (base `0c0a6eb`) | Inspecionar |
| --- | --- |
| `voteOnMatchRequest`, 278, 284, 316, 337 | IDs das casas em ordem crescente, locks de casas e residentes, leitura com lock da solicitação e votos. |
| `voteOnMatchRequest`, 344; `reserveMove`, 412–415 | `VotingEvaluator.evaluate` com o eleitor Bruno; vaga decrementada, `moveDeadline = AppTime.nowUtc(clock).plusHours(72)`, Marina ainda na origem. |
| `confirmMove`, 499, 502, 534 | Locks de casas, usuário e reservas; revalidação sob lock. |
| `confirmMove`, 553, 557, 564–568, 577 | Saída pelo serviço de membresia (inclui histórico), transição `ACCEPTED`, vínculo novo, registro de entrada e DTO atualizado. |

## Debug 2 — Proposta e votação de divisão customizada

1. Pare a API e reinicie com o mesmo comando JDWP em H2 novo. Com breakpoints desativados, rode `node docs/apresentacao/demo/seed.mjs video2-despesa`. Use os IDs emitidos da Jabuticaba Financeiro (unanimidade), dos moradores Bruno e Luiza e da despesa `Internet — debug`, R$ 100,01, vencimento amanhã em São Paulo, credor Bruno. Autentique `bruno@demo.local` e `luiza@demo.local` com `NossoTetoDemo2026!`. Confira `EQUAL` e duas parcelas sem pagamento de terceiros: Bruno R$ 50,01 (paga e confirmada na criação) e Luiza R$ 50,00.
2. Como Bruno, envie `POST /api/houses/<casa>/expenses/<despesa>/propose-split` com o corpo abaixo. Observe `CUSTOM_PENDING` e os valores vigentes preservados na resposta 200.

   ```json
   {
     "splitMode": "PERCENTAGE",
     "splits": [
       {"userId": "<bruno>", "amountOrPercentage": 33.33},
       {"userId": "<luiza>", "amountOrPercentage": 66.66}
     ]
   }
   ```

3. Envie `POST /api/houses/<casa>/expenses/<despesa>/vote-split` com `{"vote":"APPROVE"}` de Bruno, depois de Luiza. O primeiro 200 conserva `CUSTOM_PENDING`; o segundo 200 aplica `CUSTOM_APPROVED`. Confirme em `GET /api/houses/<casa>/expenses` as parcelas R$ 33,35 e R$ 66,66, total R$ 100,01.

| Breakpoint em [ExpenseService.java](../../src/main/java/com/nossoteto/service/ExpenseService.java) (base `0c0a6eb`) | Inspecionar |
| --- | --- |
| `proposeCustomSplit`, 239 e 250 | Modo escolhido, soma percentual `BigDecimal` de 99,99 e tolerância de ±0,01 ponto percentual. |
| `proposeCustomSplit`, 258–266 | Conversão com `RoundingMode.DOWN`, R$ 33,33 e R$ 66,66, sobra de R$ 0,02. |
| `proposeCustomSplit`, 272–286 | O credor absorve os centavos (R$ 33,35); quando tem 0%, a primeira participação positiva absorve. |
| `proposeCustomSplit`, 321–329 | Comparar `proposedAmountDue` e `amountDue`; muda apenas a proposta e o estado. |
| `voteOnCustomSplit`, 368–379 | Comparar os dois votos, quórum em unanimidade e aplicação de valores só na aprovação. |

Use os símbolos para reposicionar os breakpoints caso as linhas mudem. Enquanto o debugger estiver pausado, deixe o request aberto e retome a JVM para receber a resposta do Postman.

## Registro do ensaio

Marque as 74 linhas da abertura e das pastas pelos respectivos status esperados, incluindo os quatro testes negativos salvos na pasta 9. Registre separadamente as chamadas auxiliares e as duas sessões de debug. Para repetir uma ação que consumiu estado, use um novo recurso equivalente ou reinicie o H2 e repita a preparação do bloco. Anote o total de requisições realmente executadas, qualquer divergência e a configuração usada.
