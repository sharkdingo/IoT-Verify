import { computed, readonly, ref, shallowRef } from 'vue'
import type { CanvasPan } from '@/types/canvas'
import type { FuzzingFinding } from '@/types/fuzzing'
import type { ModelPlaybackScene } from '@/types/model'
import type { SimulationResult } from '@/types/simulation'
import type { Trace, TraceState } from '@/types/verify'
import { buildTraceEdgePlaybackStates } from '@/utils/traceEdgePlayback'
import {
  findPlaybackLoopRange,
  normalizePlaybackDeviceId,
  playbackDeviceChangeDetails,
  playbackEnvironmentChangeDetails,
  type PlaybackDeviceChange
} from '@/utils/traceView'
import { buildPlaybackEdges } from './playbackScene'
import { usePlaybackCursor } from './usePlaybackCursor'

export type BoardPlaybackSource =
  | { kind: 'simulation'; result: SimulationResult }
  | { kind: 'counterexample'; trace: Trace }
  | { kind: 'fuzzing'; trace: Trace; finding: FuzzingFinding }

type CanvasFrame = { left: number; top: number; width: number; height: number }
type Viewport = { pan: CanvasPan; zoom: number }
type Translate = (key: string, params?: Record<string, unknown>) => string

const livenessTemplates = new Set(['2', '5', '6'])
const lastStateViolationTemplates = new Set(['1', '3', '4', '7'])

export const hasFrozenBundledTokenSource = (value: { modelTokenSource?: string | null }): boolean =>
  value.modelTokenSource === 'BUNDLED'

const indexDevices = (devices: TraceState['devices'] = []) => {
  const index = new Map<string, TraceState['devices'][number]>()
  for (const device of devices) {
    const id = normalizePlaybackDeviceId(device.deviceId)
    if (!index.has(id)) index.set(id, device)
  }
  return index
}

export function useBoardReplay(t: Translate) {
  const active = shallowRef<(BoardPlaybackSource & { scene: ModelPlaybackScene }) | null>(null)
  const scene = computed(() => active.value?.scene ?? null)
  const edges = computed(() => scene.value ? buildPlaybackEdges(scene.value) : [])
  const kind = computed(() => active.value?.kind ?? null)
  const simulation = computed(() => active.value?.kind === 'simulation' ? active.value.result : null)
  const trace = computed(() => active.value && active.value.kind !== 'simulation' ? active.value.trace : null)
  const finding = computed(() => active.value?.kind === 'fuzzing' ? active.value.finding : null)
  const states = computed<TraceState[]>(() => simulation.value?.states ?? trace.value?.states ?? [])
  const totalStates = computed(() => states.value.length)
  const { selectedStateIndex: index, isPlaying, seek, stop, toggle } = usePlaybackCursor(totalStates)
  const current = computed(() => states.value[index.value])
  const previous = computed(() => states.value[index.value - 1])
  const devices = computed(() => current.value?.devices || [])
  const environmentVariables = computed(() => current.value?.envVariables || [])
  const compromisedAutomationLinks = computed(() => current.value?.compromisedAutomationLinks || [])

  const pan = ref<CanvasPan>({ x: 0, y: 0 })
  const zoom = ref(1)
  let followsFit = true
  let previousFrame: CanvasFrame | null = null

  const resetViewport = () => {
    followsFit = true
    previousFrame = null
    zoom.value = 1
    pan.value = { x: 0, y: 0 }
  }

  const panTo = (position: CanvasPan) => {
    followsFit = false
    pan.value = position
  }

  const zoomTo = (value: number) => {
    followsFit = false
    zoom.value = value
  }

  const fit = (frame: CanvasFrame | null, viewport: Viewport) => {
    followsFit = true
    previousFrame = frame
    zoom.value = viewport.zoom
    pan.value = viewport.pan
  }

  // A resized frame re-centres a manually positioned view without changing its scale.
  const updateFrame = (frame: CanvasFrame, fitScene: () => Viewport | null) => {
    if (!followsFit && previousFrame) {
      pan.value = {
        x: pan.value.x + frame.left + frame.width / 2 - previousFrame.left - previousFrame.width / 2,
        y: pan.value.y + frame.top + frame.height / 2 - previousFrame.top - previousFrame.height / 2
      }
    } else {
      const viewport = fitScene()
      if (!viewport) return
      zoom.value = viewport.zoom
      pan.value = viewport.pan
    }
    previousFrame = frame
  }

  const start = (source: BoardPlaybackSource, initialIndex: number, prepare: () => void) => {
    const playbackScene = source.kind === 'simulation' ? source.result.playbackScene : source.trace.playbackScene
    if (!playbackScene) return false
    resetViewport()
    prepare()
    active.value = { ...source, scene: JSON.parse(JSON.stringify(playbackScene)) }
    seek(initialIndex)
    return true
  }

  const close = () => {
    if (!active.value) return false
    stop()
    active.value = null
    resetViewport()
    return true
  }

  const templateId = computed(() => String(trace.value?.violatedSpec?.templateId ?? ''))
  const isLivenessViolation = computed(() => livenessTemplates.has(templateId.value))
  const cycle = computed(() => findPlaybackLoopRange(states.value))
  const violationStep = computed(() => {
    if (finding.value?.firstViolationStep !== undefined) return finding.value.firstViolationStep
    if (!lastStateViolationTemplates.has(templateId.value)) return undefined
    // An immediate response needs the trigger and its violating successor.
    const minStates = templateId.value === '4' ? 2 : 1
    return totalStates.value >= minStates ? totalStates.value - 1 : undefined
  })
  const violationSteps = computed(() => {
    if (!templateId.value) return []
    if (violationStep.value !== undefined) return [violationStep.value]
    if (!isLivenessViolation.value || !cycle.value) return []
    const { start, end } = cycle.value
    return Array.from({ length: end - start + 1 }, (_, index) => start + index)
  })
  const violationLabel = (step: number): string | null => {
    if (violationStep.value === step) {
      return t(finding.value ? 'app.fuzzFirstViolation' : 'app.traceViolationHere')
    }
    return violationSteps.value.includes(step) ? t('app.traceViolationCycle') : null
  }
  const stateLabel = (step: number) => {
    const base = `${t('app.traceVisualization.state', { index: step + 1 })} (${step + 1}/${totalStates.value})`
    const label = violationLabel(step)
    return label ? `${base}, ${label}` : base
  }
  const highlightedTrace = computed(() => current.value ? { states: states.value, selectedStateIndex: index.value } : null)
  const violationDeviceIds = computed(() => {
    const spec = trace.value?.violatedSpec
    return [...new Set([
      ...(spec?.devices || []).map(device => device.deviceId),
      ...[spec?.aConditions, spec?.ifConditions, spec?.thenConditions]
        .flatMap(conditions => (conditions || []).map(condition => condition.deviceId))
    ].filter((id): id is string => !!id))]
  })
  const canvasHighlightedTrace = computed(() => highlightedTrace.value && ({
    ...highlightedTrace.value,
    violationStateIndex: violationStep.value,
    violationStateIndexes: violationSteps.value,
    violationDeviceIds: violationDeviceIds.value
  }))

  const changes = computed(() => {
    if (!current.value?.devices || !previous.value?.devices) return []
    const previousDevices = indexDevices(previous.value.devices)
    return current.value.devices
      .map(device => playbackDeviceChangeDetails(device, previousDevices.get(normalizePlaybackDeviceId(device.deviceId))))
      .filter((change): change is PlaybackDeviceChange => change !== null)
  })
  const inputEvents = computed(() => {
    if (!finding.value) return []
    const byId = indexDevices(current.value?.devices)
    return finding.value.inputEvents
      .filter(event => event.step === index.value)
      .map(event => {
        if (event.kind !== 'DEVICE_VARIABLE' && event.kind !== 'DEVICE_STATE') return event
        const device = byId.get(normalizePlaybackDeviceId(event.targetId))
        return { ...event, targetLabel: device?.deviceLabel || event.targetId }
      })
  })
  const animatedEdgeCount = computed(() => {
    let animated = 0
    for (const state of buildTraceEdgePlaybackStates(edges.value, highlightedTrace.value).values()) {
      if (state.shouldAnimate) animated++
    }
    return animated
  })
  const bundledDeviceIds = computed(() => devices.value
    .filter(hasFrozenBundledTokenSource).map(device => device.deviceId))
  const bundledEnvironmentNames = computed(() => environmentVariables.value
    .filter(hasFrozenBundledTokenSource).map(variable => variable.name))
  const changeProps = computed(() => {
    if (!kind.value) return null
    // Loop explanations use one-based state numbers. The canvas and rail use zero-based indices.
    const loopRange = cycle.value && { start: cycle.value.start + 1, end: cycle.value.end + 1 }
    return {
      kind: kind.value, changes: changes.value,
      environmentChanges: previous.value
        ? playbackEnvironmentChangeDetails(current.value?.envVariables, previous.value.envVariables) : [],
      triggeredRules: current.value?.triggeredRules || [],
      animatedEdgeCount: animatedEdgeCount.value,
      stateNumber: index.value + 1,
      totalStates: totalStates.value,
      inputEvents: inputEvents.value,
      bundledDeviceIds: bundledDeviceIds.value,
      bundledEnvironmentNames: bundledEnvironmentNames.value,
      violationStateNumber: violationStep.value === undefined ? undefined : violationStep.value + 1,
      isLoopBackState: current.value?.loopBack === true,
      loopRange,
      isLivenessViolation: isLivenessViolation.value
    }
  })

  return {
    scene, edges, kind, simulation, trace, finding, states, index, totalStates,
    isActive: computed(() => active.value !== null),
    isSimulation: computed(() => simulation.value !== null),
    isTrace: computed(() => trace.value !== null),
    pan: readonly(pan), zoom: readonly(zoom), panTo, zoomTo, fit, updateFrame,
    devices, environmentVariables, compromisedAutomationLinks,
    canvasHighlightedTrace, violationStep, violationSteps, violationLabel, stateLabel,
    changeProps, bundledEnvironmentNames, isPlaying, seek, toggle, stop, start, close
  }
}
