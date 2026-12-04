package com.nossoteto.repository;

import com.nossoteto.model.MatchRequest;
import com.nossoteto.model.enums.MatchStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface MatchRequestRepository extends JpaRepository<MatchRequest, String> {
    boolean existsByUserIdAndHouseIdAndStatus(String userId, String houseId, MatchStatus status);
    boolean existsByUserIdAndHouseIdAndStatusIn(String userId, String houseId, Collection<MatchStatus> statuses);
    List<MatchRequest> findByHouseIdAndStatusInOrderByCreatedAtAsc(String houseId, Collection<MatchStatus> statuses);
    List<MatchRequest> findByStatusAndMoveDeadlineLessThanEqual(MatchStatus status, LocalDateTime now);
    List<MatchRequest> findByStatusAndMoveDeadlineLessThanEqualOrderByHouseIdAscIdAsc(
            MatchStatus status, LocalDateTime now);
    List<MatchRequest> findByHouseIdAndStatusOrderByCreatedAtAsc(String houseId, MatchStatus status);
    List<MatchRequest> findByUserIdAndStatus(String userId, MatchStatus status);
    List<MatchRequest> findByUserIdOrderByCreatedAtDesc(String userId);

    /** Locking read on a single match request (acquired after the house lock). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM MatchRequest m WHERE m.id = :id")
    Optional<MatchRequest> findByIdForUpdate(@Param("id") String id);

    /** Locking read on a user's requests in a given status, ordered by ID ascending. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM MatchRequest m WHERE m.userId = :userId AND m.status = :status "
            + "ORDER BY m.id ASC")
    List<MatchRequest> findByUserIdAndStatusForUpdate(@Param("userId") String userId,
                                                      @Param("status") MatchStatus status);

    /**
     * Compare-and-set on the status: only moves a request that is still PENDING.
     * Returns 0 when another transaction already closed it (double approval, withdrawal race).
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE MatchRequest r SET r.status = :newStatus "
            + "WHERE r.id = :id AND r.status = com.nossoteto.model.enums.MatchStatus.PENDING")
    int transitionStatusFromPending(@Param("id") String id, @Param("newStatus") MatchStatus newStatus);

    /** Approval of a resident: status and deadline are written by the same compare-and-set. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE MatchRequest m SET m.status = com.nossoteto.model.enums.MatchStatus.AWAITING_MOVE, "
            + "m.moveDeadline = :deadline "
            + "WHERE m.id = :id AND m.status = com.nossoteto.model.enums.MatchStatus.PENDING")
    int transitionPendingToAwaitingMove(@Param("id") String id, @Param("deadline") LocalDateTime deadline);

    /**
     * Expires one overdue reservation. Returns 1 only for the transaction that actually expired it,
     * so only that one gives the vacancy back (the job and a read racing never return +2).
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE MatchRequest m SET m.status = com.nossoteto.model.enums.MatchStatus.EXPIRED "
            + "WHERE m.id = :id AND m.status = com.nossoteto.model.enums.MatchStatus.AWAITING_MOVE "
            + "AND m.moveDeadline <= :now")
    int expireAwaitingMove(@Param("id") String id, @Param("now") LocalDateTime now);

    /** Compare-and-set out of AWAITING_MOVE (confirm, decline, retract, superseded). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE MatchRequest m SET m.status = :newStatus "
            + "WHERE m.id = :id AND m.status = com.nossoteto.model.enums.MatchStatus.AWAITING_MOVE")
    int transitionAwaitingMoveTo(@Param("id") String id, @Param("newStatus") MatchStatus newStatus);

    /**
     * Cancels every request of the user that is still PENDING, in one conditional statement.
     * A request another transaction already moved to AWAITING_MOVE (vacancy reserved) is never
     * touched. Returns how many rows were really cancelled.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE MatchRequest m SET m.status = com.nossoteto.model.enums.MatchStatus.CANCELLED "
            + "WHERE m.userId = :userId AND m.status = com.nossoteto.model.enums.MatchStatus.PENDING")
    int cancelPendingOfUser(@Param("userId") String userId);

    /** Same guard as {@link #cancelPendingOfUser}, scoped to a house that is being closed. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE MatchRequest m SET m.status = com.nossoteto.model.enums.MatchStatus.CANCELLED "
            + "WHERE m.houseId = :houseId AND m.status = com.nossoteto.model.enums.MatchStatus.PENDING")
    int cancelPendingOfHouse(@Param("houseId") String houseId);
}
