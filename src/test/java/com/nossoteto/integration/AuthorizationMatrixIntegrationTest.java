package com.nossoteto.integration;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class AuthorizationMatrixIntegrationTest {

    private static final String DENIED = "Insufficient permission";

    @Autowired private MockMvc mockMvc;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping handlerMapping;

    static Stream<Arguments> matrix() {
        return Stream.of(
                // UserController
                Arguments.of("GET", "/api/users/me", "ROLE_MANAGE_PROFILE", "read"),
                Arguments.of("GET", "/api/users/me/points", "ROLE_MANAGE_PROFILE", "read"),
                Arguments.of("PUT", "/api/users/me/profile", "ROLE_MANAGE_PROFILE", "write"),
                // HouseController
                Arguments.of("GET", "/api/houses", "ROLE_SEARCH_HOUSES", "read"),
                Arguments.of("GET", "/api/houses/h1", "ROLE_SEARCH_HOUSES", "read"),
                Arguments.of("POST", "/api/houses", "ROLE_MANAGE_HOUSE", "write"),
                Arguments.of("PUT", "/api/houses/h1", "ROLE_MANAGE_HOUSE", "write"),
                Arguments.of("PUT", "/api/houses/h1/members/m1/admin", "ROLE_MANAGE_HOUSE", "write"),
                Arguments.of("POST", "/api/houses/h1/removals", "ROLE_MANAGE_HOUSE", "write"),
                Arguments.of("GET", "/api/houses/h1/removals", "ROLE_MANAGE_HOUSE", "read"),
                Arguments.of("DELETE", "/api/houses/h1/removals/r1", "ROLE_MANAGE_HOUSE", "write"),
                // MatchController
                Arguments.of("POST", "/api/matches/requests", "ROLE_MATCH", "write"),
                Arguments.of("GET", "/api/matches/requests/mine", "ROLE_MATCH", "read"),
                Arguments.of("DELETE", "/api/matches/requests/r1", "ROLE_MATCH", "write"),
                Arguments.of("GET", "/api/houses/h1/matches", "ROLE_MATCH", "read"),
                Arguments.of("POST", "/api/matches/requests/r1/vote", "ROLE_MATCH", "write"),
                Arguments.of("POST", "/api/matches/requests/cancel-others", "ROLE_MATCH", "write"),
                Arguments.of("POST", "/api/matches/requests/r1/retract", "ROLE_MATCH", "write"),
                // ExpenseController
                Arguments.of("GET", "/api/houses/h1/expenses", "ROLE_MANAGE_EXPENSES", "read"),
                Arguments.of("GET", "/api/houses/h1/expenses/summary", "ROLE_MANAGE_EXPENSES", "read"),
                Arguments.of("GET", "/api/houses/h1/expenses/e1/attachment", "ROLE_MANAGE_EXPENSES", "read"),
                Arguments.of("POST", "/api/houses/h1/expenses", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("PUT", "/api/houses/h1/expenses/e1", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("DELETE", "/api/houses/h1/expenses/e1", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("POST", "/api/houses/h1/expenses/e1/propose-split", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("POST", "/api/houses/h1/expenses/e1/vote-split", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("PUT", "/api/houses/h1/expenses/e1/pay", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("PUT", "/api/houses/h1/expenses/e1/splits/s1/confirm-received", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("PUT", "/api/houses/h1/expenses/e1/splits/s1/not-received", "ROLE_MANAGE_EXPENSES", "write"),
                Arguments.of("PUT", "/api/houses/h1/expenses/e1/recurrence", "ROLE_MANAGE_EXPENSES", "write"),
                // ChoreController
                Arguments.of("GET", "/api/houses/h1/chores", "ROLE_MANAGE_CHORES", "read"),
                Arguments.of("POST", "/api/houses/h1/chores", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("PUT", "/api/houses/h1/chores/c1/complete", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("PUT", "/api/houses/h1/chores/c1/uncomplete", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("PUT", "/api/houses/h1/chores/c1/reopen", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("PUT", "/api/houses/h1/chores/c1/rotation", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("GET", "/api/houses/h1/chores/swaps", "ROLE_MANAGE_CHORES", "read"),
                Arguments.of("POST", "/api/houses/h1/chores/c1/swaps", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("PUT", "/api/houses/h1/chores/swaps/s1/accept", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("PUT", "/api/houses/h1/chores/swaps/s1/reject", "ROLE_MANAGE_CHORES", "write"),
                Arguments.of("POST", "/api/houses/h1/chores/rotate", "ROLE_MANAGE_CHORES", "write"),
                // GroceryController
                Arguments.of("GET", "/api/houses/h1/groceries", "ROLE_MANAGE_GROCERIES", "read"),
                Arguments.of("POST", "/api/houses/h1/groceries", "ROLE_MANAGE_GROCERIES", "write"),
                Arguments.of("PUT", "/api/houses/h1/groceries/g1", "ROLE_MANAGE_GROCERIES", "write"),
                Arguments.of("DELETE", "/api/houses/h1/groceries/g1", "ROLE_MANAGE_GROCERIES", "write"),
                Arguments.of("PUT", "/api/houses/h1/groceries/g1/assign", "ROLE_MANAGE_GROCERIES", "write"),
                Arguments.of("DELETE", "/api/houses/h1/groceries/g1/assign", "ROLE_MANAGE_GROCERIES", "write"),
                Arguments.of("PUT", "/api/houses/h1/groceries/g1/purchase", "ROLE_MANAGE_GROCERIES", "write"),
                Arguments.of("PUT", "/api/houses/h1/groceries/g1/unpurchase", "ROLE_MANAGE_GROCERIES", "write"),
                // DashboardController
                Arguments.of("GET", "/api/houses/h1/dashboard", "ROLE_VIEW_DASHBOARD", "read"),
                // AdminController
                Arguments.of("GET", "/api/admin/users", "ROLE_ADMIN_USERS", "read"),
                Arguments.of("GET", "/api/admin/permissions", "ROLE_ADMIN_USERS", "read"),
                Arguments.of("PUT", "/api/admin/users/u1/permissions", "ROLE_ADMIN_USERS", "write"));
    }

    static Stream<Arguments> writeScopeOnlyEndpoints() {
        return Stream.of(
                Arguments.of("POST", "/api/users/me/welcome-ack"),
                Arguments.of("POST", "/api/houses/h1/leave"),
                Arguments.of("POST", "/api/houses/h1/removals/r1/vote"),
                Arguments.of("POST", "/api/matches/requests/r1/confirm-move"),
                Arguments.of("POST", "/api/matches/requests/r1/decline-move"));
    }

    private MockHttpServletRequestBuilder req(String method, String url) {
        return request(HttpMethod.valueOf(method), url).contentType(MediaType.APPLICATION_JSON).content("{}");
    }

    @ParameterizedTest(name = "{0} {1} sem token -> 401")
    @MethodSource("matrix")
    void withoutTokenIsUnauthorized(String method, String url, String permission, String scope) throws Exception {
        mockMvc.perform(req(method, url))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("Authentication required"));
    }

    @ParameterizedTest(name = "{0} {1} sem permissao -> 403")
    @MethodSource("matrix")
    void withoutPermissionIsForbidden(String method, String url, String permission, String scope) throws Exception {
        mockMvc.perform(req(method, url).with(jwt().jwt(j -> j.subject("matrix-user"))
                        .authorities(new SimpleGrantedAuthority("SCOPE_read"), new SimpleGrantedAuthority("SCOPE_write"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value(DENIED));
    }

    @ParameterizedTest(name = "{0} {1} scope errado -> 403")
    @MethodSource("matrix")
    void withWrongScopeIsForbidden(String method, String url, String permission, String scope) throws Exception {
        String wrong = "read".equals(scope) ? "SCOPE_write" : "SCOPE_read";
        mockMvc.perform(req(method, url).with(jwt().jwt(j -> j.subject("matrix-user"))
                        .authorities(new SimpleGrantedAuthority(permission), new SimpleGrantedAuthority(wrong))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value(DENIED));
    }

    @ParameterizedTest(name = "{0} {1} permissao+scope -> passa da camada de permissao")
    @MethodSource("matrix")
    void withPermissionAndScopePassesTheAuthorityLayer(String method, String url, String permission, String scope) throws Exception {
        MvcResult r = mockMvc.perform(req(method, url).with(jwt().jwt(j -> j.subject("matrix-user"))
                        .authorities(new SimpleGrantedAuthority(permission), new SimpleGrantedAuthority("SCOPE_" + scope))))
                .andReturn();
        // Downstream may answer 400/403/404 (house checks, unknown user "matrix-user"), but never the authority-layer denial.
        assertFalse(r.getResponse().getContentAsString().contains(DENIED), method + " " + url);
    }

    @ParameterizedTest(name = "{0} {1} exige apenas SCOPE_write")
    @MethodSource("writeScopeOnlyEndpoints")
    void writeScopeOnlyEndpointsAllowWriteScopeAndRejectReadOrAnonymous(String method, String url) throws Exception {
        mockMvc.perform(req(method, url))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").value("Authentication required"));

        mockMvc.perform(req(method, url)
                        .with(jwt().jwt(j -> j.subject("matrix-user")).authorities(new SimpleGrantedAuthority("SCOPE_read"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value(DENIED));

        MvcResult r = mockMvc.perform(req(method, url)
                        .with(jwt().jwt(j -> j.subject("matrix-user")).authorities(new SimpleGrantedAuthority("SCOPE_write"))))
                .andReturn();
        assertFalse(r.getResponse().getContentAsString().contains(DENIED), method + " " + url);
    }

    @Test
    void publicAuthEndpointsAreAccessibleWithoutToken() throws Exception {
        mockMvc.perform(request(HttpMethod.POST, "/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("name is required"));

        mockMvc.perform(request(HttpMethod.POST, "/api/auth/password-reset")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"nobody@nossoteto.local\"}"))
                .andExpect(status().isAccepted());

        MvcResult confirmResult = mockMvc.perform(request(HttpMethod.POST, "/api/auth/password-reset/confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"invalid-token\",\"newPassword\":\"senhaSegura123\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("invalid or expired token"))
                .andReturn();
        assertNotEquals(401, confirmResult.getResponse().getStatus());
    }

    @Test
    void everyApiControllerEndpointIsCoveredByThisAuthorizationMatrix() {
        Set<String> actualRoutes = new TreeSet<>();
        for (RequestMappingInfo info : handlerMapping.getHandlerMethods().keySet()) {
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            Set<String> patterns = info.getPatternValues();
            for (String pattern : patterns) {
                if (!pattern.startsWith("/api/")) {
                    continue;
                }
                for (RequestMethod method : methods) {
                    actualRoutes.add(method.name() + " " + normalizePattern(pattern));
                }
            }
        }

        Set<String> coveredRoutes = new TreeSet<>();
        matrix().forEach(args -> coveredRoutes.add(
                args.get()[0] + " " + normalizeSampleUrl((String) args.get()[1])));
        writeScopeOnlyEndpoints().forEach(args -> coveredRoutes.add(
                args.get()[0] + " " + normalizeSampleUrl((String) args.get()[1])));
        coveredRoutes.add("POST /api/auth/register");
        coveredRoutes.add("POST /api/auth/password-reset");
        coveredRoutes.add("POST /api/auth/password-reset/confirm");

        assertEquals(actualRoutes, coveredRoutes,
                "Every /api/** endpoint across all controllers must be present in AuthorizationMatrixIntegrationTest");
    }

    private static String normalizePattern(String pattern) {
        return pattern.replaceAll("\\{[^}]+}", "{id}");
    }

    private static String normalizeSampleUrl(String url) {
        return url
                .replace("/h1", "/{id}")
                .replace("/m1", "/{id}")
                .replace("/r1", "/{id}")
                .replace("/e1", "/{id}")
                .replace("/s1", "/{id}")
                .replace("/c1", "/{id}")
                .replace("/g1", "/{id}")
                .replace("/u1", "/{id}");
    }
}
