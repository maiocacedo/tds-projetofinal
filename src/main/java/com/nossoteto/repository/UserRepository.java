package com.nossoteto.repository;

import com.nossoteto.model.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserRepository extends JpaRepository<User, String> {
    Optional<User> findByEmail(String email);
    List<User> findByHouseIdOrderByIdAsc(String houseId);
    long countByHouseId(String houseId);

    /**
     * Single user read with SELECT ... FOR UPDATE: sees the latest committed houseId/isHouseAdmin
     * even under MySQL REPEATABLE READ.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT u FROM User u WHERE u.id = :id")
    Optional<User> findByIdForUpdate(@Param("id") String id);

    /**
     * Residents of the house read with SELECT ... FOR UPDATE: a locking read always sees the latest
     * committed rows (even under MySQL REPEATABLE READ), so admin counts taken from it are current.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT u FROM User u WHERE u.houseId = :houseId ORDER BY u.id ASC")
    List<User> findByHouseIdForUpdate(@Param("houseId") String houseId);

    /** Dismisses the welcome screen touching only that column (no stale entity is merged back). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE User u SET u.pendingWelcome = false WHERE u.id = :id")
    int clearPendingWelcome(@Param("id") String id);

    @Query("select p.name from User u join u.permissions p where u.id = :userId")
    List<String> findPermissionNamesByUserId(@Param("userId") String userId);
}
