package com.nossoteto.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nossoteto.dto.CreateRemovalRequestDto;
import com.nossoteto.dto.VoteRequestDto;
import com.nossoteto.exception.BusinessRuleException;
import com.nossoteto.exception.ConflictException;
import com.nossoteto.exception.ResourceNotFoundException;
import com.nossoteto.model.enums.MatchStatus;
import com.nossoteto.repository.HouseRemovalVoteRepository;
import com.nossoteto.repository.HouseRepository;
import com.nossoteto.repository.MatchRequestRepository;
import com.nossoteto.repository.UserRepository;
import com.nossoteto.service.HouseMembershipService;
import com.nossoteto.service.HouseRemovalService;
import com.nossoteto.service.MatchService;
import com.nossoteto.service.UserService;
import com.nossoteto.support.TestTokens;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.mockito.invocation.InvocationOnMock;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Deterministic concurrency guards integration tests (no Thread.sleep).
 *
 * <p>Covers:
 * <ul>
 *   <li>Conditional PENDING cancellation never overwriting AWAITING_MOVE reservations.</li>
 *   <li>Real two-thread / two-connection SELECT ... FOR UPDATE serialization via CountDownLatch
 *       for updateMemberAdminStatus, leaveHouse, voteOnRemoval, and confirmMove.</li>
 *   <li>REQUIRES_NEW races for stale pre-lock User promotions during confirmMove and voteOnRemoval,
 *       target house closure during confirmMove, cross-moves A&lt;-&gt;B in canonical lock order,
 *       and column-only welcome acknowledgement.</li>
 * </ul>
 */
@SpringBootTest
@AutoConfigureMockMvc
class ConcurrencyGuardsIntegrationTest {

    private static final long LATCH_TIMEOUT_SECONDS = 5L;
    private static final long LOCK_BLOCK_CHECK_MS = 250L;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @SpyBean
    private UserRepository userRepository;

    @SpyBean
    private HouseRepository houseRepository;

    @SpyBean
    private MatchRequestRepository matchRequestRepository;

    @SpyBean
    private HouseRemovalVoteRepository houseRemovalVoteRepository;

    @Autowired
    private MatchService matchService;

    @Autowired
    private HouseMembershipService houseMembershipService;

    @Autowired
    private HouseRemovalService houseRemovalService;

    @Autowired
    private UserService userService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PlatformTransactionManager transactionManager;

    // ---------- helpers ----------

    private TransactionTemplate requiresNewTx() {
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return tx;
    }

    private String registerUser(String name) throws Exception {
        String email = "cg-" + UUID.randomUUID() + "@nossoteto.com";
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\",\"email\":\"" + email + "\",\"password\":\"senhaSegura123\"}"))
                .andExpect(status().isCreated());
        return userRepository.findByEmail(email).orElseThrow().getId();
    }

    private String createHouse(String adminId, String name, int vacancies) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/houses")
                        .with(TestTokens.jwtForUser(adminId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\",\"vacancies\":" + vacancies
                                + ",\"votingRule\":\"UNANIMITY\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
    }

    private String requestMatch(String candidateId, String houseId) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/matches/requests")
                        .with(TestTokens.jwtForUser(candidateId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"houseId\":\"" + houseId + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("id").asText();
    }

    private int vacanciesOf(String houseId) {
        Integer value = jdbcTemplate.queryForObject("SELECT vacancies FROM houses WHERE id = ?", Integer.class, houseId);
        return value != null ? value : 0;
    }

    private String statusOf(String requestId) {
        return jdbcTemplate.queryForObject("SELECT status FROM match_requests WHERE id = ?", String.class, requestId);
    }

    private Boolean isAdmin(String userId) {
        return jdbcTemplate.queryForObject("SELECT is_house_admin FROM users WHERE id = ?", Boolean.class, userId);
    }

    private String houseIdOf(String userId) {
        return jdbcTemplate.queryForObject("SELECT house_id FROM users WHERE id = ?", String.class, userId);
    }

    private int adminCountOf(String houseId) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM users WHERE house_id = ? AND is_house_admin = TRUE",
                Integer.class, houseId);
        return count != null ? count : 0;
    }

    private int residentCountOf(String houseId) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM users WHERE house_id = ?",
                Integer.class, houseId);
        return count != null ? count : 0;
    }

    private Boolean isAcceptingMatches(String houseId) {
        return jdbcTemplate.queryForObject(
                "SELECT is_accepting_matches FROM houses WHERE id = ?", Boolean.class, houseId);
    }

    private VoteRequestDto approveDto() {
        VoteRequestDto dto = new VoteRequestDto();
        dto.setVote("APPROVE");
        return dto;
    }

    /** What the concurrent approval of a resident commits: 72 h reservation and one vacancy taken. */
    private void concurrentReservation(String requestId, String houseId) {
        int moved = jdbcTemplate.update(
                "UPDATE match_requests SET status = 'AWAITING_MOVE', move_deadline = ? WHERE id = ? AND status = 'PENDING'",
                Timestamp.valueOf(LocalDateTime.now().plusHours(72)), requestId);
        assertEquals(1, moved, "the simulated reservation must start from PENDING");
        jdbcTemplate.update("UPDATE houses SET vacancies = vacancies - 1 WHERE id = ? AND vacancies > 0", houseId);
    }

    /** Runs the real repository method behind the Spring Boot spy (a delegate of the JPA proxy). */
    private static Object callReal(InvocationOnMock invocation) throws Throwable {
        return Mockito.mockingDetails(invocation.getMock()).getMockCreationSettings()
                .getDefaultAnswer().answer(invocation);
    }

    /**
     * The concurrent reservation commits inside the vulnerable window: after the snapshot read of
     * PENDING requests (old load-modify-save) or just before the conditional UPDATE (new code).
     */
    private void raceReservationDuringUserCancel(String userId, String racedRequestId, String racedHouseId) {
        doAnswer(invocation -> {
            Object snapshot = callReal(invocation);
            concurrentReservation(racedRequestId, racedHouseId);
            return snapshot;
        }).when(matchRequestRepository).findByUserIdAndStatus(userId, MatchStatus.PENDING);
        doAnswer(invocation -> {
            concurrentReservation(racedRequestId, racedHouseId);
            return callReal(invocation);
        }).when(matchRequestRepository).cancelPendingOfUser(userId);
    }

    private void raceReservationDuringHouseClose(String houseId, String racedRequestId) {
        doAnswer(invocation -> {
            Object snapshot = callReal(invocation);
            concurrentReservation(racedRequestId, houseId);
            return snapshot;
        }).when(matchRequestRepository).findByHouseIdAndStatusOrderByCreatedAtAsc(houseId, MatchStatus.PENDING);
        doAnswer(invocation -> {
            concurrentReservation(racedRequestId, houseId);
            return callReal(invocation);
        }).when(matchRequestRepository).cancelPendingOfHouse(houseId);
    }

    // ---------- Round 1: cancelling PENDING never overwrites AWAITING_MOVE ----------

    @Test
    void cancelOtherPendingRequestsShouldNeverCancelARequestReservedConcurrently() throws Exception {
        String candidateId = registerUser("Candidato Corrida");
        String houseA = createHouse(registerUser("Admin A"), "Casa A Corrida", 2);
        String houseB = createHouse(registerUser("Admin B"), "Casa B Corrida", 2);
        String requestA = requestMatch(candidateId, houseA);
        String requestB = requestMatch(candidateId, houseB);
        jdbcTemplate.update("UPDATE users SET pending_welcome = TRUE WHERE id = ?", candidateId);

        raceReservationDuringUserCancel(candidateId, requestB, houseB);

        Map<String, Object> result = matchService.cancelOtherPendingRequests(candidateId);

        assertEquals("CANCELLED", statusOf(requestA));
        assertEquals("AWAITING_MOVE", statusOf(requestB), "a reserved request must never become CANCELLED");
        assertEquals(1, vacanciesOf(houseB), "the reserved vacancy stays taken by the AWAITING_MOVE request");
        assertEquals(2, vacanciesOf(houseA));
        assertEquals(1, result.get("cancelledCount"), "only requests that were really PENDING are counted");
        assertEquals(Boolean.FALSE, jdbcTemplate.queryForObject(
                "SELECT pending_welcome FROM users WHERE id = ?", Boolean.class, candidateId));
    }

    @Test
    void cancelOtherPendingRequestsShouldLeaveExistingReservationsAlone() throws Exception {
        String candidateId = registerUser("Candidato Reservado");
        String houseA = createHouse(registerUser("Admin C"), "Casa C", 2);
        String houseB = createHouse(registerUser("Admin D"), "Casa D", 2);
        String pending = requestMatch(candidateId, houseA);
        String reserved = requestMatch(candidateId, houseB);
        concurrentReservation(reserved, houseB);

        Map<String, Object> result = matchService.cancelOtherPendingRequests(candidateId);

        assertEquals("CANCELLED", statusOf(pending));
        assertEquals("AWAITING_MOVE", statusOf(reserved));
        assertEquals(1, vacanciesOf(houseB));
        assertEquals(1, result.get("cancelledCount"));
    }

    @Test
    void closingAnEmptyHouseShouldNeverCancelARequestReservedConcurrently() throws Exception {
        String lastResident = registerUser("Ultimo Morador");
        String houseId = createHouse(lastResident, "Casa Fechando", 3);
        String pending = requestMatch(registerUser("Candidato 1"), houseId);
        String raced = requestMatch(registerUser("Candidato 2"), houseId);

        raceReservationDuringHouseClose(houseId, raced);

        houseMembershipService.leaveHouse(lastResident, houseId, null);

        assertEquals("CANCELLED", statusOf(pending));
        assertEquals("AWAITING_MOVE", statusOf(raced), "a reserved request must never become CANCELLED");
        assertEquals(2, vacanciesOf(houseId));
        assertEquals(Boolean.FALSE, isAcceptingMatches(houseId));
    }

    // ---------- Finding 4(1): real two-thread FOR UPDATE serialization with CountDownLatch ----------

    @Test
    void concurrentAdminDemotionsShouldSerializeOnHouseForUpdateAndKeepOneAdmin() throws Exception {
        String adminA = registerUser("Admin Concorrente A");
        String adminB = registerUser("Admin Concorrente B");
        String houseId = createHouse(adminA, "Casa Dois Admins Concorrentes", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = TRUE WHERE id = ?", houseId, adminB);

        CountDownLatch t1HoldingLock = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2EnteredCriticalSection = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object result = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingLock.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 timed out waiting to commit");
            }
            return result;
        }).when(userRepository).findByHouseIdForUpdate(houseId);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2EnteredCriticalSection.countDown();
            }
            return callReal(invocation);
        }).when(userRepository).findById(adminB);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    houseMembershipService.updateMemberAdminStatus(adminA, houseId, adminA, false);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingLock.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 must reach critical section before T2 starts");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    houseMembershipService.updateMemberAdminStatus(adminB, houseId, adminB, false);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 must start");
            // With SELECT ... FOR UPDATE on houses(houseId), T2 blocks inside H2 and cannot reach findById(adminB)
            // until T1 commits. Without the lock, T2 reaches findById immediately and both demotions succeed.
            boolean t2BypassedLock = t2EnteredCriticalSection.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2BypassedLock, "T2 must block on FOR UPDATE while T1 holds the house lock");
            assertNull(t1Err, "T1 demotion should succeed when another admin exists");
            BusinessRuleException ex = assertInstanceOf(BusinessRuleException.class, t2Err,
                    "T2 must be serialized after T1 and rejected as the last admin");
            assertEquals("house must keep at least one admin", ex.getMessage());
            assertFalse(isAdmin(adminA));
            assertTrue(isAdmin(adminB));
            assertEquals(1, adminCountOf(houseId));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void concurrentLeaveHouseAndAdminDemotionShouldSerializeOnHouseForUpdateAndKeepOneAdmin() throws Exception {
        String adminA = registerUser("Admin Saindo A");
        String adminB = registerUser("Admin Rebaixando B");
        String houseId = createHouse(adminA, "Casa Leave vs Demote", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = TRUE WHERE id = ?", houseId, adminB);

        CountDownLatch t1HoldingLock = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2EnteredCriticalSection = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object result = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingLock.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 leaveHouse timed out waiting to commit");
            }
            return result;
        }).when(userRepository).findByHouseIdForUpdate(houseId);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2EnteredCriticalSection.countDown();
            }
            return callReal(invocation);
        }).when(userRepository).findById(adminB);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    houseMembershipService.leaveHouse(adminA, houseId, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingLock.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 leaveHouse must acquire house lock before T2 starts");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    houseMembershipService.updateMemberAdminStatus(adminB, houseId, adminB, false);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 must start");
            boolean t2BypassedLock = t2EnteredCriticalSection.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2BypassedLock, "T2 updateMemberAdminStatus must block while T1 leaveHouse holds the lock");
            assertNull(t1Err, "T1 leaveHouse should succeed while adminB is still admin");
            BusinessRuleException ex = assertInstanceOf(BusinessRuleException.class, t2Err,
                    "T2 demotion must fail after T1 committed its exit");
            assertEquals("house must keep at least one admin", ex.getMessage());
            assertNull(houseIdOf(adminA));
            assertEquals(houseId, houseIdOf(adminB));
            assertTrue(isAdmin(adminB));
            assertEquals(1, adminCountOf(houseId));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    // ---------- Finding 1 & 2: stale User promotion races in confirmMove and voteOnRemoval ----------

    @Test
    void confirmMoveShouldReloadPromotedSoleAdminUnderLockAndRefuseWithoutHeir() throws Exception {
        String adminA = registerUser("Admin Casa A");
        String mover = registerUser("Morador Promovido");
        String houseA = createHouse(adminA, "Casa Origem A", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseA, mover);

        String adminB = registerUser("Admin Casa B");
        String houseB = createHouse(adminB, "Casa Destino B", 2);
        String reqB = requestMatch(mover, houseB);
        concurrentReservation(reqB, houseB);

        // Right after confirmMove loads mover (isHouseAdmin=false) into the persistence context and
        // before locking houses, a concurrent REQUIRES_NEW transaction promotes mover to sole admin of A.
        AtomicBoolean raced = new AtomicBoolean(false);
        doAnswer(invocation -> {
            Object loaded = callReal(invocation);
            if (raced.compareAndSet(false, true)) {
                requiresNewTx().executeWithoutResult(tx -> {
                    jdbcTemplate.update("UPDATE users SET is_house_admin = TRUE WHERE id = ?", mover);
                    jdbcTemplate.update("UPDATE users SET is_house_admin = FALSE WHERE id = ?", adminA);
                });
            }
            return loaded;
        }).when(userRepository).findById(mover);

        BusinessRuleException ex = assertThrows(BusinessRuleException.class,
                () -> matchService.confirmMove(mover, reqB, null));
        assertEquals("new admin required", ex.getMessage());
        assertEquals(houseA, houseIdOf(mover), "failed confirmMove must roll back completely");
        assertTrue(isAdmin(mover));
        assertEquals("AWAITING_MOVE", statusOf(reqB));
        assertEquals(1, adminCountOf(houseA), "origin house must never lose its only admin");
    }

    @Test
    void voteOnRemovalShouldSerializeWithAdminChangesAndKeepAnAdminWhenTargetBecomesSoleAdmin() throws Exception {
        String adminA = registerUser("Admin Remocao");
        String voter = registerUser("Eleitor Remocao");
        String target = registerUser("Alvo Remocao");
        String houseId = createHouse(adminA, "Casa Remocao Corrida", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseId, voter);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseId, target);

        String removalId = houseRemovalService
                .createRemovalRequest(adminA, houseId, new CreateRemovalRequestDto(target, "Regras"))
                .id();
        houseRemovalService.voteOnRemoval(adminA, houseId, removalId, approveDto());

        // Right before voteOnRemoval locks houseId (new code) or right after loading target before detachMember
        // (old code), a REQUIRES_NEW transaction promotes target to sole admin and demotes adminA.
        AtomicBoolean raced = new AtomicBoolean(false);
        Runnable promoteTargetToSoleAdmin = () -> {
            if (raced.compareAndSet(false, true)) {
                requiresNewTx().executeWithoutResult(tx -> {
                    jdbcTemplate.update("UPDATE users SET is_house_admin = TRUE WHERE id = ?", target);
                    jdbcTemplate.update("UPDATE users SET is_house_admin = FALSE WHERE id = ?", adminA);
                });
            }
        };

        doAnswer(invocation -> {
            promoteTargetToSoleAdmin.run();
            return callReal(invocation);
        }).when(houseRepository).findByIdForUpdate(houseId);

        doAnswer(invocation -> {
            Object loaded = callReal(invocation);
            promoteTargetToSoleAdmin.run();
            return loaded;
        }).when(userRepository).findById(target);

        houseRemovalService.voteOnRemoval(voter, houseId, removalId, approveDto());

        assertTrue(raced.get(), "concurrent promotion race must have executed");
        assertNull(houseIdOf(target), "target must be removed from the house");
        assertEquals(2, residentCountOf(houseId));
        assertEquals(1, adminCountOf(houseId), "remaining residents must keep an admin after sole-admin removal");
    }

    @Test
    void voteOnRemovalShouldHoldHouseLockFromStartAndBlockConcurrentAdminChanges() throws Exception {
        String adminA = registerUser("Admin Rem Lock");
        String voter = registerUser("Eleitor Rem Lock");
        String target = registerUser("Alvo Rem Lock");
        String houseId = createHouse(adminA, "Casa Rem Lock", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseId, voter);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseId, target);

        String removalId = houseRemovalService
                .createRemovalRequest(adminA, houseId, new CreateRemovalRequestDto(target, "Regras"))
                .id();
        houseRemovalService.voteOnRemoval(adminA, houseId, removalId, approveDto());

        CountDownLatch t1HoldingLock = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2EnteredCriticalSection = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object saved = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingLock.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 voteOnRemoval timed out waiting to commit");
            }
            return saved;
        }).when(houseRemovalVoteRepository).save(any());

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2EnteredCriticalSection.countDown();
            }
            return callReal(invocation);
        }).when(userRepository).findById(adminA);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    houseRemovalService.voteOnRemoval(voter, houseId, removalId, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingLock.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 voteOnRemoval must reach vote save while holding the house lock");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    houseMembershipService.updateMemberAdminStatus(adminA, houseId, target, true);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 must start");
            boolean t2BypassedLock = t2EnteredCriticalSection.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2BypassedLock,
                    "updateMemberAdminStatus must block while voteOnRemoval holds houses(houseId) FOR UPDATE");
            assertNull(t1Err, "T1 voteOnRemoval should succeed");
            assertInstanceOf(ResourceNotFoundException.class, t2Err,
                    "T2 promotion of removed target must fail once T1 commits removal");
            assertNull(houseIdOf(target));
            assertEquals(1, adminCountOf(houseId));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    // ---------- Finding 3: confirmMove target house lock & canonical ascending house lock order ----------

    @Test
    void confirmMoveShouldLockTargetHouseAndBlockLastResidentFromClosingItConcurrently() throws Exception {
        String adminA = registerUser("Admin Origem TargetLock");
        String mover = registerUser("Mover TargetLock");
        String houseA = createHouse(adminA, "Casa Origem TargetLock", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseA, mover);

        String lastB = registerUser("Ultimo Casa B");
        String houseB = createHouse(lastB, "Casa Destino TargetLock", 2);
        String reqB = requestMatch(mover, houseB);
        concurrentReservation(reqB, houseB);

        CountDownLatch t1HoldingTargetLock = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2BypassedTargetLock = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingTargetLock.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 confirmMove timed out waiting to finish");
            }
            return callReal(invocation);
        }).when(matchRequestRepository).transitionAwaitingMoveTo(reqB, MatchStatus.ACCEPTED);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2BypassedTargetLock.countDown();
            }
            return callReal(invocation);
        }).when(userRepository).findByHouseIdForUpdate(houseB);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.confirmMove(mover, reqB, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingTargetLock.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 confirmMove must reach acceptance step while holding target house lock");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    houseMembershipService.leaveHouse(lastB, houseB, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 leaveHouse must start");
            boolean t2Bypassed = t2BypassedTargetLock.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2Bypassed, "leaveHouse(lastB, houseB) must block while confirmMove holds houseB FOR UPDATE");
            assertNull(t1Err, "T1 confirmMove should succeed");
            BusinessRuleException ex = assertInstanceOf(BusinessRuleException.class, t2Err,
                    "after mover enters houseB, lastB is no longer last resident and cannot leave without heir");
            assertEquals("new admin required", ex.getMessage());
            assertEquals(houseB, houseIdOf(mover));
            assertEquals(houseB, houseIdOf(lastB));
            assertEquals(1, adminCountOf(houseB), "target house must never become inhabited without an admin");
            assertEquals(Boolean.TRUE, isAcceptingMatches(houseB));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void confirmMoveShouldRejectWhenLastResidentClosesTargetHouseBeforeLock() throws Exception {
        String adminA = registerUser("Admin Origem Fechada");
        String mover = registerUser("Mover Destino Fechado");
        String houseA = createHouse(adminA, "Casa Origem Fechada", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseA, mover);

        String lastB = registerUser("Ultimo Destino Fechado");
        String houseB = createHouse(lastB, "Casa Destino Fechada", 2);
        String reqB = requestMatch(mover, houseB);
        concurrentReservation(reqB, houseB);

        AtomicBoolean raced = new AtomicBoolean(false);
        doAnswer(invocation -> {
            Object loaded = callReal(invocation);
            if (raced.compareAndSet(false, true)) {
                requiresNewTx().executeWithoutResult(
                        tx -> houseMembershipService.leaveHouse(lastB, houseB, null));
            }
            return loaded;
        }).when(userRepository).findById(mover);

        ConflictException ex = assertThrows(ConflictException.class,
                () -> matchService.confirmMove(mover, reqB, null));
        assertEquals("house is no longer active", ex.getMessage());
        assertEquals(houseA, houseIdOf(mover));
        assertEquals(0, residentCountOf(houseB));
        assertEquals(Boolean.FALSE, isAcceptingMatches(houseB));
    }

    @Test
    void oppositeConfirmMovesShouldCompleteWithoutDeadlockUsingCanonicalHouseLockOrder() throws Exception {
        String adminA = registerUser("Admin Cruzado A");
        String moverAB = registerUser("Mover A para B");
        String houseA = createHouse(adminA, "Casa Cruzada A", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseA, moverAB);

        String adminB = registerUser("Admin Cruzado B");
        String moverBA = registerUser("Mover B para A");
        String houseB = createHouse(adminB, "Casa Cruzada B", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseB, moverBA);

        String reqAB = requestMatch(moverAB, houseB);
        String reqBA = requestMatch(moverBA, houseA);
        concurrentReservation(reqAB, houseB);
        concurrentReservation(reqBA, houseA);

        String minHouse = houseA.compareTo(houseB) < 0 ? houseA : houseB;
        String maxHouse = houseA.compareTo(houseB) < 0 ? houseB : houseA;

        CountDownLatch t1HoldingMinHouse = new CountDownLatch(1);
        CountDownLatch allowT1ToContinue = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2ReachedMaxHouse = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object locked = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingMinHouse.countDown();
                assertTrue(allowT1ToContinue.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 confirmMove timed out holding minHouse lock");
            }
            return locked;
        }).when(houseRepository).findByIdForUpdate(minHouse);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2ReachedMaxHouse.countDown();
            }
            return callReal(invocation);
        }).when(houseRepository).findByIdForUpdate(maxHouse);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.confirmMove(moverAB, reqAB, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingMinHouse.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 must lock min(houseA, houseB) first");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    matchService.confirmMove(moverBA, reqBA, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 must start");
            boolean t2ReachedMaxBeforeRelease = t2ReachedMaxHouse.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToContinue.countDown();

            assertFalse(t2ReachedMaxBeforeRelease,
                    "T2 must block on min(houseA, houseB) and never lock max(houseA, houseB) first");
            assertNull(f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "A->B move should succeed without deadlock");
            assertNull(f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "B->A move should succeed without deadlock");
            assertEquals(houseB, houseIdOf(moverAB));
            assertEquals(houseA, houseIdOf(moverBA));
            assertEquals(1, adminCountOf(houseA));
            assertEquals(1, adminCountOf(houseB));
        } finally {
            allowT1ToContinue.countDown();
            pool.shutdownNow();
        }
    }

    // ---------- Round 3: Findings 1-4 deterministic concurrency tests ----------

    @Test
    void confirmMoveShouldThrowConflictWhenNewAwaitingMoveArrivesConcurrentlyBeforeLock() throws Exception {
        String adminOrig = registerUser("Admin Origem R3F1");
        String mover = registerUser("Mover R3F1");
        String houseOrig = createHouse(adminOrig, "Casa Origem R3F1", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseOrig, mover);

        String adminB = registerUser("Admin B R3F1");
        String houseB = createHouse(adminB, "Casa B R3F1", 2);
        String reqB = requestMatch(mover, houseB);
        concurrentReservation(reqB, houseB);

        String adminC = registerUser("Admin C R3F1");
        String houseC = createHouse(adminC, "Casa C R3F1", 2);
        String reqC = requestMatch(mover, houseC);

        CountDownLatch t1DiscoveredReservations = new CountDownLatch(1);
        CountDownLatch t2ApprovedReqC = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicBoolean t1LockedHouseC = new AtomicBoolean(false);

        doAnswer(invocation -> {
            Object result = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get()) && t1DiscoveredReservations.getCount() > 0) {
                t1DiscoveredReservations.countDown();
                assertTrue(t2ApprovedReqC.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 timed out waiting for concurrent approval on houseC");
            }
            return result;
        }).when(matchRequestRepository).findByUserIdAndStatus(mover, MatchStatus.AWAITING_MOVE);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1LockedHouseC.set(true);
            }
            return callReal(invocation);
        }).when(houseRepository).findByIdForUpdate(houseC);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.confirmMove(mover, reqB, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1DiscoveredReservations.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 confirmMove must reach initial AWAITING_MOVE discovery");

            Future<Throwable> f2 = pool.submit(() -> {
                try {
                    matchService.voteOnMatchRequest(adminC, reqC, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                } finally {
                    t2ApprovedReqC.countDown();
                }
            });

            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertNull(t2Err, "T2 approval of reqC should succeed");
            assertInstanceOf(ConflictException.class, t1Err,
                    "T1 confirmMove must fail with ConflictException when a new AWAITING_MOVE was not locked");
            assertFalse(t1LockedHouseC.get(), "T1 must never lock houseC out of canonical order");
            assertEquals(houseOrig, houseIdOf(mover), "failed confirmMove must keep mover in origin house");
            assertEquals("AWAITING_MOVE", statusOf(reqB));
            assertEquals("AWAITING_MOVE", statusOf(reqC));
            assertEquals(1, vacanciesOf(houseB));
            assertEquals(1, vacanciesOf(houseC));
        } finally {
            t2ApprovedReqC.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void retractMoveAndConfirmMoveShouldSerializeOnHouseLockWithoutDeadlock() throws Exception {
        String adminOrig = registerUser("Admin Origem R3F2");
        String mover = registerUser("Mover R3F2");
        String houseOrig = createHouse(adminOrig, "Casa Origem R3F2", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseOrig, mover);

        String adminTarget = registerUser("Admin Destino R3F2");
        String houseTarget = createHouse(adminTarget, "Casa Destino R3F2", 2);
        String reqTarget = requestMatch(mover, houseTarget);
        concurrentReservation(reqTarget, houseTarget);

        CountDownLatch t1InsideRetractCriticalSection = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2BypassedHouseLock = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1InsideRetractCriticalSection.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 retractMove timed out waiting to commit");
            }
            return callReal(invocation);
        }).when(matchRequestRepository).transitionAwaitingMoveTo(reqTarget, MatchStatus.CANCELLED);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2BypassedHouseLock.countDown();
            }
            return callReal(invocation);
        }).when(userRepository).findByIdForUpdate(mover);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.retractMove(adminTarget, reqTarget);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1InsideRetractCriticalSection.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 retractMove must reach release step while holding house lock");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    matchService.confirmMove(mover, reqTarget, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 confirmMove must start");
            boolean t2Bypassed = t2BypassedHouseLock.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2Bypassed, "confirmMove must block on houses(houseTarget) while retractMove holds it");
            assertNull(t1Err, "T1 retractMove should succeed without deadlock");
            assertInstanceOf(ConflictException.class, t2Err,
                    "T2 confirmMove must see CANCELLED reservation after T1 commits");
            assertEquals(houseOrig, houseIdOf(mover));
            assertEquals("CANCELLED", statusOf(reqTarget));
            assertEquals(2, vacanciesOf(houseTarget));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void crossHouseVoteApprovalsShouldLockHousesInCanonicalOrderWithoutDeadlock() throws Exception {
        String userA = registerUser("Morador Cruzado A R3F3");
        String houseA = createHouse(userA, "Casa Aprob Cruz A", 2);

        String userB = registerUser("Morador Cruzado B R3F3");
        String houseB = createHouse(userB, "Casa Aprob Cruz B", 2);

        // userA (in houseA) applies to houseB; userB (in houseB) applies to houseA.
        String reqAtoB = requestMatch(userA, houseB);
        String reqBtoA = requestMatch(userB, houseA);

        String minHouse = houseA.compareTo(houseB) < 0 ? houseA : houseB;
        String maxHouse = houseA.compareTo(houseB) < 0 ? houseB : houseA;

        CountDownLatch t1HoldingMinHouse = new CountDownLatch(1);
        CountDownLatch allowT1ToContinue = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2ReachedMaxHouse = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object locked = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingMinHouse.countDown();
                assertTrue(allowT1ToContinue.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 cross-vote timed out holding minHouse lock");
            }
            return locked;
        }).when(houseRepository).findByIdForUpdate(minHouse);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2ReachedMaxHouse.countDown();
            }
            return callReal(invocation);
        }).when(houseRepository).findByIdForUpdate(maxHouse);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            // T1 votes in houseB for userA (from houseA); T2 votes in houseA for userB (from houseB).
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.voteOnMatchRequest(userB, reqAtoB, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingMinHouse.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 voteOnMatchRequest must acquire min(houseA, houseB) first");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    matchService.voteOnMatchRequest(userA, reqBtoA, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 cross-vote must start");
            boolean t2ReachedMaxBeforeRelease = t2ReachedMaxHouse.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToContinue.countDown();

            assertFalse(t2ReachedMaxBeforeRelease,
                    "T2 cross-vote must block on min(houseA, houseB) and never lock max(houseA, houseB) first");
            assertNull(f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T1 cross-approval should succeed");
            assertNull(f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 cross-approval should succeed");
            assertEquals("AWAITING_MOVE", statusOf(reqAtoB));
            assertEquals("AWAITING_MOVE", statusOf(reqBtoA));
            assertEquals(1, vacanciesOf(houseA));
            assertEquals(1, vacanciesOf(houseB));
            assertEquals(houseA, houseIdOf(userA));
            assertEquals(houseB, houseIdOf(userB));
        } finally {
            allowT1ToContinue.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void voteArrivingAfterConcurrentWithdrawShouldNotSaveVoteOrReturnPending() throws Exception {
        String admin = registerUser("Admin WithdrawRace R3F4");
        String voter2 = registerUser("Voter2 WithdrawRace R3F4");
        String candidate = registerUser("Candidate WithdrawRace R3F4");
        String houseId = createHouse(admin, "Casa WithdrawRace R3F4", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseId, voter2);

        String requestId = requestMatch(candidate, houseId);

        CountDownLatch t1DiscoveredPending = new CountDownLatch(1);
        CountDownLatch t2Withdrew = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object loaded = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get()) && t1DiscoveredPending.getCount() > 0) {
                t1DiscoveredPending.countDown();
                assertTrue(t2Withdrew.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 voteOnMatchRequest timed out waiting for withdrawMatchRequest");
            }
            return loaded;
        }).when(matchRequestRepository).findById(requestId);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.voteOnMatchRequest(voter2, requestId, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1DiscoveredPending.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 must complete initial discovery read before T2 withdraws");

            Future<Throwable> f2 = pool.submit(() -> {
                try {
                    matchService.withdrawMatchRequest(candidate, requestId);
                    return null;
                } catch (Throwable t) {
                    return t;
                } finally {
                    t2Withdrew.countDown();
                }
            });

            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertNull(t2Err, "T2 withdrawMatchRequest should succeed");
            BusinessRuleException ex = assertInstanceOf(BusinessRuleException.class, t1Err,
                    "T1 vote arriving after withdraw must be rejected, never returning 200 PENDING");
            assertEquals("Match request is no longer pending", ex.getMessage());
            assertEquals("WITHDRAWN", statusOf(requestId));
            Integer savedVotes = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM match_votes WHERE request_id = ?", Integer.class, requestId);
            assertEquals(0, savedVotes, "no vote may be persisted on a WITHDRAWN request");
        } finally {
            t2Withdrew.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void declineMoveAndConfirmMoveShouldSerializeOnHouseLockWithoutDeadlock() throws Exception {
        String adminOrig = registerUser("Admin Origem DeclineR3");
        String mover = registerUser("Mover DeclineR3");
        String houseOrig = createHouse(adminOrig, "Casa Origem DeclineR3", 2);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseOrig, mover);

        String adminTarget = registerUser("Admin Destino DeclineR3");
        String houseTarget = createHouse(adminTarget, "Casa Destino DeclineR3", 2);
        String reqTarget = requestMatch(mover, houseTarget);
        concurrentReservation(reqTarget, houseTarget);

        CountDownLatch t1InsideDeclineCriticalSection = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2BypassedHouseLock = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1InsideDeclineCriticalSection.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 declineMove timed out waiting to commit");
            }
            return callReal(invocation);
        }).when(matchRequestRepository).transitionAwaitingMoveTo(reqTarget, MatchStatus.WITHDRAWN);

        doAnswer(invocation -> {
            if (Thread.currentThread().equals(t2Thread.get())) {
                t2BypassedHouseLock.countDown();
            }
            return callReal(invocation);
        }).when(userRepository).findByIdForUpdate(mover);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.declineMove(mover, reqTarget);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1InsideDeclineCriticalSection.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 declineMove must reach release step while holding house lock");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    matchService.confirmMove(mover, reqTarget, null);
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 confirmMove must start");
            boolean t2Bypassed = t2BypassedHouseLock.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2Bypassed, "confirmMove must block on houses(houseTarget) while declineMove holds it");
            assertNull(t1Err, "T1 declineMove should succeed without deadlock");
            assertInstanceOf(ConflictException.class, t2Err,
                    "T2 confirmMove must see WITHDRAWN reservation after T1 commits");
            assertEquals(houseOrig, houseIdOf(mover));
            assertEquals("WITHDRAWN", statusOf(reqTarget));
            assertEquals(2, vacanciesOf(houseTarget));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void concurrentUnanimityApproveVotesShouldSerializeAndAcceptCandidate() throws Exception {
        String voter1 = registerUser("Voter1 UnanimityR3");
        String voter2 = registerUser("Voter2 UnanimityR3");
        String candidate = registerUser("Candidate UnanimityR3");
        String houseId = createHouse(voter1, "Casa UnanimityR3", 1);
        jdbcTemplate.update("UPDATE users SET house_id = ?, is_house_admin = FALSE WHERE id = ?", houseId, voter2);

        String requestId = requestMatch(candidate, houseId);

        CountDownLatch t1HoldingHouseLock = new CountDownLatch(1);
        CountDownLatch allowT1ToCommit = new CountDownLatch(1);
        CountDownLatch t2Started = new CountDownLatch(1);
        CountDownLatch t2BypassedHouseLock = new CountDownLatch(1);
        AtomicReference<Thread> t1Thread = new AtomicReference<>();
        AtomicReference<Thread> t2Thread = new AtomicReference<>();

        doAnswer(invocation -> {
            Object result = callReal(invocation);
            if (Thread.currentThread().equals(t1Thread.get())) {
                t1HoldingHouseLock.countDown();
                assertTrue(allowT1ToCommit.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                        "T1 voteOnMatchRequest timed out waiting to commit");
            } else if (Thread.currentThread().equals(t2Thread.get())) {
                t2BypassedHouseLock.countDown();
            }
            return result;
        }).when(userRepository).findByHouseIdForUpdate(houseId);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Throwable> f1 = pool.submit(() -> {
                t1Thread.set(Thread.currentThread());
                try {
                    matchService.voteOnMatchRequest(voter1, requestId, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t1HoldingHouseLock.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS),
                    "T1 vote must acquire house lock before T2 starts");

            Future<Throwable> f2 = pool.submit(() -> {
                t2Thread.set(Thread.currentThread());
                t2Started.countDown();
                try {
                    matchService.voteOnMatchRequest(voter2, requestId, approveDto());
                    return null;
                } catch (Throwable t) {
                    return t;
                }
            });

            assertTrue(t2Started.await(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS), "T2 vote must start");
            boolean t2Bypassed = t2BypassedHouseLock.await(LOCK_BLOCK_CHECK_MS, TimeUnit.MILLISECONDS);
            allowT1ToCommit.countDown();

            Throwable t1Err = f1.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            Throwable t2Err = f2.get(LATCH_TIMEOUT_SECONDS, TimeUnit.SECONDS);

            assertFalse(t2Bypassed, "T2 vote must block on houses(houseId) FOR UPDATE until T1 commits");
            assertNull(t1Err, "T1 vote should succeed");
            assertNull(t2Err, "T2 vote should succeed and observe T1's committed vote");
            assertEquals("ACCEPTED", statusOf(requestId), "unanimous concurrent approvals must accept request");
            assertEquals(houseId, houseIdOf(candidate));
            assertEquals(0, vacanciesOf(houseId));
        } finally {
            allowT1ToCommit.countDown();
            pool.shutdownNow();
        }
    }

    // ---------- Finding 5: column-only welcome-ack never overwrites concurrent admin promotion ----------

    @Test
    void acknowledgeWelcomeShouldNotOverwriteConcurrentAdminPromotion() throws Exception {
        String admin = registerUser("Admin Welcome");
        String resident = registerUser("Morador Welcome");
        String houseId = createHouse(admin, "Casa Welcome", 2);
        jdbcTemplate.update(
                "UPDATE users SET house_id = ?, is_house_admin = FALSE, pending_welcome = TRUE WHERE id = ?",
                houseId, resident);

        AtomicBoolean raced = new AtomicBoolean(false);
        doAnswer(invocation -> {
            Object loaded = callReal(invocation);
            if (raced.compareAndSet(false, true)) {
                requiresNewTx().executeWithoutResult(tx ->
                        jdbcTemplate.update("UPDATE users SET is_house_admin = TRUE WHERE id = ?", resident));
            }
            return loaded;
        }).when(userRepository).findById(resident);

        userService.acknowledgeWelcome(resident);

        assertTrue(raced.get());
        assertEquals(Boolean.FALSE, jdbcTemplate.queryForObject(
                "SELECT pending_welcome FROM users WHERE id = ?", Boolean.class, resident));
        assertTrue(isAdmin(resident), "acknowledgeWelcome must never overwrite a concurrent admin promotion");
    }
}
