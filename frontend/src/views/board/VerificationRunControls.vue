<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import BackgroundTaskSummary from '@/components/BackgroundTaskSummary.vue'
import FormalRunSettings from '@/components/FormalRunSettings.vue'
import InfoTooltip from '@/components/common/InfoTooltip.vue'
import ToggleSwitch from '@/components/common/ToggleSwitch.vue'
import type { BoardAttackSurface } from './attackSurface'
import type { VerificationTaskSummary } from '@/types/verify'
import type { AttackScenarioMode } from '@/types/attackScenario'
import type { AttackRunForm, VerificationRunForm, WatchedTaskProgress } from './formalRunForm'

const {
  verificationForm, verificationPanelTracksRun, asyncVerificationActive, asyncVerificationTask,
  boardAttackSurface, isBoardDataReady, failedBoardDataKeys, isVerifying,
  runningVerificationTask, cancellingVerificationTask, hasPrivacySpecification, hasModeledAttackEffect,
  attackBudgetIsCapped, attackBudgetMax, attackSurfacePointCount, fuzzVerificationHandoff,
  fuzzVerificationHandoffNoticeKey, verificationAttackConfigurationError, verificationRunBlockedDescriptionId, verificationRunBlockedReason,
  toggleAttackPoint, setAttackMode, setVerificationAttackEnabled, isWatchedTaskCancelled,
  formatWatchedTaskStatus, cancelAsyncVerification, handleVerify
} = defineProps<{
  verificationForm: VerificationRunForm
  verificationPanelTracksRun: boolean
  asyncVerificationActive: boolean
  asyncVerificationTask: WatchedTaskProgress
  boardAttackSurface: BoardAttackSurface
  isBoardDataReady: boolean
  failedBoardDataKeys: readonly string[]
  isVerifying: boolean
  runningVerificationTask?: VerificationTaskSummary
  cancellingVerificationTask: boolean
  hasPrivacySpecification: boolean
  hasModeledAttackEffect: boolean
  attackBudgetIsCapped: boolean
  attackBudgetMax: number
  attackSurfacePointCount: number
  fuzzVerificationHandoff: { runId: number; specificationLabel?: string; targetPresent: boolean | null } | null
  fuzzVerificationHandoffNoticeKey: string | null
  verificationAttackConfigurationError: string
  verificationRunBlockedDescriptionId?: string
  verificationRunBlockedReason: string
  toggleAttackPoint: (form: AttackRunForm, key: string) => void
  setAttackMode: (form: AttackRunForm, mode: AttackScenarioMode) => void
  setVerificationAttackEnabled: (value: boolean) => void
  isWatchedTaskCancelled: (kind: 'verification', taskId: number | null) => boolean
  formatWatchedTaskStatus: (key: string, cancelling: boolean) => string
  cancelAsyncVerification: () => void
  handleVerify: () => void
}>()
const { t } = useI18n()
</script>

<template>
  <!-- Verification Options -->
  <div class="board-run-panel__body iot-scroll-region p-3 space-y-3">
    <BackgroundTaskSummary v-if="verificationPanelTracksRun && runningVerificationTask" kind="verification" :task="runningVerificationTask" />
    <template v-if="!verificationPanelTracksRun || !asyncVerificationActive">
    <section class="text-xs leading-relaxed board-text-muted" aria-labelledby="verification-scope-title">
      <h4 id="verification-scope-title" class="board-section-title">{{ t('household.scopeTitle') }}</h4>
      <p class="mt-1">{{ t('household.verificationScope') }}</p>
      <details class="mt-2">
        <summary class="cursor-pointer">{{ t('household.assumptions') }}</summary>
        <p class="mt-1">{{ t('household.modelingBoundary') }}</p>
        <p class="mt-1">{{ t('household.customizeBoundary') }}</p>
      </details>
    </section>
    <section
      v-if="fuzzVerificationHandoff"
      data-testid="fuzz-verification-handoff"
      class="rounded-lg board-surface-info px-3 py-2.5 text-xs leading-4 board-text-info"
      aria-labelledby="fuzz-verification-handoff-title"
    >
      <h4 id="fuzz-verification-handoff-title" class="board-section-title board-text-info">
        {{ t('app.fuzzVerificationHandoffTitle', { run: fuzzVerificationHandoff.runId }) }}
      </h4>
      <p v-if="fuzzVerificationHandoff.specificationLabel" class="mt-1 break-words font-semibold">
        {{ t('app.fuzzVerificationHandoffTarget', { specification: fuzzVerificationHandoff.specificationLabel }) }}
      </p>
      <p class="mt-1">{{ t('app.fuzzVerificationHandoffCurrentBoard') }}</p>
      <p
        v-if="fuzzVerificationHandoffNoticeKey"
        class="mt-2 rounded-md board-surface-warning px-2 py-1.5 font-semibold board-text-warning"
        :role="fuzzVerificationHandoff.targetPresent === false ? 'alert' : 'status'"
      >
        {{ t(fuzzVerificationHandoffNoticeKey) }}
      </p>
    </section>

    <!-- Attack Mode -->
    <div class="board-card p-3 rounded-xl">
      <div class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
        <div class="w-8 h-8 shrink-0 board-chip-danger rounded-lg flex items-center justify-center">
          <span class="material-symbols-outlined board-text-danger text-lg">warning</span>
        </div>
        <label class="board-form-label">
          {{ t('app.attackMode') }}
        </label>
        </div>
        <ToggleSwitch
          :checked="verificationForm.isAttack"
          :label="t('app.attackMode')"
          tone="adversarial"
          test-id="verification-attack-toggle"
          :disabled="isVerifying || (!verificationForm.isAttack && !hasModeledAttackEffect)"
          :describedby-id="!hasModeledAttackEffect ? 'verification-attack-unavailable' : undefined"
          @change="setVerificationAttackEnabled"
        />
      </div>
      <p
        v-if="!hasModeledAttackEffect"
        id="verification-attack-unavailable"
        data-testid="verification-attack-unavailable"
        class="mt-2 text-xs leading-4 board-text-warning"
      >
        {{ t('app.attackNoModeledEffect') }}
      </p>
    </div>

    <div v-if="verificationForm.isAttack && hasModeledAttackEffect" class="space-y-3 rounded-lg board-surface-danger p-3">
      <div class="grid grid-cols-2 gap-2" role="group" :aria-label="t('app.attackSelectionMode')">
        <button
          type="button"
          data-testid="verification-attack-mode-exhaustive"
          class="board-run-mode board-run-mode--adversarial"
          :aria-pressed="verificationForm.attackMode === 'ANY_UP_TO_BUDGET'"
          :disabled="isVerifying"
          @click="setAttackMode(verificationForm, 'ANY_UP_TO_BUDGET')"
        >
          {{ t('app.attackModeExhaustive') }}
        </button>
        <button
          type="button"
          data-testid="verification-attack-mode-exact"
          class="board-run-mode board-run-mode--adversarial"
          :aria-pressed="verificationForm.attackMode === 'EXACT_POINTS'"
          :disabled="isVerifying"
          @click="setAttackMode(verificationForm, 'EXACT_POINTS')"
        >
          {{ t('app.attackModeExact') }}
        </button>
      </div>

      <p class="text-xs leading-4 board-text-danger">
        {{ verificationForm.attackMode === 'ANY_UP_TO_BUDGET'
          ? t('app.verificationAttackExhaustiveHint')
          : t('app.verificationAttackExactHint') }}
      </p>

      <div v-if="verificationForm.attackMode === 'EXACT_POINTS'" class="space-y-1.5" data-testid="verification-attack-points"
        role="group" :aria-label="t('app.attackModeExact')"
        :aria-describedby="verificationAttackConfigurationError ? 'verification-attack-points-invalid' : undefined">
        <label
          v-for="point in boardAttackSurface.points"
          :key="point.key"
          class="board-form-label board-attack-point"
        >
          <input
            type="checkbox"
            :checked="verificationForm.selectedAttackPointKeys.includes(point.key)"
            :disabled="isVerifying || !point.selectable"
            :data-testid="`verification-attack-point-${point.key}`"
            @change="toggleAttackPoint(verificationForm, point.key)"
          />
          <span class="material-symbols-outlined text-base board-text-danger" aria-hidden="true">
            {{ point.kind === 'DEVICE' ? 'memory' : 'conversion_path' }}
          </span>
          <span class="min-w-0 flex-1 break-words">{{ point.label }}</span>
          <span class="shrink-0 board-form-label">
            {{ point.kind === 'DEVICE' ? t('app.device') : t('app.automationLink') }}
          </span>
        </label>
      </div>

      <!-- Attack budget (exhaustive verification only) -->
      <div v-if="verificationForm.attackMode === 'ANY_UP_TO_BUDGET'">
      <div class="mb-2 flex items-center justify-between gap-2">
        <label for="verification-attack-budget" class="board-form-label min-w-0">
          {{ t('app.attackBudgetLabel') }}:
          <span class="board-text-danger">{{ verificationForm.attackBudget }} / {{ attackBudgetMax }}</span>
        </label>
        <InfoTooltip
          :text="t('app.verificationAttackBudgetHint', { limit: attackBudgetMax, surface: attackSurfacePointCount })"
          :label="t('app.showHelpFor', { topic: t('app.attackBudgetLabel') })"
          placement="left"
          tone="danger"
          test-id="verification-attack-budget-help"
        />
      </div>
      <input
        id="verification-attack-budget"
        v-model.number="verificationForm.attackBudget"
        data-testid="verification-attack-budget"
        :disabled="isVerifying"
        type="range"
        min="1"
        :max="attackBudgetMax"
        :aria-invalid="Boolean(verificationAttackConfigurationError)"
        :aria-describedby="verificationAttackConfigurationError ? 'verification-attack-budget-invalid' : undefined"
        class="board-run-range board-run-range--adversarial w-full"
      />
      <div class="flex justify-between text-[length:var(--iot-font-min)] board-text-danger mt-1">
        <span>1</span>
        <span>{{ attackBudgetMax }}</span>
      </div>
      <p v-if="attackBudgetIsCapped" class="mt-1 text-xs font-semibold leading-4 board-text-warning" data-testid="verification-attack-budget-cap">
        {{ t('app.attackBudgetCappedHint', { surface: attackSurfacePointCount, limit: attackBudgetMax }) }}
      </p>
      <p v-if="verificationAttackConfigurationError" id="verification-attack-budget-invalid" class="mt-1 text-xs font-semibold leading-4 board-text-danger" data-testid="verification-attack-budget-invalid">
        {{ verificationAttackConfigurationError }}
      </p>
      </div>
      <p v-else-if="verificationAttackConfigurationError" id="verification-attack-points-invalid" class="text-xs font-semibold leading-4 board-text-danger" data-testid="verification-attack-points-invalid">
        {{ verificationAttackConfigurationError }}
      </p>
    </div>

    <FormalRunSettings
      kind="verification"
      v-model:privacy="verificationForm.enablePrivacy"
      v-model:async-mode="verificationForm.isAsync"
      :disabled="isVerifying"
      :privacy-required="hasPrivacySpecification"
    />

    </template>
    <!-- Async Progress (visible when async verification is running) -->
    <div v-if="verificationPanelTracksRun && asyncVerificationActive" class="space-y-1">
      <div class="flex items-center justify-between text-xs">
        <span class="board-text-success font-medium">{{ formatWatchedTaskStatus(asyncVerificationTask.statusKey, cancellingVerificationTask) }}</span>
        <div v-if="asyncVerificationTask.taskId" class="flex items-center gap-2">
          <span class="board-text-success font-semibold">{{ asyncVerificationTask.progress }}%</span>
          <HintTooltip :content="t('app.cancelVerificationTask')">
            <button
              type="button"
              class="board-panel-icon-action"
              :disabled="cancellingVerificationTask || isWatchedTaskCancelled('verification', asyncVerificationTask.taskId)"
              :aria-label="t('app.cancelVerificationTask')"
              @click="cancelAsyncVerification"
            >
              <span class="material-symbols-outlined text-sm" aria-hidden="true">{{ cancellingVerificationTask ? 'hourglass_empty' : 'cancel' }}</span>
            </button>
          </HintTooltip>
        </div>
      </div>
      <div class="w-full h-2 board-chip-success rounded-full overflow-hidden">
        <div
          class="h-full bg-[color:var(--success)] transition-all duration-500 ease-out"
          :class="{ 'animate-pulse': !asyncVerificationTask.taskId }"
          :style="{ width: asyncVerificationTask.taskId ? `${asyncVerificationTask.progress}%` : '35%' }"
        />
      </div>
    </div>

  </div>
  <div class="board-run-panel__footer">
    <!-- Run Verification Button -->
    <button
      @click="handleVerify"
      data-testid="run-verification"
      :disabled="isVerifying || Boolean(verificationRunBlockedReason)"
      :aria-describedby="verificationRunBlockedDescriptionId"
      class="board-panel-submit"
    >
      <template v-if="!isBoardDataReady && failedBoardDataKeys.length === 0">
        <span class="material-symbols-outlined text-sm animate-spin">sync</span>
        {{ t('app.loading') }}
      </template>
      <template v-else-if="isVerifying && verificationPanelTracksRun">
        <span class="material-symbols-outlined text-sm animate-spin">sync</span>
        {{ t('app.verifying') }}
      </template>
      <template v-else>
        <span class="material-symbols-outlined text-sm">play_arrow</span>
        {{ verificationForm.isAsync ? t('app.createVerificationTask') : t('app.runVerificationNow') }}
      </template>
    </button>
    <p
      v-if="verificationRunBlockedDescriptionId === 'verification-run-blocked-reason'"
      id="verification-run-blocked-reason"
      data-testid="verification-run-blocked-reason"
      class="text-xs leading-5 board-text-warning"
      role="status"
    >
      {{ verificationRunBlockedReason }}
    </p>
  </div>
</template>
