package cn.edu.nju.Iot_Verify.util.mapper;

import cn.edu.nju.Iot_Verify.dto.simulation.SimulationTraceDto;
import cn.edu.nju.Iot_Verify.dto.simulation.SimulationTraceSummaryDto;
import cn.edu.nju.Iot_Verify.dto.model.AttackScenarioDto;
import cn.edu.nju.Iot_Verify.dto.model.ModelSemanticsDto;
import cn.edu.nju.Iot_Verify.dto.model.RunInitiator;
import cn.edu.nju.Iot_Verify.po.SimulationTracePo;
import cn.edu.nju.Iot_Verify.repository.projection.SimulationTraceSummaryProjection;
import cn.edu.nju.Iot_Verify.exception.PersistedDataIntegrityException;
import cn.edu.nju.Iot_Verify.util.JsonUtils;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SimulationTraceMapperTest {

    private final SimulationTraceMapper mapper = new SimulationTraceMapper();
    private static final String VALID_STATE_JSON = "{\"stateIndex\":1,\"devices\":[],"
            + "\"triggeredRules\":[],\"compromisedAutomationLinks\":[]}";
    private static final String MODEL_SNAPSHOT_JSON = "{\"capturedAt\":\"2026-07-12T09:30:00\","
            + "\"deviceCount\":1,\"ruleCount\":2,\"specificationCount\":0,"
            + "\"environmentVariableCount\":0,\"deviceTemplateCount\":1,\"templatesFrozen\":true}";
    private static final String MODEL_SEMANTICS_JSON = JsonUtils.toJson(
            ModelSemanticsDto.forRun(AttackScenarioDto.anyUpToBudget(2), true, 1, 2, 1));
    private static final String VALID_REQUEST_JSON = "{\"devices\":[{\"varName\":\"d1\","
            + "\"deviceLabel\":\"d1\",\"templateName\":\"t1\"}],"
            + "\"playbackNodes\":[{\"id\":\"d1\",\"templateName\":\"t1\",\"label\":\"d1\","
            + "\"position\":{\"x\":0,\"y\":0},\"state\":\"Working\",\"width\":160,\"height\":120}],\"rules\":["
            + "{\"id\":42,\"conditions\":[{\"deviceName\":\"d1\",\"attribute\":\"state\","
            + "\"targetType\":\"state\",\"relation\":\"=\",\"value\":\"Working\"}],"
            + "\"command\":{\"deviceName\":\"d1\",\"action\":\"stay\"},\"ruleString\":\"Rule A\"},"
            + "{\"id\":43,\"conditions\":[{\"deviceName\":\"d1\",\"attribute\":\"state\","
            + "\"targetType\":\"state\",\"relation\":\"=\",\"value\":\"Working\"}],"
            + "\"command\":{\"deviceName\":\"d1\",\"action\":\"stay\"},\"ruleString\":\"Rule B\"}],\"steps\":10,"
            + "\"attackScenario\":{\"mode\":\"ANY_UP_TO_BUDGET\",\"budget\":2},"
            + "\"enablePrivacy\":true}";

    private static String stateJson(int stateIndex) {
        return "{\"stateIndex\":" + stateIndex + ",\"devices\":[],"
                + "\"triggeredRules\":[],\"compromisedAutomationLinks\":[]}";
    }

    private SimulationTracePo samplePo() {
        return SimulationTracePo.builder()
                .id(1L)
                .userId(42L)
                .requestedSteps(10)
                .steps(3)
                .statesJson("[" + stateJson(1) + "," + stateJson(2) + ","
                        + stateJson(3) + "," + stateJson(4) + "]")
                .stateCount(4)
                .logsJson("[\"log1\",\"log2\"]")
                .generationIssuesJson("[]")
                .nusmvOutput("raw output")
                .requestJson(VALID_REQUEST_JSON)
                .templateSnapshotsJson("{\"light\":{\"Name\":\"Light\"}}")
                .modelSnapshotJson(MODEL_SNAPSHOT_JSON)
                .modelSemanticsJson(MODEL_SEMANTICS_JSON)
                .isAttack(true)
                .attackBudget(2)
                .enablePrivacy(true)
                .modeledDeviceAttackPointCount(1)
                .modeledFalsifiableReadingDeviceCount(1)
                .modeledAutomationLinkAttackPointCount(2)
                .createdAt(LocalDateTime.of(2026, 1, 1, 12, 0))
                .build();
    }

    @Test
    void toDto_null_returnsNull() {
        assertNull(mapper.toDto(null));
    }

    /**
     * {@code GET /api/simulate/traces/{id}/smv} answers 404 when a trajectory holds no model, so a
     * mapper that silently drops the column is indistinguishable from one that genuinely never had a
     * model — and it made the endpoint fail on every saved trajectory. The write side is the PO builder in
     * {@code SimulationServiceImpl}, so only the read direction is mapped here.
     */
    @Test
    void toDto_readsBackTheCheckedSmvModel() {
        SimulationTracePo po = samplePo();
        po.setSmvModelContent("MODULE main\n-- 客厅温度规则\nVAR x : boolean;\n");

        SimulationTraceDto dto = mapper.toDto(po);

        assertEquals(po.getSmvModelContent(), dto.getSmvModelContent(),
                "toDto must read the stored model back, or the download cannot serve it");
    }

    @Test
    void toDto_mapsAllFields() {
        SimulationTraceDto dto = mapper.toDto(samplePo());

        assertEquals(1L, dto.getId());
        assertEquals(42L, dto.getUserId());
        assertEquals(10, dto.getRequestedSteps());
        assertEquals(3, dto.getSteps());
        assertTrue(dto.isModelComplete());
        assertNotNull(dto.getStates());
        assertEquals(4, dto.getStates().size());
        assertEquals(List.of("log1", "log2"), dto.getLogs());
        assertEquals("raw output", dto.getNusmvOutput());
        assertTrue(dto.getRequestJson().contains("\"mode\":\"ANY_UP_TO_BUDGET\""));
        assertEquals(Boolean.TRUE, dto.getAttack());
        assertEquals(2, dto.getAttackBudget());
        assertEquals(Boolean.TRUE, dto.getEnablePrivacy());
        assertEquals(1, dto.getModelSemantics().getModeledDeviceAttackPointCount());
        assertEquals(1, dto.getModelSemantics().getModeledFalsifiableReadingDeviceCount());
        assertEquals(2, dto.getModelSemantics().getModeledAutomationLinkAttackPointCount());
        assertEquals(1, dto.getModelSnapshot().getDeviceCount());
        assertTrue(dto.getModelSnapshot().isTemplatesFrozen());
        assertEquals("{\"light\":{\"Name\":\"Light\"}}", dto.getTemplateSnapshotsJson());
        assertEquals(LocalDateTime.of(2026, 1, 1, 12, 0), dto.getCreatedAt());
        assertEquals("d1", dto.getPlaybackScene().nodes().get(0).getId());
        assertEquals(2, dto.getPlaybackScene().rules().size());
    }

    @Test
    void toDto_hidesInternalOwnershipAndRequestSnapshotFromJson() {
        ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());
        JsonNode json = objectMapper.valueToTree(mapper.toDto(samplePo()));

        assertFalse(json.has("userId"));
        assertFalse(json.has("requestJson"));
        assertFalse(json.has("templateSnapshotsJson"));
        assertTrue(json.path("modelSnapshot").path("templatesFrozen").asBoolean());
        assertTrue(json.path("isAttack").asBoolean());
        assertEquals(2, json.path("attackBudget").asInt());
    }
    @Test
    void toDto_nullStatesJson_failsClosed() {
        SimulationTracePo po = samplePo();
        po.setStatesJson(null);
        PersistedDataIntegrityException error = assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(po));
        assertEquals("statesJson", error.getField());
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = "null")
    void savedTraceWithMissingGenerationDiagnosticsCannotAppearComplete(String json) {
        SimulationTracePo po = samplePo();
        po.setGenerationIssuesJson(json);
        SimulationTraceSummaryProjection projection = validProjection(po.getId());
        when(projection.getGenerationIssuesJson()).thenReturn(json);

        assertEquals("generationIssuesJson", assertThrows(PersistedDataIntegrityException.class,
                () -> mapper.toDto(po)).getField());
        assertFalse(mapper.toSummaryProjectionDtoList(List.of(projection)).get(0).getDataAvailable());
    }

    @Test
    void toDto_emptyStatesJson_failsClosed() {
        SimulationTracePo po = samplePo();
        po.setStatesJson("[]");
        PersistedDataIntegrityException error = assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(po));
        assertEquals("statesJson", error.getField());
    }

    @Test
    void toDto_structurallyInvalidStatesJson_failsClosed() {
        for (String statesJson : List.of("[null]", "[{}]")) {
            SimulationTracePo po = samplePo();
            po.setStatesJson(statesJson);
            PersistedDataIntegrityException error = assertThrows(
                    PersistedDataIntegrityException.class, () -> mapper.toDto(po));
            assertEquals("statesJson", error.getField());
        }
    }

    @Test
    void toDto_rejectsStatesWithoutRequiredRuleEventLists() {
        SimulationTracePo po = samplePo();
        po.setStatesJson("[{\"stateIndex\":1,\"devices\":[]}]");
        po.setSteps(0);
        po.setStateCount(1);

        assertEquals("statesJson", assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(po)).getField());
    }

    @Test
    void toDto_bindsRuleEvidenceToTheFrozenRequestSnapshot() {
        SimulationTracePo valid = samplePo();
        valid.setStatesJson("[{\"stateIndex\":1,\"devices\":[],"
                + "\"triggeredRules\":[{\"ruleIndex\":1,\"ruleId\":\"43\","
                + "\"ruleLabel\":\"Rule B\"}],\"compromisedAutomationLinks\":[]}]");
        valid.setSteps(0);
        valid.setStateCount(1);
        assertDoesNotThrow(() -> mapper.toDto(valid));

        for (String evidence : List.of(
                "{\"ruleIndex\":2}",
                "{\"ruleIndex\":1,\"ruleId\":\"99\",\"ruleLabel\":\"Rule B\"}",
                "{\"ruleIndex\":1,\"ruleId\":\"43\",\"ruleLabel\":\"Forged\"}")) {
            SimulationTracePo corrupt = samplePo();
            corrupt.setStatesJson("[{\"stateIndex\":1,\"devices\":[],"
                    + "\"triggeredRules\":[],\"compromisedAutomationLinks\":["
                    + evidence + "]}]");
            corrupt.setSteps(0);
            corrupt.setStateCount(1);

            assertEquals("statesJson", assertThrows(
                    PersistedDataIntegrityException.class, () -> mapper.toDto(corrupt)).getField());
        }
    }

    @Test
    void nonSequentialStateIndexesFailClosedInDetail() {
        for (String statesJson : List.of(
                "[" + stateJson(2) + "]",
                "[" + stateJson(1) + "," + stateJson(1) + "]",
                "[" + stateJson(1) + "," + stateJson(3) + "]")) {
            SimulationTracePo po = samplePo();
            po.setStatesJson(statesJson);

            assertEquals("statesJson", assertThrows(
                    PersistedDataIntegrityException.class, () -> mapper.toDto(po)).getField());
        }
    }

    @Test
    void incompleteTraceDeviceIdentityFailsClosedInDetail() {
        for (String deviceJson : List.of(
                "{\"deviceLabel\":\"Hall light\",\"templateName\":\"Light\",\"variables\":[]}",
                "{\"deviceId\":\"light_1\",\"templateName\":\"Light\",\"variables\":[]}",
                "{\"deviceId\":\"light_1\",\"deviceLabel\":\"Hall light\",\"variables\":[]}")) {
            SimulationTracePo po = samplePo();
            po.setStatesJson("[{\"stateIndex\":1,\"devices\":[" + deviceJson + "],"
                    + "\"triggeredRules\":[],\"compromisedAutomationLinks\":[]}]");

            assertEquals("statesJson", assertThrows(
                    PersistedDataIntegrityException.class, () -> mapper.toDto(po)).getField());
        }
    }

    @Test
    void missingPersistedRunContextFailsClosedInDetail() {
        SimulationTracePo missingAttack = samplePo();
        missingAttack.setIsAttack(null);
        assertEquals("isAttack", assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(missingAttack)).getField());

        SimulationTracePo missingBudget = samplePo();
        missingBudget.setAttackBudget(null);
        assertEquals("attackBudget", assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(missingBudget)).getField());

        SimulationTracePo missingPrivacy = samplePo();
        missingPrivacy.setEnablePrivacy(null);
        assertEquals("enablePrivacy", assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(missingPrivacy)).getField());

        SimulationTracePo missingSemantics = samplePo();
        missingSemantics.setModelSemanticsJson(null);
        assertEquals("modelSemanticsJson", assertThrows(
                PersistedDataIntegrityException.class, () -> mapper.toDto(missingSemantics)).getField());
    }

    @Test
    void summaryProjectionRejectsInconsistentAttackContext() {
        SimulationTraceSummaryProjection projection = validProjection(4L);
        when(projection.getIsAttack()).thenReturn(false);
        when(projection.getAttackBudget()).thenReturn(9);
        when(projection.getEnablePrivacy()).thenReturn(false);

        assertEquals("attackBudget", assertThrows(
                PersistedDataIntegrityException.class,
                () -> mapper.toSummaryProjectionDto(projection)).getField());
    }

    @Test
    void summaryProjectionList_isolatesMissingPersistedRunContext() {
        SimulationTraceSummaryProjection projection = validProjection(5L);
        when(projection.getRequestedSteps()).thenReturn(1);
        when(projection.getSteps()).thenReturn(0);
        when(projection.getStateCount()).thenReturn(1);
        when(projection.getEnablePrivacy()).thenReturn((Boolean) null);

        List<SimulationTraceSummaryDto> list = mapper.toSummaryProjectionDtoList(List.of(projection));

        assertEquals(1, list.size());
        assertFalse(list.get(0).getDataAvailable());
        assertEquals(5L, list.get(0).getId());
        assertEquals("PERSISTED_SEMANTIC_DATA_INVALID", list.get(0).getUnavailableReasonCode());
    }

    @Test
    void summaryProjectionListDoesNotMisreportProgrammingErrorsAsCorruptData() {
        SimulationTraceSummaryProjection projection = mock(SimulationTraceSummaryProjection.class);
        when(projection.getId()).thenThrow(new IllegalStateException("unexpected mapper bug"));

        assertThrows(IllegalStateException.class,
                () -> mapper.toSummaryProjectionDtoList(List.of(projection)));
    }

    @Test
    void emptyOrContradictoryStructuredContextFailsClosed() {
        SimulationTracePo emptySemantics = samplePo();
        emptySemantics.setModelSemanticsJson("{}");
        assertEquals("modelSemanticsJson", assertThrows(
                PersistedDataIntegrityException.class,
                () -> mapper.toDto(emptySemantics)).getField());

        SimulationTracePo emptySnapshot = samplePo();
        emptySnapshot.setModelSnapshotJson("{}");
        assertEquals("modelSnapshotJson", assertThrows(
                PersistedDataIntegrityException.class,
                () -> mapper.toDto(emptySnapshot)).getField());

        SimulationTracePo contradictoryCounts = samplePo();
        contradictoryCounts.setModeledDeviceAttackPointCount(0);
        assertEquals("modelSemanticsJson", assertThrows(
                PersistedDataIntegrityException.class,
                () -> mapper.toDto(contradictoryCounts)).getField());
    }

    @Test
    void summaryProjectionValidatesSemanticsThatAreNotReturnedInTheSummary() {
        SimulationTraceSummaryProjection projection = validProjection(6L);
        when(projection.getModelSemanticsJson()).thenReturn("{}");

        assertEquals("modelSemanticsJson", assertThrows(
                PersistedDataIntegrityException.class,
                () -> mapper.toSummaryProjectionDto(projection)).getField());
    }

    @Test
    void summaryProjectionValidatesMetadataAndMapsSummary() {
        SimulationTraceSummaryDto summary = mapper.toSummaryProjectionDto(validProjection(7L));

        assertEquals(7L, summary.getId());
        assertEquals(RunInitiator.AI_ASSISTANT, summary.getInitiator());
        assertEquals(2, summary.getSteps());
        assertTrue(summary.getDataAvailable());
    }

    /**
     * Both arms of the model-presence flag; see {@code TraceMapperTest} for why the true case is the
     * one that carries the weight ({@code Boolean.TRUE.equals(null)} is {@code false}, so a
     * false-only test passes even against a mapper that drops the field).
     */
    @Test
    void summaryProjectionCarriesStoredModelPresence() {
        SimulationTraceSummaryProjection projection = validProjection(12L);
        when(projection.getHasSmvModel()).thenReturn(true);

        assertEquals(Boolean.TRUE, mapper.toSummaryProjectionDto(projection).getHasSmvModel());
    }

    @Test
    void summaryProjectionReportsAbsentModelAsFalseRatherThanNull() {
        SimulationTraceSummaryProjection projection = validProjection(13L);
        when(projection.getHasSmvModel()).thenReturn(null);

        assertEquals(Boolean.FALSE, mapper.toSummaryProjectionDto(projection).getHasSmvModel());
    }

    @Test
    void summaryProjectionRejectsInvalidStateMetadata() {
        SimulationTraceSummaryProjection projection = validProjection(8L);
        when(projection.getStateCount()).thenReturn(2);

        assertEquals("stateCount", assertThrows(
                PersistedDataIntegrityException.class,
                () -> mapper.toSummaryProjectionDto(projection)).getField());
    }

    private SimulationTraceSummaryProjection validProjection(Long id) {
        SimulationTraceSummaryProjection projection = mock(SimulationTraceSummaryProjection.class);
        when(projection.getId()).thenReturn(id);
        when(projection.getInitiator()).thenReturn(RunInitiator.AI_ASSISTANT);
        when(projection.getRequestedSteps()).thenReturn(10);
        when(projection.getSteps()).thenReturn(2);
        when(projection.getStateCount()).thenReturn(3);
        when(projection.getLogsJson()).thenReturn("[]");
        when(projection.getGenerationIssuesJson()).thenReturn("[]");
        when(projection.getModelSnapshotJson()).thenReturn(MODEL_SNAPSHOT_JSON);
        when(projection.getModelSemanticsJson()).thenReturn(MODEL_SEMANTICS_JSON);
        when(projection.getIsAttack()).thenReturn(true);
        when(projection.getAttackBudget()).thenReturn(2);
        when(projection.getEnablePrivacy()).thenReturn(true);
        when(projection.getModeledDeviceAttackPointCount()).thenReturn(1);
        when(projection.getModeledFalsifiableReadingDeviceCount()).thenReturn(1);
        when(projection.getModeledAutomationLinkAttackPointCount()).thenReturn(2);
        return projection;
    }
}
