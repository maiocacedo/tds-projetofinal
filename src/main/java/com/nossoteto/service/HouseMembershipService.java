package com.nossoteto.service;

import com.nossoteto.dto.HouseMemberSummaryDto;
import com.nossoteto.exception.BusinessRuleException;
import com.nossoteto.exception.ForbiddenOperationException;
import com.nossoteto.exception.ResourceNotFoundException;
import com.nossoteto.model.Chore;
import com.nossoteto.model.Grocery;
import com.nossoteto.model.HouseRemovalRequest;
import com.nossoteto.model.User;
import com.nossoteto.model.enums.RemovalStatus;
import com.nossoteto.repository.ChoreRepository;
import com.nossoteto.repository.GroceryRepository;
import com.nossoteto.repository.HouseRemovalRequestRepository;
import com.nossoteto.repository.HouseRepository;
import com.nossoteto.repository.MatchRequestRepository;
import com.nossoteto.repository.UserRepository;
import com.nossoteto.util.AppTime;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Handles house admin management and resident departure (leaving voluntarily or removed by vote)
 * without leaving the house orphaned: admin rights, chores and grocery assignments are handed over
 * to the remaining residents.
 */
@Service
public class HouseMembershipService {

    private final UserRepository userRepository;
    private final HouseRepository houseRepository;
    private final ChoreRepository choreRepository;
    private final GroceryRepository groceryRepository;
    private final MatchRequestRepository matchRequestRepository;
    private final HouseRemovalRequestRepository houseRemovalRequestRepository;
    private final HouseAccessValidator houseAccessValidator;
    private final ResidenceHistoryService residenceHistoryService;
    private final Clock clock;
    private EntityManager entityManager;

    public HouseMembershipService(UserRepository userRepository,
                                  HouseRepository houseRepository,
                                  ChoreRepository choreRepository,
                                  GroceryRepository groceryRepository,
                                  MatchRequestRepository matchRequestRepository,
                                  HouseRemovalRequestRepository houseRemovalRequestRepository,
                                  HouseAccessValidator houseAccessValidator,
                                  ResidenceHistoryService residenceHistoryService,
                                  Clock clock) {
        this.userRepository = userRepository;
        this.houseRepository = houseRepository;
        this.choreRepository = choreRepository;
        this.groceryRepository = groceryRepository;
        this.matchRequestRepository = matchRequestRepository;
        this.houseRemovalRequestRepository = houseRemovalRequestRepository;
        this.houseAccessValidator = houseAccessValidator;
        this.residenceHistoryService = residenceHistoryService;
        this.clock = clock;
    }

    @PersistenceContext
    void setEntityManager(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /**
     * Promotes or demotes a resident. Admin changes of a house are serialized by a lock on the house
     * row taken before any other read, so two admins demoting each other cannot both see "there is
     * another admin" (check-then-act) and leave the house without one.
     */
    @Transactional
    public HouseMemberSummaryDto updateMemberAdminStatus(String adminId,
                                                         String houseId,
                                                         String memberId,
                                                         Boolean isAdmin) {
        lockHouse(houseId);
        flushAndClear();
        houseAccessValidator.requireHouseAdmin(adminId, houseId);
        if (isAdmin == null) {
            throw new BusinessRuleException("isAdmin is required");
        }
        User member = userRepository.findById(memberId)
                .filter(u -> houseId.equals(u.getHouseId()))
                .orElseThrow(() -> new ResourceNotFoundException("Member not found in this house: " + memberId));

        if (!isAdmin && Boolean.TRUE.equals(member.getIsHouseAdmin())) {
            boolean hasOtherAdmin = userRepository.findByHouseIdForUpdate(houseId).stream()
                    .anyMatch(u -> !u.getId().equals(memberId) && Boolean.TRUE.equals(u.getIsHouseAdmin()));
            if (!hasOtherAdmin) {
                throw new BusinessRuleException("house must keep at least one admin");
            }
        }

        member.setIsHouseAdmin(isAdmin);
        User saved = userRepository.save(member);
        return HouseMemberSummaryDto.fromEntity(saved, true);
    }

    /**
     * Leaves the house. Uses Propagation.REQUIRED so B6 can invoke it inside the confirm-move
     * transaction and roll everything back if validation fails. Takes the same house lock as the
     * admin changes, clears any pre-lock cached User instances, and derives the leaving member's
     * current admin status and remaining residents strictly from the locking read.
     */
    @Transactional(propagation = Propagation.REQUIRED)
    public void leaveHouse(String userId, String houseId, String newAdminId) {
        lockHouse(houseId);
        flushAndClear();

        List<User> residents = userRepository.findByHouseIdForUpdate(houseId);
        User member = residents.stream()
                .filter(u -> userId != null && userId.equals(u.getId()))
                .findFirst()
                .orElse(null);
        if (member == null) {
            // Preserve exact 404 (unknown user) vs 403 (not a resident of this house) semantics.
            houseAccessValidator.requireHouseMember(userId, houseId);
            throw new ForbiddenOperationException("User does not belong to this house");
        }

        List<User> remaining = residents.stream()
                .filter(u -> !userId.equals(u.getId()))
                .toList();

        if (remaining.isEmpty()) {
            detachMemberLocked(member, houseId, remaining);
            return;
        }

        boolean wasAdmin = Boolean.TRUE.equals(member.getIsHouseAdmin());
        boolean hasOtherAdmin = remaining.stream()
                .anyMatch(u -> Boolean.TRUE.equals(u.getIsHouseAdmin()));

        User chosenAdmin = null;
        if (wasAdmin && !hasOtherAdmin) {
            if (newAdminId == null || newAdminId.isBlank() || newAdminId.trim().equals(userId)) {
                throw new BusinessRuleException("new admin required");
            }
            String heirId = newAdminId.trim();
            chosenAdmin = remaining.stream()
                    .filter(u -> heirId.equals(u.getId()))
                    .findFirst()
                    .orElseThrow(() -> new BusinessRuleException("new admin required"));
        }

        if (chosenAdmin != null) {
            chosenAdmin.setIsHouseAdmin(true);
            userRepository.save(chosenAdmin);
        }

        detachMemberLocked(member, houseId, remaining);
    }

    /**
     * Package-private handover used by HouseRemovalService (on APPROVED vote).
     * Never trusts a User instance loaded before the house lock: acquires the lock, clears any
     * pre-loaded entity from the persistence context, reloads the target and remaining residents
     * with a locking read, and unconditionally promotes a successor if no remaining resident is admin.
     */
    void detachMember(User member, String houseId) {
        lockHouse(houseId);
        flushAndClear();

        String memberId = member.getId();
        List<User> residents = userRepository.findByHouseIdForUpdate(houseId);
        User freshMember = residents.stream()
                .filter(u -> memberId.equals(u.getId()))
                .findFirst()
                .orElse(null);
        if (freshMember == null) {
            return;
        }

        List<User> remaining = residents.stream()
                .filter(u -> !memberId.equals(u.getId()))
                .toList();
        detachMemberLocked(freshMember, houseId, remaining);
    }

    private void detachMemberLocked(User member, String houseId, List<User> remaining) {
        String memberId = member.getId();
        member.setHouseId(null);
        member.setIsHouseAdmin(false);
        userRepository.save(member);
        residenceHistoryService.recordExit(memberId, houseId);

        if (remaining.isEmpty()) {
            closeEmptyHouse(houseId);
            return;
        }

        cancelOpenRemovalsInvolving(houseId, memberId);

        // Same deterministic order used by the chore rotation: the next resident after the one leaving.
        User successor = remaining.stream()
                .filter(u -> u.getId().compareTo(memberId) > 0)
                .findFirst()
                .orElse(remaining.get(0));

        // Unconditional admin invariant: whenever residents remain and none is admin, promote the
        // deterministic successor regardless of what any earlier snapshot believed about the leaver.
        if (remaining.stream().noneMatch(u -> Boolean.TRUE.equals(u.getIsHouseAdmin()))) {
            successor.setIsHouseAdmin(true);
            userRepository.save(successor);
        }

        List<Chore> orphanChores = choreRepository.findByHouseId(houseId).stream()
                .filter(c -> memberId.equals(c.getCurrentAssigneeId()))
                .toList();
        orphanChores.forEach(c -> c.setCurrentAssigneeId(successor.getId()));
        choreRepository.saveAll(orphanChores);

        List<Grocery> orphanGroceries = groceryRepository.findByHouseIdAndIsPurchasedFalse(houseId).stream()
                .filter(g -> memberId.equals(g.getAssigneeId()))
                .toList();
        orphanGroceries.forEach(g -> g.setAssigneeId(null));
        groceryRepository.saveAll(orphanGroceries);
    }

    /**
     * Flushes any pending writes and clears the persistence context so subsequent locking reads
     * hydrate fresh rows from the database instead of returning stale L1-cached entities.
     */
    private void flushAndClear() {
        if (entityManager != null) {
            entityManager.flush();
            entityManager.clear();
        }
    }

    /**
     * SELECT ... FOR UPDATE on the house row: the serialization point of admin changes and departures.
     * Called before any other read so the guards below never decide on a stale snapshot. A missing
     * house is left to the access checks that follow (403/404 as before).
     */
    private void lockHouse(String houseId) {
        houseRepository.findByIdForUpdate(houseId);
    }

    private void cancelOpenRemovalsInvolving(String houseId, String userId) {
        List<HouseRemovalRequest> openInvolving =
                houseRemovalRequestRepository.findOpenInvolvingUser(houseId, userId);
        if (openInvolving.isEmpty()) {
            return;
        }
        LocalDateTime now = AppTime.nowUtc(clock);
        openInvolving.forEach(r -> {
            r.setStatus(RemovalStatus.CANCELLED);
            r.setResolvedAt(now);
        });
        houseRemovalRequestRepository.saveAll(openInvolving);
    }

    // Nobody is left to vote, so the house stops accepting candidates and open requests are closed.
    private void closeEmptyHouse(String houseId) {
        // Conditional UPDATE: a request a concurrent approval already moved to AWAITING_MOVE is never
        // overwritten with CANCELLED. It runs first because it flushes and clears the context; the house
        // is then reloaded with a locking read (latest committed row even under REPEATABLE READ), so
        // saving it cannot write back a stale vacancy count.
        matchRequestRepository.cancelPendingOfHouse(houseId);
        houseRepository.findByIdForUpdate(houseId).ifPresent(house -> {
            house.setIsAcceptingMatches(false);
            houseRepository.save(house);
        });
        List<HouseRemovalRequest> openRemovals =
                houseRemovalRequestRepository.findByHouseIdAndStatusOrderByCreatedAtAsc(houseId, RemovalStatus.OPEN);
        if (!openRemovals.isEmpty()) {
            LocalDateTime now = AppTime.nowUtc(clock);
            openRemovals.forEach(r -> {
                r.setStatus(RemovalStatus.CANCELLED);
                r.setResolvedAt(now);
            });
            houseRemovalRequestRepository.saveAll(openRemovals);
        }
    }
}
