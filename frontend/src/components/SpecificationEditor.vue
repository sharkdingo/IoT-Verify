<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { specTemplateDetails } from '@/assets/config/specTemplates'
import FieldSelect from '@/components/common/FieldSelect.vue'
import HintTooltip from '@/components/common/HintTooltip.vue'
import FailureDetails from '@/components/FailureDetails.vue'
import type { SpecSide, SpecTemplateDetail, SpecTemplateId } from '@/types/spec'
import type { ApiErrorDetails } from '@/utils/userMessage'
import type { buildSpecFormulaPreview } from '@/utils/spec'

const {
  readOnly, creatingSpecification, isEditing, currentTemplateDetail, hasSpecificationConditions,
  specificationConditionGroups, unconfirmedSpecSave, specSaveFailure, specificationConditionBlockedReason,
  naturalLanguageRule, specFormulaPreview, specificationTargetChanged, specificationBlockedReason
} = defineProps<{
  readOnly: boolean
  creatingSpecification: boolean
  isEditing: boolean
  currentTemplateDetail?: SpecTemplateDetail | null
  hasSpecificationConditions: boolean
  specificationConditionGroups: ReadonlyArray<{
    side: SpecSide
    label: string
    conditions: ReadonlyArray<{
      id: string
      deviceLabel: string
      targetType: string
      propertyLabel: string
      formattedValue: string
      variableSourceLabel?: string | null
      relationLabel: string
      isDeviceMissing: boolean
      isVariableSourceUnresolved: boolean
    }>
  }>
  unconfirmedSpecSave?: string
  specSaveFailure: ApiErrorDetails | null
  specificationConditionBlockedReason: string | null
  naturalLanguageRule: string
  specFormulaPreview: ReturnType<typeof buildSpecFormulaPreview>
  specificationTargetChanged: boolean
  specificationBlockedReason: string | null
}>()
const name = defineModel<string>('name', { required: true })
const templateId = defineModel<SpecTemplateId | ''>('templateId', { required: true })
const emit = defineEmits<{
  changeTemplate: []
  openCondition: [side: SpecSide, index?: number]
  removeCondition: [side: SpecSide, index: number]
  cancel: []
  save: []
}>()
const { t } = useI18n()
const templateMessage = (key: string | undefined, fallback: string) => key ? t(key) : fallback
</script>

<template>
  <div class="px-3 pb-4 board-bg-muted pt-2 space-y-3">
    <!-- Specification Creation -->
    <p class="board-caption board-text-muted">{{ t('household.requirementsMeaning') }}</p>
    <fieldset
      data-testid="spec-editor-fieldset"
      :disabled="readOnly || creatingSpecification"
      :aria-busy="creatingSpecification"
      class="m-0 min-w-0 space-y-3 border-0 p-0"
    >
      <div>
        <label for="spec-name" class="board-form-label mb-2 block">{{ t('app.specificationName') }}</label>
        <input id="spec-name" v-model="name" data-testid="spec-name"
          type="text" maxlength="100" required class="board-field"
          :placeholder="t('app.specificationNamePlaceholder')" />
      </div>
      <!-- Step 1: Select Template -->
      <div>
        <label for="spec-template-select" class="board-form-label mb-2 block">{{ t('app.selectTemplate') }}</label>
        <FieldSelect
          id="spec-template-select"
          v-model="templateId"
          data-testid="spec-template-select"
          :aria-describedby="hasSpecificationConditions ? 'spec-template-change-notice' : undefined"
          @change="emit('changeTemplate')"
        >
          <option value="" disabled hidden>{{ t('app.selectSpecificationTemplate') }}</option>
          <option
            v-for="template in specTemplateDetails"
            :key="template.id"
            :value="template.id"
            class="truncate"
          >
            {{ templateMessage(template.labelKey, template.label) }}
          </option>
        </FieldSelect>
        <p v-if="hasSpecificationConditions" id="spec-template-change-notice" class="mt-1.5 text-xs leading-5 board-text-warning">
          {{ t('app.specTemplateChangeNotice') }}
        </p>
        <p v-if="currentTemplateDetail" class="text-xs board-text-muted mt-1.5 px-1">
          <span>
            {{ templateMessage(currentTemplateDetail.descriptionKey, currentTemplateDetail.description) }}
          </span>
        </p>
      </div>

      <!-- Step 2: Add Conditions based on template requirements -->
      <div v-if="templateId" class="space-y-2">
        <label class="board-form-label block">{{ t('app.configureConditions') }}</label>

        <div v-for="group in specificationConditionGroups" :key="group.side"
          class="relative overflow-hidden rounded-lg board-card p-2.5">
          <div class="relative flex items-center justify-between mb-2">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 bg-[color:var(--accent-fill)] rounded-md flex items-center justify-center">
                <svg v-if="group.side === 'a'" class="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                </svg>
                <svg v-else class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    :d="group.side === 'if' ? 'M13 10V3L4 14h7v7l9-11h-7z' : 'M17 8l4 4m0 0l-4 4m4-4H3'"/>
                </svg>
              </span>
              <span class="board-form-label">{{ t(group.label) }}</span>
            </div>
            <button
              @click="emit('openCondition', group.side)"
              :data-testid="`spec-add-condition-${group.side}`"
              class="board-action-inline"
            >
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
              </svg>
              {{ t('app.add') }}
            </button>
          </div>
          <div class="space-y-1.5 max-h-36 iot-scroll-region pr-1">
            <div
              v-for="(condition, index) in group.conditions"
              :key="condition.id"
              class="flex items-center justify-between board-bg-elevated rounded-md px-2.5 py-1.5 border border-[color:var(--border)] shadow-sm hover:shadow-md transition-all"
            >
              <div class="flex items-center gap-2 overflow-hidden flex-1">
                <div class="w-6 h-6 board-meta-chip rounded-md flex items-center justify-center flex-shrink-0">
                  <svg class="w-3.5 h-3.5 board-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"/>
                  </svg>
                </div>
                <div class="flex items-center gap-1 overflow-hidden flex-1 min-w-0">
                  <span
                    class="text-xs font-medium truncate min-w-0"
                    :class="condition.isDeviceMissing
 ? 'board-text-danger line-through'
 : 'board-text-strong'"
                    :title="condition.deviceLabel"
                  >
                    {{ condition.deviceLabel }}
                  </span>
                  <span class="board-text-muted flex-shrink-0">·</span>
                  <span class="text-xs board-text-muted font-medium truncate flex-shrink-0" :title="condition.propertyLabel">{{ condition.propertyLabel }}</span>
                  <!-- Which of the two variable questions this row asks. A row with no
                       recorded choice is marked unresolved rather than shown as either. -->
                  <span
                    v-if="condition.targetType === 'variable'"
                    class="text-xs px-1 py-0.5 rounded flex-shrink-0 border"
                    :class="condition.isVariableSourceUnresolved
                      ? 'board-chip-danger board-text-danger border-[color:var(--danger-border)]'
                      : 'board-text-muted board-bg-control board-border-subtle'"
                    :title="condition.variableSourceLabel || ''"
                    data-testid="spec-condition-row-variable-source"
                  >{{ condition.variableSourceLabel }}</span>
                  <span class="text-xs board-text-muted board-bg-control px-1 py-0.5 rounded flex-shrink-0">
                    {{ condition.relationLabel }}
                  </span>
                  <span class="text-xs board-card board-text-muted px-1 py-0.5 rounded truncate max-w-[60px] flex-shrink-0" :title="condition.formattedValue">
                    {{ condition.formattedValue }}
                  </span>
                </div>
              </div>
              <div class="flex gap-1 ml-2 flex-shrink-0">
                <HintTooltip :content="t('app.edit')">
                  <button
                    type="button"
                    @click="emit('openCondition', group.side, index)"
                    class="p-1 board-text-muted hover:board-text-strong hover:board-control-hover rounded transition-colors"
                    :aria-label="t('app.editConditionNumbered', { number: index + 1 })"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                    </svg>
                  </button>
                </HintTooltip>
                <HintTooltip :content="t('app.delete')">
                  <button
                    type="button"
                    @click="emit('removeCondition', group.side, index)"
                    class="p-1 board-text-muted hover:board-text-danger hover:board-chip-danger rounded transition-colors"
                    :aria-label="t('app.removeConditionNumbered', { number: index + 1 })"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                    </svg>
                  </button>
                </HintTooltip>
              </div>
            </div>
            <div v-if="group.conditions.length === 0" class="text-center py-2 text-xs board-text-muted italic board-bg-elevated rounded border border-dashed border-[color:var(--border)]">
              {{ t('app.noConditionsAdded') }}
            </div>
          </div>
        </div>
      </div>

      <p v-if="unconfirmedSpecSave" id="spec-save-outcome-unknown" data-testid="spec-save-outcome-unknown"
        role="status" class="rounded-lg board-surface-warning px-3 py-3 text-sm board-text-warning">
        {{ unconfirmedSpecSave }}
      </p>
      <div v-else-if="specSaveFailure" data-testid="spec-save-failure" role="alert"
        class="rounded-lg board-surface-danger px-3 py-3 text-sm board-text-danger">
        <p class="font-semibold">{{ t(specSaveFailure.reasonCode === 'DUPLICATE_SPECIFICATION'
          ? 'app.specDuplicate' : 'app.saveSpecsFailed') }}</p>
        <FailureDetails :suggestion="specSaveFailure.reasonCode === 'DUPLICATE_SPECIFICATION'
          ? t('app.specSaveDuplicateHint') : specSaveFailure.reasonCode === 'SPEC_EDIT_STALE' ? t('app.editConflictRecoveryHint') : ''" v-bind="specSaveFailure" />
      </div>

      <!-- Step 3: Generated Specification Description -->
      <div v-if="!specificationConditionBlockedReason" class="relative overflow-hidden rounded-lg board-bg-elevated border border-[color:var(--border)] p-3 shadow-sm">
        <div class="relative">
          <div class="flex items-center gap-2 mb-2">
            <span class="w-6 h-6 board-meta-chip rounded-md flex items-center justify-center">
              <svg class="w-4 h-4 board-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"/>
              </svg>
            </span>
            <span class="board-form-label">{{ t('app.specificationDescription') }}</span>
          </div>
          <div class="text-xs board-text-strong leading-relaxed pl-8" data-testid="spec-description">
            {{ naturalLanguageRule }}
          </div>
          <details data-testid="spec-formula-details" class="mt-2 border-t board-border-subtle pt-2">
            <summary class="cursor-pointer py-3">
              <span class="board-form-label">{{ t('app.formulaPreview') }}</span>
              <span
                class="board-form-label ml-2 px-1.5 py-0.5 board-bg-control rounded"
                data-testid="spec-formula-kind"
              >{{ specFormulaPreview.kind || t('app.modelFormulaKind') }}</span>
            </summary>
            <!-- `iot-scroll-region-x` rather than raw `overflow-x-auto`: the primitive owns the token
                 scrollbar and overscroll containment, which a bare overflow does not. Type at the
                 product floor, since a formula is the thing a user is trying to read here. -->
            <code class="iot-scroll-region-x block whitespace-nowrap text-xs board-bg-control board-text-strong px-2 py-1 rounded font-mono" data-testid="spec-formula-expression">
              {{ specFormulaPreview.expression }}
            </code>
          </details>
        </div>
      </div>

      <p v-if="specificationTargetChanged" id="spec-target-change-notice" role="status"
        data-testid="spec-target-change-notice" class="text-xs leading-5 board-text-warning">
        {{ t('app.specificationTargetChangeNotice') }}
      </p>

      <!-- Create Button -->
      <button v-if="isEditing" type="button" class="board-action-secondary"
        data-testid="spec-cancel-edit" @click="emit('cancel')">
        {{ t('app.cancelEditing') }}
      </button>
      <p
        v-if="specificationBlockedReason"
        id="spec-create-blocked-reason"
        role="status"
        class="mb-2 text-xs font-semibold leading-4"
        :class="!isEditing && !name && !templateId ? 'board-text-muted' : 'board-text-danger'"
        data-testid="spec-create-blocked-reason"
      >
        {{ specificationBlockedReason }}
      </p>
      <button
        @click="emit('save')"
        data-testid="spec-create"
        :disabled="Boolean(specificationBlockedReason) || creatingSpecification || Boolean(unconfirmedSpecSave)"
        :aria-describedby="unconfirmedSpecSave ? 'spec-save-outcome-unknown' : specificationBlockedReason ? 'spec-create-blocked-reason'
          : specificationTargetChanged ? 'spec-target-change-notice' : undefined"
        class="board-panel-submit board-action-disarmed"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
        </svg>
        {{ creatingSpecification ? t('app.saving') : t(isEditing ? 'app.saveChanges' : 'app.createSpecification') }}
      </button>
    </fieldset>
  </div>
</template>

<style scoped>
details > summary {
  list-style: none;
}

details > summary::-webkit-details-marker {
  display: none;
}
</style>
