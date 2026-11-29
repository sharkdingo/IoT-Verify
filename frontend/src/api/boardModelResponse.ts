import type { EnvironmentVariableField } from './board'
import {
    PRIVACY_VALUE_SET,
    TRUST_VALUE_SET
} from '@/utils/deviceRuntime'
import type { DeviceNode } from '../types/node'
import type { Specification } from '../types/spec'
import {
    isBoardEditHistoryRevision,
    type BoardUndoAvailability
} from '../types/boardEdit'
import type {
    RuleForm,
    RuleDto,
    RuleSourceItemType
} from '../types/rule'
import type { DeviceTemplate } from '@/types/device'
import type { EnvironmentVariableUpdateRequest, ModelEnvironmentVariable } from '@/types/model'
import { validateManifest } from '@/utils/device'
import { normalizeModelRelation } from '@/utils/modelRequest'
import {
    NODE_HEIGHT_RANGE,
    NODE_POSITION_ABS_MAX,
    NODE_WIDTH_RANGE
} from '@/utils/canvas/nodeLayout'

export const VALUE_BASED_RULE_SOURCE_TYPES = new Set<RuleSourceItemType>(['variable', 'mode', 'state'])

const normalizeRuleSourceType = (type?: string): RuleSourceItemType | undefined => {
    const normalized = String(type || '').trim().toLowerCase()
    return VALUE_BASED_RULE_SOURCE_TYPES.has(normalized as RuleSourceItemType) || normalized === 'api'
        ? normalized as RuleSourceItemType
        : undefined
}

export const hasRuleConditionValue = (value: unknown) =>
    value !== null && value !== undefined && (typeof value !== 'string' || value.trim() !== '')

export const requireRuleSourceType = (type?: RuleSourceItemType): RuleSourceItemType => {
    const normalized = normalizeRuleSourceType(type)
    if (!normalized) {
        throw new Error('Rule condition targetType is required')
    }
    return normalized
}

export const fromRuleDto = (rule: RuleDto): RuleForm => ({
    // Keep the persisted id as a numeric string for targeted delete and batch scene export/import.
    // Client-created rules use a temporary `rule_<timestamp>` id and are sent with id=null.
    id: rule.id != null ? String(rule.id) : '',
    name: rule.ruleString || '',
    sources: (rule.conditions && rule.conditions.length > 0)
        ? rule.conditions.map((c) => {
            const sourceType = requireRuleSourceType(c.targetType)
            const shouldKeepRelation = VALUE_BASED_RULE_SOURCE_TYPES.has(sourceType)
            return {
                fromId: c.deviceName || '',
                fromApi: sourceType === 'state' ? 'state' : (c.attribute || ''),
                itemType: sourceType,
                relation: shouldKeepRelation ? (normalizeModelRelation(c.relation) || '=') : undefined,
                value: shouldKeepRelation ? c.value : undefined
            }
        })
        : [],
    toId: rule.command?.deviceName || '',
    toApi: rule.command?.action || '',
    contentDevice: rule.command?.contentDevice || undefined,
    content: rule.command?.content || undefined
})

const SPEC_RELATIONS = new Set(['=', '!=', '>', '<', '>=', '<=', 'in', 'not in'])

export const BOARD_RESPONSE_INCOMPLETE_CODE = 'BOARD_RESPONSE_INCOMPLETE'

export class BoardResponseContractError extends Error {
    readonly code = BOARD_RESPONSE_INCOMPLETE_CODE

    constructor(context: string, detail: string) {
        super(`${context} returned an incomplete authoritative result: ${detail}`)
        this.name = 'BoardResponseContractError'
    }
}

export const requireResponseRecord = (value: unknown, context: string): Record<string, any> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new BoardResponseContractError(context, 'the result must be an object')
    }
    return value as Record<string, any>
}

export const requireResponseArray = <T>(value: unknown, context: string, field?: string): T[] => {
    const candidate = field
        ? requireResponseRecord(value, context)[field]
        : value
    if (!Array.isArray(candidate)) {
        throw new BoardResponseContractError(context, `${field || 'result'} must be an array`)
    }
    return candidate as T[]
}

export const requireOperation = (result: Record<string, any>, expected: string, context: string) => {
    if (result.operation !== expected) {
        throw new BoardResponseContractError(context, `operation must be '${expected}'`)
    }
}

export const requireImpactOperation = (
    value: unknown,
    expectedOperation: 'preview' | 'deleted' | 'reset',
    context: string,
    expectedImpactToken?: string
) => {
    const result = requireResponseRecord(value, context)
    requireOperation(result, expectedOperation, context)
    if (typeof result.impactToken !== 'string' || !result.impactToken.trim()) {
        throw new BoardResponseContractError(context, 'impactToken is required')
    }
    if (expectedOperation !== 'preview'
        && result.impactToken.trim() !== String(expectedImpactToken || '').trim()) {
        throw new BoardResponseContractError(context, 'impactToken does not match the confirmed preview')
    }
    return result
}

export function requireUndoableEdit<T extends { canUndo?: unknown; canRedo?: unknown }>(
    result: T,
    context: string,
    edit: string
): asserts result is T & { canUndo: true; canRedo: false } {
    if (result.canUndo !== true || result.canRedo !== false) {
        throw new BoardResponseContractError(context, `${edit} must be undoable and must clear redo history`)
    }
}

export const requireCurrentCount = (
    result: Record<string, any>,
    currentItems: unknown[],
    context: string
) => {
    if (!Number.isSafeInteger(result.currentCount) || result.currentCount !== currentItems.length) {
        throw new BoardResponseContractError(context, 'currentCount must match the authoritative collection')
    }
}

export const requireUniqueIdentities = <T>(
    items: T[],
    identityOf: (item: T) => string | number,
    context: string,
    field: string,
    identityLabel = 'identities'
) => {
    const identities = items.map(identityOf)
    if (new Set(identities).size !== identities.length) {
        throw new BoardResponseContractError(context, `${field} contains duplicate ${identityLabel}`)
    }
}

export const requireCheckBoolean = (
    result: Record<string, any>,
    field: string,
    context: string
): boolean => {
    if (typeof result[field] !== 'boolean') {
        throw new BoardResponseContractError(context, `${field} must be boolean`)
    }
    return result[field]
}

export const requireCheckText = (
    result: Record<string, any>,
    field: string,
    context: string
): string => {
    if (typeof result[field] !== 'string' || !result[field].trim()) {
        throw new BoardResponseContractError(context, `${field} must be non-blank text`)
    }
    return result[field]
}

/**
 * Validates an undo/redo/availability payload at the boundary.
 *
 * All four semantic collections are authoritative post-operation state, so they get the same
 * validation as a normal read: malformed or contradictory data must not enter board state.
 */
export const requireBoardEditAvailability = (value: unknown, context: string): BoardUndoAvailability => {
    const raw = requireResponseRecord(value, context)
    if (typeof raw.canUndo !== 'boolean' || typeof raw.canRedo !== 'boolean'
        || !isBoardEditHistoryRevision(raw.editHistoryRevision)) {
        throw new BoardResponseContractError(context, 'Invalid Board edit history availability or revision')
    }
    return { canUndo: raw.canUndo, canRedo: raw.canRedo, editHistoryRevision: raw.editHistoryRevision }
}

export const validateDeviceTemplateResult = (value: unknown, context: string): DeviceTemplate => {
    const result = requireResponseRecord(value, context)
    if (typeof result.name !== 'string' || !result.name.trim()) {
        throw new BoardResponseContractError(context, 'template name is required')
    }
    if (!result.manifest || typeof result.manifest !== 'object' || Array.isArray(result.manifest)) {
        throw new BoardResponseContractError(context, 'template manifest is required')
    }
    const manifest = result.manifest as Record<string, unknown>
    if (typeof manifest.Name !== 'string' || !manifest.Name.trim()) {
        throw new BoardResponseContractError(context, 'template manifest.Name is required')
    }
    if (manifest.Name.trim() !== result.name.trim()) {
        throw new BoardResponseContractError(context, 'template name must match manifest.Name')
    }
    const manifestValidation = validateManifest(manifest)
    if (!manifestValidation.valid) {
        throw new BoardResponseContractError(
            context,
            `template manifest is invalid${manifestValidation.code ? ` (${manifestValidation.code})` : ''}`
        )
    }
    if (!Number.isSafeInteger(result.id) || result.id <= 0) {
        throw new BoardResponseContractError(context, 'template id must be a positive integer')
    }
    if (typeof result.defaultTemplate !== 'boolean') {
        throw new BoardResponseContractError(context, 'defaultTemplate must be boolean')
    }
    return result as DeviceTemplate
}

export const validateEnvironmentVariable = (value: unknown, context: string): ModelEnvironmentVariable => {
    const result = requireResponseRecord(value, context)
    if (typeof result.name !== 'string' || !result.name.trim()) {
        throw new BoardResponseContractError(context, 'name is required')
    }
    if (typeof result.value !== 'string' || !result.value.trim()) {
        throw new BoardResponseContractError(context, 'value must be a non-blank string')
    }
    for (const field of ['trust', 'privacy']) {
        if (typeof result[field] !== 'string' || !result[field].trim()) {
            throw new BoardResponseContractError(context, `${field} is required`)
        }
    }
    if (!TRUST_VALUE_SET.has(result.trust.trim().toLowerCase())) {
        throw new BoardResponseContractError(context, 'trust must be trusted or untrusted')
    }
    if (!PRIVACY_VALUE_SET.has(result.privacy.trim().toLowerCase())) {
        throw new BoardResponseContractError(context, 'privacy must be public or private')
    }
    return result as ModelEnvironmentVariable
}

export const validateBoardNodeResult = (value: unknown, context: string): DeviceNode => {
    const node = requireResponseRecord(value, context)
    for (const field of ['id', 'templateName', 'label']) {
        if (typeof node[field] !== 'string' || !node[field].trim()) {
            throw new BoardResponseContractError(context, `${field} is required`)
        }
    }
    const position = requireResponseRecord(node.position, `${context}.position`)
    for (const coordinate of ['x', 'y']) {
        if (typeof position[coordinate] !== 'number'
            || !Number.isFinite(position[coordinate])
            || Math.abs(position[coordinate]) > NODE_POSITION_ABS_MAX) {
            throw new BoardResponseContractError(context, `position.${coordinate} is outside the supported canvas range`)
        }
    }
    for (const [field, range] of [['width', NODE_WIDTH_RANGE], ['height', NODE_HEIGHT_RANGE]] as const) {
        if (!Number.isSafeInteger(node[field]) || node[field] < range.min || node[field] > range.max) {
            throw new BoardResponseContractError(context, `${field} is outside the supported canvas range`)
        }
    }
    if (node.state !== null && node.state !== undefined && typeof node.state !== 'string') {
        throw new BoardResponseContractError(context, 'state must be text or null')
    }
    for (const [field, allowed] of [
        ['currentStateTrust', TRUST_VALUE_SET],
        ['currentStatePrivacy', PRIVACY_VALUE_SET]
    ] as const) {
        const candidate = node[field]
        if (candidate !== null && candidate !== undefined
            && (typeof candidate !== 'string' || !allowed.has(candidate.trim().toLowerCase()))) {
            throw new BoardResponseContractError(context, `${field} is invalid`)
        }
    }
    for (const field of ['variables', 'privacies'] as const) {
        const collection = node[field]
        if (collection === null || collection === undefined) continue
        if (!Array.isArray(collection)) {
            throw new BoardResponseContractError(context, `${field} must be an array`)
        }
        const names = new Set<string>()
        collection.forEach((entry: unknown, index: number) => {
            const item = requireResponseRecord(entry, `${context}.${field}[${index}]`)
            if (typeof item.name !== 'string' || !item.name.trim() || names.has(item.name)) {
                throw new BoardResponseContractError(context, `${field}[${index}].name is missing or duplicated`)
            }
            names.add(item.name)
            if (field === 'variables') {
                if (typeof item.value !== 'string' || !item.value.trim()) {
                    throw new BoardResponseContractError(context, `${field}[${index}].value is required`)
                }
                if (item.trust !== null && item.trust !== undefined
                    && (typeof item.trust !== 'string'
                        || !TRUST_VALUE_SET.has(item.trust.trim().toLowerCase()))) {
                    throw new BoardResponseContractError(context, `${field}[${index}].trust is invalid`)
                }
            } else if (typeof item.privacy !== 'string'
                || !PRIVACY_VALUE_SET.has(item.privacy.trim().toLowerCase())) {
                throw new BoardResponseContractError(context, `${field}[${index}].privacy is invalid`)
            }
        })
    }
    // Validation must not silently rewrite an authoritative server snapshot. The
    // model keeps runtime collections optional, and callers already handle their
    // absence; preserving the payload also keeps reconciliation identity-stable.
    return node as unknown as DeviceNode
}

export const validateBackendRuleResult = (value: unknown, context: string): RuleDto => {
    const rule = requireResponseRecord(value, context)
    if (!Number.isSafeInteger(rule.id) || rule.id <= 0) {
        throw new BoardResponseContractError(context, 'id must be a positive integer')
    }
    const conditions = requireResponseArray(rule.conditions, `${context}.conditions`)
    if (conditions.length === 0) throw new BoardResponseContractError(context, 'conditions cannot be empty')
    conditions.forEach((candidate: unknown, index: number) => {
        const condition = requireResponseRecord(candidate, `${context}.conditions[${index}]`)
        for (const field of ['deviceName', 'attribute', 'targetType']) {
            if (typeof condition[field] !== 'string' || !condition[field].trim()) {
                throw new BoardResponseContractError(context, `conditions[${index}].${field} is required`)
            }
        }
        const sourceType = normalizeRuleSourceType(condition.targetType)
        if (!sourceType) throw new BoardResponseContractError(context, `conditions[${index}].targetType is invalid`)
        if (sourceType === 'api') {
            if (hasRuleConditionValue(condition.relation) || hasRuleConditionValue(condition.value)) {
                throw new BoardResponseContractError(context, `conditions[${index}] API signals cannot contain values`)
            }
        } else if (typeof condition.relation !== 'string'
            || !normalizeModelRelation(condition.relation)
            || typeof condition.value !== 'string'
            || !condition.value.trim()) {
            throw new BoardResponseContractError(context, `conditions[${index}] requires relation and value`)
        }
    })
    const command = requireResponseRecord(rule.command, `${context}.command`)
    for (const field of ['deviceName', 'action']) {
        if (typeof command[field] !== 'string' || !command[field].trim()) {
            throw new BoardResponseContractError(context, `command.${field} is required`)
        }
    }
    for (const field of ['contentDevice', 'content']) {
        if (command[field] !== null && command[field] !== undefined && typeof command[field] !== 'string') {
            throw new BoardResponseContractError(context, `command.${field} must be text or null`)
        }
    }
    if (hasRuleConditionValue(command.contentDevice) !== hasRuleConditionValue(command.content)) {
        throw new BoardResponseContractError(context, 'command content fields must be provided together')
    }
    if (rule.ruleString !== null && rule.ruleString !== undefined && typeof rule.ruleString !== 'string') {
        throw new BoardResponseContractError(context, 'ruleString must be text or null')
    }
    return rule as unknown as RuleDto
}

export const validateBoardSpecificationResult = (value: unknown, context: string): Specification => {
    const specification = requireResponseRecord(value, context)
    if (typeof specification.id !== 'string' || !specification.id.trim()) {
        throw new BoardResponseContractError(context, 'id is required')
    }
    if (typeof specification.name !== 'string' || !specification.name.trim() || specification.name.length > 100) {
        throw new BoardResponseContractError(context, 'name must contain 1 to 100 characters')
    }
    if (typeof specification.templateId !== 'string' || !/^[1-7]$/.test(specification.templateId)) {
        throw new BoardResponseContractError(context, 'templateId is invalid')
    }
    if (typeof specification.templateLabel !== 'string') {
        throw new BoardResponseContractError(context, 'templateLabel must be text')
    }
    if (specification.formula !== null && specification.formula !== undefined
        && typeof specification.formula !== 'string') {
        throw new BoardResponseContractError(context, 'formula must be text or null')
    }
    for (const field of ['aConditions', 'ifConditions', 'thenConditions']) {
        const conditions = requireResponseArray(specification[field], `${context}.${field}`)
        conditions.forEach((candidate: unknown, index: number) => {
            const condition = requireResponseRecord(candidate, `${context}.${field}[${index}]`)
            for (const required of ['deviceId', 'targetType', 'key', 'relation', 'value']) {
                if (typeof condition[required] !== 'string' || !condition[required].trim()) {
                    throw new BoardResponseContractError(context, `${field}[${index}].${required} is required`)
                }
            }
            if (!['state', 'mode', 'variable', 'api', 'trust', 'privacy'].includes(condition.targetType)) {
                throw new BoardResponseContractError(context, `${field}[${index}].targetType is invalid`)
            }
            // Deliberately NOT rejected when absent. A specification stored before this field existed has
            // no source, and that is a state the user can act on: the list badges it as unresolved, the
            // editor asks for a choice, and the run gate blocks with a reason. Throwing here made the whole
            // specifications collection fail to load, so the user got a permanent red banner and a Retry
            // that could never succeed — the unresolved path was unreachable for exactly the data it
            // existed for. A *present but unrecognised* value is still a contract violation: the server
            // normalizes to one of two literals, so anything else means the payload is not ours.
            if (condition.targetType === 'variable'
                && condition.variableSource !== null && condition.variableSource !== undefined
                && condition.variableSource !== 'environment' && condition.variableSource !== 'reported') {
                throw new BoardResponseContractError(context, `${field}[${index}].variableSource is invalid`)
            }
            if (!SPEC_RELATIONS.has(normalizeModelRelation(condition.relation) || '')) {
                throw new BoardResponseContractError(context, `${field}[${index}].relation is invalid`)
            }
            if (condition.side !== null && condition.side !== undefined
                && !['a', 'if', 'then'].includes(condition.side)) {
                throw new BoardResponseContractError(context, `${field}[${index}].side is invalid`)
            }
            if (['trust', 'privacy'].includes(condition.targetType)
                && !['state', 'variable'].includes(condition.propertyScope)) {
                throw new BoardResponseContractError(context, `${field}[${index}].propertyScope is required`)
            }
            if (!['trust', 'privacy'].includes(condition.targetType)
                && condition.propertyScope !== null && condition.propertyScope !== undefined) {
                throw new BoardResponseContractError(context, `${field}[${index}].propertyScope is unexpected`)
            }
        })
    }
    const devices = requireResponseArray(specification.devices, `${context}.devices`)
    devices.forEach((candidate: unknown, index: number) => {
        const device = requireResponseRecord(candidate, `${context}.devices[${index}]`)
        if (typeof device.deviceId !== 'string' || !device.deviceId.trim()
            || !Array.isArray(device.selectedApis)
            || device.selectedApis.some((name: unknown) => typeof name !== 'string')) {
            throw new BoardResponseContractError(context, `devices[${index}] is malformed`)
        }
    })
    return specification as unknown as Specification
}

export const parseBoardTemplateCatalog = (value: unknown, context: string): DeviceTemplate[] => {
    const templates = requireResponseArray<DeviceTemplate>(value, context)
        .map((template, index) => validateDeviceTemplateResult(template, `${context}[${index}]`))
    requireUniqueIdentities(templates, template => template.name.trim().toLowerCase(), context, 'template names')
    requireUniqueIdentities(templates, template => Number(template.id), context, 'template ids')
    return templates
}

export const ENVIRONMENT_FIELDS: EnvironmentVariableField[] = ['value', 'trust', 'privacy']

export const validateEnvironmentUpdateRequests = (
    value: unknown
): EnvironmentVariableUpdateRequest[] => {
    const context = 'Environment Pool update request'
    if (!Array.isArray(value) || value.length === 0) {
        throw new BoardResponseContractError(context, 'at least one update is required')
    }
    const names = new Set<string>()
    return value.map((candidate, index) => {
        const update = requireResponseRecord(candidate, `${context}[${index}]`) as unknown as EnvironmentVariableUpdateRequest
        const name = typeof update.name === 'string' ? update.name.trim() : ''
        if (!name || names.has(name)) {
            throw new BoardResponseContractError(context, `update ${index} has an invalid or duplicate name`)
        }
        names.add(name)
        if (!update.expected || typeof update.expected !== 'object'
            || typeof update.expected.trust !== 'string' || !update.expected.trust.trim()
            || typeof update.expected.privacy !== 'string' || !update.expected.privacy.trim()) {
            throw new BoardResponseContractError(context, `update ${name} has an incomplete expected baseline`)
        }
        const expectedFields = Object.keys(update.expected)
        if (expectedFields.some(field => !ENVIRONMENT_FIELDS.includes(field as EnvironmentVariableField))) {
            throw new BoardResponseContractError(context, `update ${name} has an unknown expected field`)
        }
        if (typeof update.expected.value !== 'string' || !update.expected.value.trim()) {
            throw new BoardResponseContractError(context, `update ${name} has an invalid expected value`)
        }
        if (typeof update.expected.trust === 'string'
            && !TRUST_VALUE_SET.has(update.expected.trust.trim().toLowerCase())) {
            throw new BoardResponseContractError(context, `update ${name} has an invalid expected trust`)
        }
        if (typeof update.expected.privacy === 'string'
            && !PRIVACY_VALUE_SET.has(update.expected.privacy.trim().toLowerCase())) {
            throw new BoardResponseContractError(context, `update ${name} has an invalid expected privacy`)
        }
        if (!update.desired || typeof update.desired !== 'object') {
            throw new BoardResponseContractError(context, `update ${name} has no desired patch`)
        }
        const desiredFields = Object.keys(update.desired)
        if (desiredFields.some(field => !ENVIRONMENT_FIELDS.includes(field as EnvironmentVariableField))) {
            throw new BoardResponseContractError(context, `update ${name} has an unknown desired field`)
        }
        const supplied = ENVIRONMENT_FIELDS.filter(field =>
            Object.prototype.hasOwnProperty.call(update.desired, field))
        if (supplied.length === 0) {
            throw new BoardResponseContractError(context, `update ${name} has no desired field`)
        }
        if (supplied.some(field => typeof update.desired[field] !== 'string')) {
            throw new BoardResponseContractError(context, `update ${name} has an invalid desired value`)
        }
        if (typeof update.desired.value === 'string' && !update.desired.value.trim()) {
            throw new BoardResponseContractError(context, `update ${name} has a blank desired value`)
        }
        if (typeof update.desired.trust === 'string'
            && !TRUST_VALUE_SET.has(update.desired.trust.trim().toLowerCase())) {
            throw new BoardResponseContractError(context, `update ${name} has an invalid desired trust`)
        }
        if (typeof update.desired.privacy === 'string'
            && !PRIVACY_VALUE_SET.has(update.desired.privacy.trim().toLowerCase())) {
            throw new BoardResponseContractError(context, `update ${name} has an invalid desired privacy`)
        }
        return { ...update, name }
    })
}

export const defaultTemplateRuntimeChangeFields = [
    'STATE', 'STATE_TRUST', 'STATE_PRIVACY',
    'VARIABLE_NAME', 'VARIABLE_VALUE', 'VARIABLE_TRUST',
    'PRIVACY_NAME', 'PRIVACY_LABEL'
] as const
