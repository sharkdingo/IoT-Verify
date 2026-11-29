import { computed, onScopeDispose, readonly, ref, shallowReadonly, type Ref } from 'vue'
import boardApi from '@/api/board'
import fuzzingApi from '@/api/fuzzing'
import simulationApi from '@/api/simulation'
import type { FuzzingTaskSummary } from '@/types/fuzzing'
import type { SimulationTaskSummary } from '@/types/simulation'
import type { VerificationTaskSummary } from '@/types/verify'
import { errorDetails, type ApiErrorDetails } from '@/utils/userMessage'
import type { RunPanelKind } from './runPresentation'
import { createTaskInboxRequests } from './taskInboxRequests'

const refreshIntervalMs = 5000
const explorationPageSize = 100

export const isActiveTaskStatus = (status?: string) => status === 'PENDING' || status === 'RUNNING'

const timestamp = (value?: string) => Date.parse(value || '') || 0

type TaskRow = { id: number; createdAt?: string }

const mergeTaskSummaries = <T extends TaskRow>(current: T[], incoming: T[], protectedIds: ReadonlySet<number>): T[] => {
  if (protectedIds.size === 0) return incoming
  const preserved = current.filter(task => protectedIds.has(task.id))
  return [...preserved, ...incoming.filter(task => !protectedIds.has(task.id))]
    .sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt))
}

interface TaskInboxOptions {
  watchedTaskId: (kind: RunPanelKind) => number | undefined
  reconcileExploration: (tasks: FuzzingTaskSummary[], isCurrent: (taskId?: number) => boolean) => Promise<void>
  needsBackgroundRefresh: () => boolean
}

export function useBoardTaskInbox({ watchedTaskId, reconcileExploration, needsBackgroundRefresh }: TaskInboxOptions) {
  const verification = ref<VerificationTaskSummary[]>([])
  const simulation = ref<SimulationTaskSummary[]>([])
  const fuzzing = ref<FuzzingTaskSummary[]>([])
  const activeVerification = computed(() => verification.value.filter(task => isActiveTaskStatus(task.status)))
  const activeSimulation = computed(() => simulation.value.filter(task => isActiveTaskStatus(task.status)))
  const activeFuzzing = computed(() => fuzzing.value.filter(task => isActiveTaskStatus(task.status)))
  const requests = createTaskInboxRequests()
  const loading = ref(false)
  const failure = ref<ApiErrorDetails | null>(null)
  let backgroundRefresh: Promise<boolean> | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let disposed = false

  const upsert = <T extends TaskRow>(kind: RunPanelKind, target: Ref<T[]>, task: Partial<T>) => {
    if (!task.id) return
    requests.markChanged(kind, task.id)
    const next = task as T
    target.value = target.value.some(item => item.id === task.id)
      ? target.value.map(item => item.id === task.id ? { ...item, ...next } : item)
      : [next, ...target.value]
  }

  const remove = (kind: RunPanelKind, taskId: number) => {
    requests.markChanged(kind, taskId)
    if (kind === 'verification') verification.value = verification.value.filter(task => task.id !== taskId)
    else if (kind === 'simulation') simulation.value = simulation.value.filter(task => task.id !== taskId)
    else fuzzing.value = fuzzing.value.filter(task => task.id !== taskId)
  }

  // Only the latest batch may clear a read error and allow the caller to acknowledge notifications.
  const load = async ({ showLoading = true } = {}): Promise<boolean> => {
    if (disposed) return false
    const { protectedRows, isCurrent, finish } = requests.begin()
    const read = async <T extends TaskRow>(
      kind: RunPanelKind, fetch: (excludedIds: number[]) => Promise<T[]>, target: Ref<T[]>,
      reconcile?: (tasks: T[], isCurrent: (taskId?: number) => boolean) => Promise<void>
    ) => {
      const watched = watchedTaskId(kind)
      const excludedIds = watched === undefined ? [] : [watched]
      const tasks = await fetch(excludedIds)
      if (!isCurrent()) return
      const protectedIds = protectedRows[kind]
      excludedIds.forEach(id => protectedIds.add(id))
      target.value = mergeTaskSummaries(target.value, tasks, protectedIds)
      if (reconcile) {
        await reconcile(tasks, taskId => isCurrent() && (taskId === undefined || !protectedIds.has(taskId)))
      }
    }
    if (showLoading) loading.value = true
    try {
      const results = await Promise.allSettled([
        read('verification', boardApi.getTasks, verification),
        read('simulation', simulationApi.getTasks, simulation),
        read('fuzzing', excluded => fuzzingApi.getTasks(excluded, 0, explorationPageSize), fuzzing, reconcileExploration)
      ])
      if (!isCurrent()) return false
      const rejected = results.find(result => result.status === 'rejected')
      if (rejected) throw rejected.reason
      failure.value = null
      return true
    } catch (error) {
      if (!isCurrent()) return false
      console.error('Failed to load async tasks:', error)
      failure.value = errorDetails(error)
      return false
    } finally {
      if (isCurrent()) loading.value = false
      finish()
    }
  }

  const refreshInBackground = (): Promise<boolean> => {
    if (disposed) return Promise.resolve(false)
    if (backgroundRefresh) return backgroundRefresh
    const refresh = load({ showLoading: false })
    backgroundRefresh = refresh
    void refresh.finally(() => {
      if (backgroundRefresh === refresh) backgroundRefresh = null
    })
    return refresh
  }

  const startPolling = () => {
    if (disposed || timer !== undefined) return
    timer = setInterval(() => {
      if (activeVerification.value.length || activeSimulation.value.length || activeFuzzing.value.length
        || needsBackgroundRefresh()) {
        void refreshInBackground()
      }
    }, refreshIntervalMs)
  }

  onScopeDispose(() => {
    disposed = true
    requests.invalidate()
    clearInterval(timer)
  })

  return {
    verification: shallowReadonly(verification), simulation: shallowReadonly(simulation), fuzzing: shallowReadonly(fuzzing),
    activeVerification, activeSimulation, activeFuzzing,
    loading: readonly(loading), failure: readonly(failure),
    load, remove, startPolling,
    upsertVerification: (task: Partial<VerificationTaskSummary>) => upsert('verification', verification, task),
    upsertSimulation: (task: Partial<SimulationTaskSummary>) => upsert('simulation', simulation, task),
    upsertFuzzing: (task: Partial<FuzzingTaskSummary>) => upsert('fuzzing', fuzzing, task)
  }
}
