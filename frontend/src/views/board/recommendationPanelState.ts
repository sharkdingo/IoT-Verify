import type { InteractiveOperationStage } from '@/types/task'
import type { RecommendationAdjustmentItem, RecommendationFilteredItem } from '@/types/recommendation'
import type { ApiErrorDetails } from '@/utils/userMessage'

type RecommendationKind = 'device' | 'rule' | 'spec'

export interface RecommendationPanelState {
  requestPending: boolean
  actionLabel: string
  recommendationFailure?: ApiErrorDetails & { message: string; suggestion: string }
  applyFailures: Record<number, ApiErrorDetails & { message: string; suggestion: string; outcomeUnknown: boolean }>
  isSceneReplacementInProgress: boolean
  recommendationBatch: { running: boolean; kind: RecommendationKind } | null
  recommendationProgress: {
    elapsedSeconds: number
    stage: InteractiveOperationStage
    templateCount: number
    deviceCount: number
    ruleCount: number
    specCount: number
  }
  formatRecommendationAdjustmentItem: (item: RecommendationAdjustmentItem, context: RecommendationKind) => string
  formatRecommendationFilteredItem: (item: RecommendationFilteredItem) => string
  localizedRecommendationText: (value: unknown, fallback?: string) => string
  hasPendingRecommendationInAnotherPanel: (kind: RecommendationKind) => boolean
  isRecommendationBatchLocked: (kind: RecommendationKind) => boolean
  recommendationBatchBlockedReason: (kind: RecommendationKind) => string
}
