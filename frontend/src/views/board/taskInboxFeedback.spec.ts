import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { computed, effectScope, ref, type EffectScope } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import boardApi from '@/api/board'
import fuzzingApi from '@/api/fuzzing'
import simulationApi from '@/api/simulation'
import { isActiveTaskStatus, useBoardTaskInbox } from './useBoardTaskInbox'
import { readDeletionReceipt } from '@/utils/boardWriteReceipt'
import { activeTaskProgressStage } from '@/utils/runResponse'
import { errorDetails, localizedErrorMessage } from '@/utils/userMessage'
import { classifyTrackedFuzzRunError } from './fuzzingRecovery'

const board = readFileSync(join(process.cwd(), 'src/views/Board.vue'), 'utf8')
const setupStart = board.indexOf('<script setup')
const setup = board.slice(board.indexOf('>', setupStart) + 1, board.indexOf('</script>', setupStart))
const source = ts.createSourceFile('Board.ts', setup, ts.ScriptTarget.Latest, true)
const bind = (name: string, ports: Record<string, unknown>) => {
  const statement = source.statements.find(statement => ts.isVariableStatement(statement)
    && statement.declarationList.declarations.some(item => item.name.getText(source) === name))
  if (!statement) throw new Error(`Missing Board function ${name}`)
  const javascript = ts.transpileModule(statement.getText(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText
  return new Function('ports', `with (ports) { ${javascript}; return ${name} }`)(ports)
}

const scopes: EffectScope[] = []
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.restoreAllMocks()
})

const context = () => {
  const scope = effectScope()
  scopes.push(scope)
  const watchedTaskId = vi.fn()
  const reconcileTrackedFuzzTasks = vi.fn().mockResolvedValue(undefined)
  const inbox = scope.run(() => useBoardTaskInbox({
    watchedTaskId,
    reconcileExploration: reconcileTrackedFuzzTasks,
    needsBackgroundRefresh: () => false
  }))!
  inbox.upsertVerification({ id: 1 })
  inbox.upsertSimulation({ id: 2 })
  inbox.upsertFuzzing({ id: 3 })
  const ports = {
    boardLifecycleDisposed: false,
    loadingTaskHistory: inbox.loading,
    captureBoardRunOwner: () => () => true, isActiveTaskStatus,
    historyPanelIntentEpoch: 0, activeHistoryLayer: ref('tasks'), tracksRun: () => false,
    taskInboxError: inbox.failure,
    verificationTasks: inbox.verification, simulationTasks: inbox.simulation, fuzzingTasks: inbox.fuzzing,
    removeTaskSummary: inbox.remove,
    fetchVerificationTasks: vi.spyOn(boardApi, 'getTasks').mockImplementation(vi.fn().mockResolvedValue([{ id: 11 }])),
    fetchSimulationTasks: vi.spyOn(simulationApi, 'getTasks').mockImplementation(vi.fn().mockResolvedValue([{ id: 12 }])),
    fetchFuzzingTasks: vi.spyOn(fuzzingApi, 'getTasks').mockImplementation(vi.fn().mockResolvedValue([{ id: 13 }])),
    reconcileTrackedFuzzTasks, notifyError: vi.fn(), t: (key: string) => key,
    errorDetails, extractApiErrorMessage: (error: Error, fallback: string) => localizedErrorMessage(error, fallback, 'en')
  }
  return { ports, inbox, watchedTaskId, scope, load: inbox.load }
}

const deferred = () => {
  let resolve!: (value?: any) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<any>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

const dismissalContext = () => {
  const { ports: base, load } = context()
  const createApi = () => ({ deleteTask: vi.fn(), getTask: vi.fn() })
  const ports = Object.assign(base, {
    boardApi: createApi(), simulationApi: createApi(), fuzzingApi: createApi(),
    pendingTaskActionKeys: ref(new Set<string>()), readDeletionReceipt,
    captureBoardRunOwner: vi.fn<() => () => boolean>(() => () => true),
    loadTaskInbox: vi.fn(),
    clearFuzzNotifications: vi.fn(), untrackFuzzTask: vi.fn(),
    notifySuccess: vi.fn(), notifyBlocked: vi.fn(), publishBoardInvalidation: vi.fn(), currentAuthUserId: ref(42)
  })
  for (const name of ['taskActionKey', 'withTaskActionLock']) {
    Object.assign(ports, { [name]: bind(name, ports) })
  }
  const dismiss = bind('dismissBoardTask', ports)
  return { ports, load, verification: (id: number) => dismiss('verification', id),
    simulation: (id: number) => dismiss('simulation', id), fuzzing: (id: number) => dismiss('fuzzing', id) }
}

describe('task record dismissal', () => {
  it('reconciles a missing exploration task after one unconfirmed write and blocks a concurrent repeat', async () => {
    const { ports, fuzzing } = dismissalContext()
    const response = deferred()
    ports.fuzzingApi.deleteTask.mockReturnValue(response.promise)
    ports.fuzzingApi.getTask.mockRejectedValue({ response: { status: 404 } })

    const dismissing = fuzzing(3)
    await fuzzing(3)
    expect(ports.fuzzingApi.deleteTask).toHaveBeenCalledExactlyOnceWith(3)
    expect(ports.pendingTaskActionKeys.value.has('dismiss:fuzzing:3')).toBe(true)
    response.reject(new Error('Lost task dismissal response'))
    await dismissing

    expect(ports.fuzzingApi.getTask).toHaveBeenCalledExactlyOnceWith(3)
    expect(ports.loadTaskInbox).not.toHaveBeenCalled()
    expect(ports.fuzzingTasks.value).toEqual([])
    expect(ports.simulationTasks.value).toEqual([{ id: 2 }])
    expect(ports.clearFuzzNotifications).toHaveBeenCalledExactlyOnceWith(undefined, 3)
    expect(ports.untrackFuzzTask).toHaveBeenCalledExactlyOnceWith(3)
    expect(ports.publishBoardInvalidation).toHaveBeenCalledExactlyOnceWith(42, 'manual', 'tasks')
    expect(ports.notifyBlocked).toHaveBeenCalledExactlyOnceWith('app.taskDismissOutcomeMissing')
    expect(ports.notifyError).not.toHaveBeenCalled()
    expect(ports.notifySuccess).not.toHaveBeenCalled()
    expect(ports.pendingTaskActionKeys.value.size).toBe(0)
  })

  it.each(['present', 'unavailable'] as const)('keeps the verification task when the follow-up read is %s', async outcome => {
    const { ports, verification } = dismissalContext()
    ports.boardApi.deleteTask.mockRejectedValue(new Error('Lost task dismissal response'))
    if (outcome === 'present') ports.boardApi.getTask.mockResolvedValue({ id: 1, status: 'CANCELLED' })
    else ports.boardApi.getTask.mockRejectedValue({ response: { status: 503 } })

    await verification(1)

    expect(ports.boardApi.getTask).toHaveBeenCalledExactlyOnceWith(1)
    expect(ports.verificationTasks.value).toEqual([{ id: 1 }])
    expect(ports.notifyBlocked).toHaveBeenCalledExactlyOnceWith(outcome === 'present'
      ? 'app.taskDismissOutcomePresent' : 'app.taskDismissOutcomeUnconfirmed')
    expect(ports.notifySuccess).not.toHaveBeenCalled()
    expect(ports.publishBoardInvalidation).not.toHaveBeenCalled()
  })

  it('discards a dismissal receipt that arrives after the account changes', async () => {
    const { ports, simulation } = dismissalContext()
    const response = deferred()
    let ownsBoard = true
    ports.captureBoardRunOwner.mockReturnValue(() => ownsBoard)
    ports.simulationApi.deleteTask.mockReturnValue(response.promise)

    const dismissing = simulation(2)
    ownsBoard = false
    response.resolve()
    await dismissing

    expect(ports.simulationTasks.value).toEqual([{ id: 2 }])
    expect(ports.notifySuccess).not.toHaveBeenCalled()
  })

  it('keeps a dismissed task absent while adopting the other rows of a delayed list', async () => {
    const { ports, fuzzing, load } = dismissalContext()
    const stale = deferred()
    ports.fetchFuzzingTasks.mockReturnValueOnce(stale.promise)
    ports.fuzzingApi.deleteTask.mockResolvedValueOnce(undefined)
    const loading = load()
    await fuzzing(3)
    stale.resolve([{ id: 3 }, { id: 13 }])

    expect(await loading).toBe(true)
    expect(ports.fuzzingTasks.value).toEqual([{ id: 13 }])
  })
})

const openingContext = () => {
  const state = context()
  const ports = Object.assign(state.ports, {
    loadTaskInbox: state.load,
    isModelPlaybackActive: ref(false), isSceneReplacementInProgress: ref(false), historyPanelIntentEpoch: 0,
    pendingHistoryRunTarget: null,
    historyDetailRequests: { invalidate: vi.fn() }, closeResultSurfaces: vi.fn(),
    activeWorkflowPanel: ref<{ kind: 'history' } | null>(null), computed,
    activeHistoryLayer: ref<'tasks' | 'results'>('results'),
    unreadFuzzNotifications: ref([{ taskId: 7, kind: 'FAILED' as const }]),
    persistFuzzNotificationState: vi.fn(), notifyBlocked: vi.fn(),
    refreshCurrentBoardModelFingerprints: vi.fn().mockResolvedValue(undefined),
    isAnyRecommendationRunning: vi.fn<() => boolean>().mockReturnValue(false),
    showHistoryPanel: null as any, isCurrentHistoryPanelIntent: null as any
  })
  for (const name of ['showHistoryPanel', 'clearFuzzNotifications', 'isCurrentHistoryPanelIntent', 'refreshHistoryLayer',
    'setHistoryLayer', 'retireHistoryPanelIntent', 'closeWorkflowPanel', 'closeOtherWorkflowSurfaces',
    'canOpenWorkflowPanel', 'openHistoryPanel']) {
    Object.assign(ports, { [name]: bind(name, ports) })
  }
  return { ports, open: bind('openTaskInbox', ports),
    refreshInBackground: () => state.load({ showLoading: false }) }
}

describe('task inbox read failures', () => {
  it('keeps independent task lists readable while a watched task receives progress', async () => {
    const { ports, inbox, load } = context()
    inbox.upsertVerification({ id: 1, status: 'RUNNING', progress: 12 })
    const verification = deferred()
    const simulation = deferred()
    ports.fetchVerificationTasks.mockReturnValueOnce(verification.promise)
    ports.fetchSimulationTasks.mockReturnValueOnce(simulation.promise)
    const loading = load()

    // Both lists were requested before Watch began, so neither excluded the task.
    inbox.upsertVerification({ id: 1, status: 'RUNNING', progress: 36 })
    verification.resolve([{ id: 1, status: 'RUNNING', progress: 12 }, { id: 11 }])
    simulation.resolve([{ id: 1 }])

    expect(await loading).toBe(true)
    expect(ports.verificationTasks.value).toEqual([{ id: 1, status: 'RUNNING', progress: 36 }, { id: 11 }])
    expect(ports.simulationTasks.value).toEqual([{ id: 1 }])
  })

  it('keeps a confirmed cancellation despite a late inbox cancel error and still reports unknown failures', async () => {
    const state = context()
    const response = deferred()
    state.inbox.upsertVerification({ id: 1, status: 'RUNNING' })
    state.inbox.upsertVerification({ id: 11, status: 'RUNNING' })
    const ports = Object.assign(state.ports, {
      pendingTaskActionKeys: ref(new Set<string>()), watchedTaskId: () => undefined,
      showHistoryPanel: ref(false), loadTaskInbox: state.load,
      presentUnconfirmedTaskCancellation: vi.fn(),
      asyncVerificationTask: ref({ taskId: null, statusKey: 'app.taskInitializing' }),
      boardApi: { getTask: vi.fn().mockResolvedValue({ id: 11, status: 'RUNNING' }), cancelTask: vi.fn().mockReturnValueOnce(response.promise)
        .mockRejectedValueOnce(new Error('Unconfirmed cancellation')) }
    })
    for (const name of ['taskActionKey', 'withTaskActionLock', 'hasCancelledTaskRow',
      'isWatchedTaskCancelled', 'isTaskCancellationKnown']) {
      Object.assign(ports, { [name]: bind(name, ports) })
    }
    const cancel = bind('cancelBoardTask', ports)
    const cancelling = cancel('verification', 1)
    ports.fetchVerificationTasks.mockImplementation(vi.fn().mockResolvedValue([
      { id: 1, status: 'CANCELLED' }, { id: 11, status: 'RUNNING' }
    ]))
    expect(await state.load()).toBe(true)

    response.reject(new Error('Cancel response failed'))
    await cancelling
    expect(ports.notifyError).not.toHaveBeenCalled()
    expect(ports.verificationTasks.value[0]?.status).toBe('CANCELLED')

    await cancel('verification', 11)
    expect(ports.presentUnconfirmedTaskCancellation).toHaveBeenCalledOnce()
    expect(ports.boardApi.getTask).toHaveBeenCalledExactlyOnceWith(11)
    expect(ports.notifyError).not.toHaveBeenCalled()
    expect(ports.fetchVerificationTasks).toHaveBeenCalledTimes(2)
  })

  it('keeps a confirmed cancellation visible while an unrelated inbox read fails', async () => {
    const state = context()
    const refresh = deferred()
    const receipt = deferred()
    const watching = ref({ taskId: null as number | null, statusKey: 'app.taskStatusRunning' })
    state.watchedTaskId.mockImplementation(kind => kind === 'verification' ? watching.value.taskId ?? undefined : undefined)
    state.inbox.upsertVerification({ id: 1, status: 'RUNNING', progress: 35, progressStage: 'GENERATING_MODEL' })
    const ports = Object.assign(state.ports, {
      upsertVerificationTaskSummary: state.inbox.upsertVerification,
      pendingTaskActionKeys: ref(new Set<string>()), watchedTaskId: () => watching.value.taskId ?? undefined,
      asyncVerificationTask: watching, verificationCancelRequested: ref(false),
      activeTaskProgressStage,
      tracksRun: () => watching.value.taskId !== null, showHistoryPanel: ref(true), activeHistoryLayer: ref('tasks'),
      notifyInfo: vi.fn(), loadTaskInbox: state.load,
      boardApi: { cancelTask: vi.fn().mockReturnValue(receipt.promise) }
    })
    for (const name of ['taskActionKey', 'withTaskActionLock', 'taskProgressStatusKey', 'applyTaskCancellationStatus',
      'isWatchedTaskCancelled', 'isTaskCancellationKnown', 'hasCancelledTaskRow', 'hasVisibleCancelledTaskRow',
      'cancellationTaskLabel', 'notifyTaskCancellationResult']) {
      Object.assign(ports, { [name]: bind(name, ports) })
    }
    ports.fetchSimulationTasks.mockReturnValue(refresh.promise)
    ports.fetchVerificationTasks.mockResolvedValue([])
    const cancelling = bind('cancelBoardTask', ports)('verification', 1)
    watching.value.taskId = 1
    ports.showHistoryPanel.value = false
    receipt.resolve({ taskId: 1, taskStatus: 'CANCELLED', cancellationOutcome: 'ACCEPTED',
      cancellationAccepted: true, executionMayStillBeStopping: true })
    await vi.waitFor(() => expect(ports.fetchSimulationTasks).toHaveBeenCalledOnce())
    const whileRefreshing = ports.verificationTasks.value[0]
    refresh.reject(new Error('Simulation inbox failed'))
    await cancelling

    expect(whileRefreshing).toEqual({ id: 1, status: 'CANCELLED', progress: 35, progressStage: undefined })
    expect(watching.value.statusKey).toBe('app.taskStatusCancelled')
    expect(ports.verificationCancelRequested.value).toBe(true)
    expect(ports.verificationTasks.value[0]).toEqual(whileRefreshing)
    expect(ports.taskInboxError.value?.cause).toBe('Simulation inbox failed')
    expect(ports.notifyInfo).not.toHaveBeenCalled()
  })

  it.each(['task status', 'completed result'])('distinguishes a missing %s when reconciling tracked exploration', async missing => {
    const absent = { response: { status: 404 } }
    const ports = {
      trackedFuzzTaskIds: ref([7]), classifyTrackedFuzzRunError, trackFuzzTask: vi.fn(),
      untrackFuzzTask: vi.fn(), canAttemptFuzzRunRecovery: () => true,
      fuzzingApi: { getTask: vi.fn().mockRejectedValue(absent) },
      loadFuzzRunSingleFlight: vi.fn().mockRejectedValue(absent), isActiveTaskStatus: () => false,
      upsertFuzzingRunSummary: vi.fn(), markFuzzNotificationUnread: vi.fn(), notifyError: vi.fn(),
      t: (key: string) => key
    }
    const reconcile = bind('reconcileTrackedFuzzTasks', ports)
    const tasks = missing === 'task status' ? [] : [{ id: 7, status: 'COMPLETED', runId: 7 }]
    await reconcile(tasks, () => true)

    if (missing === 'task status') {
      expect(ports.untrackFuzzTask).toHaveBeenCalledExactlyOnceWith(7)
      expect(ports.loadFuzzRunSingleFlight).not.toHaveBeenCalled()
      expect(ports.upsertFuzzingRunSummary).not.toHaveBeenCalled()
      expect(ports.markFuzzNotificationUnread).not.toHaveBeenCalled()
      expect(ports.notifyError).not.toHaveBeenCalled()
    } else {
      expect(ports.upsertFuzzingRunSummary).toHaveBeenCalledWith(expect.objectContaining({ id: 7, dataAvailable: false }))
      expect(ports.markFuzzNotificationUnread).toHaveBeenCalledWith(expect.objectContaining({ taskId: 7, kind: 'UNAVAILABLE' }))
    }
  })

  it.each(['failure', 'before-reconcile', 'during-reconcile'] as const)(
    'does not acknowledge unread failures after a superseded foreground read settles: %s', async phase => {
      const { ports, open, refreshInBackground } = openingContext()
      const olderRead = deferred()
      const newerRead = deferred()
      const reconciliation = deferred()
      ports.fetchVerificationTasks.mockReturnValueOnce(olderRead.promise).mockReturnValueOnce(newerRead.promise)
      if (phase === 'during-reconcile') ports.reconcileTrackedFuzzTasks.mockReturnValueOnce(reconciliation.promise)
      const opening = open()
      if (phase === 'during-reconcile') {
        olderRead.resolve([{ id: 21 }])
        await vi.waitFor(() => expect(ports.reconcileTrackedFuzzTasks).toHaveBeenCalledOnce())
      }
      const background = refreshInBackground()
      newerRead.reject(new Error('Latest task read failed'))
      expect(await background).toBe(false)
      if (phase === 'failure') olderRead.reject(new Error('Older task read failed'))
      else if (phase === 'before-reconcile') olderRead.resolve([{ id: 21 }])
      else reconciliation.resolve()
      await opening

      expect(ports.isCurrentHistoryPanelIntent(1, 'tasks')).toBe(true)
      expect(ports.taskInboxError.value).toMatchObject({ cause: 'Latest task read failed' })
      expect(ports.unreadFuzzNotifications.value).toEqual([{ taskId: 7, kind: 'FAILED' }])
      expect(ports.persistFuzzNotificationState).not.toHaveBeenCalled()
    })

  it('opens Task Status directly while recommendations are still generating', async () => {
    const { ports, open } = openingContext()
    ports.isAnyRecommendationRunning.mockReturnValue(true)
    await open()
    expect(ports.showHistoryPanel.value).toBe(true)
    expect(ports.activeHistoryLayer.value).toBe('tasks')
    expect(ports.notifyBlocked).not.toHaveBeenCalled()
  })

  it('updates successful task lists while retaining failed rows and a retry reason', async () => {
    const { ports, load } = context()
    const failed = deferred()
    ports.fetchSimulationTasks.mockReturnValue(failed.promise)
    const loading = load()
    await vi.waitFor(() => expect(ports.verificationTasks.value).toEqual([{ id: 11 }]))
    expect(ports.fuzzingTasks.value).toEqual([{ id: 13 }])
    failed.reject(new Error('Request timed out'))
    expect(await loading).toBe(false)
    expect(ports.taskInboxError.value).toMatchObject({ cause: 'Request timed out' })
    expect(ports.taskInboxError.value).not.toHaveProperty('message')
    expect(ports.verificationTasks.value).toEqual([{ id: 11 }])
    expect(ports.simulationTasks.value).toEqual([{ id: 2 }])
    expect(ports.fuzzingTasks.value).toEqual([{ id: 13 }])
    expect(ports.loadingTaskHistory.value).toBe(false)
    expect(ports.notifyError).not.toHaveBeenCalled()
  })

  it('clears the old failure only after a successful authoritative read, preserving excluded tasks', async () => {
    const { ports, load, watchedTaskId } = context()
    watchedTaskId.mockImplementation(kind => kind === 'verification' ? 1 : undefined)
    ports.fetchVerificationTasks.mockRejectedValueOnce(new Error('Previous failure'))
    expect(await load()).toBe(false)
    expect(ports.taskInboxError.value?.cause).toBe('Previous failure')
    expect(await load()).toBe(true)
    expect(ports.taskInboxError.value).toBeNull()
    expect(ports.verificationTasks.value).toEqual([{ id: 1 }, { id: 11 }])
    expect(ports.simulationTasks.value).toEqual([{ id: 12 }])
    expect(ports.fuzzingTasks.value).toEqual([{ id: 13 }])
  })

  it('does not let an older failure overwrite a newer successful read', async () => {
    const { ports, load } = context()
    let reject!: (error: Error) => void
    ports.fetchVerificationTasks.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
    const old = load()
    expect(await load()).toBe(true)
    reject(new Error('Old request failed'))
    const oldResult = await old
    expect(ports.taskInboxError.value).toBeNull()
    expect(ports.verificationTasks.value).toEqual([{ id: 11 }])
    expect(ports.notifyError).not.toHaveBeenCalled()
    expect(oldResult).toBe(false)
  })

  it('records background failures without changing loading ownership or notifying twice', async () => {
    const { ports, load } = context()
    ports.fetchFuzzingTasks.mockRejectedValue(new Error('Background read failed'))
    expect(await load({ showLoading: false })).toBe(false)
    expect(ports.taskInboxError.value).toMatchObject({ cause: 'Background read failed' })
    expect(ports.loadingTaskHistory.value).toBe(false)
    expect(ports.notifyError).not.toHaveBeenCalled()
  })

  it('coalesces background lists and retires the pending read and timer with the inbox', async () => {
    vi.useFakeTimers()
    try {
      const { ports, inbox, scope } = context()
      inbox.startPolling()
      inbox.startPolling()
      expect(vi.getTimerCount()).toBe(1)
      await vi.advanceTimersByTimeAsync(5000)
      expect(ports.fetchVerificationTasks).not.toHaveBeenCalled()

      inbox.upsertVerification({ id: 1, status: 'RUNNING' })
      const pending = deferred()
      ports.fetchVerificationTasks.mockReturnValueOnce(pending.promise)
      await vi.advanceTimersByTimeAsync(10000)
      expect(ports.fetchVerificationTasks).toHaveBeenCalledOnce()

      scope.stop()
      pending.resolve([{ id: 11 }])
      await vi.advanceTimersByTimeAsync(5000)
      expect(ports.verificationTasks.value).toEqual([{ id: 1, status: 'RUNNING' }])
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
