package com.nossoteto.repository;

import com.nossoteto.model.House;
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
public interface HouseRepository extends JpaRepository<House, String> {
    List<House> findByIsAcceptingMatchesTrue();

    /**
     * Atomically takes one vacancy. Returns 0 when the house has none left (or a concurrent
     * acceptance took the last one), so callers must treat 0 as a conflict.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE House h SET h.vacancies = h.vacancies - 1 WHERE h.id = :id AND h.vacancies > 0")
    int decrementVacancyIfAvailable(@Param("id") String id);

    /** Gives one reserved vacancy back (expired, declined, retracted or superseded move). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE House h SET h.vacancies = h.vacancies + 1 WHERE h.id = :houseId")
    int incrementVacancy(@Param("houseId") String houseId);

    /**
     * SELECT ... FOR UPDATE on the house row: the serialization point for admin changes and
     * departures of that house. Must be the first statement of the transaction that uses it.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT h FROM House h WHERE h.id = :id")
    Optional<House> findByIdForUpdate(@Param("id") String id);
}
