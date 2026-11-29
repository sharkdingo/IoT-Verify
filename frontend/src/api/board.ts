// src/api/board.ts - Board API（自动解包Result<T>）
import api from './http';
import { unpack } from './resultEnvelope';
import type { BoardModelFingerprints } from '@/types/modelSemantics';
import { isModelFingerprint } from '@/utils/modelComparison';
import { saveBlobResponseAsFile } from '@/utils/attachmentDownload';

// 引入类型
import type {
    DeviceRecommendation,
    RecommendationAdjustmentItem,
    RecommendationFilteredItem,
    SpecificationRecommendation
} from '@/types/recommendation'
import type { DeviceNode } from '../types/node'
import type {
    SpecCondition,
    Specification
} from '../types/spec'
import {
    type BoardUndoAvailability,
    type BoardUndoResult
} from '../types/boardEdit'
import type { BoardLayoutDto } from '../types/canvas'
import type {
    DuplicateRuleReasonCode,
    RuleForm,
    RuleDto,
    RuleSimilarityReasonCode,
    RuleSourceItemType
} from '../types/rule'
import type { DeviceTemplate } from '@/types/device'
import type {
    EnvironmentVariableUpdateRequest,
    ModelEnvironmentVariable
} from '@/types/model'
import type { ModelTokenSource } from '@/types/modelToken'

import type {
    InteractiveOperationStatus,
    TaskCancellationResult
} from '@/types/task'
import type { PortableSceneFile } from '@/types/scene'
import type {
    PersistedTrace,
    VerificationRequest,
    VerificationResult,
    VerificationRun,
    VerificationRunSummary,
    VerificationTask,
    VerificationTaskSummary
} from '@/types/verify'
import type {
    FaultLocalizationResult,
    FixApplyRequest,
    FixApplyResult,
    FixRequest,
    FixResult,
    FixSuggestion,
    PreferredRangeSelection
} from '@/types/fix'
import { assertRuleHasTrigger } from '../utils/rule'

import { normalizeModelRelation } from '@/utils/modelRequest'
import {
    validateScenarioRecommendationResponse,
    validateStandaloneRecommendationResponse
} from '@/utils/recommendationResponse'
import {
    validateDeviceRecommendationCandidate,
    validateSpecificationRecommendationCandidate
} from '@/utils/recommendationMaterialization'
import {
    markRecommendationResponseReceived,
    type OwnedRecommendationPostOptions
} from '@/utils/recommendationRequestRecovery'
import {
    validateHistoryDeletionReceipt,
    validateInteractiveOperationStatus,
    validateVerificationTask,
    validateVerificationTaskSummaryList,
    validateVerificationRun,
    validateVerificationRunSummaryList,
    validateVerificationResult,
    validateVerificationTrace,
    validateVerificationTraceList
} from '@/utils/runResponse'
import { validateTaskCancellationResult } from '@/utils/taskCancellationResponse'

import {
    BoardResponseContractError,
    type defaultTemplateRuntimeChangeFields,
    VALUE_BASED_RULE_SOURCE_TYPES,
    fromRuleDto,
    hasRuleConditionValue,
    parseBoardTemplateCatalog,
    requireBoardEditAvailability,
    requireCheckBoolean,
    requireCheckText,
    requireCurrentCount,
    requireImpactOperation,
    requireOperation,
    requireResponseArray,
    requireResponseRecord,
    requireRuleSourceType,
    requireUndoableEdit,
    requireUniqueIdentities,
    validateBackendRuleResult,
    validateBoardNodeResult,
    validateBoardSpecificationResult,
    validateDeviceTemplateResult,
    validateEnvironmentUpdateRequests,
    validateEnvironmentVariable
} from './boardModelResponse'
export { BOARD_RESPONSE_INCOMPLETE_CODE } from './boardModelResponse'

// Load receipt checks after dispatch so a first edit still uses the initiating session.
const loadBoardMutationReceipts = () => import('./boardMutationReceipts').catch((error: unknown) => {
    throw new BoardResponseContractError('Board mutation receipt', String(error))
})

export type {
    DeviceRecommendation,
    RecommendationAdjustmentItem,
    RecommendationFilteredItem,
    SpecificationRecommendation
} from '@/types/recommendation'

interface RecommendationResponse<T = any> {
    message: string
    count: number
    requestedCount: number
    validatedCount: number
    filteredCount: number
    filteredItems: RecommendationFilteredItem[]
    adjustedCount?: number
    adjustedItems?: RecommendationAdjustmentItem[]
    rawCandidateCount: number
    inspectedCount: number
    truncatedCount: number
    recommendations: T[]
}

interface DeviceRecommendationResponse<T = any> extends RecommendationResponse<T> {
    adjustedCount: number
    adjustedItems: RecommendationAdjustmentItem[]
}

export interface ScenarioRecommendationResponse {
    message: string
    count: number
    requestedCount: number
    validatedCount: number
    filteredCount: number
    filteredItems: RecommendationFilteredItem[]
    adjustedCount: number
    adjustedItems: RecommendationAdjustmentItem[]
    rawCandidateCount: number
    inspectedCount: number
    truncatedCount: number
    scenarioName: string
    rationale: string
    objectiveTargets: ScenarioObjectiveTargets
    objectiveStatus: 'COMPLETE' | 'PARTIAL'
    objectiveIssues: ScenarioObjectiveIssue[]
    verificationReady: boolean
    readinessIssues: ScenarioReadinessIssue[]
    semanticWarnings: ScenarioSemanticWarning[]
    scene: PortableSceneFile
}

export interface ScenarioObjectiveTargets {
    minDevices: number
    minRules: number
    minSpecs: number
}

export interface ScenarioRecommendationRequest extends ScenarioObjectiveTargets {
    maxDevices: number
    maxRules: number
    maxSpecs: number
    language?: string
    userRequirement?: string
    templateNames?: string[]
}

export interface ScenarioObjectiveIssue {
    code:
        | 'NO_DEVICES'
        | 'INSUFFICIENT_DEVICES'
        | 'NO_AUTOMATION_RULES'
        | 'INSUFFICIENT_AUTOMATION_RULES'
        | 'NO_SPECIFICATIONS'
        | 'INSUFFICIENT_SPECIFICATIONS'
    message: string
}

export interface ScenarioReadinessIssue {
    code: 'NO_DEVICES' | 'NO_SPECIFICATIONS'
    message: string
}

export interface ScenarioSemanticWarning {
    code: 'FILTERED_CANDIDATES' | 'NO_AUTOMATION_RULES' | 'UNREFERENCED_DEVICES'
    message: string
}

// These synchronous operations are bounded by the server's NuSMV/LLM/fix deadlines.
// Do not let Axios' shorter CRUD timeout report a false failure while the server is still working.
const SERVER_BOUNDED_REQUEST = { timeout: 0 } as const
const INTERACTIVE_CONTROL_REQUEST = { timeout: 2500 } as const

const requireValueBasedRuleSource = (source: any, sourceType: RuleSourceItemType) => {
    if (!source.relation || !hasRuleConditionValue(source.value)) {
        throw new Error(`Rule ${sourceType} condition requires relation and value`)
    }
    return {
        relation: normalizeModelRelation(source.relation) || String(source.relation),
        value: String(source.value)
    }
}

export interface BoardSemanticSnapshot {
    nodes: DeviceNode[]
    environmentVariables: ModelEnvironmentVariable[]
    rules: RuleForm[]
    specifications: Specification[]
    deviceTemplates: DeviceTemplate[]
}

export interface BoardWorkspaceSnapshot extends BoardSemanticSnapshot {
    editHistory: BoardUndoAvailability
}

export interface BoardModelComparison {
    fingerprints: BoardModelFingerprints
    scene: BoardSemanticSnapshot
}

/** Authoritative board state after a confirmed full-scene replacement (import or clear). */
export interface BoardSceneReplacementResult {
    nodes: DeviceNode[]
    environmentVariables: ModelEnvironmentVariable[]
    rules: RuleForm[]
    specs: Specification[]
    createdTemplates: DeviceTemplate[]
}

// RuleForm -> RuleDto. Shared by targeted create, checks, and explicit scene batch replacement.
// Client-created rules use a `rule_<timestamp>` id -> send null; persisted rules retain their numeric id.
const toRuleDto = (rule: RuleForm): RuleDto => {
    let id: number | null = null;
    if (rule.id && rule.id.startsWith('rule_')) {
        id = null;
    } else if (rule.id) {
        const num = Number(rule.id);
        if (!isNaN(num)) {
            id = num;
        }
    }
    return {
        id,
        conditions: rule.sources.map(source => {
            const sourceType = requireRuleSourceType(source.itemType)
            const shouldSendRelation = VALUE_BASED_RULE_SOURCE_TYPES.has(sourceType)
            const valueCondition = shouldSendRelation
                ? requireValueBasedRuleSource(source, sourceType)
                : null
            return {
                deviceName: String(source.fromId || ''),
                attribute: sourceType === 'state' ? 'state' : String(source.fromApi || ''),
                targetType: sourceType,
                relation: valueCondition?.relation,
                value: valueCondition?.value
            }
        }),
        command: {
            deviceName: String(rule.toId || ''),
            action: String(rule.toApi || ''),
            contentDevice: rule.contentDevice || null,
            content: rule.content || null
        },
        ruleString: String(rule.name || '')
    };
};

const toBackendSpecCondition = (condition: SpecCondition) => ({
    deviceId: condition.deviceId,
    targetType: condition.targetType,
    key: condition.key,
    ...(condition.propertyScope ? { propertyScope: condition.propertyScope } : {}),
    // Required for a variable condition and refused on any other type. Dropping it here is what
    // made every variable specification fail admission with "variableSource is required".
    ...(condition.targetType === 'variable' ? { variableSource: condition.variableSource } : {}),
    relation: normalizeModelRelation(condition.relation) || condition.relation,
    value: condition.value
});

// Only structured specification semantics cross the write boundary. The backend rebuilds
// labels, device summaries, and the user-facing formula preview from these fields.
const toBackendSpecificationWriteDto = (spec: Specification) => ({
    id: spec.id,
    name: spec.name.trim(),
    templateId: spec.templateId,
    aConditions: (spec.aConditions || []).map(toBackendSpecCondition),
    ifConditions: (spec.ifConditions || []).map(toBackendSpecCondition),
    thenConditions: (spec.thenConditions || []).map(toBackendSpecCondition)
});

/**
 * Targeted item changes in the backend's collection-mutation envelope.
 *
 * Rule reorder shares the envelope on the wire but not this type: it reports
 * `operation: "reordered"` with a null `affectedItem`, because one up/down press changes no single
 * record. `reorderRules` validates that shape itself rather than through
 * `validateCollectionMutationResult`, which requires `affectedItem`.
 */
export interface CollectionMutationResult<T> {
    operation: 'created' | 'deleted' | 'updated' | 'unchanged';
    affectedItem: T;
    currentItems: T[];
    currentCount: number;
    /** Undo availability after this reversible mutation, as reported by the server journal. */
    canUndo: boolean;
    canRedo: boolean;
    editHistoryRevision?: string;
}

type CommittedDeviceMutationResult = DeviceMutationResult & {
    operation: 'created';
    canUndo: true;
    canRedo: false;
}

export interface DuplicateRuleCheckResult {
    isDuplicate: boolean;
    requiresReview: boolean;
    matchedRule?: string | null;
    similarity: number;
    matchType: string;
    reasonCode: DuplicateRuleReasonCode;
    reason: string;
    message: string;
}

export interface RuleSimilarityResult {
    isSimilar: boolean;
    isDuplicate: boolean;
    requiresReview: boolean;
    matchedRule?: string | null;
    similarity: number;
    reasonCode: RuleSimilarityReasonCode;
    reason: string;
    message: string;
}

const DUPLICATE_RULE_REASON_CODES = new Set<DuplicateRuleReasonCode>([
    'NO_EXISTING_RULES',
    'EXACT_MATCH',
    'TRIGGER_SET_CONTAINS_OTHER',
    'SAME_TRIGGER_SHAPE_DIFFERENT_VALUES',
    'PARTIAL_TRIGGER_OVERLAP',
    'NO_MATCHING_SIGNATURE'
])

const RULE_SIMILARITY_REASON_CODES = new Set<RuleSimilarityReasonCode>([
    'NO_EXISTING_RULES',
    'EXACT_MATCH',
    'AI_DUPLICATE',
    'AI_SIMILAR',
    'AI_HIGH_SCORE_REVIEW',
    'AI_NO_SIGNIFICANT_SIMILARITY'
])

export interface EnvironmentVariableChange {
    changeType: 'ADDED' | 'UPDATED' | 'REMOVED';
    name: string;
    previousValue?: ModelEnvironmentVariable | null;
    currentValue?: ModelEnvironmentVariable | null;
    previousModelTokenSource?: ModelTokenSource;
    currentModelTokenSource?: ModelTokenSource;
}

export type EnvironmentVariableField = 'value' | 'trust' | 'privacy';

export interface EnvironmentVariablePatchResult {
    name: string;
    suppliedFields: EnvironmentVariableField[];
    changedFields: EnvironmentVariableField[];
    preservedFields: EnvironmentVariableField[];
    previousValue: ModelEnvironmentVariable;
    currentValue: ModelEnvironmentVariable;
}

export interface EnvironmentMutationResult {
    operation: 'updated' | 'unchanged';
    patchResults: EnvironmentVariablePatchResult[];
    environmentVariables: ModelEnvironmentVariable[];
    environmentChanges: EnvironmentVariableChange[];
    currentCount: number;
    canUndo?: boolean;
    canRedo?: boolean;
    editHistoryRevision?: string;
}

export interface DeviceMutationResult {
    operation: 'created' | 'updated' | 'renamed';
    affectedDevices: DeviceNode[];
    currentNodes: DeviceNode[];
    environmentVariables: ModelEnvironmentVariable[];
    environmentChanges: EnvironmentVariableChange[];
    currentSpecifications: Specification[];
    previousLabel?: string;
    updatedSpecificationCount: number;
    currentCount: number;
    canUndo?: boolean;
    canRedo?: boolean;
    editHistoryRevision?: string;
}

export interface DeviceLayout {
    position: { x: number; y: number };
    width: number;
    height: number;
}

export interface DeviceRuntimeValues {
    state?: string;
    currentStateTrust?: string;
    currentStatePrivacy?: string;
    variables?: DeviceNode['variables'];
    privacies?: DeviceNode['privacies'];
}

export interface DeviceRuntimeUpdate {
    expected: DeviceRuntimeValues;
    desired: DeviceRuntimeValues;
}

export type DeviceUpdateField =
    | 'position.x' | 'position.y' | 'width' | 'height'
    | 'state' | 'currentStateTrust' | 'currentStatePrivacy' | 'variables' | 'privacies';

export interface DeviceUpdateResult {
    operation: 'updated' | 'unchanged';
    mutationType: 'layout' | 'runtime';
    changedFields: DeviceUpdateField[];
    previousDevice: DeviceNode;
    currentDevice: DeviceNode;
    currentNodes: DeviceNode[];
    currentCount: number;
    canUndo?: boolean;
    canRedo?: boolean;
    editHistoryRevision?: string;
}

export interface DeviceDeletionResult {
    operation: 'preview' | 'deleted';
    impactToken: string;
    deletedDevice: DeviceNode;
    removedRules: RuleForm[];
    removedSpecifications: Specification[];
    environmentChanges: EnvironmentVariableChange[];
    snapshot: BoardWorkspaceSnapshot;
}

export interface BoardReplacementPreview {
    impactToken: string;
    deviceCount: number;
    environmentVariableCount: number;
    ruleCount: number;
    specificationCount: number;
    editHistoryEntryCount: number;
    templates: import('@/utils/templateUsage').TemplateUsage[];
}

export interface BoardEditHistoryClearPreview extends Pick<BoardUndoAvailability, 'canUndo' | 'canRedo'> {
    impactToken: string;
    entryCount: number;
}

export interface BoardReplacementStaleData {
    reasonCode: 'BOARD_REPLACEMENT_STALE';
    currentPreview: BoardReplacementPreview;
}

export type DefaultTemplateResetChangeType =
    | 'RESTORE_MISSING'
    | 'REFRESH_DEFAULT'
    | 'REPLACE_CUSTOM_NAME_COLLISION'
    | 'REMOVE_OBSOLETE_DEFAULT'

export type DefaultTemplateResetBlockerReasonCode =
    | 'DEVICE_INSTANCE_INCOMPATIBLE'
    | 'AUTOMATION_RULE_INCOMPATIBLE'
    | 'SPECIFICATION_INCOMPATIBLE'
    | 'ENVIRONMENT_POOL_INCOMPATIBLE'
    | 'BOARD_MODEL_INCOMPATIBLE'

export interface DefaultTemplateRuntimeChange {
    field: typeof defaultTemplateRuntimeChangeFields[number]
    itemName?: string
    previousValue: string | null
    currentValue: string | null
}

export interface DefaultTemplateResetResult {
    operation: 'preview' | 'reset';
    impactToken: string;
    canApply: boolean;
    editHistoryEntryCount: number;
    templateChanges: Array<{
        templateName: string;
        changeType: DefaultTemplateResetChangeType;
        semanticsChanged: boolean;
    }>;
    affectedDevices: Array<{
        deviceId: string;
        deviceLabel: string;
        templateName: string;
        runtimeChanges: DefaultTemplateRuntimeChange[];
    }>;
    blockers: Array<{
        itemLabel: string;
        reasonCode: DefaultTemplateResetBlockerReasonCode;
        reason: string;
    }>;
    environmentChanges: EnvironmentVariableChange[];
    currentTemplates: DeviceTemplate[];
    currentNodes: DeviceNode[];
    environmentVariables: ModelEnvironmentVariable[];
}

export interface DeviceTemplateDeletionResult {
    operation: 'preview' | 'deleted';
    impactToken: string;
    canDelete: boolean;
    editHistoryEntryCount: number;
    template: DeviceTemplate;
    deletedTemplate?: DeviceTemplate;
    blockers: Array<{
        reasonCode: 'DEVICE_INSTANCE_USES_TEMPLATE' | string;
        itemId: string;
        itemLabel: string;
        reason: string;
    }>;
    currentTemplates: DeviceTemplate[];
}

const validateBoardLayoutResponse = (value: unknown, context: string): BoardLayoutDto => {
    const envelope = requireResponseRecord(value, context)
    if (envelope.code !== 200) {
        throw new BoardResponseContractError(context, 'expected a successful response envelope')
    }
    const layout = requireResponseRecord(envelope.data, context)
    const pan = requireResponseRecord(layout.canvasPan, `${context}.canvasPan`)
    if (!Number.isFinite(pan.x) || !Number.isFinite(pan.y)) {
        throw new BoardResponseContractError(context, 'canvasPan must contain finite coordinates')
    }
    if (!Number.isFinite(layout.canvasZoom) || layout.canvasZoom <= 0) {
        throw new BoardResponseContractError(context, 'canvasZoom must be finite and positive')
    }
    const panels = requireResponseRecord(layout.panels, `${context}.panels`)
    for (const name of ['control', 'inspector']) {
        const panelContext = `${context}.panels.${name}`
        const panel = requireResponseRecord(panels[name], panelContext)
        requireCheckBoolean(panel, 'collapsed', panelContext)
        requireCheckText(panel, 'activeSection', panelContext)
        if (!Number.isFinite(panel.width) || panel.width <= 0) {
            throw new BoardResponseContractError(panelContext, 'width must be finite and positive')
        }
    }
    return layout as BoardLayoutDto
}

const requireCheckSimilarity = (result: Record<string, any>, context: string): number => {
    if (typeof result.similarity !== 'number'
        || !Number.isFinite(result.similarity)
        || result.similarity < 0
        || result.similarity > 1) {
        throw new BoardResponseContractError(context, 'similarity must be a number from 0 to 1')
    }
    return result.similarity
}

const requireOptionalCheckText = (
    result: Record<string, any>,
    field: string,
    context: string
): string | null | undefined => {
    const value = result[field]
    if (value === null || value === undefined) return value
    if (typeof value !== 'string') {
        throw new BoardResponseContractError(context, `${field} must be text or null`)
    }
    return value
}

const validateDuplicateRuleCheckResult = (value: unknown): DuplicateRuleCheckResult => {
    const context = 'Duplicate-rule check'
    const result = requireResponseRecord(value, context)
    requireCheckBoolean(result, 'isDuplicate', context)
    requireCheckBoolean(result, 'requiresReview', context)
    requireOptionalCheckText(result, 'matchedRule', context)
    requireCheckSimilarity(result, context)
    requireCheckText(result, 'matchType', context)
    const reasonCode = requireCheckText(result, 'reasonCode', context)
    if (!DUPLICATE_RULE_REASON_CODES.has(reasonCode as DuplicateRuleReasonCode)) {
        throw new BoardResponseContractError(context, 'reasonCode is invalid')
    }
    requireCheckText(result, 'reason', context)
    requireCheckText(result, 'message', context)
    return result as DuplicateRuleCheckResult
}

const validateRuleSimilarityResult = (value: unknown): RuleSimilarityResult => {
    const context = 'AI rule-similarity check'
    const result = requireResponseRecord(value, context)
    const isSimilar = requireCheckBoolean(result, 'isSimilar', context)
    const isDuplicate = requireCheckBoolean(result, 'isDuplicate', context)
    const requiresReview = requireCheckBoolean(result, 'requiresReview', context)
    if (isDuplicate && !isSimilar) {
        throw new BoardResponseContractError(context, 'a duplicate result must also be similar')
    }
    requireOptionalCheckText(result, 'matchedRule', context)
    const similarity = requireCheckSimilarity(result, context)
    if (requiresReview !== (isDuplicate || isSimilar || similarity >= 0.8)) {
        throw new BoardResponseContractError(context, 'requiresReview contradicts the similarity result')
    }
    const reasonCode = requireCheckText(result, 'reasonCode', context)
    if (!RULE_SIMILARITY_REASON_CODES.has(reasonCode as RuleSimilarityReasonCode)) {
        throw new BoardResponseContractError(context, 'reasonCode is invalid')
    }
    const expectedReasonCode: RuleSimilarityReasonCode = isDuplicate
        ? 'AI_DUPLICATE'
        : isSimilar
          ? 'AI_SIMILAR'
          : similarity >= 0.8
            ? 'AI_HIGH_SCORE_REVIEW'
            : 'AI_NO_SIGNIFICANT_SIMILARITY'
    if (reasonCode !== expectedReasonCode
        && !(reasonCode === 'EXACT_MATCH' && isDuplicate && similarity === 1)
        && !(reasonCode === 'NO_EXISTING_RULES' && !isSimilar && !isDuplicate && similarity === 0)) {
        throw new BoardResponseContractError(context, 'reasonCode contradicts the similarity result')
    }
    requireCheckText(result, 'reason', context)
    requireCheckText(result, 'message', context)
    return result as RuleSimilarityResult
}

export const validateBoardReplacementPreview = (value: unknown): BoardReplacementPreview => {
    const context = 'Scene replacement preview'
    const result = requireResponseRecord(value, context)
    if (typeof result.impactToken !== 'string' || !result.impactToken.trim()) {
        throw new BoardResponseContractError(context, 'impactToken is required')
    }
    for (const field of [
        'deviceCount',
        'environmentVariableCount',
        'ruleCount',
        'specificationCount',
        'editHistoryEntryCount'
    ]) {
        if (!Number.isSafeInteger(result[field]) || result[field] < 0) {
            throw new BoardResponseContractError(context, `${field} must be a non-negative integer`)
        }
    }
    if (!Array.isArray(result.templates)) {
        throw new BoardResponseContractError(context, 'templates must be an array')
    }
    const names = new Set<string>()
    let deviceCount = 0
    for (const value of result.templates) {
        const template = requireResponseRecord(value, context)
        if (typeof template.name !== 'string' || !template.name.trim()
            || template.name !== template.name.trim() || names.has(template.name.toLowerCase())
            || typeof template.defaultTemplate !== 'boolean'
            || !Number.isSafeInteger(template.deviceCount) || template.deviceCount < 0) {
            throw new BoardResponseContractError(context, 'invalid template usage')
        }
        names.add(template.name.toLowerCase())
        deviceCount += template.deviceCount
    }
    if (deviceCount !== result.deviceCount) {
        throw new BoardResponseContractError(context, 'template usage must cover every device exactly once')
    }
    return result as BoardReplacementPreview
}

const sameDeviceTemplateSnapshot = (left: DeviceTemplate, right: DeviceTemplate): boolean =>
    left.id === right.id
    && left.name === right.name
    && left.defaultTemplate === right.defaultTemplate
    // Both snapshots come from fields serialized by the same backend DTO, so key order is stable.
    && JSON.stringify(left.manifest) === JSON.stringify(right.manifest)

const validateDeviceTemplateDeletionResult = (
    value: unknown,
    expectedOperation: DeviceTemplateDeletionResult['operation'],
    expectedTemplateId: number,
    expectedImpactToken?: string
): DeviceTemplateDeletionResult => {
    const context = expectedOperation === 'preview'
        ? 'Device type deletion preview'
        : 'Device type deletion'
    const result = requireImpactOperation(value, expectedOperation, context, expectedImpactToken)
    if (typeof result.canDelete !== 'boolean') {
        throw new BoardResponseContractError(context, 'canDelete must be boolean')
    }
    if (!Number.isSafeInteger(result.editHistoryEntryCount) || result.editHistoryEntryCount < 0) {
        throw new BoardResponseContractError(context, 'editHistoryEntryCount must be a non-negative integer')
    }
    if (!Number.isSafeInteger(expectedTemplateId) || expectedTemplateId <= 0) {
        throw new BoardResponseContractError(context, 'the requested template id is invalid')
    }
    const template = validateDeviceTemplateResult(result.template, `${context} template`)
    if (template.id !== expectedTemplateId) {
        throw new BoardResponseContractError(context, 'template does not match the requested template')
    }
    const blockers = requireResponseArray<any>(result, context, 'blockers')
    blockers.forEach((blocker, index) => {
        const row = requireResponseRecord(blocker, `${context} blockers[${index}]`)
        for (const field of ['reasonCode', 'itemId', 'itemLabel', 'reason']) {
            if (typeof row[field] !== 'string' || !row[field].trim()) {
                throw new BoardResponseContractError(context, `blockers[${index}].${field} is required`)
            }
        }
    })
    if (result.canDelete !== (blockers.length === 0)) {
        throw new BoardResponseContractError(context, 'canDelete must match blockers')
    }
    const currentTemplates = requireResponseArray<DeviceTemplate>(result, context, 'currentTemplates')
    currentTemplates.forEach((item, index) =>
        validateDeviceTemplateResult(item, `${context} currentTemplates[${index}]`))
    if (currentTemplates.some(item => !Number.isSafeInteger(item.id) || Number(item.id) <= 0)) {
        throw new BoardResponseContractError(context, 'currentTemplates must include positive ids')
    }
    requireUniqueIdentities(
        currentTemplates,
        item => item.name.trim().toLowerCase(),
        context,
        'currentTemplates'
    )
    requireUniqueIdentities(currentTemplates, item => Number(item.id), context, 'currentTemplates')
    if (expectedOperation === 'deleted') {
        const deleted = validateDeviceTemplateResult(result.deletedTemplate, `${context} deletedTemplate`)
        if (deleted.id !== expectedTemplateId
            || !sameDeviceTemplateSnapshot(template, deleted)
            || currentTemplates.some(item => item.id === expectedTemplateId)) {
            throw new BoardResponseContractError(context, 'deletedTemplate contradicts currentTemplates')
        }
    } else {
        const current = currentTemplates.find(item => item.id === expectedTemplateId)
        if (!current || !sameDeviceTemplateSnapshot(template, current)) {
            throw new BoardResponseContractError(context, 'currentTemplates must retain the previewed template snapshot')
        }
    }
    return result as DeviceTemplateDeletionResult
}

export const parseDeviceTemplateDeletionPreview = (
    value: unknown,
    expectedTemplateId: number
): DeviceTemplateDeletionResult => validateDeviceTemplateDeletionResult(
    value,
    'preview',
    expectedTemplateId
)

const parseBoardSemanticSnapshot = (value: unknown, context: string): BoardSemanticSnapshot => {
    const snapshot = requireResponseRecord(value, context)
    const rawNodes = requireResponseArray<DeviceNode>(snapshot.nodes, `${context}.nodes`)
        .map((node, index) => validateBoardNodeResult(node, `${context}.nodes[${index}]`))
    const rawRules = requireResponseArray<RuleDto>(snapshot.rules, `${context}.rules`)
        .map((rule, index) => validateBackendRuleResult(rule, `${context}.rules[${index}]`))
    const rawSpecifications = requireResponseArray<Specification>(
        snapshot.specifications,
        `${context}.specifications`
    ).map((spec, index) => validateBoardSpecificationResult(spec, `${context}.specifications[${index}]`))
    const environmentVariables = requireResponseArray<ModelEnvironmentVariable>(
        snapshot.environmentVariables,
        `${context}.environmentVariables`
    ).map((variable, index) =>
        validateEnvironmentVariable(variable, `${context}.environmentVariables[${index}]`))
    requireUniqueIdentities(rawNodes, node => node.id, context, 'nodes')
    requireUniqueIdentities(environmentVariables, variable => variable.name, context, 'environmentVariables')
    requireUniqueIdentities(rawRules, rule => Number(rule.id), context, 'rules')
    requireUniqueIdentities(rawSpecifications, specification => specification.id, context, 'specifications')
    return {
        nodes: rawNodes,
        environmentVariables,
        rules: rawRules.map(fromRuleDto),
        specifications: rawSpecifications,
        deviceTemplates: parseBoardTemplateCatalog(snapshot.deviceTemplates, `${context}.deviceTemplates`)
    }
}

export default {
    // ==== 节点 ====
    getSnapshot: async (): Promise<BoardWorkspaceSnapshot> => {
        const context = 'Board semantic snapshot'
        const snapshot = requireResponseRecord(unpack<unknown>(await api.get('/board/snapshot')), context)
        return {
            ...parseBoardSemanticSnapshot(snapshot, context),
            editHistory: requireBoardEditAvailability(snapshot.editHistory, `${context}.editHistory`)
        }
    },
    getModelFingerprints: async (): Promise<BoardModelComparison> => {
        const value = requireResponseRecord(
            unpack<unknown>(await api.get('/board/model-fingerprints')), 'Board model comparison'
        )
        if (!isModelFingerprint(value.verification) || !isModelFingerprint(value.simulation)) {
            throw new BoardResponseContractError('Board model comparison', 'both model fingerprints are required')
        }
        const version = value.modelSemanticsVersion
        if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
            throw new BoardResponseContractError('Board model comparison', 'modelSemanticsVersion must be a positive integer')
        }
        return {
            fingerprints: { verification: value.verification, simulation: value.simulation, modelSemanticsVersion: version },
            scene: parseBoardSemanticSnapshot(value.scene, 'Board model comparison.scene')
        }
    },
    getNodes: async (): Promise<DeviceNode[]> => {
        const nodes = requireResponseArray<DeviceNode>(
            unpack<unknown>(await api.get('/board/nodes')),
            'Device list'
        ).map((node, index) => validateBoardNodeResult(node, `Device list[${index}]`));
        requireUniqueIdentities(nodes, node => node.id, 'Device list', 'nodes')
        return nodes
    },
    addNodes: async (
        devices: DeviceNode[],
        environmentVariablePatches: ModelEnvironmentVariable[] = []
    ): Promise<CommittedDeviceMutationResult> => {
        const result = unpack<unknown>(await api.post('/board/nodes', {
            devices,
            environmentVariablePatches
        }));
        const { validateDeviceMutationResult } = await loadBoardMutationReceipts()
        return validateDeviceMutationResult(
            result,
            'created',
            devices.map(device => device.id),
            'Device creation'
        ) as CommittedDeviceMutationResult
    },
    updateNodeLayout: async (nodeId: string, layout: DeviceLayout): Promise<DeviceUpdateResult> => {
        const value = unpack<unknown>(await api.put(
                '/board/nodes/layout',
                layout,
                { params: { nodeId } }
            ))
        const { validateDeviceUpdateResult } = await loadBoardMutationReceipts()
        return validateDeviceUpdateResult(
            value,
            'layout',
            nodeId,
            layout
        )
    },
    updateNodeRuntime: async (nodeId: string, runtime: DeviceRuntimeUpdate): Promise<DeviceUpdateResult> => {
        const value = unpack<unknown>(await api.put(
                '/board/nodes/runtime',
                runtime,
                { params: { nodeId } }
            ))
        const { validateDeviceUpdateResult } = await loadBoardMutationReceipts()
        return validateDeviceUpdateResult(
            value,
            'runtime',
            nodeId,
            runtime
        )
    },
    renameNode: async (
        nodeId: string,
        label: string,
        expectedLabel: string
    ): Promise<DeviceMutationResult> => {
        const result = unpack<unknown>(
            await api.patch('/board/nodes/label', {
                label,
                expectedLabel
            }, { params: { nodeId } })
        );
        const { validateDeviceRenameResult } = await loadBoardMutationReceipts()
        return validateDeviceRenameResult(result, nodeId, label, expectedLabel)
    },
    previewNodeDeletion: async (nodeId: string): Promise<DeviceDeletionResult> =>
        {
        const value = unpack<unknown>(await api.get('/board/nodes/deletion-preview', { params: { nodeId } }))
        const { parseDeviceDeletionResult } = await loadBoardMutationReceipts()
        return parseDeviceDeletionResult(
            value,
            'preview',
            nodeId,
            'Device deletion preview'
        )
    },
    deleteNode: async (
        nodeId: string,
        impactToken: string
    ): Promise<DeviceDeletionResult> =>
        {
        const value = unpack<unknown>(await api.post('/board/nodes/delete', {
                impactToken
            }, { params: { nodeId } }))
        const { parseDeviceDeletionResult } = await loadBoardMutationReceipts()
        return parseDeviceDeletionResult(
            value,
            'deleted',
            nodeId,
            'Device deletion',
            impactToken
        )
    },

    // ==== 环境变量池 ====
    getEnvironment: async (): Promise<ModelEnvironmentVariable[]> => {
        const variables = requireResponseArray<ModelEnvironmentVariable>(
            unpack<unknown>(await api.get('/board/environment')),
            'Environment Pool'
        ).map((variable, index) => validateEnvironmentVariable(
            variable,
            `Environment Pool environmentVariables[${index}]`
        ));
        requireUniqueIdentities(variables, variable => variable.name, 'Environment Pool', 'environmentVariables')
        return variables
    },
    saveEnvironment: async (variables: EnvironmentVariableUpdateRequest[]): Promise<EnvironmentMutationResult> => {
        const validated = validateEnvironmentUpdateRequests(variables)
        const value = unpack<unknown>(await api.post('/board/environment', validated))
        const { validateEnvironmentMutationResult } = await loadBoardMutationReceipts()
        return validateEnvironmentMutationResult(
            value,
            validated
        );
    },

    // ==== 规约 ====
    getSpecs: async (): Promise<Specification[]> => {
        const specifications = requireResponseArray<Specification>(
            unpack<unknown>(await api.get('/board/specs')),
            'Specification list'
        )
            .map((spec, index) => validateBoardSpecificationResult(spec, `Specification list[${index}]`));
        requireUniqueIdentities(specifications, specification => specification.id, 'Specification list', 'specifications')
        return specifications
    },
    addSpec: async (spec: Specification): Promise<CollectionMutationResult<Specification>> => {
        const value = unpack<unknown>(await api.post('/board/specs', toBackendSpecificationWriteDto(spec)))
        const { validateCollectionMutationResult } = await loadBoardMutationReceipts()
        return validateCollectionMutationResult<Specification>(
            value,
            'created',
            'Specification creation',
            validateBoardSpecificationResult,
            specification => specification.id,
            spec.id
        );
    },
    updateSpec: async (expected: Specification, desired: Specification): Promise<CollectionMutationResult<Specification>> => {
        const id = String(expected.id || '').trim()
        if (!id || desired.id !== id) throw new Error('A specification edit must preserve its persisted identity')
        const value = unpack<unknown>(await api.put(`/board/specs/${encodeURIComponent(id)}`, {
                expected: toBackendSpecificationWriteDto(expected), desired: toBackendSpecificationWriteDto(desired)
            }))
        const { validateCollectionEditResult } = await loadBoardMutationReceipts()
        return validateCollectionEditResult(
            value,
            'Specification update', validateBoardSpecificationResult, spec => spec.id, id,
            toBackendSpecificationWriteDto
        )
    },
    removeSpec: async (spec: Specification): Promise<CollectionMutationResult<Specification>> => {
        const specId = String(spec.id || '').trim()
        if (!specId) throw new Error('Persisted specification id is required for deletion')
        const value = unpack<unknown>(await api.delete(`/board/specs/${encodeURIComponent(specId)}`, {
                data: toBackendSpecificationWriteDto(spec)
            }))
        const { validateCollectionMutationResult } = await loadBoardMutationReceipts()
        return validateCollectionMutationResult<Specification>(
            value,
            'deleted',
            'Specification deletion',
            validateBoardSpecificationResult,
            specification => specification.id,
            specId
        );
    },

    // ==== 规则（sources -> target） ====
    getRules: async (): Promise<RuleForm[]> => {
        const data = requireResponseArray<RuleDto>(
            unpack<unknown>(await api.get('/board/rules')),
            'Rule list'
        );
        const rules = data.map((rule, index) =>
            validateBackendRuleResult(rule, `Rule list[${index}]`))
        requireUniqueIdentities(rules, rule => Number(rule.id), 'Rule list', 'rules')
        return rules.map(fromRuleDto)
    },
    addRule: async (rule: RuleForm): Promise<CollectionMutationResult<RuleForm>> => {
        assertRuleHasTrigger(rule)

        const value = unpack<unknown>(await api.post('/board/rules', toRuleDto(rule)))
        const { validateCollectionMutationResult } = await loadBoardMutationReceipts()
        const result = validateCollectionMutationResult<RuleDto>(
            value,
            'created',
            'Rule creation',
            validateBackendRuleResult,
            rule => Number(rule.id)
        );
        return {
            ...result,
            affectedItem: fromRuleDto(result.affectedItem),
            currentItems: result.currentItems.map(fromRuleDto)
        };
    },
    updateRule: async (expected: RuleForm, desired: RuleForm): Promise<CollectionMutationResult<RuleForm>> => {
        const id = Number(expected.id)
        if (!Number.isSafeInteger(id) || id <= 0 || desired.id !== expected.id) {
            throw new Error('A rule edit must preserve its persisted identity')
        }
        assertRuleHasTrigger(desired)
        const value = unpack<unknown>(await api.put(`/board/rules/${id}`, {
                expected: toRuleDto(expected), desired: toRuleDto(desired)
            }))
        const { validateCollectionEditResult } = await loadBoardMutationReceipts()
        const result = validateCollectionEditResult(
            value,
            'Rule update', validateBackendRuleResult, rule => Number(rule.id), id,
            rule => toRuleDto(fromRuleDto(rule))
        )
        return { ...result, affectedItem: fromRuleDto(result.affectedItem), currentItems: result.currentItems.map(fromRuleDto) }
    },
    /**
     * Persists a new rule execution order. Reversible, so the result carries undo availability
     * alongside the authoritative ordering.
     */
    reorderRules: async (
        expectedRuleIds: string[],
        ruleIds: string[]
    ): Promise<{ rules: RuleForm[]; canUndo: true; canRedo: false; editHistoryRevision: string }> => {
        const toPersistedIds = (ids: string[], field: string) => ids.map(ruleId => {
            const numericId = Number(ruleId)
            if (!Number.isSafeInteger(numericId) || numericId <= 0) {
                throw new Error(`Every ${field} rule must have a persisted id before execution order can be changed`)
            }
            return numericId
        })
        const expectedPersistedIds = toPersistedIds(expectedRuleIds, 'expected')
        const persistedIds = toPersistedIds(ruleIds, 'requested')
        // Reorder is a collection-level edit, so the envelope carries no `affectedItem`; it is
        // validated here rather than through `validateCollectionMutationResult`.
        const envelope = requireResponseRecord(
            unpack<unknown>(await api.put('/board/rules/order', {
                expectedRuleIds: expectedPersistedIds,
                ruleIds: persistedIds
            })),
            'Rule reorder'
        )
        requireOperation(envelope, 'reordered', 'Rule reorder')
        if (envelope.affectedItem !== null) {
            throw new BoardResponseContractError('Rule reorder', 'affectedItem must be null')
        }
        const result = requireResponseArray<RuleDto>(envelope, 'Rule reorder', 'currentItems')
            .map((rule, index) => validateBackendRuleResult(rule, `Rule reorder[${index}]`))
        if (result.length !== persistedIds.length
            || result.some((rule, index) => rule.id !== persistedIds[index])) {
            throw new BoardResponseContractError(
                'Rule reorder',
                'the authoritative order must match the requested rule ids'
            )
        }
        requireCurrentCount(envelope, result, 'Rule reorder')
        requireUndoableEdit(envelope, 'Rule reorder', 'a committed reorder')
        return {
            rules: result.map(fromRuleDto),
            canUndo: envelope.canUndo,
            canRedo: envelope.canRedo,
            editHistoryRevision: requireBoardEditAvailability(envelope, 'Rule reorder').editHistoryRevision
        }
    },
    removeRule: async (rule: RuleForm): Promise<CollectionMutationResult<RuleForm>> => {
        const ruleId = String(rule.id || '').trim()
        const numericId = Number(ruleId);
        if (!Number.isSafeInteger(numericId) || numericId <= 0) {
            throw new Error('Persisted rule id is required for deletion');
        }
        const expected = toRuleDto(rule)
        const value = unpack<unknown>(await api.delete(`/board/rules/${numericId}`, { data: expected }))
        const { validateCollectionMutationResult } = await loadBoardMutationReceipts()
        const result = validateCollectionMutationResult<RuleDto>(
            value,
            'deleted',
            'Rule deletion',
            validateBackendRuleResult,
            rule => Number(rule.id),
            numericId
        );
        return {
            ...result,
            affectedItem: fromRuleDto(result.affectedItem),
            currentItems: result.currentItems.map(fromRuleDto)
        };
    },

    /**
     * Reverses the newest reversible board edit, or re-applies the newest undone one.
     *
     * The server journal is the authority for what is reversible and for the resulting
     * availability, so nothing about local history is sent. `applied: false` means there was
     * nothing left in that direction — an ordinary outcome that makes repeated calls idempotent.
     */
    /**
     * Current undo availability, with no side effects.
     *
     * Read on board load so the affordance is restored from server state — undo history survives a
     * reload, a second tab, and a different device, so it must not be inferred from local actions.
     * Returns availability only; all semantic collections are empty because this is a query, not
     * an update, and callers must not apply them.
     */
    getBoardEditAvailability: async (): Promise<BoardUndoAvailability> => {
        const value = unpack<unknown>(await api.get('/board/edits/availability'))
        const { parseBoardUndoResult } = await loadBoardMutationReceipts()
        const result = parseBoardUndoResult(
            value, 'availability')
        return { canUndo: result.canUndo, canRedo: result.canRedo, editHistoryRevision: result.editHistoryRevision }
    },

    applyBoardEditUndo: async (direction: 'undo' | 'redo', expectedEditHistoryRevision: string): Promise<BoardUndoResult> =>
        {
        const value = unpack<unknown>(await api.post(`/board/edits/${direction}`, { expectedEditHistoryRevision }))
        const { parseBoardUndoResult } = await loadBoardMutationReceipts()
        return parseBoardUndoResult(
            value, direction)
    },

    previewBoardEditHistoryClear: async (): Promise<BoardEditHistoryClearPreview> =>
        {
        const value = unpack<unknown>(await api.get('/board/edits/clear-preview'))
        const { validateBoardEditHistoryClearPreview } = await loadBoardMutationReceipts()
        return validateBoardEditHistoryClearPreview(
            value)
    },

    clearBoardEditHistory: async (impactToken: string): Promise<BoardUndoAvailability> => {
        const value = unpack<unknown>(await api.post('/board/edits/clear', { impactToken }))
        const { parseBoardUndoResult } = await loadBoardMutationReceipts()
        const result = parseBoardUndoResult(
            value, 'clear')
        return { canUndo: result.canUndo, canRedo: result.canRedo, editHistoryRevision: result.editHistoryRevision }
    },

    /** Returns the authoritative current-board impact that the user must confirm. */
    previewBoardReplacement: async (): Promise<BoardReplacementPreview> => {
        return validateBoardReplacementPreview(
            unpack<unknown>(await api.get('/board/replacement-preview'))
        )
    },

    /**
     * Imports a portable scene, atomically replacing the whole board.
     *
     * The validated file is sent verbatim: the server owns the portable → internal mapping, so this
     * client does not restate how portable rules and specifications become write DTOs. That mapping
     * used to be duplicated here and in the backend's chat-apply path, and the two could disagree on
     * any field — the same dropped field failed three times before both copies agreed.
     */
    importScene: async (request: {
        impactToken: string,
        scene: PortableSceneFile
    }): Promise<BoardSceneReplacementResult> => {
        if (!request.impactToken.trim()) {
            throw new Error('Scene import requires a confirmed impact token')
        }
        const value = unpack<unknown>(await api.post('/board/scene', {
                impactToken: request.impactToken,
                scene: request.scene
            }))
        const { validateBoardBatchResult } = await loadBoardMutationReceipts()
        const saved = validateBoardBatchResult(
            value
        );
        return {
            ...saved,
            rules: saved.rules.map(fromRuleDto)
        };
    },

    /**
     * Clears the board atomically: every semantic collection is replaced with an empty one.
     *
     * Separate from {@link importScene} because a clear has no portable file behind it — it commits
     * empty internal collections directly, so routing it through the scene format would mean
     * inventing an empty scene document for a command that never had one.
     */
    clearBoardScene: async (impactToken: string): Promise<BoardSceneReplacementResult> => {
        if (!impactToken.trim()) {
            throw new Error('Scene clear requires a confirmed impact token')
        }
        const value = unpack<unknown>(await api.post('/board/batch', {
                impactToken,
                nodes: [],
                environmentVariables: [],
                rules: [],
                specs: [],
                templateSnapshots: []
            }))
        const { validateBoardBatchResult } = await loadBoardMutationReceipts()
        const saved = validateBoardBatchResult(
            value
        );
        return {
            ...saved,
            rules: saved.rules.map(fromRuleDto)
        };
    },

    /**
     * Deterministic duplicate check used before saving a rule.
     */
    checkDuplicateRule: async (rule: RuleForm, signal?: AbortSignal): Promise<DuplicateRuleCheckResult> => {
        assertRuleHasTrigger(rule)

        const dto = toRuleDto(rule);

        const response = await api.post<any>('/board/rules/check-duplicate', dto, { signal });
        return validateDuplicateRuleCheckResult(unpack<unknown>(response));
    },

    /**
     * Explicit AI semantic similarity check. This may call the configured external LLM.
     */
    checkRuleSimilarity: async (rule: RuleForm, signal?: AbortSignal): Promise<RuleSimilarityResult> => {
        assertRuleHasTrigger(rule)

        const dto = toRuleDto(rule);

        const response = await api.post<any>('/board/rules/check-similarity', dto, { signal });
        return validateRuleSimilarityResult(unpack<unknown>(response));
    },

    checkRuleSimilarityBatch: async (rules: readonly RuleForm[]): Promise<RuleSimilarityResult[]> => {
        const candidates = rules.map(rule => {
            assertRuleHasTrigger(rule)
            return toRuleDto(rule)
        })
        const context = 'AI rule-similarity batch check'
        const response = await api.post('/board/rules/check-similarity/batch', { rules: candidates })
        const results = requireResponseArray<unknown>(unpack<unknown>(response), context)
        if (results.length !== candidates.length) {
            throw new BoardResponseContractError(context, 'expected one result per candidate')
        }
        return results.map(validateRuleSimilarityResult)
    },

    // ==== 布局（包含面板状态、Canvas 缩放位移） ====
    getLayout: async (): Promise<BoardLayoutDto> => {
        return validateBoardLayoutResponse((await api.get('/board/layout')).data, 'Board layout');
    },
    saveLayout: async (dto: BoardLayoutDto, authToken: string): Promise<BoardLayoutDto> => {
        const response = await api.post('/board/layout', dto, {
            headers: { Authorization: `Bearer ${authToken}` }
        });
        return validateBoardLayoutResponse(response.data, 'Board layout save');
    },

    // ==== 设备模板 ====
    getDeviceTemplates: async (): Promise<DeviceTemplate[]> => {
        const templates = requireResponseArray<DeviceTemplate>(
            unpack<unknown>(await api.get('/board/templates')),
            'Device type catalog'
        );
        const validated = templates.map((template, index) =>
            validateDeviceTemplateResult(template, `Device type catalog[${index}]`));
        requireUniqueIdentities(
            validated,
            template => template.name.trim().toLowerCase(),
            'Device type catalog',
            'templates'
        )
        requireUniqueIdentities(validated, template => Number(template.id), 'Device type catalog', 'templates')
        return validated
    },
    getDeviceTemplateSchema: async (): Promise<Record<string, unknown>> => {
        return unpack<Record<string, unknown>>(await api.get('/board/templates/schema'));
    },
    addDeviceTemplate: async (tpl: DeviceTemplate): Promise<DeviceTemplate> => {
        return validateDeviceTemplateResult(
            unpack<unknown>(await api.post('/board/templates', tpl)),
            'Device type import'
        );
    },
    previewDefaultTemplateReset: async (): Promise<DefaultTemplateResetResult> => {
        const value = unpack<unknown>(await api.get('/board/templates/defaults/reset-preview'))
        const { validateDefaultTemplateResetResult } = await loadBoardMutationReceipts()
        return validateDefaultTemplateResetResult(
            value,
            'preview'
        );
    },
    resetDefaultTemplates: async (impactToken: string): Promise<DefaultTemplateResetResult> => {
        const value = unpack<unknown>(await api.post('/board/templates/defaults/reset', { impactToken }))
        const { validateDefaultTemplateResetResult } = await loadBoardMutationReceipts()
        return validateDefaultTemplateResetResult(
            value,
            'reset',
            impactToken
        );
    },
    previewDeviceTemplateDeletion: async (id: number): Promise<DeviceTemplateDeletionResult> => {
        return parseDeviceTemplateDeletionPreview(
            unpack<unknown>(await api.get(`/board/templates/${id}/deletion-preview`)),
            id
        );
    },
    deleteDeviceTemplate: async (id: number, impactToken: string): Promise<DeviceTemplateDeletionResult> => {
        return validateDeviceTemplateDeletionResult(
            unpack<unknown>(await api.post(`/board/templates/${id}/delete`, { impactToken })),
            'deleted',
            id,
            impactToken
        );
    },

    // ==== 验证 ====
    verify: async (req: VerificationRequest): Promise<VerificationResult> => {
        return validateVerificationResult(
            unpack<unknown>(await api.post('/verify', req, SERVER_BOUNDED_REQUEST))
        );
    },
    getTask: async (taskId: number): Promise<VerificationTask> => {
        return validateVerificationTask(
            unpack<unknown>(await api.get(`/verify/tasks/${taskId}`))
        );
    },
    getTasks: async (excludeTaskIds: number[] = []): Promise<VerificationTaskSummary[]> => {
        const params = excludeTaskIds.length > 0
            ? { excludeTaskIds: excludeTaskIds.join(',') }
            : undefined;
        return validateVerificationTaskSummaryList(
            unpack<unknown>(await api.get('/verify/tasks', { params }))
        );
    },
    deleteTask: async (taskId: number): Promise<void> => {
        validateHistoryDeletionReceipt((await api.delete(`/verify/tasks/${taskId}`)).data);
    },
    getVerificationRuns: async (): Promise<VerificationRunSummary[]> => {
        return validateVerificationRunSummaryList(
            unpack<unknown>(await api.get('/verify/runs'))
        );
    },
    getVerificationRun: async (runId: number): Promise<VerificationRun> => {
        return validateVerificationRun(
            unpack<unknown>(await api.get(`/verify/runs/${runId}`))
        );
    },
    getVerificationRunTraces: async (runId: number): Promise<PersistedTrace[]> => {
        return validateVerificationTraceList(
            unpack<unknown>(await api.get(`/verify/runs/${runId}/traces`)),
            runId
        );
    },
    deleteVerificationRun: async (runId: number): Promise<void> => {
        validateHistoryDeletionReceipt((await api.delete(`/verify/runs/${runId}`)).data);
    },
    cancelTask: async (taskId: number): Promise<TaskCancellationResult> => {
        return validateTaskCancellationResult(
            unpack<unknown>(await api.post(`/verify/tasks/${taskId}/cancel`)),
            taskId,
            'Verification task cancellation'
        );
    },

    // ==== 验证 Trace（反例） ====
    /*
     * No `getVerificationTraces` (`GET /verify/traces`) and no `deleteVerificationTrace`
     * (`DELETE /verify/traces/{id}`) client method.
     *
     * Both endpoints are alive and exercised — the unfiltered list by ten E2E call sites, the delete by
     * the assistant's `DeleteTraceTool` — but no client code called either method. The UI never wants
     * every counterexample the account has ever produced: it loads them per run
     * (`getVerificationRunTraces`) or per task (`getTaskTraces`), because a counterexample is only
     * meaningful under the run whose model produced it. Deleting one is likewise a run-level action
     * (`deleteVerificationRun` removes a run and its evidence together).
     *
     * Restoring either method would mean re-answering that question, not just re-adding a wrapper.
     */
    // 获取某个验证任务产生的反例 Trace（按 task 维度过滤，避免拿到旧任务/并发任务的反例）
    getTaskTraces: async (taskId: number): Promise<PersistedTrace[]> => {
        return validateVerificationTraceList(
            unpack<unknown>(await api.get(`/verify/tasks/${taskId}/traces`)),
            taskId
        );
    },
    // 获取单个 Trace
    getVerificationTrace: async (id: number): Promise<PersistedTrace> => {
        return validateVerificationTrace(
            unpack<unknown>(await api.get(`/verify/traces/${id}`))
        );
    },

    /*
     * There is deliberately no trace-keyed SMV download here.
     *
     * One model is generated per *run*, so a trace-keyed endpoint could only ever return a
     * byte-identical copy of what the run-keyed download below returns — and the run key is also the
     * only one reachable for a run where every specification held, which has no counterexample to
     * address it by. `GET /api/verify/traces/{id}/smv` has been removed server-side for that reason
     * (see `VerificationController`); do not reintroduce a client for it.
     */

    /**
     * 下载整次验证运行的 SMV 模型文件
     *
     * Keyed on the run, not a counterexample: one model per run, and a run where every specification
     * holds has no counterexample to address it by.
     */
    downloadRunSmvModel: async (runId: number): Promise<void> => {
        const response = await api.get(`/verify/runs/${runId}/smv`, {
            responseType: 'blob',
            headers: { 'Accept': 'text/plain' }
        });
        saveBlobResponseAsFile(response, `verification-run-${runId}.smv`);
    },

    // ==== 异步验证 ====
    // 发起异步验证并接收服务端真实任务快照
    verifyAsync: async (req: VerificationRequest): Promise<VerificationTask> => {
        return validateVerificationTask(
            unpack<unknown>(await api.post('/verify/async', req))
        );
    },

    // ==== 设备推荐 ====
    recommendRelatedDevices: async (
        options: OwnedRecommendationPostOptions,
        maxRecommendations: number = 5,
        language: string = 'en',
        userRequirement: string = ''
    ): Promise<DeviceRecommendationResponse<DeviceRecommendation>> => {
        const requestId = options.requestId || crypto.randomUUID()
        const response = await api.post(`/board/devices/recommend?requestId=${encodeURIComponent(requestId)}`, {
            maxRecommendations,
            language,
            userRequirement
        }, {
            signal: options.signal,
            ...SERVER_BOUNDED_REQUEST,
            headers: { Authorization: `Bearer ${options.authToken}` }
        })
        try {
            return validateStandaloneRecommendationResponse<DeviceRecommendationResponse<DeviceRecommendation>>(
                unpack<unknown>(response),
                'Device recommendation',
                validateDeviceRecommendationCandidate,
                true
            );
        } catch (error) {
            throw markRecommendationResponseReceived(error)
        }
    },

    // ==== 规约推荐 ====
    recommendSpecifications: async (
        options: OwnedRecommendationPostOptions,
        maxRecommendations: number = 5,
        language: string = 'en',
        userRequirement: string = ''
    ): Promise<RecommendationResponse<SpecificationRecommendation>> => {
        const requestId = options.requestId || crypto.randomUUID()
        const response = await api.post('/board/specs/recommend', {
            maxRecommendations, language, userRequirement, requestId
        }, {
            signal: options.signal,
            ...SERVER_BOUNDED_REQUEST,
            headers: { Authorization: `Bearer ${options.authToken}` }
        })
        try {
            return validateStandaloneRecommendationResponse<RecommendationResponse<SpecificationRecommendation>>(
                unpack<unknown>(response),
                'Specification recommendation',
                validateSpecificationRecommendationCandidate
            );
        } catch (error) {
            throw markRecommendationResponseReceived(error)
        }
    },

    // ==== 可导入、未验证的场景草案推荐 ====
    recommendScenario: async (
        request: ScenarioRecommendationRequest,
        options: OwnedRecommendationPostOptions
    ): Promise<ScenarioRecommendationResponse> => {
        const requestId = options.requestId || crypto.randomUUID()
        const response = await api.post(
            `/board/scenario/recommend?requestId=${encodeURIComponent(requestId)}`,
            request,
            {
                signal: options.signal,
                ...SERVER_BOUNDED_REQUEST,
                headers: { Authorization: `Bearer ${options.authToken}` }
            }
        )
        try {
            return validateScenarioRecommendationResponse<ScenarioRecommendationResponse>(
                unpack<unknown>(response),
                'Scenario recommendation',
                request
            );
        } catch (error) {
            throw markRecommendationResponseReceived(error)
        }
    },

    cancelRecommendation: async (requestId: string, authToken: string): Promise<boolean> => {
        return unpack<boolean>(await api.delete(
            `/board/recommendations/${encodeURIComponent(requestId)}`,
            {
                ...INTERACTIVE_CONTROL_REQUEST,
                headers: { Authorization: `Bearer ${authToken}` }
            }
        ));
    },

    getRecommendationStatus: async (
        requestId: string,
        authToken: string
    ): Promise<InteractiveOperationStatus> => {
        return validateInteractiveOperationStatus(unpack<unknown>(await api.get(
            `/board/recommendations/${encodeURIComponent(requestId)}`,
            {
                ...INTERACTIVE_CONTROL_REQUEST,
                headers: { Authorization: `Bearer ${authToken}` }
            }
        )));
    },

    // ==== 故障定位与修复 ====
    /**
     * 获取 Trace 的故障规则定位
     */
    getFaultRules: async (traceId: number): Promise<FaultLocalizationResult> => {
        const value = unpack<unknown>(await api.get(`/verify/traces/${traceId}/fault-rules`))
        const { validateFaultLocalizationResult } = await import('@/utils/fixResponse')
        return validateFaultLocalizationResult(
            value,
            traceId
        );
    },

    /**
     * 获取 Trace 的修复建议
     */
    fixTrace: async (
        traceId: number,
        request: FixRequest | undefined,
        options: { authToken: string; requestId?: string; signal?: AbortSignal }
    ): Promise<FixResult> => {
        const requestId = options.requestId || crypto.randomUUID()
        const value = unpack<unknown>(await api.post(
                `/verify/traces/${traceId}/fix`,
                request || {},
                {
                    ...SERVER_BOUNDED_REQUEST,
                    headers: { Authorization: `Bearer ${options.authToken}` },
                    params: { requestId },
                    signal: options.signal
                }
            ))
        const { validateFixResult } = await import('@/utils/fixResponse')
        return validateFixResult(
            value,
            traceId,
            request?.strategies || []
        );
    },

    cancelFixRequest: async (
        requestId: string,
        authToken: string,
        options?: { keepalive: boolean }
    ): Promise<boolean> => {
        return unpack<boolean>(await api.delete(
            `/verify/fix-requests/${encodeURIComponent(requestId)}`,
            {
                ...INTERACTIVE_CONTROL_REQUEST,
                headers: { Authorization: `Bearer ${authToken}` },
                ...(options?.keepalive ? { adapter: 'fetch', fetchOptions: { keepalive: true } } : {})
            }
        ));
    },

    getFixRequestStatus: async (
        requestId: string,
        authToken: string
    ): Promise<InteractiveOperationStatus> => {
        return validateInteractiveOperationStatus(unpack<unknown>(await api.get(
            `/verify/fix-requests/${encodeURIComponent(requestId)}`,
            {
                ...INTERACTIVE_CONTROL_REQUEST,
                headers: { Authorization: `Bearer ${authToken}` }
            }
        )));
    },

    /** Apply the exact signed suggestion the user reviewed after server-side drift checks. */
    applyFix: async (traceId: number, suggestion: FixSuggestion,
                     preferredRangeSelections?: PreferredRangeSelection[]): Promise<FixApplyResult> => {
        if (!suggestion.suggestionToken) {
            throw new BoardResponseContractError('Automatic fix apply', 'suggestionToken is required')
        }
        const payload: FixApplyRequest = {
            strategy: suggestion.strategy,
            suggestion,
            suggestionToken: suggestion.suggestionToken,
            preferredRangeSelections
        };
        const value = unpack<unknown>(await api.post(
                `/verify/traces/${traceId}/fix/apply`, payload, SERVER_BOUNDED_REQUEST
            ))
        const { validateFixApplyResult } = await import('./boardFixResponse').catch((error: unknown) => {
            throw new BoardResponseContractError('Automatic fix apply', String(error))
        })
        const result = validateFixApplyResult(
            value,
            suggestion
        )
        return {
            ...result,
            rules: result.rules.map(fromRuleDto)
        };
    }
}
