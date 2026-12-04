package com.nossoteto.integration;

import com.nossoteto.model.Chore;
import com.nossoteto.model.ChoreSwap;
import com.nossoteto.model.Expense;
import com.nossoteto.model.ExpenseSplit;
import com.nossoteto.model.ExpenseSplitVote;
import com.nossoteto.model.Grocery;
import com.nossoteto.model.House;
import com.nossoteto.model.HouseRemovalRequest;
import com.nossoteto.model.HouseRemovalVote;
import com.nossoteto.model.MatchRequest;
import com.nossoteto.model.MatchVote;
import com.nossoteto.model.PasswordResetToken;
import com.nossoteto.model.Permission;
import com.nossoteto.model.PointLedgerEntry;
import com.nossoteto.model.RefreshToken;
import com.nossoteto.model.ResidenceHistory;
import com.nossoteto.model.User;
import com.nossoteto.model.UserProfile;
import jakarta.persistence.Entity;
import org.hibernate.boot.Metadata;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistry;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.cfg.AvailableSettings;
import org.hibernate.mapping.Column;
import org.hibernate.mapping.PersistentClass;
import org.hibernate.type.SqlTypes;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.core.type.filter.AnnotationTypeFilter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MySqlSchemaCompatibilityTest {

    private static final Pattern FLYWAY_VERSION = Pattern.compile("^V(\\d+)__.+\\.sql$");

    private static final List<Class<?>> EXPECTED_ENTITIES = List.of(
            Chore.class,
            ChoreSwap.class,
            Expense.class,
            ExpenseSplit.class,
            ExpenseSplitVote.class,
            Grocery.class,
            House.class,
            HouseRemovalRequest.class,
            HouseRemovalVote.class,
            MatchRequest.class,
            MatchVote.class,
            PasswordResetToken.class,
            Permission.class,
            PointLedgerEntry.class,
            RefreshToken.class,
            ResidenceHistory.class,
            User.class,
            UserProfile.class
    );

    @Test
    void allEntitiesShouldMapEnumColumnsAsVarcharOnMySqlDialect() throws ClassNotFoundException {
        ClassPathScanningCandidateComponentProvider scanner =
                new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(Entity.class));

        List<Class<?>> entityClasses = new ArrayList<>();
        for (BeanDefinition bd : scanner.findCandidateComponents("com.nossoteto.model")) {
            entityClasses.add(Class.forName(bd.getBeanClassName()));
        }

        assertTrue(entityClasses.size() >= EXPECTED_ENTITIES.size(),
                () -> "Expected at least " + EXPECTED_ENTITIES.size()
                        + " @Entity classes in com.nossoteto.model, found " + entityClasses.size());
        for (Class<?> expected : EXPECTED_ENTITIES) {
            assertTrue(entityClasses.contains(expected),
                    () -> "Expected " + expected.getSimpleName() + " in scanned JPA entities");
        }

        StandardServiceRegistry registry = new StandardServiceRegistryBuilder()
                .applySetting(AvailableSettings.DIALECT, "org.hibernate.dialect.MySQLDialect")
                .build();
        try {
            MetadataSources sources = new MetadataSources(registry);
            entityClasses.forEach(sources::addAnnotatedClass);
            Metadata metadata = sources.buildMetadata();

            for (PersistentClass entityBinding : metadata.getEntityBindings()) {
                for (Column column : entityBinding.getTable().getColumns()) {
                    Integer sqlTypeCode = column.getSqlTypeCode(metadata);
                    assertNotEquals(
                            SqlTypes.ENUM,
                            sqlTypeCode,
                            () -> "Table '" + entityBinding.getTable().getName()
                                    + "' column '" + column.getName()
                                    + "' mapped as MySQL ENUM instead of VARCHAR (breaks Flyway schema validation)"
                    );
                }
            }
        } finally {
            StandardServiceRegistryBuilder.destroy(registry);
        }
    }

    @Test
    void flywayMigrationsShouldBeContinuousFromV1ThroughV13() throws IOException {
        PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();
        Resource[] resources = resolver.getResources("classpath:db/migration/V*__*.sql");

        Set<Integer> versions = new TreeSet<>();
        for (Resource resource : resources) {
            String filename = resource.getFilename();
            assertTrue(filename != null, "Migration filename must not be null");
            Matcher matcher = FLYWAY_VERSION.matcher(filename);
            assertTrue(matcher.matches(), () -> "Invalid Flyway migration filename: " + filename);
            int version = Integer.parseInt(matcher.group(1));
            assertTrue(versions.add(version), () -> "Duplicate Flyway migration version V" + version);
        }

        Set<Integer> expected = new TreeSet<>();
        for (int v = 1; v <= 13; v++) {
            expected.add(v);
        }
        assertEquals(expected, versions, "Expected continuous Flyway migrations V1..V13 without gaps");
    }
}
