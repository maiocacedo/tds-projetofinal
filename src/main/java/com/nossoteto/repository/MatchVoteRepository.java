package com.nossoteto.repository;

import com.nossoteto.model.MatchVote;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface MatchVoteRepository extends JpaRepository<MatchVote, String> {
    Optional<MatchVote> findByRequestIdAndVoterId(String requestId, String voterId);
    List<MatchVote> findByRequestId(String requestId);

    /** Locking read on all votes of a request so concurrent approvals always see each other. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT v FROM MatchVote v WHERE v.requestId = :requestId ORDER BY v.id ASC")
    List<MatchVote> findByRequestIdForUpdate(@Param("requestId") String requestId);
}
