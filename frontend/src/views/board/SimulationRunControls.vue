<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import BackgroundTaskSummary from '@/components/BackgroundTaskSummary.vue'
import FormalRunSettings from '@/components/FormalRunSettings.vue'
import InfoTooltip from '@/components/common/InfoTooltip.vue'
import ToggleSwitch from '@/components/common/ToggleSwitch.vue'
import type { BoardAttackSurface } from './attackSurface'
import type { SimulationTaskSummary } from '@/types/simulation'
import { SIMULATION_STEPS_MIN, SIMULATION_STEPS_MAX,
  type AttackRunForm, type SimulationRunForm, type WatchedTaskProgress } from './formalRunForm'

const {
  simulationForm, simulationPanelTracksRun, asyncSimulationActive, asyncSimulationTask,
  boardAttackSurface, isBoardDataReady, failedBoardDataKeys, isSimulating,
  runningSimulationTask, cancellingSimulationTask, hasModeledAttackEffect, simulationAttackConfigurationError,
  simulationRunBlockedDescriptionId, simulationRunBlockedReason, toggleAttackPoint, setSimulationAttackEnabled,
  isWatchedTaskCancelled, formatWatchedTaskStatus, cancelAsyncSimulation, runSimulation,
  adjustSimulationSteps, commitSimulationStepsInput, normalizeSimulationStepsControlValue
} = defineProps<{
  simulationForm: SimulationRunForm
  simulationPanelTracksRun: boolean
  asyncSimulationActive: boolean
  asyncSimulationTask: WatchedTaskProgress
  boardAttackSurface: BoardAttackSurface
  isBoardDataReady: boolean
  failedBoardDataKeys: readonly string[]
  isSimulating: boolean
  runningSimulationTask?: SimulationTaskSummary
  cancellingSimulationTask: boolean
  hasModeledAttackEffect: boolean
  simulationAttackConfigurationError: string
  simulationRunBlockedDescriptionId?: string
  simulationRunBlockedReason: string
  toggleAttackPoint: (form: AttackRunForm, key: string) => void
  setSimulationAttackEnabled: (value: boolean) => void
  isWatchedTaskCancelled: (kind: 'simulation', taskId: number | null) => boolean
  formatWatchedTaskStatus: (key: string, cancelling: boolean) => string
  cancelAsyncSimulation: () => void
  runSimulation: () => void
  adjustSimulationSteps: (delta: number) => void
  commitSimulationStepsInput: (event: Event) => void
  normalizeSimulationStepsControlValue: (value: unknown) => number
}>()
const { t } = useI18n()
</script>

<template>
  <!-- Simulation Content -->
  <div class="board-run-panel__body iot-scroll-region p-3 space-y-3">
    <BackgroundTaskSummary v-if="simulationPanelTracksRun && runningSimulationTask" kind="simulation" :task="runningSimulationTask" />
    <template v-if="!simulationPanelTracksRun || !asyncSimulationActive">
    <p class="text-xs leading-relaxed board-text-muted">{{ t('household.simulationScope') }}</p>
    <!-- Steps -->
    <div class="board-card p-3 rounded-xl">
      <div class="mb-2 flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          <label for="simulation-steps-input" class="board-form-label">{{ t('app.simulationSteps') }}</label>
          <InfoTooltip :text="t('app.simulationStepsHint')"
            :label="t('app.showHelpFor', { topic: t('app.simulationSteps') })"
            test-id="simulation-steps-help" />
        </div>
        <input
          id="simulation-steps-input"
          v-model.number="simulationForm.steps"
          data-testid="simulation-steps-input"
          :disabled="isSimulating"
          type="number"
          :min="SIMULATION_STEPS_MIN"
          :max="SIMULATION_STEPS_MAX"
          step="1"
          inputmode="numeric"
          class="board-field w-20 text-center"
          @change="commitSimulationStepsInput"
          @blur="commitSimulationStepsInput"
          @keydown.enter.prevent="commitSimulationStepsInput"
        />
      </div>
      <div class="flex items-center gap-3">
        <HintTooltip :content="t('app.decreaseSimulationSteps')">
          <button
            type="button"
            data-testid="simulation-steps-decrease"
            class="board-panel-icon-action"
            :disabled="isSimulating || normalizeSimulationStepsControlValue(simulationForm.steps) <= SIMULATION_STEPS_MIN"
            :aria-label="t('app.decreaseSimulationSteps')"
            @click="adjustSimulationSteps(-1)"
          >
            <span class="material-symbols-outlined text-lg" aria-hidden="true">remove</span>
          </button>
        </HintTooltip>
        <input
          v-model.number="simulationForm.steps"
          data-testid="simulation-steps-range"
          :aria-label="t('app.simulationSteps')"
          :disabled="isSimulating"
          type="range"
          :min="SIMULATION_STEPS_MIN"
          :max="SIMULATION_STEPS_MAX"
          step="1"
          class="board-run-range flex-1"
        />
        <HintTooltip :content="t('app.increaseSimulationSteps')">
          <button
            type="button"
            data-testid="simulation-steps-increase"
            class="board-panel-icon-action"
            :disabled="isSimulating || normalizeSimulationStepsControlValue(simulationForm.steps) >= SIMULATION_STEPS_MAX"
            :aria-label="t('app.increaseSimulationSteps')"
            @click="adjustSimulationSteps(1)"
          >
            <span class="material-symbols-outlined text-lg" aria-hidden="true">add</span>
          </button>
        </HintTooltip>
      </div>
    </div>

    <!-- Attack Mode -->
    <div class="board-card p-3 rounded-xl">
      <div class="flex items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 shrink-0 board-chip-danger rounded-lg flex items-center justify-center">
            <span class="material-symbols-outlined board-text-danger text-lg">warning</span>
          </div>
          <label class="board-form-label">
            {{ t('app.attackMode') }}
          </label>
        </div>
        <ToggleSwitch
          :checked="simulationForm.isAttack"
          :label="t('app.attackMode')"
          tone="adversarial"
          test-id="simulation-attack-toggle"
          :disabled="isSimulating || (!simulationForm.isAttack && !hasModeledAttackEffect)"
          :describedby-id="!hasModeledAttackEffect ? 'simulation-attack-unavailable' : undefined"
          @change="setSimulationAttackEnabled"
        />
      </div>
      <p
        v-if="!hasModeledAttackEffect"
        id="simulation-attack-unavailable"
        data-testid="simulation-attack-unavailable"
        class="mt-2 text-xs leading-4 board-text-warning"
      >
        {{ t('app.attackNoModeledEffect') }}
      </p>
    </div>

    <div v-if="simulationForm.isAttack && hasModeledAttackEffect" class="space-y-2 rounded-lg board-surface-danger p-3">
      <p class="text-xs leading-4 board-text-danger">{{ t('app.simulationAttackExactHint') }}</p>
      <div class="space-y-1.5" data-testid="simulation-attack-points"
        role="group" :aria-label="t('app.attackModeExact')"
        :aria-describedby="simulationAttackConfigurationError ? 'simulation-attack-points-invalid' : undefined">
        <label
          v-for="point in boardAttackSurface.points"
          :key="point.key"
          class="board-form-label board-attack-point"
        >
          <input
            type="checkbox"
            :checked="simulationForm.selectedAttackPointKeys.includes(point.key)"
            :disabled="isSimulating || !point.selectable"
            :data-testid="`simulation-attack-point-${point.key}`"
            @change="toggleAttackPoint(simulationForm, point.key)"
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
      <p v-if="simulationAttackConfigurationError" id="simulation-attack-points-invalid" class="text-xs font-semibold leading-4 board-text-danger" data-testid="simulation-attack-points-invalid">
        {{ simulationAttackConfigurationError }}
      </p>
    </div>

    <FormalRunSettings
      kind="simulation"
      v-model:privacy="simulationForm.enablePrivacy"
      v-model:async-mode="simulationForm.isAsync"
      :disabled="isSimulating"
    />

    <!-- Save History -->
    <div v-if="!simulationForm.isAsync" class="board-card p-3 rounded-xl">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 shrink-0 board-chip-info rounded-lg flex items-center justify-center">
            <span class="material-symbols-outlined board-text-info text-lg">history</span>
          </div>
          <label class="board-form-label">
            {{ t('app.saveToHistory') }}
          </label>
        </div>
        <ToggleSwitch
          :checked="simulationForm.saveToHistory"
          :label="t('app.saveToHistory')"
          test-id="simulation-save-history"
          :disabled="isSimulating"
          @change="value => simulationForm.saveToHistory = value"
        />
      </div>
    </div>

    </template>
    <!-- Async Progress (visible when async simulation is running) -->
    <div v-if="isSimulating && asyncSimulationActive" class="space-y-1">
      <div class="flex items-center justify-between text-xs">
        <span class="board-text-info font-medium">{{ t('app.progress') }}</span>
        <div v-if="asyncSimulationTask.taskId" class="flex items-center gap-2">
          <span class="board-text-info">{{ asyncSimulationTask.progress }}%</span>
          <HintTooltip :content="t('app.cancelSimulationTask')">
            <button
              type="button"
              class="board-panel-icon-action"
              :disabled="cancellingSimulationTask || isWatchedTaskCancelled('simulation', asyncSimulationTask.taskId)"
              :aria-label="t('app.cancelSimulationTask')"
              @click="cancelAsyncSimulation"
            >
              <span class="material-symbols-outlined text-sm" aria-hidden="true">{{ cancellingSimulationTask ? 'hourglass_empty' : 'cancel' }}</span>
            </button>
          </HintTooltip>
        </div>
      </div>
      <div class="w-full h-2 board-chip-info rounded-full overflow-hidden">
        <div
          class="h-full bg-[color:var(--success)] transition-all duration-300"
          :class="{ 'animate-pulse': !asyncSimulationTask.taskId }"
          :style="{ width: asyncSimulationTask.taskId ? `${asyncSimulationTask.progress}%` : '35%' }"
        ></div>
      </div>
      <div class="text-xs board-text-info text-center">{{ formatWatchedTaskStatus(asyncSimulationTask.statusKey, cancellingSimulationTask) }}</div>
    </div>

  </div>
  <div class="board-run-panel__footer">
    <!-- Simulate Button -->
    <button
      @click="runSimulation"
      data-testid="run-simulation"
      :disabled="isSimulating || Boolean(simulationRunBlockedReason)"
      :aria-describedby="simulationRunBlockedDescriptionId"
      class="board-panel-submit"
    >
      <template v-if="!isBoardDataReady && failedBoardDataKeys.length === 0">
        <span class="material-symbols-outlined text-sm animate-spin">sync</span>
        {{ t('app.loading') }}
      </template>
      <template v-else-if="isSimulating">
        <span class="material-symbols-outlined text-sm animate-spin">sync</span>
        {{ simulationForm.isAsync ? t('app.runningAsync') : t('app.running') }}
      </template>
      <template v-else>
        <span class="material-symbols-outlined text-sm">play_arrow</span>
        {{ simulationForm.isAsync ? t('app.createSimulationTask') : t('app.runSimulationNow') }}
      </template>
    </button>
    <p
      v-if="simulationRunBlockedDescriptionId === 'simulation-run-blocked-reason'"
      id="simulation-run-blocked-reason"
      data-testid="simulation-run-blocked-reason"
      class="text-xs leading-5 board-text-warning"
      role="status"
    >
      {{ simulationRunBlockedReason }}
    </p>
  </div>
</template>
