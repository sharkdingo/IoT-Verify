<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import FailureDetails from '@/components/FailureDetails.vue'
import RecommendationRequestControls from '@/components/RecommendationRequestControls.vue'
import type { DeviceRecommendation, RecommendationAdjustmentItem, RecommendationFilteredItem } from '@/types/recommendation'
import type { RecommendationPanelState } from './recommendationPanelState'

const {
  requestPending, actionLabel, recommendationFailure, applyFailures,
  isSceneReplacementInProgress, recommendationBatch, recommendationProgress,
  formatRecommendationAdjustmentItem, formatRecommendationFilteredItem, localizedRecommendationText,
  hasPendingRecommendationInAnotherPanel, isRecommendationBatchLocked, recommendationBatchBlockedReason,
  deviceRecommendationFilters, isRecommendingDevices, deviceRecommendationMessage,
  deviceRecommendationRequested, deviceRecommendations, deviceRecommendationIsAppliedConfirmation,
  deviceRecommendationFilteredItems, deviceRecommendationAdjustedItems, deviceRecommendationFilteredCount,
  deviceRecommendationRawCandidateCount, deviceRecommendationInspectedCount, deviceRecommendationTruncatedCount,
  appliedDeviceRecommendations, applyingDeviceRecommendations, recommendedDeviceEnvironmentAdditions,
  formatRecommendedDeviceEnvironmentAdditions, formatRecommendedDeviceModelToken
} = defineProps<RecommendationPanelState & {
  deviceRecommendationFilters: { userRequirement: string }
  isRecommendingDevices: boolean
  deviceRecommendationMessage: string
  deviceRecommendationRequested: boolean
  deviceRecommendations: DeviceRecommendation[]
  deviceRecommendationIsAppliedConfirmation: boolean
  deviceRecommendationFilteredItems: RecommendationFilteredItem[]
  deviceRecommendationAdjustedItems: RecommendationAdjustmentItem[]
  deviceRecommendationFilteredCount: number
  deviceRecommendationRawCandidateCount: number
  deviceRecommendationInspectedCount: number
  deviceRecommendationTruncatedCount: number
  appliedDeviceRecommendations: ReadonlySet<number>
  applyingDeviceRecommendations: ReadonlySet<number>
  recommendedDeviceEnvironmentAdditions: (recommendation: DeviceRecommendation) => string[]
  formatRecommendedDeviceEnvironmentAdditions: (rec: DeviceRecommendation) => string
  formatRecommendedDeviceModelToken: (rec: DeviceRecommendation, value: unknown) => string
}>()
const emit = defineEmits<{
  generate: []
  apply: [candidate: DeviceRecommendation, index: number]
  applyAll: []
}>()
const { t } = useI18n()
</script>

<template>
  <div data-testid="device-recommendation-panel" class="min-w-0 space-y-3 break-words">
    <RecommendationRequestControls
      kind="device"
      v-model:requirement="deviceRecommendationFilters.userRequirement"
      :input-disabled="isRecommendingDevices || recommendationBatch?.running"
      :action-disabled="recommendationBatch?.running || isSceneReplacementInProgress || hasPendingRecommendationInAnotherPanel('device')"
      :request-pending="requestPending"
      :action-label="actionLabel"
      :progress="isRecommendingDevices ? recommendationProgress : undefined"
      :failure="recommendationFailure"
      @action="emit('generate')"
    />
    <p v-if="deviceRecommendationMessage && !isRecommendingDevices && deviceRecommendationIsAppliedConfirmation" class="text-xs board-text-muted">
      {{ deviceRecommendationMessage }}
    </p>
    <div
      v-if="deviceRecommendationFilteredCount > 0 && !isRecommendingDevices"
      class="rounded-lg border board-border-subtle board-bg-muted px-3 py-2 text-xs font-medium board-text-muted"
    >
      <p>{{ t('app.recommendationFilteredNotice', { count: deviceRecommendationFilteredCount }) }}</p>
      <ul
        v-if="deviceRecommendationFilteredItems.length"
        class="iot-scroll-region mt-1 max-h-32 list-disc space-y-0.5 pl-4 pr-1 font-normal leading-relaxed"
      >
        <li
          v-for="(item, index) in deviceRecommendationFilteredItems"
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
      v-if="deviceRecommendationAdjustedItems.length > 0 && !isRecommendingDevices"
      data-testid="device-adjusted-items"
      class="rounded-lg board-surface-warning px-3 py-2 text-xs font-medium board-text-warning"
    >
      <p>{{ t('app.deviceRecommendationAdjustedNotice', { count: deviceRecommendationAdjustedItems.length }) }}</p>
      <ul class="iot-scroll-region mt-1 max-h-36 list-disc space-y-0.5 pl-4 pr-1 font-normal leading-relaxed">
        <li
          v-for="(item, index) in deviceRecommendationAdjustedItems"
          :key="`${item.type || 'device'}-${item.index || index}-${item.reasonCode || item.reason}`"
        >
          {{ formatRecommendationAdjustmentItem(item, 'device') }}
        </li>
      </ul>
    </div>

    <div v-if="!isRecommendingDevices && deviceRecommendationRequested && deviceRecommendations.length === 0 && !recommendationFailure" class="flex flex-col items-center justify-center py-10">
      <div class="w-16 h-16 board-bg-control rounded-full flex items-center justify-center mb-3">
        <span class="material-symbols-outlined board-text-muted text-3xl">devices</span>
      </div>
      <p class="board-text-muted text-sm font-medium mt-2">{{ t('app.noRecommendationsAvailable') }}</p>
      <p class="board-text-muted text-xs mt-1 text-center px-4">{{ t('app.recommendationEmptyGuidance') }}</p>
    </div>

    <p v-if="!isRecommendingDevices && deviceRecommendations.length" data-testid="device-recommendations-unverified" class="text-xs board-text-muted">
      {{ t('app.recommendationsNotVerified') }}
    </p>

    <!-- Recommendations List -->
    <div v-if="!isRecommendingDevices && deviceRecommendations.length && !recommendationFailure" class="space-y-3">
      <!-- Header with count -->
      <div class="flex items-center justify-between px-1">
        <span class="text-xs font-medium board-text-muted">{{ t('app.devicesRecommended', { count: deviceRecommendations.length }) }}</span>
        <button
          @click="emit('generate')"
          :disabled="recommendationBatch?.running || isSceneReplacementInProgress"
          class="text-xs board-text-info hover:font-medium flex items-center gap-1"
        >
          <span class="material-symbols-outlined text-sm">refresh</span>
          {{ t('app.regenerateRecommendations') }}
        </button>
      </div>

      <div v-if="deviceRecommendations.length > 1" class="space-y-2">
        <button type="button" data-testid="apply-all-device-recommendations"
          class="board-panel-submit board-action-disarmed bg-[color:var(--accent-fill)] hover:bg-[color:var(--accent-fill-hover)]"
          @click="emit('applyAll')"
          :disabled="Boolean(recommendationBatchBlockedReason('device'))"
          :aria-busy="recommendationBatch?.kind === 'device' && recommendationBatch.running"
          aria-describedby="device-batch-apply-status">
          {{ t('app.applyAllRecommendations', { count: deviceRecommendations.length }) }}
        </button>
        <p id="device-batch-apply-status" role="status" class="text-xs leading-relaxed board-text-muted">
          {{ recommendationBatchBlockedReason('device') || t('app.recommendationBatchHint') }}
        </p>
      </div>

      <div
        v-for="(rec, index) in deviceRecommendations"
        :key="index"
        class="board-card board-card--raised rounded-xl border board-border-subtle hover:transition-all overflow-hidden group"
      >
        <!-- Card Header -->
        <div class="p-3 pb-2">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <!-- Device Icon -->
              <div class="board-section-icon board-section-icon--lg">
                <span class="material-symbols-outlined">device_hub</span>
              </div>
              <div class="min-w-0">
                <h4 class="board-section-title truncate" :title="rec.suggestedLabel || rec.templateName">
                  {{ rec.suggestedLabel || rec.templateName }}
                </h4>
                <p class="text-xs font-medium board-text-info truncate" :title="rec.templateName">{{ rec.templateName }}</p>
                <p v-if="rec.description?.trim()" class="text-xs board-text-muted break-words">{{ rec.description }}</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Reason -->
        <div class="px-3 pb-2">
          <div v-if="rec.intendedUse || rec.suggestedPlacement || rec.initialState || rec.currentStateTrust || rec.currentStatePrivacy" class="mb-2 flex flex-wrap gap-1">
            <span v-if="rec.intendedUse" class="rounded-full board-chip-info px-2 py-1 text-xs font-medium board-text-info">
              {{ t('app.deviceRecommendationIntendedUse', { value: localizedRecommendationText(rec.intendedUse, t('app.recommendedBasedOnCurrentDevices')) }) }}
            </span>
            <span v-if="rec.suggestedPlacement" class="rounded-full board-bg-muted px-2 py-1 text-xs font-medium board-text-muted">
              {{ t('app.deviceRecommendationSuggestedPlacement', { value: localizedRecommendationText(rec.suggestedPlacement, t('app.recommendedBasedOnCurrentDevices')) }) }}
            </span>
            <span v-if="rec.initialState" class="rounded-full board-bg-muted px-2 py-1 text-xs font-medium board-text-muted">
              {{ t('app.deviceRecommendationInitialState', { value: formatRecommendedDeviceModelToken(rec, rec.initialState) }) }}
            </span>
            <span v-if="rec.currentStateTrust" class="rounded-full board-chip-success px-2 py-1 text-xs font-medium board-text-success">
              {{ t('app.deviceRecommendationStateTrust', { value: t(`app.${rec.currentStateTrust}`) }) }}
            </span>
            <span v-if="rec.currentStatePrivacy" class="rounded-full board-chip-info px-2 py-1 text-xs font-medium board-text-info">
              {{ t('app.deviceRecommendationStatePrivacy', { value: t(`app.${rec.currentStatePrivacy}`) }) }}
            </span>
          </div>
          <p v-if="rec.intendedUse || rec.suggestedPlacement" class="mb-2 text-xs leading-relaxed board-text-muted">
            {{ t('app.deviceRecommendationContextAdvisory') }}
          </p>
          <p
            v-if="recommendedDeviceEnvironmentAdditions(rec).length > 0"
            class="mb-2 rounded-lg board-surface-info px-2 py-1.5 text-xs leading-relaxed board-text-info"
          >
            {{ t('app.deviceCreationEnvironmentAdditionsPreview', { names: formatRecommendedDeviceEnvironmentAdditions(rec) }) }}
          </p>
          <div v-if="rec.initialVariables?.length || rec.initialPrivacies?.length" class="mb-2 space-y-1 text-xs board-text-muted">
            <div v-for="variable in rec.initialVariables || []" :key="`value-${variable.name}`" class="break-words">
              {{ t('app.deviceRecommendationInitialVariable', {
                name: formatRecommendedDeviceModelToken(rec, variable.name),
                value: formatRecommendedDeviceModelToken(rec, variable.value),
                trust: variable.trust ? t(`app.${variable.trust}`) : t('app.useTemplateDefault')
              }) }}
            </div>
            <div v-for="privacy in rec.initialPrivacies || []" :key="`privacy-${privacy.name}`" class="break-words">
              {{ t('app.deviceRecommendationInitialPrivacy', {
                name: formatRecommendedDeviceModelToken(rec, privacy.name),
                privacy: t(`app.${privacy.privacy}`)
              }) }}
            </div>
          </div>
          <p class="text-xs board-text-muted break-words">{{ localizedRecommendationText(rec.reason, t('app.recommendedBasedOnCurrentDevices')) }}</p>
        </div>

        <!-- Action Button -->
        <div class="px-3 pb-3">
          <div v-if="applyFailures[index]" :data-testid="`device-recommendation-apply-failure-${index}`" role="alert" class="mb-2 text-sm">
            <p class="font-semibold board-text-danger">{{ applyFailures[index].message }}</p>
            <FailureDetails v-bind="applyFailures[index]" />
          </div>
          <button
            @click="emit('apply', rec, index)"
            :disabled="isSceneReplacementInProgress || isRecommendationBatchLocked('device') || appliedDeviceRecommendations.has(index) || applyingDeviceRecommendations.has(index) || applyFailures[index]?.outcomeUnknown"
            :aria-busy="applyingDeviceRecommendations.has(index)"
            :class="[
              'w-full py-2 px-4 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2',
              appliedDeviceRecommendations.has(index)
                ? 'bg-[color:var(--success-fill)] cursor-default'
                : applyingDeviceRecommendations.has(index)
                  ? 'bg-[color:var(--accent-fill-disabled)] cursor-wait'
                  : 'bg-[color:var(--accent-fill)] hover:bg-[color:var(--accent-fill-hover)]'
            ]"
          >
            <span
              class="material-symbols-outlined text-sm"
              :class="{ 'animate-spin': applyingDeviceRecommendations.has(index) }"
            >
              {{ appliedDeviceRecommendations.has(index) ? 'check' : applyingDeviceRecommendations.has(index) ? 'progress_activity' : 'add' }}
            </span>
            {{ appliedDeviceRecommendations.has(index)
              ? t('app.addedToBoard')
              : applyingDeviceRecommendations.has(index)
                ? t('app.applyingRecommendation')
                : t('app.addThisDevice') }}
          </button>
        </div>
      </div>
    </div>
    <details
      v-if="deviceRecommendationMessage && !isRecommendingDevices && !deviceRecommendationIsAppliedConfirmation"
      data-testid="device-candidate-accounting"
      class="board-card rounded-lg border board-border-subtle px-3 py-2 text-xs leading-relaxed board-text-muted"
    >
      <summary class="cursor-pointer py-2 font-semibold">{{ t('app.recommendationGenerationDetails') }}</summary>
      <p class="mt-1">{{ deviceRecommendationMessage }}</p>
      {{ t('app.recommendationCandidateSummary', {
        raw: deviceRecommendationRawCandidateCount,
        inspected: deviceRecommendationInspectedCount,
        kept: deviceRecommendations.length,
        filtered: deviceRecommendationFilteredCount,
        truncated: deviceRecommendationTruncatedCount
      }) }}
    </details>
  </div>
</template>
