import type { DeviceNode } from '../types/node'
import type { Specification } from '../types/spec'
import { type BoardUndoResult } from '../types/boardEdit'
import {
    BOARD_EDIT_ENTITY_TYPES,
    BOARD_EDIT_OPERATIONS,
    BOARD_UNDO_REASON_CODES,
    isBoardEditEntityType,
    isBoardEditOperation,
    isBoardUndoReasonCode
} from '../types/boardEdit'
import type { RuleDto } from '../types/rule'
import type { DeviceTemplate } from '@/types/device'
import type {
    EnvironmentVariableUpdateRequest,
    ModelEnvironmentVariable
} from '@/types/model'
import { MODEL_TOKEN_SOURCE_SET } from '@/types/modelToken'
import type {
    BoardEditHistoryClearPreview,
    CollectionMutationResult,
    DefaultTemplateResetChangeType,
    DefaultTemplateResetResult,
    DeviceDeletionResult,
    DeviceLayout,
    DeviceMutationResult,
    DeviceRuntimeUpdate,
    DeviceUpdateField,
    DeviceUpdateResult,
    EnvironmentMutationResult,
    EnvironmentVariableChange,
    EnvironmentVariableField,
    EnvironmentVariablePatchResult
} from './board'
import {
    BoardResponseContractError,
    ENVIRONMENT_FIELDS,
    defaultTemplateRuntimeChangeFields,
    fromRuleDto,
    parseBoardTemplateCatalog,
    requireBoardEditAvailability,
    requireCurrentCount,
    requireImpactOperation,
    requireOperation,
    requireResponseArray,
    requireResponseRecord,
    requireUndoableEdit,
    requireUniqueIdentities,
    validateBackendRuleResult,
    validateBoardNodeResult,
    validateBoardSpecificationResult,
    validateDeviceTemplateResult,
    validateEnvironmentVariable
} from './boardModelResponse'

export const validateDeviceMutationResult = (
    value: unknown,
    expectedOperation: DeviceMutationResult['operation'],
    expectedDeviceIds: string[],
    context: string
): DeviceMutationResult => {
    const result = requireResponseRecord(value, context)
    requireOperation(result, expectedOperation, context)
    const affectedDevices = requireResponseArray<DeviceNode>(result, context, 'affectedDevices')
        .map((device, index) => validateBoardNodeResult(
            device,
            `${context}.affectedDevices[${index}]`
        ))
    const currentNodes = requireResponseArray<DeviceNode>(result, context, 'currentNodes')
        .map((device, index) => validateBoardNodeResult(
            device,
            `${context}.currentNodes[${index}]`
        ))
    const environmentVariables = readEnvironmentVariables(result, context)
    const environmentChanges = readEnvironmentChanges(result, context)
    const currentSpecifications = requireResponseArray<Specification>(
        result,
        context,
        'currentSpecifications'
    ).map((specification, index) => validateBoardSpecificationResult(
        specification,
        `${context}.currentSpecifications[${index}]`
    ))
    requireUniqueIdentities(currentNodes, device => device.id, context, 'currentNodes', 'device ids')
    requireUniqueIdentities(environmentVariables, variable => variable.name, context, 'environmentVariables', 'names')
    requireUniqueIdentities(environmentChanges, change => change.name, context, 'environmentChanges', 'names')
    requireUniqueIdentities(currentSpecifications, specification => specification.id, context, 'currentSpecifications', 'ids')
    requireCurrentCount(result, currentNodes, context)
    if ((result.canUndo !== undefined && result.canUndo !== null && typeof result.canUndo !== 'boolean')
        || (result.canRedo !== undefined && result.canRedo !== null && typeof result.canRedo !== 'boolean')) {
        throw new BoardResponseContractError(context, 'canUndo and canRedo must be booleans when present')
    }
    if ((expectedOperation === 'created' || expectedOperation === 'renamed')
        && (!result.canUndo || result.canRedo)) {
        throw new BoardResponseContractError(
            context,
            'a committed device mutation must be undoable and must clear redo history'
        )
    }
    if (expectedOperation === 'created' || expectedOperation === 'renamed') {
        requireBoardEditAvailability(result, context)
    }

    if (!Number.isSafeInteger(result.updatedSpecificationCount)
        || result.updatedSpecificationCount < 0) {
        throw new BoardResponseContractError(
            context,
            'updatedSpecificationCount must be a non-negative integer'
        )
    }

    const affectedIds = affectedDevices.map(device => String(device?.id || ''))
    if (affectedDevices.length !== expectedDeviceIds.length
        || expectedDeviceIds.some(id => !affectedIds.includes(id))) {
        throw new BoardResponseContractError(context, 'affectedDevices does not match the requested device set')
    }
    const currentIds = new Set(currentNodes.map(device => String(device?.id || '')))
    if (affectedIds.some(id => !id || !currentIds.has(id))) {
        throw new BoardResponseContractError(context, 'an affected device is absent from currentNodes')
    }
    return {
        ...result,
        affectedDevices,
        currentNodes,
        environmentVariables,
        environmentChanges,
        currentSpecifications
    } as DeviceMutationResult
}

export const validateDeviceRenameResult = (
    value: unknown,
    nodeId: string,
    label: string,
    expectedLabel: string
): DeviceMutationResult => {
    const context = 'Device rename'
    const result = validateDeviceMutationResult(value, 'renamed', [nodeId], context)
    const affected = result.affectedDevices.find(device => device.id === nodeId)
    const authoritative = result.currentNodes.find(device => device.id === nodeId)
    if (affected?.label !== label || authoritative?.label !== label) {
        throw new BoardResponseContractError(
            context,
            'affectedDevices and currentNodes must contain the requested label'
        )
    }
    if (result.previousLabel !== expectedLabel) {
        throw new BoardResponseContractError(context, 'previousLabel must match expectedLabel')
    }
    return result
}

const DEVICE_LAYOUT_FIELDS: DeviceUpdateField[] = ['position.x', 'position.y', 'width', 'height']

const DEVICE_RUNTIME_FIELDS: DeviceUpdateField[] = [
    'state', 'currentStateTrust', 'currentStatePrivacy', 'variables', 'privacies'
]

const normalizedDeviceRuntimeCollection = (
    field: 'variables' | 'privacies',
    value: DeviceNode[typeof field]
): string => {
    const normalized = field === 'variables'
        ? ((value as DeviceNode['variables']) ?? []).map(item => ({
            name: item.name ?? null,
            value: item.value ?? null,
            trust: item.trust ?? null
        }))
        : ((value as DeviceNode['privacies']) ?? []).map(item => ({
            name: item.name ?? null,
            privacy: item.privacy ?? null
        }))
    normalized.sort((left, right) => String(left.name).localeCompare(String(right.name)))
    return JSON.stringify(normalized)
}

const deviceUpdateFieldValue = (device: DeviceNode, field: DeviceUpdateField): unknown => {
    if (field === 'position.x') return device.position?.x ?? null
    if (field === 'position.y') return device.position?.y ?? null
    if (field === 'variables' || field === 'privacies') {
        return normalizedDeviceRuntimeCollection(field, device[field])
    }
    return device[field] ?? null
}

const sameDeviceSnapshot = (left: DeviceNode, right: DeviceNode) =>
    left.id === right.id
    && left.templateName === right.templateName
    && left.label === right.label
    && deviceUpdateFieldValue(left, 'position.x') === deviceUpdateFieldValue(right, 'position.x')
    && deviceUpdateFieldValue(left, 'position.y') === deviceUpdateFieldValue(right, 'position.y')
    && left.width === right.width
    && left.height === right.height
    && deviceUpdateFieldValue(left, 'state') === deviceUpdateFieldValue(right, 'state')
    && deviceUpdateFieldValue(left, 'currentStateTrust') === deviceUpdateFieldValue(right, 'currentStateTrust')
    && deviceUpdateFieldValue(left, 'currentStatePrivacy') === deviceUpdateFieldValue(right, 'currentStatePrivacy')
    && deviceUpdateFieldValue(left, 'variables') === deviceUpdateFieldValue(right, 'variables')
    && deviceUpdateFieldValue(left, 'privacies') === deviceUpdateFieldValue(right, 'privacies')

export const validateDeviceUpdateResult = (
    value: unknown,
    mutationType: DeviceUpdateResult['mutationType'],
    nodeId: string,
    requested: DeviceLayout | DeviceRuntimeUpdate
): DeviceUpdateResult => {
    const context = mutationType === 'layout' ? 'Device layout update' : 'Device runtime update'
    const result = requireResponseRecord(value, context)
    if (result.operation !== 'updated' && result.operation !== 'unchanged') {
        throw new BoardResponseContractError(context, "operation must be 'updated' or 'unchanged'")
    }
    if (result.mutationType !== mutationType) {
        throw new BoardResponseContractError(context, `mutationType must be '${mutationType}'`)
    }
    const previousDevice = validateBoardNodeResult(
        result.previousDevice,
        `${context}.previousDevice`
    )
    const currentDevice = validateBoardNodeResult(
        result.currentDevice,
        `${context}.currentDevice`
    )
    if (previousDevice.id !== nodeId || currentDevice.id !== nodeId) {
        throw new BoardResponseContractError(context, 'previousDevice/currentDevice must match the requested device')
    }
    const currentNodes = requireResponseArray<DeviceNode>(result, context, 'currentNodes')
        .map((device, index) => validateBoardNodeResult(
            device,
            `${context}.currentNodes[${index}]`
        ))
    requireUniqueIdentities(currentNodes, device => device.id, context, 'currentNodes', 'device ids')
    requireCurrentCount(result, currentNodes, context)
    const authoritative = currentNodes.find(device => device.id === nodeId)
    if (!authoritative || !sameDeviceSnapshot(authoritative, currentDevice)) {
        throw new BoardResponseContractError(context, 'currentDevice must match currentNodes')
    }

    const allowedFields = mutationType === 'layout' ? DEVICE_LAYOUT_FIELDS : DEVICE_RUNTIME_FIELDS
    if (!Array.isArray(result.changedFields)
        || result.changedFields.some((field: unknown) => !allowedFields.includes(field as DeviceUpdateField))
        || new Set(result.changedFields).size !== result.changedFields.length) {
        throw new BoardResponseContractError(context, 'changedFields contains an unsupported or duplicate field')
    }
    const actualChanged = allowedFields.filter(field => deviceUpdateFieldValue(
        previousDevice,
        field
    ) !== deviceUpdateFieldValue(currentDevice, field))
    if (actualChanged.length !== result.changedFields.length
        || actualChanged.some(field => !result.changedFields.includes(field))) {
        throw new BoardResponseContractError(context, 'changedFields must agree with previous/current devices')
    }
    if ((result.operation === 'unchanged') !== (result.changedFields.length === 0)) {
        throw new BoardResponseContractError(context, 'operation must agree with changedFields')
    }
    if (result.operation === 'updated') {
        requireUndoableEdit(result, context, 'a committed device update')
        requireBoardEditAvailability(result, context)
    } else if ((result.canUndo !== undefined && result.canUndo !== null)
        || (result.canRedo !== undefined && result.canRedo !== null) || result.editHistoryRevision != null) {
        throw new BoardResponseContractError(
            context,
            'an unchanged device update must not report new undo availability'
        )
    }

    const preservedFields = mutationType === 'layout'
        ? DEVICE_RUNTIME_FIELDS
        : DEVICE_LAYOUT_FIELDS
    if (preservedFields.some(field => deviceUpdateFieldValue(
        previousDevice,
        field
    ) !== deviceUpdateFieldValue(currentDevice, field))
        || previousDevice.id !== currentDevice.id
        || previousDevice.templateName !== currentDevice.templateName
        || previousDevice.label !== currentDevice.label) {
        throw new BoardResponseContractError(context, 'the targeted patch changed a preserved device field')
    }

    if (mutationType === 'layout') {
        const layout = requested as DeviceLayout
        if (currentDevice.position?.x !== layout.position.x
            || currentDevice.position?.y !== layout.position.y
            || currentDevice.width !== layout.width
            || currentDevice.height !== layout.height) {
            throw new BoardResponseContractError(context, 'currentDevice does not contain the requested layout')
        }
    } else {
        const runtime = (requested as DeviceRuntimeUpdate).desired
        for (const field of ['currentStateTrust', 'currentStatePrivacy'] as const) {
            if ((currentDevice[field] ?? null) !== (runtime[field] ?? null)) {
                throw new BoardResponseContractError(context, `currentDevice does not contain requested ${field}`)
            }
        }
        if (runtime.state !== undefined && currentDevice.state !== runtime.state) {
            throw new BoardResponseContractError(context, 'currentDevice does not contain the requested state')
        }
        for (const field of ['variables', 'privacies'] as const) {
            if (normalizedDeviceRuntimeCollection(field, currentDevice[field])
                !== normalizedDeviceRuntimeCollection(field, runtime[field])) {
                throw new BoardResponseContractError(context, `currentDevice does not contain requested ${field}`)
            }
        }
    }
    return { ...result, previousDevice, currentDevice, currentNodes } as DeviceUpdateResult
}

const requireEnvironmentFieldArray = (
    value: unknown,
    field: string,
    context: string
): EnvironmentVariableField[] => {
    if (!Array.isArray(value)
        || value.some(candidate => !ENVIRONMENT_FIELDS.includes(candidate as EnvironmentVariableField))
        || new Set(value).size !== value.length) {
        throw new BoardResponseContractError(
            context,
            `${field} must contain unique value/trust/privacy field names`
        )
    }
    return value as EnvironmentVariableField[]
}

const environmentFieldValue = (
    variable: ModelEnvironmentVariable,
    field: EnvironmentVariableField
) => variable[field] ?? null

const canonicalEnvironmentFieldValue = (
    field: EnvironmentVariableField,
    value: unknown
) => {
    if (value === null || value === undefined) return null
    if (typeof value !== 'string') return value
    const trimmed = value.trim()
    return field === 'trust' || field === 'privacy'
        ? trimmed.toLowerCase()
        : trimmed
}

const validateEnvironmentChangeResult = (
    value: unknown,
    context: string
): EnvironmentVariableChange => {
    const change = requireResponseRecord(value, context)
    if (!['ADDED', 'UPDATED', 'REMOVED'].includes(change.changeType)) {
        throw new BoardResponseContractError(context, 'changeType is invalid')
    }
    if (typeof change.name !== 'string' || !change.name.trim()) {
        throw new BoardResponseContractError(context, 'name is required')
    }
    const previous = change.previousValue === null || change.previousValue === undefined
        ? null
        : validateEnvironmentVariable(change.previousValue, `${context}.previousValue`)
    const current = change.currentValue === null || change.currentValue === undefined
        ? null
        : validateEnvironmentVariable(change.currentValue, `${context}.currentValue`)
    if (previous && previous.name !== change.name) {
        throw new BoardResponseContractError(context, 'previousValue.name must match name')
    }
    if (current && current.name !== change.name) {
        throw new BoardResponseContractError(context, 'currentValue.name must match name')
    }
    if ((change.changeType === 'ADDED' && (previous || !current))
        || (change.changeType === 'UPDATED' && (!previous || !current))
        || (change.changeType === 'REMOVED' && (!previous || current))) {
        throw new BoardResponseContractError(context, 'values contradict changeType')
    }
    for (const field of ['previousModelTokenSource', 'currentModelTokenSource']) {
        if (change[field] !== undefined && !MODEL_TOKEN_SOURCE_SET.has(change[field])) {
            throw new BoardResponseContractError(context, `${field} is invalid`)
        }
    }
    return { ...change, previousValue: previous, currentValue: current } as EnvironmentVariableChange
}

const readEnvironmentVariables = (receipt: unknown, context: string): ModelEnvironmentVariable[] =>
    requireResponseArray(receipt, context, 'environmentVariables')
        .map((variable, index) => validateEnvironmentVariable(variable, `${context}.environmentVariables[${index}]`))

const readEnvironmentChanges = (receipt: unknown, context: string): EnvironmentVariableChange[] =>
    requireResponseArray(receipt, context, 'environmentChanges')
        .map((change, index) => validateEnvironmentChangeResult(change, `${context}.environmentChanges[${index}]`))

export const validateEnvironmentMutationResult = (
    value: unknown,
    patches: EnvironmentVariableUpdateRequest[]
): EnvironmentMutationResult => {
    const context = 'Environment Pool update'
    const result = requireResponseRecord(value, context)
    if (result.operation !== 'updated' && result.operation !== 'unchanged') {
        throw new BoardResponseContractError(context, "operation must be 'updated' or 'unchanged'")
    }
    const patchResults = requireResponseArray<EnvironmentVariablePatchResult>(
        result,
        context,
        'patchResults'
    )
    const environmentVariables = readEnvironmentVariables(result, context)
    const environmentChanges = readEnvironmentChanges(result, context)
    requireCurrentCount(result, environmentVariables, context)
    if ((result.operation === 'unchanged') !== (environmentChanges.length === 0)) {
        throw new BoardResponseContractError(context, 'operation must agree with environmentChanges')
    }
    if (result.operation === 'updated') {
        requireUndoableEdit(result, context, 'a committed Environment Pool update')
        requireBoardEditAvailability(result, context)
    } else if ((result.canUndo !== undefined && result.canUndo !== null)
        || (result.canRedo !== undefined && result.canRedo !== null) || result.editHistoryRevision != null) {
        throw new BoardResponseContractError(
            context,
            'an unchanged Environment Pool update must not report new undo availability'
        )
    }
    if (patchResults.length !== patches.length) {
        throw new BoardResponseContractError(context, 'patchResults must explain every submitted patch')
    }

    const currentByName = new Map(environmentVariables.map(variable => [variable.name, variable]))
    const resultByName = new Map<string, EnvironmentVariablePatchResult>()
    for (const raw of patchResults) {
        const patchResult = requireResponseRecord(raw, context) as unknown as EnvironmentVariablePatchResult
        if (typeof patchResult.name !== 'string' || !patchResult.name.trim()
            || resultByName.has(patchResult.name)) {
            throw new BoardResponseContractError(context, 'patchResults must have unique non-blank names')
        }
        const suppliedFields = requireEnvironmentFieldArray(
            patchResult.suppliedFields,
            `patchResults.${patchResult.name}.suppliedFields`,
            context
        )
        const changedFields = requireEnvironmentFieldArray(
            patchResult.changedFields,
            `patchResults.${patchResult.name}.changedFields`,
            context
        )
        const preservedFields = requireEnvironmentFieldArray(
            patchResult.preservedFields,
            `patchResults.${patchResult.name}.preservedFields`,
            context
        )
        if (!patchResult.previousValue || !patchResult.currentValue
            || patchResult.previousValue.name !== patchResult.name
            || patchResult.currentValue.name !== patchResult.name) {
            throw new BoardResponseContractError(context, 'each patch result needs matching previous/current values')
        }
        validateEnvironmentVariable(
            patchResult.previousValue,
            `${context}.${patchResult.name}.previousValue`
        )
        validateEnvironmentVariable(
            patchResult.currentValue,
            `${context}.${patchResult.name}.currentValue`
        )
        if (changedFields.some(field => !suppliedFields.includes(field))) {
            throw new BoardResponseContractError(context, 'changedFields must be a subset of suppliedFields')
        }
        const expectedPreserved = ENVIRONMENT_FIELDS.filter(field => !suppliedFields.includes(field))
        if (preservedFields.length !== expectedPreserved.length
            || expectedPreserved.some(field => !preservedFields.includes(field))) {
            throw new BoardResponseContractError(context, 'preservedFields must explain every omitted field')
        }
        if (preservedFields.some(field => environmentFieldValue(
            patchResult.previousValue,
            field
        ) !== environmentFieldValue(patchResult.currentValue, field))) {
            throw new BoardResponseContractError(context, 'a preserved field changed value')
        }
        const actualChanged = suppliedFields.filter(field => environmentFieldValue(
            patchResult.previousValue,
            field
        ) !== environmentFieldValue(patchResult.currentValue, field))
        if (actualChanged.length !== changedFields.length
            || actualChanged.some(field => !changedFields.includes(field))) {
            throw new BoardResponseContractError(context, 'changedFields must agree with previous/current values')
        }
        const authoritative = currentByName.get(patchResult.name)
        if (!authoritative || ENVIRONMENT_FIELDS.some(field =>
            environmentFieldValue(authoritative, field)
            !== environmentFieldValue(patchResult.currentValue, field))) {
            throw new BoardResponseContractError(context, 'currentValue must match environmentVariables')
        }
        resultByName.set(patchResult.name, patchResult)
    }

    for (const patch of patches) {
        const patchResult = resultByName.get(patch.name)
        if (!patchResult) {
            throw new BoardResponseContractError(context, `no patch result was returned for ${patch.name}`)
        }
        const expectedSupplied = ENVIRONMENT_FIELDS.filter(field =>
            Object.prototype.hasOwnProperty.call(patch.desired, field))
        if (patchResult.suppliedFields.length !== expectedSupplied.length
            || expectedSupplied.some(field => !patchResult.suppliedFields.includes(field))) {
            throw new BoardResponseContractError(context, `suppliedFields does not match the patch for ${patch.name}`)
        }
        for (const field of ENVIRONMENT_FIELDS) {
            const expectedValue = canonicalEnvironmentFieldValue(field, patch.expected[field])
            const previousValue = canonicalEnvironmentFieldValue(
                field,
                patchResult.previousValue[field]
            )
            if (expectedValue !== previousValue) {
                throw new BoardResponseContractError(
                    context,
                    `previousValue does not match the expected baseline for ${patch.name}`
                )
            }
            const desiredValue = patch.desired[field]
            if (Object.prototype.hasOwnProperty.call(patch.desired, field)) {
                const currentValue = canonicalEnvironmentFieldValue(
                    field,
                    patchResult.currentValue[field]
                )
                if (canonicalEnvironmentFieldValue(field, desiredValue) !== currentValue) {
                    throw new BoardResponseContractError(
                        context,
                        `currentValue does not match the desired ${field} for ${patch.name}`
                    )
                }
            }
        }
    }
    return result as EnvironmentMutationResult
}

export const parseDeviceDeletionResult = (
    value: unknown,
    expectedOperation: DeviceDeletionResult['operation'],
    expectedNodeId: string,
    context: string,
    expectedImpactToken?: string
): DeviceDeletionResult => {
    const result = requireImpactOperation(value, expectedOperation, context, expectedImpactToken)

    const validateDevice = (candidate: unknown, field: string) =>
        validateBoardNodeResult(candidate, `${context}.${field}`)
    const validateRule = (candidate: unknown, field: string) =>
        validateBackendRuleResult(candidate, `${context}.${field}`)
    const validateSpecification = (candidate: unknown, field: string) =>
        validateBoardSpecificationResult(candidate, `${context}.${field}`)

    const deletedDevice = validateDevice(result.deletedDevice, 'deletedDevice')
    if (deletedDevice.id !== expectedNodeId) {
        throw new BoardResponseContractError(context, 'deletedDevice does not match the requested device')
    }

    const currentNodes = requireResponseArray(result, context, 'currentNodes')
        .map((device, index) => validateDevice(device, `currentNodes[${index}]`))
    const currentNodeIds = new Set(currentNodes.map(device => device.id))
    if (currentNodeIds.size !== currentNodes.length) {
        throw new BoardResponseContractError(context, 'currentNodes contains duplicate device ids')
    }
    if ((expectedOperation === 'preview') !== currentNodeIds.has(expectedNodeId)) {
        throw new BoardResponseContractError(
            context,
            expectedOperation === 'preview'
                ? 'currentNodes must retain the previewed device'
                : 'currentNodes must omit the deleted device'
        )
    }

    const removedRules = requireResponseArray(result, context, 'removedRules')
        .map((rule, index) => validateRule(rule, `removedRules[${index}]`))
    const currentRules = requireResponseArray(result, context, 'currentRules')
        .map((rule, index) => validateRule(rule, `currentRules[${index}]`))
    const removedSpecifications = requireResponseArray(result, context, 'removedSpecifications')
        .map((specification, index) => validateSpecification(specification, `removedSpecifications[${index}]`))
    const currentSpecifications = requireResponseArray(result, context, 'currentSpecifications')
        .map((specification, index) => validateSpecification(specification, `currentSpecifications[${index}]`))

    const validateDeletionCollection = <T>(
        removed: T[],
        current: T[],
        identityOf: (item: T) => string | number,
        field: string
    ) => {
        requireUniqueIdentities(removed, identityOf, context, `removed${field}`)
        requireUniqueIdentities(current, identityOf, context, `current${field}`)
        const removedIdentities = new Set(removed.map(identityOf))
        const currentIdentities = new Set(current.map(identityOf))
        const overlap = [...removedIdentities].some(identity => currentIdentities.has(identity))
        if (expectedOperation === 'preview') {
            if ([...removedIdentities].some(identity => !currentIdentities.has(identity))) {
                throw new BoardResponseContractError(
                    context,
                    `removed${field} must be present in current${field} during preview`
                )
            }
        } else if (overlap) {
            throw new BoardResponseContractError(
                context,
                `removed${field} must be absent from current${field} after deletion`
            )
        }
    }
    validateDeletionCollection(removedRules, currentRules, rule => Number(rule.id), 'Rules')
    validateDeletionCollection(removedSpecifications, currentSpecifications, specification => specification.id, 'Specifications')

    const environmentVariables = readEnvironmentVariables(result, context)
    if (new Set(environmentVariables.map(variable => variable.name)).size !== environmentVariables.length) {
        throw new BoardResponseContractError(context, 'environmentVariables contains duplicate names')
    }
    const environmentChanges = readEnvironmentChanges(result, context)
    if (new Set(environmentChanges.map(change => change.name)).size !== environmentChanges.length) {
        throw new BoardResponseContractError(context, 'environmentChanges contains duplicate names')
    }
    const editHistory = requireBoardEditAvailability(result, context)
    if (expectedOperation === 'deleted') {
        requireUndoableEdit(editHistory, context, 'a committed device deletion')
    }
    return {
        operation: expectedOperation,
        impactToken: result.impactToken,
        deletedDevice,
        removedRules: removedRules.map(fromRuleDto),
        removedSpecifications,
        environmentChanges,
        snapshot: {
            nodes: currentNodes,
            environmentVariables,
            rules: currentRules.map(fromRuleDto),
            specifications: currentSpecifications,
            deviceTemplates: parseBoardTemplateCatalog(result.deviceTemplates, `${context}.deviceTemplates`),
            editHistory
        }
    }
}

export const validateCollectionMutationResult = <T>(
    value: unknown,
    expectedOperation: CollectionMutationResult<T>['operation'],
    context: string,
    validateItem?: (value: unknown, context: string) => T,
    identityOf?: (item: T) => string | number,
    expectedAffectedIdentity?: string | number
): CollectionMutationResult<T> => {
    const result = requireResponseRecord(value, context)
    requireOperation(result, expectedOperation, context)
    if (typeof result.canUndo !== 'boolean' || typeof result.canRedo !== 'boolean') {
        throw new BoardResponseContractError(
            context,
            'reversible collection mutations must report boolean canUndo and canRedo values'
        )
    }
    if (expectedOperation !== 'unchanged') {
        requireUndoableEdit(result, context, 'a committed collection mutation')
        requireBoardEditAvailability(result, context)
    } else if (result.editHistoryRevision != null) {
        throw new BoardResponseContractError(context, 'an unchanged edit must not attest a history revision')
    }
    if (!result.affectedItem || typeof result.affectedItem !== 'object' || Array.isArray(result.affectedItem)) {
        throw new BoardResponseContractError(context, 'affectedItem is required')
    }
    const currentItems = requireResponseArray<T>(result, context, 'currentItems')
        .map((item, index) => validateItem
            ? validateItem(item, `${context}.currentItems[${index}]`)
            : item)
    const affectedItem = validateItem
        ? validateItem(result.affectedItem, `${context}.affectedItem`)
        : result.affectedItem as T
    if (identityOf) {
        requireUniqueIdentities(currentItems, identityOf, context, 'currentItems')
        const affectedIdentity = identityOf(affectedItem)
        if (expectedAffectedIdentity !== undefined
            && affectedIdentity !== expectedAffectedIdentity) {
            throw new BoardResponseContractError(
                context,
                'affectedItem does not match the requested item identity'
            )
        }
        const affectedIsCurrent = currentItems.some(item => identityOf(item) === affectedIdentity)
        if ((expectedOperation !== 'deleted' && !affectedIsCurrent)
            || (expectedOperation === 'deleted' && affectedIsCurrent)) {
            throw new BoardResponseContractError(
                context,
                'affectedItem contradicts the authoritative currentItems collection'
            )
        }
    }
    requireCurrentCount({ ...result, currentItems }, currentItems, context)
    return { ...result, affectedItem, currentItems } as CollectionMutationResult<T>
}

export const validateCollectionEditResult = <T>(
    value: unknown, context: string, validateItem: (value: unknown, context: string) => T,
    identityOf: (item: T) => string | number, expectedIdentity: string | number,
    snapshotOf: (item: T) => unknown
): CollectionMutationResult<T> => {
    const operation = requireResponseRecord(value, context).operation
    if (operation !== 'updated' && operation !== 'unchanged') {
        throw new BoardResponseContractError(context, 'operation must be updated or unchanged')
    }
    const result = validateCollectionMutationResult(value, operation, context, validateItem, identityOf, expectedIdentity)
    const current = result.currentItems.find(item => identityOf(item) === expectedIdentity)!
    if (JSON.stringify(snapshotOf(current)) !== JSON.stringify(snapshotOf(result.affectedItem))) {
        throw new BoardResponseContractError(context, 'affectedItem disagrees with the authoritative current item')
    }
    return result
}

export const parseBoardUndoResult = (
    value: unknown,
    expectedKind: 'availability' | 'undo' | 'redo' | 'clear'
): BoardUndoResult => {
    const context = 'Board edit undo'
    const raw = requireResponseRecord(value, context)
    const availability = requireBoardEditAvailability(raw, context)
    if (typeof raw.applied !== 'boolean') {
        throw new BoardResponseContractError(context, 'applied must be a boolean')
    }
    const nodes = requireResponseArray<DeviceNode>(raw, context, 'nodes')
        .map((node, index) => validateBoardNodeResult(node, `${context}.nodes[${index}]`))
    requireUniqueIdentities(nodes, node => node.id, context, 'nodes')

    const environmentVariables = readEnvironmentVariables(raw, context)
    requireUniqueIdentities(
        environmentVariables,
        variable => variable.name,
        context,
        'environmentVariables'
    )

    const rules = requireResponseArray<RuleDto>(raw, context, 'rules')
        .map((rule, index) => validateBackendRuleResult(rule, `${context}.rules[${index}]`))
    requireUniqueIdentities(rules, rule => Number(rule.id), context, 'rules')

    const specs = requireResponseArray<Specification>(raw, context, 'specs')
        .map((spec, index) => validateBoardSpecificationResult(spec, `${context}.specs[${index}]`))
    requireUniqueIdentities(specs, spec => spec.id, context, 'specs')
    // Validated rather than cast: defaulting an absent reasonCode to 'NOTHING_TO_APPLY' produced
    // `applied: true` alongside a code contradicting it, and an unknown string became a typed value
    // that lies — a consumer switching on it silently takes no branch.
    if (!isBoardUndoReasonCode(raw.reasonCode)) {
        throw new BoardResponseContractError(
            context, `reasonCode must be one of ${BOARD_UNDO_REASON_CODES.join(', ')}`)
    }
    if (raw.entityType !== undefined && raw.entityType !== null
        && !isBoardEditEntityType(raw.entityType)) {
        throw new BoardResponseContractError(
            context, `entityType must be one of ${BOARD_EDIT_ENTITY_TYPES.join(', ')}`)
    }
    if (raw.originalOperation !== undefined && raw.originalOperation !== null
        && !isBoardEditOperation(raw.originalOperation)) {
        throw new BoardResponseContractError(
            context, `originalOperation must be one of ${BOARD_EDIT_OPERATIONS.join(', ')}`)
    }
    const hasEntityMetadata = raw.entityType !== undefined && raw.entityType !== null
        && raw.originalOperation !== undefined && raw.originalOperation !== null
    const hasAnyEntityMetadata = raw.entityType !== undefined && raw.entityType !== null
        || raw.originalOperation !== undefined && raw.originalOperation !== null
    if (expectedKind === 'availability' || expectedKind === 'clear') {
        const expectedReason = expectedKind === 'availability'
            ? 'AVAILABILITY_ONLY'
            : 'HISTORY_CLEARED'
        if (raw.applied || raw.reasonCode !== expectedReason || hasAnyEntityMetadata) {
            throw new BoardResponseContractError(
                context,
                `${expectedKind} must be unapplied, use ${expectedReason}, and omit entity metadata`
            )
        }
        if (nodes.length || environmentVariables.length || rules.length || specs.length) {
            throw new BoardResponseContractError(
                context,
                `${expectedKind} collections must be empty because they are not a board snapshot`
            )
        }
        if (expectedKind === 'clear' && (raw.canUndo || raw.canRedo)) {
            throw new BoardResponseContractError(
                context,
                'cleared history must report canUndo=false and canRedo=false'
            )
        }
    } else if (raw.applied) {
        const expectedReason = expectedKind === 'undo' ? 'UNDONE' : 'REDONE'
        if (raw.reasonCode !== expectedReason || !hasEntityMetadata) {
            throw new BoardResponseContractError(
                context,
                `an applied ${expectedKind} must use ${expectedReason} and include entity metadata`
            )
        }
        const updateOnly = raw.entityType === 'RULE_ORDER' || raw.entityType === 'RULE_SET'
            || raw.entityType === 'ENVIRONMENT'
        if (updateOnly && raw.originalOperation !== 'UPDATE') {
            throw new BoardResponseContractError(
                context,
                'entityType and originalOperation do not describe a supported reversible edit'
            )
        }
        if ((expectedKind === 'undo' && !raw.canRedo)
            || (expectedKind === 'redo' && !raw.canUndo)) {
            throw new BoardResponseContractError(
                context,
                `an applied ${expectedKind} must make its inverse available`
            )
        }
    } else if (raw.reasonCode !== 'NOTHING_TO_APPLY' || hasAnyEntityMetadata) {
        throw new BoardResponseContractError(
            context,
            'an unapplied undo/redo must use NOTHING_TO_APPLY and omit entity metadata'
        )
    } else if ((expectedKind === 'undo' && raw.canUndo)
        || (expectedKind === 'redo' && raw.canRedo)) {
        throw new BoardResponseContractError(
            context,
            `NOTHING_TO_APPLY must report ${expectedKind === 'undo' ? 'canUndo' : 'canRedo'}=false`
        )
    }
    return {
        applied: raw.applied,
        entityType: raw.entityType ?? undefined,
        originalOperation: raw.originalOperation ?? undefined,
        reasonCode: raw.reasonCode,
        nodes,
        environmentVariables,
        rules: rules.map(fromRuleDto),
        specs,
        ...availability
    }
}

export const validateBoardBatchResult = (value: unknown) => {
    const context = 'Scene replacement'
    const result = requireResponseRecord(value, context)
    const nodes = requireResponseArray<DeviceNode>(result, context, 'nodes')
        .map((node, index) => validateBoardNodeResult(node, `${context}.nodes[${index}]`))
    requireUniqueIdentities(nodes, node => node.id, context, 'nodes', 'ids')
    const environmentVariables = readEnvironmentVariables(result, context)
    requireUniqueIdentities(environmentVariables, variable => variable.name, context, 'environmentVariables', 'names')
    const rules = requireResponseArray<RuleDto>(result, context, 'rules')
        .map((rule, index) => validateBackendRuleResult(rule, `${context}.rules[${index}]`))
    requireUniqueIdentities(rules, rule => Number(rule.id), context, 'rules')
    const specs = requireResponseArray<Specification>(result, context, 'specs')
        .map((spec, index) => validateBoardSpecificationResult(spec, `${context}.specs[${index}]`))
    requireUniqueIdentities(specs, spec => spec.id, context, 'specs', 'ids')
    const createdTemplates = requireResponseArray<DeviceTemplate>(result, context, 'createdTemplates')
        .map((template, index) => validateDeviceTemplateResult(template, `${context}.createdTemplates[${index}]`))
    requireUniqueIdentities(
        createdTemplates,
        template => template.name.trim().toLowerCase(),
        context,
        'createdTemplates'
    )
    requireUniqueIdentities(createdTemplates, template => Number(template.id), context, 'createdTemplates')
    return {
        ...result,
        nodes,
        environmentVariables,
        rules,
        specs,
        createdTemplates
    } as {
        nodes: DeviceNode[]
        environmentVariables: ModelEnvironmentVariable[]
        rules: RuleDto[]
        specs: Specification[]
        createdTemplates: DeviceTemplate[]
    }
}

export const validateBoardEditHistoryClearPreview = (
    value: unknown
): BoardEditHistoryClearPreview => {
    const context = 'Undo-history clear preview'
    const result = requireResponseRecord(value, context)
    if (typeof result.impactToken !== 'string'
        || !/^[0-9a-f]{64}$/.test(result.impactToken)) {
        throw new BoardResponseContractError(context, 'impactToken must be a SHA-256 token')
    }
    if (!Number.isSafeInteger(result.entryCount) || result.entryCount < 0) {
        throw new BoardResponseContractError(context, 'entryCount must be a non-negative integer')
    }
    if (typeof result.canUndo !== 'boolean' || typeof result.canRedo !== 'boolean') {
        throw new BoardResponseContractError(context, 'canUndo and canRedo must be booleans')
    }
    if ((result.entryCount === 0) !== (!result.canUndo && !result.canRedo)) {
        throw new BoardResponseContractError(
            context,
            'entryCount must agree with undo/redo availability'
        )
    }
    return result as unknown as BoardEditHistoryClearPreview
}

export const validateDefaultTemplateResetResult = (
    value: unknown,
    expectedOperation: DefaultTemplateResetResult['operation'],
    expectedImpactToken?: string
): DefaultTemplateResetResult => {
    const context = expectedOperation === 'preview'
        ? 'Default device type reset preview'
        : 'Default device type reset'
    const result = requireImpactOperation(value, expectedOperation, context, expectedImpactToken)
    if (typeof result.canApply !== 'boolean') {
        throw new BoardResponseContractError(context, 'canApply must be boolean')
    }
    if (!Number.isSafeInteger(result.editHistoryEntryCount) || result.editHistoryEntryCount < 0) {
        throw new BoardResponseContractError(context, 'editHistoryEntryCount must be a non-negative integer')
    }
    const templateChanges = requireResponseArray<any>(result, context, 'templateChanges')
    const affectedDevices = requireResponseArray<any>(result, context, 'affectedDevices')
    const blockers = requireResponseArray<any>(result, context, 'blockers')
    const environmentChanges = readEnvironmentChanges(result, context)
    const currentTemplates = requireResponseArray<DeviceTemplate>(result, context, 'currentTemplates')
    const currentNodes = requireResponseArray<DeviceNode>(result, context, 'currentNodes')
        .map((node, index) => validateBoardNodeResult(node, `${context}.currentNodes[${index}]`))
    const environmentVariables = requireResponseArray<ModelEnvironmentVariable>(result, context, 'environmentVariables')
    if (templateChanges.length === 0) {
        throw new BoardResponseContractError(context, 'templateChanges must describe the bundled defaults')
    }

    const allowedChangeTypes = new Set<DefaultTemplateResetChangeType>([
        'RESTORE_MISSING',
        'REFRESH_DEFAULT',
        'REPLACE_CUSTOM_NAME_COLLISION',
        'REMOVE_OBSOLETE_DEFAULT'
    ])
    const changedNames = new Set<string>()
    templateChanges.forEach((change, index) => {
        const row = requireResponseRecord(change, context)
        if (typeof row.templateName !== 'string' || !row.templateName.trim()) {
            throw new BoardResponseContractError(context, `templateChanges[${index}].templateName is required`)
        }
        const key = row.templateName.trim().toLocaleLowerCase()
        if (changedNames.has(key)) {
            throw new BoardResponseContractError(context, 'templateChanges contains duplicate names')
        }
        changedNames.add(key)
        if (!allowedChangeTypes.has(row.changeType)) {
            throw new BoardResponseContractError(context, `templateChanges[${index}].changeType is invalid`)
        }
        if (typeof row.semanticsChanged !== 'boolean') {
            throw new BoardResponseContractError(context, `templateChanges[${index}].semanticsChanged must be boolean`)
        }
    })
    const currentNodeIds = new Set(currentNodes.map(node => node.id))
    const affectedDeviceIds = new Set<string>()
    affectedDevices.forEach((device, index) => {
        const row = requireResponseRecord(device, context)
        for (const field of ['deviceId', 'deviceLabel', 'templateName']) {
            if (typeof row[field] !== 'string' || !row[field].trim()) {
                throw new BoardResponseContractError(context, `affectedDevices[${index}].${field} is required`)
            }
        }
        if (!currentNodeIds.has(row.deviceId) || affectedDeviceIds.has(row.deviceId)) {
            throw new BoardResponseContractError(context, 'affectedDevices must identify distinct currentNodes')
        }
        affectedDeviceIds.add(row.deviceId)
        const deviceContext = `${context}.affectedDevices[${index}]`
        const runtimeChanges = requireResponseArray<unknown>(row, deviceContext, 'runtimeChanges')
        runtimeChanges.forEach((value, changeIndex) => {
            const changeContext = `${deviceContext}.runtimeChanges[${changeIndex}]`
            const change = requireResponseRecord(value, changeContext)
            if (!defaultTemplateRuntimeChangeFields.includes(change.field)
                || (change.itemName !== undefined && typeof change.itemName !== 'string')
                || ![change.previousValue, change.currentValue].every(item => item === null || typeof item === 'string')
                || change.previousValue === change.currentValue) {
                throw new BoardResponseContractError(changeContext, 'a runtime change needs a known field and distinct before and after values')
            }
        })
    })
    blockers.forEach((blocker, index) => {
        const row = requireResponseRecord(blocker, context)
        for (const field of ['itemLabel', 'reasonCode', 'reason']) {
            if (typeof row[field] !== 'string' || !row[field].trim()) {
                throw new BoardResponseContractError(context, `blockers[${index}].${field} is required`)
            }
        }
        if (![
            'DEVICE_INSTANCE_INCOMPATIBLE',
            'AUTOMATION_RULE_INCOMPATIBLE',
            'SPECIFICATION_INCOMPATIBLE',
            'ENVIRONMENT_POOL_INCOMPATIBLE',
            'BOARD_MODEL_INCOMPATIBLE'
        ].includes(row.reasonCode)) {
            throw new BoardResponseContractError(context, `blockers[${index}].reasonCode is invalid`)
        }
    })
    if (result.canApply !== (blockers.length === 0)) {
        throw new BoardResponseContractError(context, 'canApply must match blockers')
    }
    currentTemplates.forEach((template, index) =>
        validateDeviceTemplateResult(template, `${context} currentTemplates[${index}]`))
    environmentVariables.forEach((variable, index) =>
        validateEnvironmentVariable(variable, `${context} environmentVariables[${index}]`))
    requireUniqueIdentities(
        currentTemplates,
        template => template.name.trim().toLowerCase(),
        context,
        'currentTemplates'
    )
    requireUniqueIdentities(currentTemplates, template => Number(template.id), context, 'currentTemplates')
    requireUniqueIdentities(currentNodes, node => node.id, context, 'currentNodes')
    requireUniqueIdentities(environmentVariables, variable => variable.name, context, 'environmentVariables')

    const environmentByName = new Map(environmentVariables.map(variable => [variable.name, variable]))
    requireUniqueIdentities(environmentChanges, change => change.name, context, 'environmentChanges', 'names')
    environmentChanges.forEach((row) => {
        if (expectedOperation === 'reset') {
            const current = environmentByName.get(row.name)
            if (row.changeType === 'REMOVED' ? current !== undefined : current === undefined) {
                throw new BoardResponseContractError(context, 'environmentChanges contradicts environmentVariables')
            }
        }
    })

    if (expectedOperation === 'reset') {
        if (!result.canApply || blockers.length !== 0) {
            throw new BoardResponseContractError(context, 'a committed reset cannot contain blockers')
        }
        const finalNames = new Set(currentTemplates.map(template => template.name.trim().toLocaleLowerCase()))
        for (const change of templateChanges) {
            const key = change.templateName.trim().toLocaleLowerCase()
            const shouldExist = change.changeType !== 'REMOVE_OBSOLETE_DEFAULT'
            if (finalNames.has(key) !== shouldExist) {
                throw new BoardResponseContractError(context, 'templateChanges contradicts currentTemplates')
            }
        }
    }
    return { ...result, currentNodes } as DefaultTemplateResetResult
}
