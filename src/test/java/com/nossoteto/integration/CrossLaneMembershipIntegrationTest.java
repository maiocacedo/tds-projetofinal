package com.nossoteto.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nossoteto.model.ResidenceHistory;
import com.nossoteto.model.User;
import com.nossoteto.repository.ResidenceHistoryRepository;
import com.nossoteto.repository.UserRepository;
import com.nossoteto.support.TestTokens;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class CrossLaneMembershipIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private UserRepository userRepository;
    @Autowired private ResidenceHistoryRepository residenceHistoryRepository;

    private String registerUser(String name) throws Exception {
        String email = "crosslane-" + UUID.randomUUID() + "@nossoteto.com";
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\",\"email\":\"" + email
                                + "\",\"password\":\"senhaSegura123\"}"))
                .andExpect(status().isCreated());
        return userRepository.findByEmail(email).orElseThrow().getId();
    }

    private String createHouse(String adminId, String name, String votingRule, int vacancies) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/houses")
                        .with(TestTokens.jwtForUser(adminId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\",\"votingRule\":\"" + votingRule
                                + "\",\"vacancies\":" + vacancies + ",\"isAcceptingMatches\":true}"))
                .andExpect(status().isCreated())
                .andReturn();
        return json(result).get("id").asText();
    }

    private void addResidentWithHistory(String userId, String houseId, LocalDateTime joinedAt) {
        User user = userRepository.findById(userId).orElseThrow();
        user.setHouseId(houseId);
        user.setIsHouseAdmin(false);
        userRepository.save(user);

        ResidenceHistory history = new ResidenceHistory();
        history.setId(UUID.randomUUID().toString());
        history.setUserId(userId);
        history.setHouseId(houseId);
        history.setJoinedAt(joinedAt);
        history.setLeftAt(null);
        residenceHistoryRepository.save(history);
    }

    private String createChore(String actorId, String houseId, String description,
                               String assigneeId, List<String> rotationOrder) throws Exception {
        StringBuilder body = new StringBuilder();
        body.append("{\"description\":\"").append(description)
                .append("\",\"choreType\":\"ROTATIONAL\",\"frequency\":\"ONCE\"");
        if (assigneeId != null) {
            body.append(",\"assigneeId\":\"").append(assigneeId).append("\"");
        }
        if (rotationOrder != null) {
            body.append(",\"rotationOrder\":").append(toJsonArray(rotationOrder));
        }
        body.append("}");
        MvcResult result = mockMvc.perform(post("/api/houses/" + houseId + "/chores")
                        .with(TestTokens.jwtForUser(actorId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body.toString()))
                .andExpect(status().isCreated())
                .andReturn();
        return json(result).get("id").asText();
    }

    private String proposeSwap(String actorId, String houseId, String choreId, String targetChoreId)
            throws Exception {
        MvcResult result = mockMvc.perform(post("/api/houses/" + houseId + "/chores/" + choreId + "/swaps")
                        .with(TestTokens.jwtForUser(actorId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetChoreId\":\"" + targetChoreId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return json(result).get("id").asText();
    }

    private JsonNode findChore(String actorId, String houseId, String choreId) throws Exception {
        MvcResult result = mockMvc.perform(get("/api/houses/" + houseId + "/chores")
                        .with(TestTokens.jwtForUser(actorId)))
                .andExpect(status().isOk())
                .andReturn();
        for (JsonNode node : json(result)) {
            if (choreId.equals(node.get("id").asText())) {
                return node;
            }
        }
        throw new AssertionError("Chore not found in listing: " + choreId);
    }

    private List<String> rotationOrderOf(JsonNode choreNode) {
        List<String> order = new ArrayList<>();
        for (JsonNode item : choreNode.get("rotationOrder")) {
            order.add(item.asText());
        }
        return order;
    }

    private JsonNode json(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private static String toJsonArray(List<String> items) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append('"').append(items.get(i)).append('"');
        }
        return sb.append(']').toString();
    }

    @Test
    void leaveHouse_WithPendingSwapAsRequester_CleansUpSwapAndKeepsHouseFunctional() throws Exception {
        String ana = registerUser("Ana Admin");
        String bruno = registerUser("Bruno Sai");
        String carla = registerUser("Carla Fica");
        String houseId = createHouse(ana, "Casa Leave Req " + UUID.randomUUID(), "MAJORITY", 1);
        LocalDateTime base = LocalDateTime.of(2026, 1, 10, 12, 0);
        addResidentWithHistory(bruno, houseId, base.plusDays(1));
        addResidentWithHistory(carla, houseId, base.plusDays(2));

        List<String> order = List.of(ana, bruno, carla);
        String anaChore = createChore(ana, houseId, "Lixo", ana, order);
        String brunoChore = createChore(ana, houseId, "Louca", bruno, order);
        String carlaChore = createChore(ana, houseId, "Sala", carla, order);

        String swapId = proposeSwap(bruno, houseId, brunoChore, carlaChore);

        // Bruno (swap requester) leaves the house.
        mockMvc.perform(post("/api/houses/" + houseId + "/leave")
                        .with(TestTokens.jwtForUser(bruno)))
                .andExpect(status().isNoContent());

        // Stale pending swap is no longer exposed and cannot be accepted.
        mockMvc.perform(get("/api/houses/" + houseId + "/chores/swaps")
                        .with(TestTokens.jwtForUser(carla)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        JsonNode brunoChoreAfter = findChore(ana, houseId, brunoChore);
        JsonNode carlaChoreAfter = findChore(ana, houseId, carlaChore);
        assertTrue(brunoChoreAfter.get("pendingSwap").isNull());
        assertEquals(0, brunoChoreAfter.get("pendingSwaps").size());
        assertTrue(carlaChoreAfter.get("pendingSwap").isNull());
        assertEquals(0, carlaChoreAfter.get("pendingSwaps").size());
        assertFalse(rotationOrderOf(brunoChoreAfter).contains(bruno));

        mockMvc.perform(put("/api/houses/" + houseId + "/chores/swaps/" + swapId + "/accept")
                        .with(TestTokens.jwtForUser(carla)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid chore swap"));

        // Reassigned chore can be completed, and Carla is not blocked from proposing a new swap with Ana.
        String newOwner = brunoChoreAfter.get("effectiveAssigneeId").asText();
        assertTrue(newOwner.equals(ana) || newOwner.equals(carla));
        mockMvc.perform(put("/api/houses/" + houseId + "/chores/" + brunoChore + "/complete")
                        .with(TestTokens.jwtForUser(newOwner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("COMPLETED"));

        proposeSwap(carla, houseId, carlaChore, anaChore);

        mockMvc.perform(post("/api/houses/" + houseId + "/chores/rotate")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk());
    }

    @Test
    void leaveHouse_WithPendingSwapAsTarget_CleansUpSwapAndKeepsChoresFunctional() throws Exception {
        String ana = registerUser("Ana Admin");
        String bruno = registerUser("Bruno Fica");
        String carla = registerUser("Carla Alvo Sai");
        String houseId = createHouse(ana, "Casa Leave Target " + UUID.randomUUID(), "MAJORITY", 1);
        LocalDateTime base = LocalDateTime.of(2026, 2, 1, 10, 0);
        addResidentWithHistory(bruno, houseId, base.plusDays(1));
        addResidentWithHistory(carla, houseId, base.plusDays(2));

        List<String> order = List.of(ana, carla, bruno);
        String anaChore = createChore(ana, houseId, "Banheiro", ana, order);
        String brunoChore = createChore(ana, houseId, "Cozinha", bruno, order);
        String carlaChore = createChore(ana, houseId, "Quintal", carla, order);

        proposeSwap(ana, houseId, anaChore, carlaChore);

        // Carla (swap target and next assignee in rotationOrder) leaves.
        mockMvc.perform(post("/api/houses/" + houseId + "/leave")
                        .with(TestTokens.jwtForUser(carla)))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/houses/" + houseId + "/chores/swaps")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        JsonNode anaChoreAfter = findChore(ana, houseId, anaChore);
        assertTrue(anaChoreAfter.get("pendingSwap").isNull());
        assertEquals(List.of(ana, bruno), rotationOrderOf(anaChoreAfter));
        assertEquals(bruno, anaChoreAfter.get("nextAssigneeId").asText());

        // Ana can now propose a fresh swap with Bruno, and completing + rotating advances directly to Bruno.
        String freshSwapId = proposeSwap(ana, houseId, anaChore, brunoChore);
        mockMvc.perform(put("/api/houses/" + houseId + "/chores/swaps/" + freshSwapId + "/reject")
                        .with(TestTokens.jwtForUser(bruno)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"));

        mockMvc.perform(put("/api/houses/" + houseId + "/chores/" + anaChore + "/complete")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("COMPLETED"));

        mockMvc.perform(post("/api/houses/" + houseId + "/chores/rotate")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk());

        JsonNode rotated = findChore(ana, houseId, anaChore);
        assertEquals(bruno, rotated.get("currentAssigneeId").asText());
        assertEquals(ana, rotated.get("nextAssigneeId").asText());
    }

    @Test
    void confirmMove_LeavingOldHouseWithPendingSwapAndRotationSlot_KeepsOldHouseIntact() throws Exception {
        String ana = registerUser("Ana Antiga");
        String bruno = registerUser("Bruno Muda");
        String carla = registerUser("Carla Antiga");
        String dani = registerUser("Dani NovaCasa");

        String oldHouseId = createHouse(ana, "Casa Antiga " + UUID.randomUUID(), "MAJORITY", 1);
        LocalDateTime base = LocalDateTime.of(2026, 3, 1, 9, 0);
        addResidentWithHistory(bruno, oldHouseId, base.plusDays(1));
        addResidentWithHistory(carla, oldHouseId, base.plusDays(2));

        String newHouseId = createHouse(dani, "Casa Nova " + UUID.randomUUID(), "UNANIMITY", 1);

        List<String> order = List.of(ana, bruno, carla);
        String sharedChore = createChore(ana, oldHouseId, "Varanda", ana, order);
        String brunoChore = createChore(ana, oldHouseId, "Geladeira", bruno, order);
        String carlaChore = createChore(ana, oldHouseId, "Fogao", carla, order);

        proposeSwap(bruno, oldHouseId, brunoChore, carlaChore);

        // Bruno requests move to newHouse, Dani approves (AWAITING_MOVE), Bruno confirms move.
        String requestId = json(mockMvc.perform(post("/api/matches/requests")
                        .with(TestTokens.jwtForUser(bruno))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"houseId\":\"" + newHouseId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn()).get("id").asText();

        mockMvc.perform(post("/api/matches/requests/" + requestId + "/vote")
                        .with(TestTokens.jwtForUser(dani))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"vote\":\"APPROVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("AWAITING_MOVE"));

        mockMvc.perform(post("/api/matches/requests/" + requestId + "/confirm-move")
                        .with(TestTokens.jwtForUser(bruno)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.houseId").value(newHouseId));

        // Old house has no dangling swap, rotation skips Bruno, and next cycle advances to Carla.
        mockMvc.perform(get("/api/houses/" + oldHouseId + "/chores/swaps")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        JsonNode sharedAfter = findChore(ana, oldHouseId, sharedChore);
        assertEquals(List.of(ana, carla), rotationOrderOf(sharedAfter));
        assertEquals(carla, sharedAfter.get("nextAssigneeId").asText());

        JsonNode brunoChoreAfter = findChore(ana, oldHouseId, brunoChore);
        assertTrue(brunoChoreAfter.get("pendingSwap").isNull());
        String reassigned = brunoChoreAfter.get("effectiveAssigneeId").asText();
        assertTrue(reassigned.equals(ana) || reassigned.equals(carla));
        mockMvc.perform(put("/api/houses/" + oldHouseId + "/chores/" + brunoChore + "/complete")
                        .with(TestTokens.jwtForUser(reassigned)))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/houses/" + oldHouseId + "/chores/" + sharedChore + "/complete")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/houses/" + oldHouseId + "/chores/rotate")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk());
        assertEquals(carla, findChore(ana, oldHouseId, sharedChore).get("currentAssigneeId").asText());

        // In the new house, default rotation follows join order: Dani first, then Bruno.
        String newChoreId = createChore(dani, newHouseId, "Lixo Novo", null, null);
        assertEquals(List.of(dani, bruno), rotationOrderOf(findChore(dani, newHouseId, newChoreId)));
    }

    @Test
    void voteOnRemoval_RemovingMemberWithPendingSwapAndMiddleRotationSlot_KeepsHouseFunctional() throws Exception {
        String ana = registerUser("Ana Admin");
        String bruno = registerUser("Bruno Removido");
        String carla = registerUser("Carla Fica");
        String dani = registerUser("Dani Fica");

        String houseId = createHouse(ana, "Casa Remocao " + UUID.randomUUID(), "MAJORITY", 1);
        LocalDateTime base = LocalDateTime.of(2026, 4, 1, 8, 0);
        addResidentWithHistory(bruno, houseId, base.plusDays(1));
        addResidentWithHistory(carla, houseId, base.plusDays(2));
        addResidentWithHistory(dani, houseId, base.plusDays(3));

        List<String> order = List.of(ana, bruno, carla, dani);
        String rotChore = createChore(ana, houseId, "Piso", ana, order);
        String brunoChore = createChore(ana, houseId, "Vidros", bruno, order);
        String carlaChore = createChore(ana, houseId, "Tapete", carla, order);
        String daniChore = createChore(ana, houseId, "Plantas", dani, order);

        // Carla proposes a swap with Bruno (Bruno is target).
        proposeSwap(carla, houseId, carlaChore, brunoChore);

        // House votes to remove Bruno (3 eligible voters -> 2 approvals achieve majority).
        String removalId = json(mockMvc.perform(post("/api/houses/" + houseId + "/removals")
                        .with(TestTokens.jwtForUser(ana))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memberId\":\"" + bruno + "\",\"reason\":\"Descumpriu regras\"}"))
                .andExpect(status().isCreated())
                .andReturn()).get("id").asText();

        mockMvc.perform(post("/api/houses/" + houseId + "/removals/" + removalId + "/vote")
                        .with(TestTokens.jwtForUser(ana))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"vote\":\"APPROVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("OPEN"));

        mockMvc.perform(post("/api/houses/" + houseId + "/removals/" + removalId + "/vote")
                        .with(TestTokens.jwtForUser(carla))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"vote\":\"APPROVE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"));

        // Stale swap is gone; Carla can propose a swap with Dani; rotation skips Bruno cleanly.
        mockMvc.perform(get("/api/houses/" + houseId + "/chores/swaps")
                        .with(TestTokens.jwtForUser(carla)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        JsonNode carlaAfter = findChore(carla, houseId, carlaChore);
        assertTrue(carlaAfter.get("pendingSwap").isNull());
        proposeSwap(carla, houseId, carlaChore, daniChore);

        JsonNode rotAfter = findChore(ana, houseId, rotChore);
        assertEquals(List.of(ana, carla, dani), rotationOrderOf(rotAfter));
        assertEquals(carla, rotAfter.get("nextAssigneeId").asText());

        mockMvc.perform(put("/api/houses/" + houseId + "/chores/" + rotChore + "/complete")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/houses/" + houseId + "/chores/rotate")
                        .with(TestTokens.jwtForUser(ana)))
                .andExpect(status().isOk());

        JsonNode rotNext = findChore(ana, houseId, rotChore);
        assertEquals(carla, rotNext.get("currentAssigneeId").asText());
        assertEquals(dani, rotNext.get("nextAssigneeId").asText());
    }

    @Test
    void createChore_WithoutRotationOrder_OrdersByResidenceHistoryJoinedAtAscWithIdTieBreak() throws Exception {
        // Register 3 users and sort their generated IDs ascending so we can assign residence_history
        // timestamps strictly in the REVERSE order of user.id (and user.createdAt).
        List<String> ids = new ArrayList<>();
        ids.add(registerUser("Morador Um"));
        ids.add(registerUser("Morador Dois"));
        ids.add(registerUser("Morador Tres"));
        ids.sort(Comparator.naturalOrder());

        String smallestId = ids.get(0);
        String middleId = ids.get(1);
        String largestId = ids.get(2);

        // Create house with largestId as founder (will also get a ResidenceHistory row; we adjust timestamps below).
        String houseId = createHouse(largestId, "Casa Ordem Entrada " + UUID.randomUUID(), "MAJORITY", 2);
        User middle = userRepository.findById(middleId).orElseThrow();
        middle.setHouseId(houseId);
        userRepository.save(middle);
        User smallest = userRepository.findById(smallestId).orElseThrow();
        smallest.setHouseId(houseId);
        userRepository.save(smallest);

        // Set explicit active residence_history timestamps strictly opposite to user.id order:
        // largestId joined first (Jan 1), middleId second (Jan 5), smallestId last (Jan 10).
        LocalDateTime t1 = LocalDateTime.of(2026, 1, 1, 10, 0);
        LocalDateTime t2 = LocalDateTime.of(2026, 1, 5, 10, 0);
        LocalDateTime t3 = LocalDateTime.of(2026, 1, 10, 10, 0);

        ResidenceHistory founderHistory = residenceHistoryRepository.findByUserIdAndLeftAtIsNull(largestId).get(0);
        founderHistory.setJoinedAt(t1);
        residenceHistoryRepository.save(founderHistory);

        ResidenceHistory middleHistory = new ResidenceHistory();
        middleHistory.setId(UUID.randomUUID().toString());
        middleHistory.setUserId(middleId);
        middleHistory.setHouseId(houseId);
        middleHistory.setJoinedAt(t2);
        residenceHistoryRepository.save(middleHistory);

        ResidenceHistory smallestHistory = new ResidenceHistory();
        smallestHistory.setId(UUID.randomUUID().toString());
        smallestHistory.setUserId(smallestId);
        smallestHistory.setHouseId(houseId);
        smallestHistory.setJoinedAt(t3);
        residenceHistoryRepository.save(smallestHistory);

        // Add a fourth resident with NO residence_history row: must appear last (nullsLast).
        String noHistoryId = registerUser("Morador Sem Historico");
        User noHistory = userRepository.findById(noHistoryId).orElseThrow();
        noHistory.setHouseId(houseId);
        userRepository.save(noHistory);

        String choreId = createChore(largestId, houseId, "Tirar Lixo", null, null);
        JsonNode created = findChore(largestId, houseId, choreId);

        assertEquals(List.of(largestId, middleId, smallestId, noHistoryId), rotationOrderOf(created));
        assertEquals(largestId, created.get("currentAssigneeId").asText());
        assertEquals(middleId, created.get("nextAssigneeId").asText());
    }
}
