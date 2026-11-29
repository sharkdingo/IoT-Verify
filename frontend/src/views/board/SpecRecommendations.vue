<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import FailureDetails from '@/components/FailureDetails.vue'
import RecommendationRequestControls from '@/components/RecommendationRequestControls.vue'
import type { SpecCondition } from '@/types/spec'
import type { SpecificationRecommendation, RecommendationAdjustmentItem, RecommendationFilteredItem } from '@/types/recommendation'
import type { RecommendationPanelState } from './recommendationPanelState'

const {
  requestPending, actionLabel, recommendationFailure, applyFailures,
  isSceneReplacementInProgress, recommendationBatch, recommendationProgress,
  formatRecommendationAdjustmentItem, formatRecommendationFilteredItem, localizedRecommendationText,
  hasPendingRecommendationInAnotherPanel, isRecommendationBatchLocked, recommendationBatchBlockedReason,
  specRecommendationFilters, isRecommendingSpecs, specRecommendationMessage,
  specRecommendationRequested, specRecommendations, specRecommendationIsAppliedConfirmation,
  specRecommendationFilteredItems, specRecommendationAdjustedItems, specRecommendationFilteredCount,
  specRecommendationRawCandidateCount, specRecommendationInspectedCount, specRecommendationTruncatedCount,
  appliedSpecRecommendations, applyingSpecRecommendations, presentedSpecRecommendations,
  formatRelationForDisplay, formatRecommendedSpecConditionTarget, formatRecommendedSpecConditionValue
} = defineProps<RecommendationPanelState & {
  specRecommendationFilters: { userRequirement: string }
  isRecommendingSpecs: boolean
  specRecommendationMessage: string
  specRecommendationRequested: boolean
  specRecommendations: SpecificationRecommendation[]
  specRecommendationIsAppliedConfirmation: boolean
  specRecommendationFilteredItems: RecommendationFilteredItem[]
  specRecommendationAdjustedItems: RecommendationAdjustmentItem[]
  specRecommendationFilteredCount: number
  specRecommendationRawCandidateCount: number
  specRecommendationInspectedCount: number
  specRecommendationTruncatedCount: number
  appliedSpecRecommendations: ReadonlySet<number>
  applyingSpecRecommendations: ReadonlySet<number>
  presentedSpecRecommendations: string[]
  formatRelationForDisplay: (relation?: string) => string
  formatRecommendedSpecConditionTarget: (condition: SpecCondition) => string
  formatRecommendedSpecConditionValue: (condition: SpecCondition) => string
}>()
const emit = defineEmits<{
  generate: []
  apply: [candidate: SpecificationRecommendation, index: number]
  applyAll: []
}>()
const { t } = useI18n()
</script>

<template>
  <div data-testid="spec-recommendation-panel" class="min-w-0 space-y-3 break-words">
    <RecommendationRequestControls
      kind="spec"
      v-model:requirement="specRecommendationFilters.userRequirement"
      :input-disabled="isRecommendingSpecs || recommendationBatch?.running"
      :action-disabled="recommendationBatch?.running || isSceneReplacementInProgress || hasPendingRecommendationInAnotherPanel('spec')"
      :request-pending="requestPending"
      :action-label="actionLabel"
      :progress="isRecommendingSpecs ? recommendationProgress : undefined"
      :failure="recommendationFailure"
      @action="emit('generate')"
    />
    <p v-if="specRecommendationMessage && !isRecommendingSpecs && specRecommendationIsAppliedConfirmation" class="text-xs board-text-muted">
      {{ specRecommendationMessage }}
    </p>
    <!--
      The server-completed values, which this panel used to discard.
      Rule, device and scenario all show this notice; spec did not read the field at all. It is the panel that
      most needs it: `BoardStorageController:535` passes `requireAdjustments=false` for specifications alone, so
      this is exactly the case where the recommender may adjust a candidate silently. Applying a value the
      system completed for you, without being told it did, is the outcome the other three panels prevent.
    -->
    <div
      v-if="specRecommendationAdjustedItems.length > 0 && !isRecommendingSpecs"
      data-testid="spec-adjusted-items"
      class="rounded-lg board-surface-warning px-3 py-2 text-xs font-medium board-text-warning"
    >
      <p>{{ t('app.recommendationAdjustedNotice', { count: specRecommendationAdjustedItems.length }) }}</p>
      <ul class="iot-scroll-region mt-1 max-h-36 list-disc space-y-0.5 pl-4 pr-1 font-normal leading-relaxed">
        <li
          v-for="(item, index) in specRecommendationAdjustedItems"
          :key="`${item.type || 'item'}-${item.index || index}-${item.reasonCode || item.reason}`"
        >
          {{ formatRecommendationAdjustmentItem(item, 'spec') }}
        </li>
      </ul>
    </div>
    <div
      v-if="specRecommendationFilteredCount > 0 && !isRecommendingSpecs"
      class="rounded-lg border board-border-subtle board-bg-muted px-3 py-2 text-xs font-medium board-text-muted"
    >
      <p>{{ t('app.recommendationFilteredNotice', { count: specRecommendationFilteredCount }) }}</p>
      <ul
        v-if="specRecommendationFilteredItems.length"
        class="iot-scroll-region mt-1 max-h-32 list-disc space-y-0.5 pl-4 pr-1 font-normal leading-relaxed"
      >
        <li
          v-for="(item, index) in specRecommendationFilteredItems"
          :key="`${item.type || 'item'}-${item.index || index}-${item.reasonCode || item.reason}`"
        >
          {{ formatRecommendationFilteredItem(item) }}
        </li>
      </ul>
      <p v-else class="mt-1 font-normal board-text-muted">
        {{ t('app.recommendationFilteredNoDetails') }}
      </p>
    </div>

    <div v-if="!isRecommendingSpecs && specRecommendationRequested && specRecommendations.length === 0 && !recommendationFailure" class="flex flex-col items-center justify-center py-10">
      <div class="w-16 h-16 board-bg-control rounded-full flex items-center justify-center mb-3">
        <span class="material-symbols-outlined board-text-muted text-3xl">policy</span>
      </div>
      <p class="board-text-muted text-sm font-medium mt-2">{{ t('app.noRecommendationsAvailable') }}</p>
      <p class="board-text-muted text-xs mt-1 text-center px-4">{{ t('app.recommendationEmptyGuidance') }}</p>
    </div>

    <p v-if="!isRecommendingSpecs && specRecommendations.length" data-testid="spec-recommendations-unverified" class="text-xs board-text-muted">
      {{ t('app.recommendationsNotVerified') }}
    </p>

    <!-- Recommendations List -->
    <div v-if="!isRecommendingSpecs && specRecommendations.length && !recommendationFailure" class="space-y-3">
      <!-- Header with count -->
      <div class="flex items-center justify-between px-1">
        <span class="text-xs font-medium board-text-muted">{{ t('app.specificationsRecommended', { count: specRecommendations.length }) }}</span>
        <button
          @click="emit('generate')"
          :disabled="recommendationBatch?.running || isSceneReplacementInProgress"
          class="text-xs board-text-danger hover:font-medium flex items-center gap-1"
        >
          <span class="material-symbols-outlined text-sm">refresh</span>
          {{ t('app.regenerateRecommendations') }}
        </button>
      </div>

      <div v-if="specRecommendations.length > 1" class="space-y-2">
        <button type="button" data-testid="apply-all-spec-recommendations"
          class="board-panel-submit board-action-disarmed bg-[color:var(--accent-fill)] hover:bg-[color:var(--accent-fill-hover)]"
          @click="emit('applyAll')"
          :disabled="Boolean(recommendationBatchBlockedReason('spec'))"
          :aria-busy="recommendationBatch?.kind === 'spec' && recommendationBatch.running"
          aria-describedby="spec-batch-apply-status">
          {{ t('app.applyAllRecommendations', { count: specRecommendations.length }) }}
        </button>
        <p id="spec-batch-apply-status" role="status" class="text-xs leading-relaxed board-text-muted">
          {{ recommendationBatchBlockedReason('spec') || t('app.recommendationBatchHint') }}
        </p>
      </div>

      <div
        v-for="(rec, index) in specRecommendations"
        :key="index"
        class="board-card board-card--raised rounded-xl border board-border-subtle hover:transition-all overflow-hidden group"
      >
        <!-- Card Header -->
        <div class="p-3 pb-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <!-- Specification Icon -->
              <div class="board-section-icon board-section-icon--lg">
                <span class="material-symbols-outlined">policy</span>
              </div>
              <div class="min-w-0">
                <h4 class="board-section-title break-words">
                  {{ rec.name }}
                </h4>
              </div>
            </div>
          </div>
        </div>

        <div class="px-3 pb-2">
          <p class="board-copy break-words board-text-strong" data-testid="spec-recommendation-description">{{ presentedSpecRecommendations[index] }}</p>
          <details v-if="localizedRecommendationText(rec.rationale)" class="mt-2 text-xs board-text-muted">
            <summary class="cursor-pointer py-2 font-semibold">{{ t('app.recommendationRationale') }}</summary>
            <p class="break-words">{{ localizedRecommendationText(rec.rationale) }}</p>
          </details>
        </div>

        <!-- Details -->
        <div class="px-3 pb-2">
          <details class="text-xs">
            <summary class="flex cursor-pointer items-center gap-1 font-medium board-text-danger hover:board-text-strong">
              <span class="material-symbols-outlined text-sm">info</span>
              {{ t('app.viewDetails') }}
            </summary>
            <div class="mt-2 space-y-2 rounded-lg board-bg-muted p-2 board-text-strong">
              <div v-if="rec.aConditions && rec.aConditions.length">
                <div class="mb-1 font-semibold board-text-danger">{{ t('app.alwaysConditions') }}:</div>
                <ul class="space-y-1">
                  <li v-for="(cond, condIndex) in rec.aConditions" :key="condIndex" class="text-xs">
                    <span class="board-card font-mono rounded px-1 py-0.5">
                      {{ formatRecommendedSpecConditionTarget(cond) }}
                    </span>
                    <span class="mx-1">{{ formatRelationForDisplay(cond.relation) }}</span>
                    <span class="board-card font-mono rounded px-1 py-0.5">{{ formatRecommendedSpecConditionValue(cond) }}</span>
                  </li>
                </ul>
              </div>
              <div v-if="rec.ifConditions && rec.ifConditions.length">
                <div class="mb-1 font-semibold board-text-danger">{{ t('app.ifConditions') }}:</div>
                <ul class="space-y-1">
                  <li v-for="(cond, condIndex) in rec.ifConditions" :key="condIndex" class="text-xs">
                    <span class="board-card font-mono rounded px-1 py-0.5">
                      {{ formatRecommendedSpecConditionTarget(cond) }}
                    </span>
                    <span class="mx-1">{{ formatRelationForDisplay(cond.relation) }}</span>
                    <span class="board-card font-mono rounded px-1 py-0.5">{{ formatRecommendedSpecConditionValue(cond) }}</span>
                  </li>
                </ul>
              </div>
              <div v-if="rec.thenConditions && rec.thenConditions.length">
                <div class="mb-1 font-semibold board-text-danger">{{ t('app.thenConditions') }}:</div>
                <ul class="space-y-1">
                  <li v-for="(cond, condIndex) in rec.thenConditions" :key="condIndex" class="text-xs">
                    <span class="board-card font-mono rounded px-1 py-0.5">
                      {{ formatRecommendedSpecConditionTarget(cond) }}
                    </span>
                    <span class="mx-1">{{ formatRelationForDisplay(cond.relation) }}</span>
                    <span class="board-card font-mono rounded px-1 py-0.5">{{ formatRecommendedSpecConditionValue(cond) }}</span>
                  </li>
                </ul>
              </div>
            </div>
          </details>
        </div>

        <!-- Action Button -->
        <div class="px-3 pb-3">
          <div v-if="applyFailures[index]" :data-testid="`spec-recommendation-apply-failure-${index}`" role="alert" class="mb-2 text-sm">
            <p class="font-semibold board-text-danger">{{ applyFailures[index].message }}</p>
            <FailureDetails v-bind="applyFailures[index]" />
          </div>
          <button
            @click="emit('apply', rec, index)"
            :disabled="isSceneReplacementInProgress || isRecommendationBatchLocked('spec') || appliedSpecRecommendations.has(index) || applyingSpecRecommendations.has(index) || applyFailures[index]?.outcomeUnknown"
            :aria-busy="applyingSpecRecommendations.has(index)"
            :class="[
              'w-full py-2 px-4 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2',
              appliedSpecRecommendations.has(index)
                ? 'bg-[color:var(--success-fill)] cursor-default'
                : applyingSpecRecommendations.has(index)
                  ? 'bg-[color:var(--accent-fill-disabled)] cursor-wait'
                  : 'bg-[color:var(--accent-fill)] hover:bg-[color:var(--accent-fill-hover)]'
            ]"
          >
            <span
              class="material-symbols-outlined text-sm"
              :class="{ 'animate-spin': applyingSpecRecommendations.has(index) }"
            >
              {{ appliedSpecRecommendations.has(index) ? 'check' : applyingSpecRecommendations.has(index) ? 'progress_activity' : 'add' }}
            </span>
            {{ appliedSpecRecommendations.has(index)
              ? t('app.addedToBoard')
              : applyingSpecRecommendations.has(index)
                ? t('app.applyingRecommendation')
                : t('app.addThisSpecification') }}
          </button>
        </div>
      </div>
    </div>
    <details
      v-if="specRecommendationMessage && !isRecommendingSpecs && !specRecommendationIsAppliedConfirmation"
      data-testid="spec-candidate-accounting"
      class="board-card rounded-lg border board-border-subtle px-3 py-2 text-xs leading-relaxed board-text-muted"
    >
      <summary class="cursor-pointer py-2 font-semibold">{{ t('app.recommendationGenerationDetails') }}</summary>
      <p class="mt-1">{{ specRecommendationMessage }}</p>
      {{ t('app.recommendationCandidateSummary', {
        raw: specRecommendationRawCandidateCount,
        inspected: specRecommendationInspectedCount,
        kept: specRecommendations.length,
        filtered: specRecommendationFilteredCount,
        truncated: specRecommendationTruncatedCount
      }) }}
    </details>
  </div>
</template>
