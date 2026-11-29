// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { mount } from '@vue/test-utils'
import { effectScope, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/assets/i18n'
import PlaybackTerminal from '@/components/PlaybackTerminal.vue'
import { hasPersistedVerificationTrace } from '@/utils/runResponse'
import type { FuzzingFinding } from '@/types/fuzzing'
import type { SimulationResult } from '@/types/simulation'
import type { SpecCondition, SpecTemplateId } from '@/types/spec'
import type { Trace, TraceDevice, TraceState } from '@/types/verify'
import { useBoardReplay } from './useBoardReplay'
import { usePlaybackCursor } from './usePlaybackCursor'

const board = readFileSync(join(process.cwd(), 'src/views/Board.vue'), 'utf8')
const scriptStart = board.indexOf('<script setup lang="ts">') + '<script setup lang="ts">'.length
const script = board.slice(scriptStart, board.indexOf('</script>', scriptStart))
const source = ts.createSourceFile('Board.ts', script, ts.ScriptTarget.Latest, true)

const bind = (name: string, ports: Record<string, unknown>) => {
  const declaration = source.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations])
    .find(item => item.name.getText(source) === name)
  if (!declaration?.initializer) throw new Error(`Missing Board function ${name}`)
  const handler = ts.transpileModule(`const handler = ${declaration.initializer.getText(source)}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText
  return new Function('ports', `with (ports) { ${handler}; return handler }`)(ports)
}

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn() })

describe('result-dialog counterexample replay', () => {
  const context = (status: 'SAVED' | 'NOT_REQUESTED' | 'FAILED' | 'OUTCOME_UNKNOWN') => {
    const traces = [52, 57].map(id => status === 'SAVED'
      ? { id, verificationTaskId: 19, states: [{}] }
      : { states: [{}] })
    const ports = {
      verificationResult: { value: {
        historyPersistence: status === 'SAVED' ? { status, runId: 19 }
          : status === 'NOT_REQUESTED' ? { status } : { status, reasonCode: 'HISTORY_SAVE_FAILED' }, traces
      } },
      isSimulationPlaybackActive: ref(false),
      isAnyRecommendationRunning: vi.fn(() => false),
      ensureLiveBoardEditorClosedForPlayback: vi.fn(() => true),
      hasPersistedVerificationTrace,
      closeResultDialog: vi.fn(), startPlayback: vi.fn(), notifyBlocked: vi.fn(), t: (key: string) => key,
      openRunTarget: vi.fn()
    }
    return { ports, traces, play: bind('selectAndPlayTrace', ports) }
  }

  it.each(['NOT_REQUESTED', 'FAILED', 'OUTCOME_UNKNOWN'] as const)(
    'keeps %s evidence immediately playable without inventing a saved address', status => {
      const { ports, traces, play } = context(status)
      play(1)
      expect(ports.openRunTarget).not.toHaveBeenCalled()
      expect(ports.closeResultDialog).toHaveBeenCalledOnce()
      expect(ports.startPlayback).toHaveBeenCalledExactlyOnceWith({ kind: 'counterexample', trace: traces[1] }, 0)
    }
  )

  it('keeps an active editor and its artifact unchanged when replay is blocked', () => {
    const { ports, play } = context('SAVED')
    ports.ensureLiveBoardEditorClosedForPlayback.mockReturnValue(false)
    play(1)
    expect(ports.openRunTarget).not.toHaveBeenCalled()
    expect(ports.closeResultDialog).not.toHaveBeenCalled()
    expect(ports.startPlayback).not.toHaveBeenCalled()
  })

  it('reports the simulation before a pending recommendation when both block replay', () => {
    const { ports, play } = context('SAVED')
    ports.isSimulationPlaybackActive.value = true
    ports.isAnyRecommendationRunning.mockReturnValue(true)
    play(1)
    ports.isSimulationPlaybackActive.value = false
    play(1)
    expect(ports.notifyBlocked.mock.calls).toEqual([
      ['app.closeCurrentSimulationFirst'], ['app.recommendationGenerationInProgress']
    ])
    expect(ports.openRunTarget).not.toHaveBeenCalled()
  })
})

const state = (stateIndex: number, flags: Partial<TraceState> = {}): TraceState => ({
  stateIndex, devices: [], triggeredRules: [], compromisedAutomationLinks: [], ...flags
})

const trajectory = (id: string, states = [state(0), state(1), state(2)]) => ({
  states,
  modelSnapshot: {
    capturedAt: '2026-10-01T00:00:00Z', deviceCount: 1, ruleCount: 0, specificationCount: 1,
    environmentVariableCount: 0, deviceTemplateCount: 1, modelSemanticsVersion: 1, templatesFrozen: true as const
  },
  playbackScene: {
    nodes: [{ id, templateName: 'Light', label: id, position: { x: 0, y: 0 }, state: 'Off', width: 70, height: 72 }],
    rules: []
  }
})

const makeTrace = (states: TraceState[], templateId: SpecTemplateId): Trace => ({
  ...trajectory('verified', states),
  violatedSpecId: 'spec', checkedExpression: 'AG (verified = on)', modelComplete: true,
  disabledRuleCount: 0, skippedSpecCount: 0, generationIssues: [], createdAt: '2026-10-01T00:00:00Z',
  violatedSpec: {
    id: 'spec', name: 'Spec', templateId, templateLabel: '',
    aConditions: [], ifConditions: [], thenConditions: []
  }
})

it('replaces frozen playback evidence and stops autoplay on switch and close', () => {
  vi.useFakeTimers()
  const scope = effectScope()
  try {
    const replay = scope.run(() => useBoardReplay(key => key))!
    const prepare = () => {}
    const counterexample = makeTrace([state(0), state(1), state(2)], '1')
    expect(replay.start({ kind: 'counterexample', trace: counterexample }, 2, prepare)).toBe(true)
    expect(replay.index.value).toBe(2)
    expect(replay.isActive.value).toBe(true)
    counterexample.playbackScene.nodes[0]!.id = 'edited'
    expect(replay.scene.value?.nodes[0]?.id).toBe('verified')
    replay.toggle()

    const simulation: SimulationResult = {
      ...trajectory('simulated'),
      isAttack: false, attackBudget: 0, enablePrivacy: false,
      modelSemantics: {
        attackPointUnit: 'BEHAVIOR_CHANGING_DEVICE_INSTANCE_OR_AUTOMATION_LINK',
        attackSelectionPolicy: 'NOT_MODELED', attackEffects: [],
        modeledDeviceAttackPointCount: 0, modeledFalsifiableReadingDeviceCount: 0,
        modeledAutomationLinkAttackPointCount: 0, modeledAttackPointCount: 0,
        trustPropagationPolicy: 'TARGET_UNTRUSTED_IF_ALL_TRIGGER_SOURCES_UNTRUSTED',
        privacyPropagationPolicy: 'NOT_MODELED', labelPropagationScope: 'AUTOMATION_RULE_COMMANDS_ONLY',
        environmentEvolutionEffects: [], localVariableFallbackPolicy: 'STUTTER_WHEN_NO_DECLARED_EVOLUTION'
      },
      historyPersistence: { status: 'NOT_REQUESTED' }, modelComplete: true, disabledRuleCount: 0,
      generationIssues: [], steps: 2, requestedSteps: 2, nusmvOutput: '', logs: []
    }
    replay.start({ kind: 'simulation', result: simulation }, 0, prepare)
    vi.advanceTimersByTime(4500)
    expect(replay.index.value).toBe(0)
    expect(replay.isPlaying.value).toBe(false)
    expect(replay.states.value).toBe(simulation.states)
    expect(replay.trace.value).toBeNull()
    expect(replay.scene.value?.nodes[0]?.id).toBe('simulated')

    const finding: FuzzingFinding = {
      id: 7, fuzzTaskId: 2, violatedSpecId: 'spec', violatedSpec: counterexample.violatedSpec!,
      states: counterexample.states, firstViolationStep: 1, seed: 17, inputEvents: [],
      createdAt: counterexample.createdAt
    }
    replay.start({ kind: 'fuzzing', trace: counterexample, finding }, finding.firstViolationStep, prepare)
    expect(replay.index.value).toBe(1)
    expect(replay.finding.value).toBe(finding)
    replay.panTo({ x: 100, y: 100 })
    replay.zoomTo(2)
    replay.toggle()
    expect(replay.close()).toBe(true)
    vi.advanceTimersByTime(4500)
    expect(replay.index.value).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(replay.states.value).toEqual([])
    expect(replay.finding.value).toBeNull()
    expect(replay.scene.value).toBeNull()
    expect(replay.isActive.value).toBe(false)
    expect(replay.zoom.value).toBe(1)
    expect(replay.pan.value).toEqual({ x: 0, y: 0 })
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})

it('uses the last complete cycle for the explanation, rail and canvas evidence', () => {
  const states = [state(0), state(1, { loopStart: true }), state(2, { loopStart: true }), state(3), state(4, { loopBack: true })]
  const scope = effectScope()
  try {
    const replay = scope.run(() => useBoardReplay(key => key))!
    for (const templateId of ['2', '5', '6'] as const) {
      replay.start({ kind: 'counterexample', trace: makeTrace(states, templateId) }, 2, () => {})
      expect(replay.changeProps.value?.loopRange).toEqual({ start: 3, end: 5 })
      expect(replay.violationStep.value).toBeUndefined()
      expect(replay.violationSteps.value).toEqual([2, 3, 4])
      expect(replay.canvasHighlightedTrace.value?.violationStateIndexes).toEqual([2, 3, 4])
      expect(replay.violationLabel(2)).toBe('app.traceViolationCycle')
      expect(replay.stateLabel(2)).toContain('app.traceViolationCycle')
      expect(replay.violationLabel(1)).toBeNull()
    }

    for (const templateId of ['1', '3', '4', '7'] as const) {
      replay.start({ kind: 'counterexample', trace: makeTrace(states, templateId) }, 4, () => {})
      expect(replay.changeProps.value?.loopRange).toEqual({ start: 3, end: 5 })
      expect(replay.changeProps.value?.isLoopBackState).toBe(true)
      expect(replay.violationSteps.value).toEqual([4])
      expect(replay.violationLabel(4)).toBe('app.traceViolationHere')
    }

    for (const incomplete of [states.slice(0, -1), [state(0), state(1, { loopBack: true })]]) {
      replay.start({ kind: 'counterexample', trace: makeTrace(incomplete, '5') }, 0, () => {})
      expect(replay.changeProps.value?.loopRange).toBeNull()
      expect(replay.violationSteps.value).toEqual([])
    }
  } finally {
    scope.stop()
  }
})

it('requires a successor for immediate response and shares the bound devices with the canvas', () => {
  const scope = effectScope()
  try {
    const replay = scope.run(() => useBoardReplay(key => key))!
    const trace = makeTrace([state(0)], '4')
    replay.start({ kind: 'counterexample', trace }, 0, () => {})
    expect(replay.violationSteps.value).toEqual([])

    const condition = (deviceId: string, side: SpecCondition['side']): SpecCondition => ({
      id: side, side, deviceId, deviceLabel: deviceId, targetType: 'state', key: 'state', relation: '=', value: 'On'
    })
    const spec = trace.violatedSpec!
    spec.devices = [{ deviceId: 'input', deviceLabel: 'Input', selectedApis: [] }]
    spec.aConditions = [condition('extra', 'a')]
    spec.ifConditions = [condition('input', 'if')]
    spec.thenConditions = [condition('output', 'then')]
    replay.start({ kind: 'counterexample', trace: { ...trace, states: [state(0), state(1)] } }, 1, () => {})
    expect(replay.violationSteps.value).toEqual([1])
    expect(replay.canvasHighlightedTrace.value).toMatchObject({
      violationStateIndex: 1, violationStateIndexes: [1], violationDeviceIds: ['input', 'extra', 'output']
    })
  } finally {
    scope.stop()
  }
})

it('compares a reading against the first previous device with the same normalized identity', () => {
  const scope = effectScope()
  try {
    const replay = scope.run(() => useBoardReplay(key => key))!
    const lamp = (deviceId: string, state: string): TraceDevice => ({
      deviceId, deviceLabel: 'Desk lamp', templateName: 'Light', state, modelTokenSource: 'BUNDLED', variables: []
    })
    const states = [
      state(0, { devices: [lamp('desk-lamp', 'off'), lamp('Desk_Lamp', 'on')] }),
      state(1, { devices: [lamp('desk_lamp', 'on')] })
    ]
    replay.start({ kind: 'counterexample', trace: makeTrace(states, '1') }, 1, () => {})
    expect(replay.changeProps.value?.changes).toEqual([{
      deviceId: 'desk_lamp', deviceLabel: 'Desk lamp',
      details: [{ kind: 'state', previousValue: 'off', currentValue: 'on' }]
    }])
  } finally {
    scope.stop()
  }
})

describe('counterexample manual seek', () => {
  it.each([
    { steps: [] as number[], violation: undefined, label: null },
    { steps: [2], violation: 2, label: 'Locate violation' },
    { steps: [2, 3], violation: undefined, label: 'Locate violation cycle' }
  ])('offers only the known violation location: $label', async ({ steps, violation, label }) => {
    i18n.global.locale.value = 'en'
    const wrapper = mount(PlaybackTerminal, {
      props: {
        kind: 'counterexample', selectedStateIndex: 0, totalStates: 4, playing: false,
        stateLabel: index => `State ${index + 1}`, violationSteps: steps,
        locateLabel: i18n.global.t(violation === undefined
          ? 'app.traceVisualization.jumpToViolationLoop' : 'app.traceVisualization.jumpToViolation')
      },
      global: { plugins: [i18n], stubs: { Teleport: true } }
    })
    const button = wrapper.find('[data-testid="trace-timeline-jump-violation"]')
    expect(button.exists()).toBe(label !== null)
    if (label !== null) {
      expect(button.attributes('aria-label')).toBe(label)
      await button.trigger('click')
      expect(wrapper.emitted('locate-violation')).toHaveLength(1)
    }
    wrapper.unmount()
  })

  it('retires a running cursor when its Board scope is disposed', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    try {
      const cursor = scope.run(() => usePlaybackCursor(ref(3)))!
      cursor.toggle()
      vi.advanceTimersByTime(1500)
      expect(cursor.selectedStateIndex.value).toBe(1)

      scope.stop()
      vi.advanceTimersByTime(3000)
      expect(cursor.isPlaying.value).toBe(false)
      expect(cursor.selectedStateIndex.value).toBe(1)
    } finally {
      scope.stop()
      vi.useRealTimers()
    }
  })
})
