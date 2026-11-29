import type { FixApplyResult, FixSuggestion } from '@/types/fix'
import type { RuleDto } from '@/types/rule'
import { validateFixSuggestion } from '@/utils/fixResponse'
import {
    BoardResponseContractError, requireBoardEditAvailability, requireResponseArray, requireResponseRecord,
    requireUndoableEdit, requireUniqueIdentities, validateBackendRuleResult
} from './boardModelResponse'

const visibleSuggestionKey = (suggestion: FixSuggestion): string => {
    const { suggestionToken: _token, ...visible } = suggestion
    return JSON.stringify(visible)
}

export const validateFixApplyResult = (
    value: unknown,
    submitted: FixSuggestion
): Omit<FixApplyResult, 'rules'> & { rules: RuleDto[] } => {
    const context = 'Automatic fix apply'
    const expectedStrategy = submitted.strategy
    const result = requireResponseRecord(value, context)
    if (result.applied !== true || result.verificationEvidenceReused !== true) {
        throw new BoardResponseContractError(
            context,
            'the response must confirm that verification evidence backed the applied suggestion'
        )
    }
    if (result.strategy !== expectedStrategy) {
        throw new BoardResponseContractError(context, 'strategy does not match the requested strategy')
    }
    // A strategy can list several alternatives, so a well-formed suggestion is not enough: it must be
    // the one the user picked. Both sides are the server's own serialization of the same DTO.
    const applied = validateFixSuggestion(result.appliedSuggestion, context, expectedStrategy)
    if (visibleSuggestionKey(applied) !== visibleSuggestionKey(submitted)) {
        throw new BoardResponseContractError(context, 'appliedSuggestion is not the suggestion that was submitted')
    }
    const rules = requireResponseArray<RuleDto>(result, context, 'rules')
        .map((rule, index) => validateBackendRuleResult(rule, `${context}.rules[${index}]`))
    requireUniqueIdentities(rules, rule => Number(rule.id), context, 'rules')
    if (!Number.isSafeInteger(result.previousRuleCount) || result.previousRuleCount < 0
        || !Number.isSafeInteger(result.currentRuleCount)
        || result.currentRuleCount !== rules.length) {
        throw new BoardResponseContractError(context, 'rule counts must match the authoritative rules snapshot')
    }
    if ((expectedStrategy === 'remove' && result.currentRuleCount >= result.previousRuleCount)
        || (expectedStrategy !== 'remove' && result.currentRuleCount !== result.previousRuleCount)) {
        throw new BoardResponseContractError(context, 'rule counts contradict the applied strategy')
    }
    if (typeof result.message !== 'string' || !result.message.trim()) {
        throw new BoardResponseContractError(context, 'message is required')
    }
    requireUndoableEdit(result, context, 'an applied automatic fix')
    requireBoardEditAvailability(result, context)
    return { ...result, rules } as Omit<FixApplyResult, 'rules'> & { rules: RuleDto[] }
}
