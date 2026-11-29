<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import FailureDetails from '@/components/FailureDetails.vue'
import RecommendationRequestControls from '@/components/RecommendationRequestControls.vue'
import type { RuleRecommendation, RecommendationAdjustmentItem, RecommendationFilteredItem } from '@/types/recommendation'
import type { presentRule } from '@/utils/modelPresentation'
import type { RecommendationPanelState } from './recommendationPanelState'

const {
  requestPending, actionLabel, recommendationFailure, applyFailures,
  isSceneReplacementInProgress, recommendationBatch, recommendationProgress,
  formatRecommendationAdjustmentItem, formatRecommendationFilteredItem, localizedRecommendationText,
  hasPendingRecommendationInAnotherPanel, isRecommendationBatchLocked, recommendationBatchBlockedReason,
  ruleRecommendationFilters, isRecommendingRules, ruleRecommendationMessage,
  ruleRecommendationRequested, ruleRecommendations, ruleRecommendationIsAppliedConfirmation,
  ruleRecommendationFilteredItems, ruleRecommendationAdjustedItems, ruleRecommendationFilteredCount,
  ruleRecommendationRawCandidateCount, ruleRecommendationInspectedCount, ruleRecommendationTruncatedCount,
  appliedRuleRecommendations, applyingRuleRecommendations, presentedRuleRecommendations,
  isValueBasedRuleRecommendationCondition, formatRelationForDisplay, formatRecommendedRuleConditionDevice,
  formatRecommendedRuleConditionAttribute, formatRecommendedRuleConditionValue, formatRecommendedRuleCommandDevice,
  formatRecommendedRuleCommandAction, formatRecommendedRuleContentDevice, formatRecommendedRuleCommandContent
} = defineProps<RecommendationPanelState & {
  ruleRecommendationFilters: { userRequirement: string }
  isRecommendingRules: boolean
  ruleRecommendationMessage: string
  ruleRecommendationRequested: boolean
  ruleRecommendations: RuleRecommendation[]
  ruleRecommendationIsAppliedConfirmation: boolean
  ruleRecommendationFilteredItems: RecommendationFilteredItem[]
  ruleRecommendationAdjustedItems: RecommendationAdjustmentItem[]
  ruleRecommendationFilteredCount: number
  ruleRecommendationRawCandidateCount: number
  ruleRecommendationInspectedCount: number
  ruleRecommendationTruncatedCount: number
  appliedRuleRecommendations: ReadonlySet<number>
  applyingRuleRecommendations: ReadonlySet<number>
  presentedRuleRecommendations: Array<ReturnType<typeof presentRule>>
  isValueBasedRuleRecommendationCondition: (targetType?: string) => boolean
  formatRelationForDisplay: (relation?: string) => string
  formatRecommendedRuleConditionDevice: (condition: RuleRecommendation['conditions'][number]) => string
  formatRecommendedRuleConditionAttribute: (condition: RuleRecommendation['conditions'][number]) => string
  formatRecommendedRuleConditionValue: (condition: RuleRecommendation['conditions'][number]) => string
  formatRecommendedRuleCommandDevice: (command: RuleRecommendation['command']) => string
  formatRecommendedRuleCommandAction: (command: RuleRecommendation['command']) => string
  formatRecommendedRuleContentDevice: (command: RuleRecommendation['command']) => string
  formatRecommendedRuleCommandContent: (command: RuleRecommendation['command']) => string
}>()
const emit = defineEmits<{
  generate: []
  apply: [candidate: RuleRecommendation, index: number]
  applyAll: []
}>()
const { t } = useI18n()
</script>

<template>
  <div data-testid="rule-recommendation-panel" class="min-w-0 space-y-3 break-words">
    <RecommendationRequestControls
      kind="rule"
      v-model:requirement="ruleRecommendationFilters.userRequirement"
      :input-disabled="isRecommendingRules || recommendationBatch?.running"
      :action-disabled="recommendationBatch?.running || isSceneReplacementInProgress || hasPendingRecommendationInAnotherPanel('rule')"
      :request-pending="requestPending"
      :action-label="actionLabel"
      :progress="isRecommendingRules ? recommendationProgress : undefined"
      :failure="recommendationFailure"
      @action="emit('generate')"
    />
    <p v-if="ruleRecommendationMessage && !isRecommendingRules && ruleRecommendationIsAppliedConfirmation" class="text-xs board-text-muted">
      {{ ruleRecommendationMessage }}
    </p>
    <div
      v-if="ruleRecommendationFilteredCount > 0 && !isRecommendingRules"
      class="rounded-lg border board-border-subtle board-bg-muted px-3 py-2 text-xs font-medium board-text-muted"
    >
      <p>{{ t('app.recommendationFilteredNotice', { count: ruleRecommendationFilteredCount }) }}</p>
      <ul
        v-if="ruleRecommendationFilteredItems.length"
        class="iot-scroll-region mt-1 max-h-32 list-disc space-y-0.5 pl-4 pr-1 font-normal leading-relaxed"
      >
        <li
          v-for="(item, index) in ruleRecommendationFilteredItems"
          :key="`${item.type || 'item'}-${item.index || index}-${item.reasonCode || item.reason}`"
        >
          {{ formatRecommendationFilteredItem(item) }}
        </li>
      </ul>
      <p v-else class="mt-1 font-normal board-text-muted">
        {{ t('app.recommendationFilteredNoDetails') }}
      </p>
    </div>
    <div
      v-if="ruleRecommendationAdjustedItems.length > 0 && !isRecommendingRules"
      data-testid="rule-adjusted-items"
      class="rounded-lg board-surface-warning px-3 py-2 text-xs font-medium board-text-warning"
    >
      <p>{{ t('app.recommendationAdjustedNotice', { count: ruleRecommendationAdjustedItems.length }) }}</p>
      <ul class="iot-scroll-region mt-1 max-h-36 list-disc space-y-0.5 pl-4 pr-1 font-normal leading-relaxed">
        <li
          v-for="(item, index) in ruleRecommendationAdjustedItems"
          :key="`${item.type || 'item'}-${item.index || index}-${item.reasonCode || item.reason}`"
        >
          {{ formatRecommendationAdjustmentItem(item, 'rule') }}
        </li>
      </ul>
    </div>

    <div v-if="!isRecommendingRules && ruleRecommendationRequested && ruleRecommendations.length === 0 && !recommendationFailure" class="flex flex-col items-center justify-center py-10">
      <div class="w-16 h-16 board-bg-control rounded-full flex items-center justify-center mb-3">
        <span class="material-symbols-outlined board-text-muted text-3xl">psychology</span>
      </div>
      <p class="board-text-muted text-sm font-medium mt-2">{{ t('app.noRecommendationsAvailable') }}</p>
      <p class="board-text-muted text-xs mt-1 text-center px-4">{{ t('app.recommendationEmptyGuidance') }}</p>
    </div>

    <p v-if="!isRecommendingRules && ruleRecommendations.length" data-testid="rule-recommendations-unverified" class="text-xs board-text-muted">
      {{ t('app.recommendationsNotVerified') }}
    </p>

    <!-- Recommendations List -->
    <div v-if="!isRecommendingRules && ruleRecommendations.length && !recommendationFailure" class="space-y-3">
      <!-- Header with count -->
      <div class="flex items-center justify-between px-1">
        <span class="text-xs font-medium board-text-muted">{{ t('app.recommendationsFound', { count: ruleRecommendations.length }) }}</span>
        <button
          @click="emit('generate')"
          :disabled="recommendationBatch?.running || isSceneReplacementInProgress"
          class="text-xs board-text-warning hover:font-medium flex items-center gap-1"
        >
          <span class="material-symbols-outlined text-sm">refresh</span>
          {{ t('app.regenerateRecommendations') }}
        </button>
      </div>

      <div v-if="ruleRecommendations.length > 1" class="space-y-2">
        <button type="button" data-testid="apply-all-rule-recommendations"
          class="board-panel-submit board-action-disarmed bg-[color:var(--accent-fill)] hover:bg-[color:var(--accent-fill-hover)]"
          @click="emit('applyAll')"
          :disabled="Boolean(recommendationBatchBlockedReason('rule'))"
          :aria-busy="recommendationBatch?.kind === 'rule' && recommendationBatch.running"
          aria-describedby="rule-batch-apply-status">
          {{ t('app.applyAllRecommendations', { count: ruleRecommendations.length }) }}
        </button>
        <p id="rule-batch-apply-status" role="status" class="text-xs leading-relaxed board-text-muted">
          {{ recommendationBatchBlockedReason('rule') || t('app.recommendationBatchHint') }}
        </p>
      </div>

      <div
        v-for="(rec, index) in ruleRecommendations"
        :key="index"
        class="board-card board-card--raised rounded-xl border board-border-subtle hover:transition-all overflow-hidden group"
      >
        <!-- Card Header -->
        <div class="p-3 pb-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <!-- Rule Icon -->
              <div class="board-section-icon board-section-icon--lg">
                <span class="material-symbols-outlined">smart_toy</span>
              </div>
              <div class="min-w-0">
                <h4 class="board-section-title break-words">{{ rec.name }}</h4>
              </div>
            </div>
          </div>
        </div>

        <!-- Reason -->
        <div class="px-3 pb-2">
          <p class="board-copy break-words board-text-strong" data-testid="rule-recommendation-description">{{ presentedRuleRecommendations[index].description }}</p>
          <p v-if="presentedRuleRecommendations[index].contentSource" class="mt-1 text-xs board-text-muted">{{ t('app.copyFrom') }} {{ presentedRuleRecommendations[index].contentSource }}</p>
          <details v-if="localizedRecommendationText(rec.reason)" class="mt-2 text-xs board-text-muted">
            <summary class="cursor-pointer py-2 font-semibold">{{ t('app.recommendationRationale') }}</summary>
            <p class="break-words">{{ localizedRecommendationText(rec.reason) }}</p>
          </details>
        </div>

        <!-- Details -->
        <div class="px-3 pb-2">
          <details class="text-xs">
            <summary class="flex cursor-pointer items-center gap-1 font-medium board-text-warning hover:board-text-strong">
              <span class="material-symbols-outlined text-sm">info</span>
              {{ t('app.viewDetails') }}
            </summary>
            <div class="mt-2 space-y-2 rounded-lg board-bg-muted p-2 board-text-strong">
              <div v-if="rec.conditions && rec.conditions.length">
                <div class="mb-1 font-semibold board-text-warning">{{ t('app.trigger') }}:</div>
                <ul class="space-y-1">
                  <li v-for="(cond, condIndex) in rec.conditions" :key="condIndex" class="text-xs">
                    <span class="board-card font-mono rounded px-1 py-0.5">
                      {{ formatRecommendedRuleConditionDevice(cond) }}.{{ formatRecommendedRuleConditionAttribute(cond) }}
                    </span>
                    <template v-if="isValueBasedRuleRecommendationCondition(cond.targetType)">
                      <span class="mx-1">{{ formatRelationForDisplay(cond.relation) }}</span>
                      <span class="board-card font-mono rounded px-1 py-0.5">{{ formatRecommendedRuleConditionValue(cond) }}</span>
                    </template>
                    <span v-else class="ml-1 board-text-muted">{{ t('app.apiSignalFires') }}</span>
                  </li>
                </ul>
              </div>
              <div v-if="rec.command">
                <div class="mb-1 font-semibold board-text-warning">{{ t('app.action') }}:</div>
                <div class="text-xs">
                  <span class="board-card font-mono rounded px-1 py-0.5">
                    {{ formatRecommendedRuleCommandDevice(rec.command) }}.{{ formatRecommendedRuleCommandAction(rec.command) }}
                  </span>
                  <span v-if="rec.command.contentDevice && rec.command.content" class="ml-2 board-text-muted">
                    ({{ t('app.copyFrom') }} {{ formatRecommendedRuleContentDevice(rec.command) }}<template v-if="rec.command.content">.{{ formatRecommendedRuleCommandContent(rec.command) }}<template v-if="rec.command.contentPrivacy"> ({{ t(`app.${rec.command.contentPrivacy}`) }})</template></template>)
                  </span>
                </div>
              </div>
            </div>
          </details>
        </div>

        <!-- Action Button -->
        <div class="px-3 pb-3">
          <div v-if="applyFailures[index]" :data-testid="`rule-recommendation-apply-failure-${index}`" role="alert" class="mb-2 text-sm">
            <p class="font-semibold board-text-danger">{{ applyFailures[index].message }}</p>
            <FailureDetails v-bind="applyFailures[index]" />
          </div>
          <button
            @click="emit('apply', rec, index)"
            :disabled="isSceneReplacementInProgress || isRecommendationBatchLocked('rule') || appliedRuleRecommendations.has(index) || applyingRuleRecommendations.has(index) || applyFailures[index]?.outcomeUnknown"
            :aria-busy="applyingRuleRecommendations.has(index)"
            :class="[
              'w-full py-2 px-4 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2',
              appliedRuleRecommendations.has(index)
                ? 'bg-[color:var(--success-fill)] cursor-default'
                : applyingRuleRecommendations.has(index)
                  ? 'bg-[color:var(--accent-fill-disabled)] cursor-wait'
                  : 'bg-[color:var(--accent-fill)] hover:bg-[color:var(--accent-fill-hover)]'
            ]"
          >
            <span
              class="material-symbols-outlined text-sm"
              :class="{ 'animate-spin': applyingRuleRecommendations.has(index) }"
            >
              {{ appliedRuleRecommendations.has(index) ? 'check' : applyingRuleRecommendations.has(index) ? 'progress_activity' : 'add' }}
            </span>
            {{ appliedRuleRecommendations.has(index)
              ? t('app.addedToBoard')
              : applyingRuleRecommendations.has(index)
                ? t('app.applyingRecommendation')
                : t('app.applyThisRule') }}
          </button>
        </div>
      </div>
    </div>
    <details
      v-if="ruleRecommendationMessage && !isRecommendingRules && !ruleRecommendationIsAppliedConfirmation"
      data-testid="rule-candidate-accounting"
      class="board-card rounded-lg border board-border-subtle px-3 py-2 text-xs leading-relaxed board-text-muted"
    >
      <summary class="cursor-pointer py-2 font-semibold">{{ t('app.recommendationGenerationDetails') }}</summary>
      <p class="mt-1">{{ ruleRecommendationMessage }}</p>
      {{ t('app.recommendationCandidateSummary', {
        raw: ruleRecommendationRawCandidateCount,
        inspected: ruleRecommendationInspectedCount,
        kept: ruleRecommendations.length,
        filtered: ruleRecommendationFilteredCount,
        truncated: ruleRecommendationTruncatedCount
      }) }}
    </details>
  </div>
</template>
