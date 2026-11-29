import type { RunPanelKind } from './runPresentation'

export const createTaskInboxRequests = () => {
  let pending: Record<RunPanelKind, Set<number>> | null = null

  return {
    begin() {
      const protectedRows = {
        verification: new Set<number>(),
        simulation: new Set<number>(),
        fuzzing: new Set<number>()
      }
      pending = protectedRows
      const isCurrent = () => pending === protectedRows
      return {
        protectedRows,
        isCurrent,
        finish: () => {
          if (isCurrent()) pending = null
        }
      }
    },
    // A later task receipt owns only its row. For dismissal that row is now absent.
    markChanged(kind: RunPanelKind, taskId: number) {
      pending?.[kind].add(taskId)
    },
    invalidate() {
      pending = null
    }
  }
}
