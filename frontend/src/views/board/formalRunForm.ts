import type { AttackScenarioMode } from '@/types/attackScenario'

export interface AttackRunForm {
  isAttack: boolean
  attackMode: AttackScenarioMode
  attackBudget: number
  selectedAttackPointKeys: string[]
}

export interface VerificationRunForm extends AttackRunForm {
  enablePrivacy: boolean
  isAsync: boolean
}

export interface SimulationRunForm extends VerificationRunForm {
  steps: number
  saveToHistory: boolean
}

export interface WatchedTaskProgress {
  taskId: number | null
  progress: number
  statusKey: string
}

export const SIMULATION_STEPS_MIN = 1
export const SIMULATION_STEPS_MAX = 100
