<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ModelSemantics, RunBoardComparison } from '@/types/modelSemantics'
import type { Trace, VerificationResult } from '@/types/verify'
import { generationIssueReasonKey } from '@/utils/generationIssue'
import { hasRunBoardDifference } from '@/utils/modelComparison'
import { getVerificationOutcome, groupVerificationEvidence, presentSpecificationResult } from './verificationResult'
import { smvUnavailableReasonKey } from './smvUnavailableReason'

const {
  verificationResult, verificationRunRepairBlock, verificationRunNeedsReverify, verificationFixApplied,
  verificationModelSemanticsConsistent, verificationBoardComparison, loadingCurrentBoardModelFingerprints,
  isSimulationPlaybackActive, canFixVerificationResultTrace, verificationResultTraceRepairBlock,
  getTraceSpecDisplayTitle, formatRunTimestamp, attackSelectionSummary
} = defineProps<{
  verificationResult: VerificationResult
  verificationRunRepairBlock: string | null
  verificationRunNeedsReverify: boolean
  verificationFixApplied: boolean
  verificationModelSemanticsConsistent: boolean
  verificationBoardComparison: RunBoardComparison
  loadingCurrentBoardModelFingerprints: boolean
  isSimulationPlaybackActive: boolean
  canFixVerificationResultTrace: (trace: Trace) => boolean
  verificationResultTraceRepairBlock: (trace: Trace) => string | null
  getTraceSpecDisplayTitle: (trace?: Trace) => string
  formatRunTimestamp: (value?: string) => string
  attackSelectionSummary: (semantics: ModelSemantics | null | undefined, budget: number | null | undefined, kind: 'verification') => string
}>()

const emit = defineEmits<{
  fix: [trace: Trace]
  replay: [index: number]
  downloadSmv: []
}>()
const { t } = useI18n()

const verificationGenerationWarningCounts = computed(() => {
  const { disabledRuleCount = 0, skippedSpecCount = 0 } = verificationResult
  return { disabledRuleCount, skippedSpecCount, total: disabledRuleCount + skippedSpecCount }
})
const verificationGenerationIssues = computed(() => verificationResult.generationIssues ?? [])
const verificationCheckLogs = computed(() => verificationResult.checkLogs || [])
const verificationRunSmvAvailable = computed(() => verificationResult.hasSmvModel === true
  && typeof verificationResult.historyPersistence?.runId === 'number')
const verificationSmvUnavailableReason = computed(() => smvUnavailableReasonKey(verificationResult.historyPersistence))
const verificationSpecResultSummary = computed(() => {
  const results = (verificationResult.specResults || []).map(result => {
    const interpretation = presentSpecificationResult(result, t)
    return {
      ...result,
      ...interpretation,
      presentation: result.outcome === 'SATISFIED' && interpretation.triggerWarning
        ? {
            borderClass: 'board-border-subtle',
            badgeClass: 'board-surface-warning board-text-warning',
            icon: 'report',
            label: t(result.antecedentReachability === 'UNREACHABLE'
              ? 'household.triggerUnreachable' : 'household.triggerUnknown')
          }
        : result.outcome === 'SATISFIED'
        ? {
            borderClass: 'board-border-subtle',
            badgeClass: 'board-surface-success board-text-success',
            icon: 'check_circle',
            label: t('app.specSatisfied')
          }
        : result.outcome === 'VIOLATED'
          ? {
              borderClass: 'board-border-subtle',
              badgeClass: 'board-surface-danger board-text-danger',
              icon: 'error',
              label: t('app.specViolated')
            }
          : {
              borderClass: 'board-border-subtle',
              badgeClass: 'board-surface-warning board-text-warning',
              icon: 'help',
              label: t('app.specInconclusive')
            }
    }
  })
  const satisfied = results.filter(result => result.outcome === 'SATISFIED').length
  const violated = results.filter(result => result.outcome === 'VIOLATED').length
  const inconclusive = results.filter(result => result.outcome === 'INCONCLUSIVE').length
  return {
    results,
    satisfied,
    violated,
    inconclusive
  }
})
const verificationEvidenceGroups = computed(() => groupVerificationEvidence(
  verificationSpecResultSummary.value.results, verificationResult.traces || []
))
// A solver verdict need not have a replayable counterexample for every violated requirement.
const verificationEvidenceShortfall = computed(() => getVerificationOutcome(verificationResult) === 'VIOLATED'
  ? Math.max(0, verificationSpecResultSummary.value.violated - verificationResult.traces.length) : 0)
</script>

<template>
  <div class="space-y-4">
    <!-- Stale Warning -->
    <div
      v-if="verificationRunNeedsReverify"
      data-testid="verification-result-stale-banner"
      role="status"
      class="board-run-notice flex items-start gap-2 board-surface-warning board-text-warning"
    >
      <span class="material-symbols-outlined text-base" aria-hidden="true">history</span>
      <div class="min-w-0">
        <p v-if="verificationFixApplied" data-testid="verification-fix-applied" class="mb-1 font-semibold">{{ t('app.fixAppliedWithSignedEvidence') }}</p>
        <p>{{ verificationRunRepairBlock && t(verificationRunRepairBlock) }}</p>
      </div>
    </div>
    <div
      v-else-if="verificationRunRepairBlock"
      data-testid="verification-result-comparison-banner"
      role="status"
      class="board-run-notice flex items-start gap-2 board-surface-warning board-text-warning"
    >
      <span class="material-symbols-outlined text-base" aria-hidden="true">info</span>
      <span>{{ t(verificationRunRepairBlock) }}</span>
    </div>

    <!--
      The count grid. Its heading is `sr-only`: the dialog title already says "Verification
      Result" two lines above, and the three column labels name what the numbers are, so a
      visible "Verification Summary" between them was a third statement of the same thing. The
      heading stays in the accessibility tree because `aria-labelledby` needs a target.
    -->
    <section aria-labelledby="verification-summary-title">
      <h4 id="verification-summary-title" class="sr-only">{{ t('app.verificationSummary') }}</h4>
      <div class="verification-summary grid grid-cols-3 gap-px overflow-hidden rounded-lg border board-border-subtle board-bg-control">
        <div class="board-card flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div class="board-form-label">{{ t('app.satisfied') }}</div>
          <div class="text-lg font-semibold board-text-success">{{ verificationSpecResultSummary.satisfied }}</div>
        </div>
        <div class="board-card flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div class="board-form-label">{{ t('app.violated') }}</div>
          <div class="text-lg font-semibold board-text-danger">{{ verificationSpecResultSummary.violated }}</div>
        </div>
        <div class="board-card flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div class="board-form-label">{{ t('app.inconclusive') }}</div>
          <div class="text-lg font-semibold board-text-warning">{{ verificationSpecResultSummary.inconclusive }}</div>
        </div>
      </div>
    </section>


    <p v-if="verificationEvidenceShortfall > 0"
      class="board-run-notice board-surface-warning board-text-warning"
      data-testid="verification-evidence-shortfall">
      {{ t('app.someViolationsHaveNoReplayableCounterexample') }}
    </p>
    <p v-if="getVerificationOutcome(verificationResult) === 'INCONCLUSIVE' && verificationResult.traces.length"
      class="board-run-notice board-surface-warning board-text-warning">
      {{ t('app.inconclusiveEvidenceSummary', { counterexamples: verificationResult.traces.length }) }}
    </p>

    <section v-if="verificationEvidenceGroups.length" data-testid="spec-results-section" aria-labelledby="spec-results-title">
      <h4 id="spec-results-title" class="board-section-title mb-3">{{ t('app.specResults') }}</h4>
      <div class="space-y-3" data-testid="spec-results-list">
        <article v-for="(group, groupIndex) in verificationEvidenceGroups" :key="group.result?.specId || `trace-${groupIndex}`"
          :data-spec-id="group.result?.specId || group.traces[0]?.trace.violatedSpecId" class="iot-result-item">
          <div class="iot-result-item__heading">
            <h4 class="iot-result-item__title" data-testid="spec-result-name">
              {{ group.result?.specificationLabel || group.traces[0]?.trace.violatedSpec?.name || t('app.unknownSpecification') }}
            </h4>
            <span v-if="group.result" class="iot-result-item__badge" :class="group.result.presentation.badgeClass">
              <span class="material-symbols-outlined text-sm" aria-hidden="true">{{ group.result.presentation.icon }}</span>
              {{ group.result.presentation.label }}
            </span>
          </div>
          <p class="board-copy mt-2 break-words" data-testid="spec-result-description">
            {{ group.result?.description || getTraceSpecDisplayTitle(group.traces[0]?.trace) }}
          </p>
          <p v-if="group.result?.triggerDetail" class="mt-2 text-xs leading-relaxed"
            :class="group.result.triggerWarning ? 'board-text-warning' : 'board-text-muted'"
            data-testid="spec-result-trigger-evidence">{{ group.result.triggerDetail }}</p>
          <div v-for="({ trace, index }) in group.traces" :key="index" class="mt-3">
            <div class="verification-trace__header">
              <span class="text-xs board-text-muted">{{ t('app.violationNumber', { index: index + 1 }) }} · {{ t('app.statesCount', { count: trace.states.length }) }}</span>
              <div class="verification-trace__actions">
                <button
                  v-if="canFixVerificationResultTrace(trace)"
                  type="button"
                  data-testid="verification-trace-fix"
                  class="iot-dialog-btn iot-dialog-btn--ghost"
                  :disabled="isSimulationPlaybackActive"
                  @click="emit('fix', trace)"
                >
                  <!-- aria-hidden, or the ligature text joins the accessible name: this button
                       announced as "build Fix Rules" and its sibling as "play_arrow View", which
                       is what a name-based query (or a screen reader) actually receives. -->
                  <span class="material-symbols-outlined text-xs" aria-hidden="true">build</span>
                  {{ t('app.fixRules') }}
                </button>
                <button
                  type="button"
                  @click="emit('replay', index)"
                  :disabled="isSimulationPlaybackActive"
                  data-testid="verification-trace-replay"
                  class="iot-dialog-btn iot-dialog-btn--primary"
                >
                  <span class="material-symbols-outlined text-xs" aria-hidden="true">play_arrow</span>
                  {{ t('app.replay') }}
                  <span v-if="isSimulationPlaybackActive" class="text-xs">({{ t('app.active') }})</span>
                </button>
              </div>
            </div>
            <!-- Why Fix is withheld. Without this the button simply vanished, which reads as a bug. -->
            <p
              v-if="!verificationRunNeedsReverify && verificationResultTraceRepairBlock(trace)"
              data-testid="verification-trace-fix-unavailable"
              class="board-run-notice mb-2 board-surface-warning board-text-warning"
            >
              {{ t(verificationResultTraceRepairBlock(trace)!) }}
            </p>
          </div>
          <template v-if="group.result">
            <details class="spec-formula-disclosure" data-testid="spec-result-formula-details">
              <summary class="text-xs font-medium board-text-muted">
                <span class="material-symbols-outlined spec-formula-disclosure__chevron" aria-hidden="true">chevron_right</span>
                <span>{{ t('app.formulaPreview') }}</span>
                <span class="rounded board-card board-card--muted px-1.5 py-0.5 font-mono" data-testid="spec-result-formula-kind">{{ group.result.formulaKind }}</span>
              </summary>
              <p class="mt-2 whitespace-pre-wrap break-all rounded board-card board-card--muted p-2 font-mono text-xs leading-relaxed board-text-muted" data-testid="spec-result-formula">{{ group.result.formula }}</p>
            </details>
            <div v-if="group.result.variableSourceLabels.length" class="mt-2 flex flex-wrap gap-1">
              <span v-for="entry in group.result.variableSourceLabels" :key="entry.key"
                class="rounded border px-1.5 py-0.5 text-xs font-semibold"
                :class="entry.unresolved ? 'board-chip-danger board-text-danger border-[color:var(--danger-border)]' : 'board-border-subtle board-bg-control board-text-muted'"
                data-testid="spec-result-variable-source">{{ entry.label }}</span>
            </div>
            <details v-if="group.result.specId || group.result.expression" class="verification-result-disclosure mt-2 text-xs board-text-muted">
              <summary class="cursor-pointer font-semibold">{{ t('app.technicalDetails') }}</summary>
              <div class="mt-1 grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <span class="font-medium">{{ t('app.actualCheckedExpression') }}</span>
                <code class="break-all rounded board-bg-muted px-2 py-1 board-text-strong">{{ group.result.expression }}</code>
                <span class="font-medium">{{ t('app.specificationTechnicalId') }}</span>
                <code class="break-all rounded board-bg-muted px-2 py-1 board-text-strong">{{ group.result.specId }}</code>
              </div>
            </details>
          </template>
          <details v-else-if="group.traces[0]?.trace.violatedSpecId" class="verification-result-disclosure mt-2 text-xs board-text-muted">
            <summary class="cursor-pointer font-semibold">{{ t('app.technicalDetails') }}</summary>
            <div class="mt-1 grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <span class="font-medium">{{ t('app.specificationTechnicalId') }}</span>
              <code class="break-all rounded board-bg-muted px-2 py-1 board-text-strong">{{ group.traces[0].trace.violatedSpecId }}</code>
            </div>
          </details>
        </article>
      </div>
    </section>

    <!--
      The checked model, as a named scene-level artifact.

      It belongs to the *run*, not to any counterexample: one model is checked, and every
      counterexample the run produced came out of that same model. It used to sit in the
      counterexample-details dialog, which implied one model per counterexample and put a
      scene-level artifact behind a per-evidence surface. It was also a footer
      `--secondary` button, i.e. styled as an afterthought next to Close, which is how users
      failed to find it at all.

      Stated with what the model covers, so the reader knows what they are downloading before
      they click, and disabled-with-reason rather than hidden when the run stores no model —
      a control that silently vanishes reads as a missing feature.
    -->
    <section
      v-if="verificationResult.modelSnapshot"
      aria-labelledby="verification-run-artifact-title"
      data-testid="verification-run-artifact"
    >
      <h4 id="verification-run-artifact-title" class="board-section-title mb-2">
        {{ t('app.runArtifact') }}
      </h4>
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border board-border-subtle board-bg-muted p-4">
        <div class="verification-run-artifact__copy">
          <p class="text-xs font-semibold board-text-strong">{{ t('app.smvModelArtifactTitle') }}</p>
          <p class="mt-0.5 text-xs leading-5 board-text-muted">
            {{ t('app.smvModelArtifactScope', {
              devices: verificationResult.modelSnapshot.deviceCount,
              rules: verificationResult.modelSnapshot.ruleCount,
              specs: verificationResult.modelSnapshot.specificationCount
            }) }}
          </p>
          <p
            v-if="!verificationRunSmvAvailable"
            class="mt-1 text-xs leading-5 board-text-warning"
            data-testid="verification-result-smv-unavailable"
          >
            {{ t(verificationSmvUnavailableReason) }}
          </p>
        </div>
        <button
          type="button"
          class="iot-dialog-btn iot-dialog-btn--primary shrink-0"
          data-testid="verification-result-download-smv"
          :disabled="!verificationRunSmvAvailable"
          @click="emit('downloadSmv')"
        >
          <span class="material-symbols-outlined" aria-hidden="true">download</span>
          {{ t('app.downloadSmvModel') }}
        </button>
      </div>
    </section>

    <!-- Run Context (Collapsible, merged) -->
    <details class="verification-result-disclosure group border-t board-border-subtle pt-3" data-testid="run-context-section">
      <summary class="flex cursor-pointer list-none items-center justify-between text-sm font-semibold board-text-strong hover:board-text-strong">
        <span class="inline-flex items-center gap-2">
          <span class="material-symbols-outlined text-lg board-text-muted" aria-hidden="true">inventory_2</span>
          {{ t('app.runContext') }}
        </span>
        <span class="material-symbols-outlined transition-transform group-open:rotate-180" aria-hidden="true">expand_more</span>
      </summary>
      <div class="mt-3 space-y-3">
        <!-- Model Snapshot -->
        <div class="board-bg-muted border board-border-subtle rounded-lg p-3">
          <h5 class="board-section-title mb-2">{{ t('app.modelRunSnapshotTitle') }}</h5>
          <p class="text-xs board-text-muted mb-2">
            {{ t('app.modelRunSnapshotSummary', {
              time: formatRunTimestamp(verificationResult.modelSnapshot.capturedAt),
              devices: verificationResult.modelSnapshot.deviceCount,
              rules: verificationResult.modelSnapshot.ruleCount,
              specs: verificationResult.modelSnapshot.specificationCount,
              variables: verificationResult.modelSnapshot.environmentVariableCount,
              templates: verificationResult.modelSnapshot.deviceTemplateCount
            }) }}
          </p>
          <div
            class="mt-2 rounded-md border px-3 py-2 text-xs font-semibold leading-5"
            :class="verificationBoardComparison === 'UNCHANGED'
              ? 'board-border-subtle board-chip-success board-text-success'
              : hasRunBoardDifference(verificationBoardComparison)
                ? 'board-surface-warning board-text-warning'
                : 'board-border-subtle board-bg-muted board-text-strong'"
            data-testid="verification-board-comparison"
            :data-state="verificationBoardComparison"
          >
            {{ verificationBoardComparison === 'UNCHANGED'
              ? t('app.runBoardInputUnchanged')
              : verificationBoardComparison === 'CHANGED'
                ? t('app.runBoardInputChanged')
                : verificationBoardComparison === 'SEMANTICS_CHANGED'
                  ? t('app.runBoardSemanticsChanged')
                : verificationBoardComparison === 'UNAVAILABLE'
                  ? t(loadingCurrentBoardModelFingerprints
                    ? 'app.runBoardComparisonLoading' : 'app.runBoardComparisonUnavailable')
                  : t('app.runBoardNotCompared') }}
          </div>
        </div>

        <!-- Model Assumptions -->
        <div class="board-bg-muted border board-border-subtle rounded-lg p-3">
          <h5 class="board-section-title mb-2">{{ t('app.modelAssumptions') }}</h5>
          <div
            v-if="!verificationModelSemanticsConsistent"
            class="mb-2 rounded board-surface-warning px-2 py-1.5 text-xs font-semibold board-text-warning"
          >
            {{ t('app.modelSemanticsUnavailable') }}
          </div>
          <div class="space-y-2 text-xs leading-5 board-text-muted">
            <div v-if="verificationModelSemanticsConsistent" class="flex items-start gap-2">
              <span class="material-symbols-outlined text-base board-text-info">landscape</span>
              <span>{{ t('app.environmentEvolutionIncluded') }}</span>
            </div>
            <div v-if="verificationModelSemanticsConsistent" class="flex items-start gap-2">
              <span class="material-symbols-outlined text-base board-text-success">verified_user</span>
              <span>{{ t('app.trustPropagationIncluded') }}</span>
            </div>
            <div v-if="verificationModelSemanticsConsistent" class="flex items-start gap-2">
              <span class="material-symbols-outlined text-base board-text-info">sync_alt</span>
              <span>{{ t('app.labelPropagationScopeSummary') }}</span>
            </div>
            <div v-if="verificationModelSemanticsConsistent" class="flex items-start gap-2">
              <span class="material-symbols-outlined text-base" :class="verificationResult.isAttack ? 'board-text-danger' : 'board-text-muted'">security</span>
              <span>
                {{ verificationResult.isAttack
                  ? attackSelectionSummary(verificationResult.modelSemantics, verificationResult.attackBudget, 'verification')
                  : t('app.verificationNoAttackCoverage') }}
              </span>
            </div>
            <div v-if="verificationModelSemanticsConsistent" class="flex items-start gap-2">
              <span class="material-symbols-outlined text-base" :class="verificationResult.enablePrivacy ? 'board-text-info' : 'board-text-muted'">shield_lock</span>
              <span>
                {{ verificationResult.enablePrivacy
                  ? t('app.privacyPropagationIncluded')
                  : t('app.privacyPropagationNotIncluded') }}
              </span>
            </div>
          </div>
        </div>

        <!--
          The solver's own words, restored.
          The dialog-consolidation pass deleted this disclosure and a later sweep deleted its
          now-orphaned label as dead code, which together removed the ONLY place a NuSMV message can
          reach a user. `nusmvOutput` is still captured by the executor, persisted on the run,
          mapped through every DTO and required by the client contract validator — it was carried the
          whole way and rendered nowhere.

          What that costs is not cosmetic. NuSMV reports conditions the parser does not model, and at
          least one of them is an explicit trust warning: a model whose fair-states set is empty
          prints "This might make results of model checking not trustable" and then answers every
          specification `true` — measured directly against NuSMV 2.7.1 on a hand-built deadlocking
          model. Today's generator emits total transition relations (every `case` carries a `TRUE:`
          default, no `TRANS`/`FAIRNESS` sections), so that state is not reachable through the
          product *right now*; this surface is what makes it visible if that ever changes, and it is
          the only channel for any other solver diagnostic.

          Placed in the run context because raw solver output describes the run, not one
          counterexample. Kept behind a disclosure because it is a technical detail, not a verdict.
        -->
        <details
          v-if="verificationResult.nusmvOutput"
          class="verification-result-disclosure board-bg-muted border board-border-subtle rounded-lg p-3"
          data-testid="verification-nusmv-output"
        >
          <summary class="cursor-pointer text-xs font-semibold board-text-strong hover:board-text-strong">
            {{ t('app.showNusmvDiagnosticOutput') }}
          </summary>
          <div class="iot-scroll-region mt-2 max-h-44 rounded-lg board-bg-muted p-3">
            <pre class="whitespace-pre-wrap font-mono text-xs leading-5 board-text-strong">{{ verificationResult.nusmvOutput }}</pre>
          </div>
        </details>
      </div>
    </details>

    <div v-if="verificationGenerationWarningCounts.total > 0" class="p-4 rounded-xl board-surface-warning board-text-warning">
      <div class="flex items-start gap-3">
        <span class="material-symbols-outlined board-text-warning">report</span>
        <div>
          <div class="text-sm font-semibold">{{ t('app.generationWarnings') }}</div>
          <p class="text-sm mt-1">
            {{ t('app.disabledRulesSkippedSpecs', { rules: verificationGenerationWarningCounts.disabledRuleCount, specs: verificationGenerationWarningCounts.skippedSpecCount }) }}
          </p>
          <ul v-if="verificationGenerationIssues.length > 0" class="mt-3 space-y-2">
            <li
              v-for="(issue, index) in verificationGenerationIssues"
              :key="`${issue.issueType}-${issue.itemLabel}-${index}`"
              class="border-l-2 board-border-subtle pl-3"
            >
              <div class="text-xs font-semibold board-text-warning">{{ issue.itemLabel }}</div>
              <div class="mt-0.5 text-xs leading-5 board-text-warning">{{ t(generationIssueReasonKey(issue)) }}</div>
            </li>
          </ul>
          <p v-else class="mt-2 text-xs board-text-warning">
            {{ t('app.generationIssueDetailsUnavailable') }}
          </p>
        </div>
      </div>
    </div>

    <details
      v-if="verificationCheckLogs.length > 0"
      :open="getVerificationOutcome(verificationResult) === 'INCONCLUSIVE' || !verificationResult.modelComplete"
      data-testid="verification-check-logs"
      class="p-4 rounded-xl board-bg-muted border board-border-subtle"
    >
      <summary class="board-section-title cursor-pointer">{{ t('app.executionLogs') }}</summary>
      <ol class="iot-scroll-region mt-2 max-h-44 space-y-0.5">
        <li
          v-for="(log, index) in verificationCheckLogs"
          :key="index"
          class="font-mono text-xs leading-5 board-text-strong break-words"
        >
          {{ log }}
        </li>
      </ol>
    </details>
  </div>
</template>
