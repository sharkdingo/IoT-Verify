import { isAsyncTaskStatus, type AsyncTaskStatus, type TaskCancellationOutcome, type TaskCancellationResult } from '@/types/task'
import { RunResponseContractError, requireBoolean, requireInteger, requireRecord } from './runResponseContract'

const EXPECTED_STATUSES: Record<TaskCancellationOutcome, AsyncTaskStatus | null> = {
  ACCEPTED: 'CANCELLED',
  ALREADY_CANCELLED: 'CANCELLED',
  ALREADY_COMPLETED: 'COMPLETED',
  ALREADY_FAILED: 'FAILED',
  NO_LONGER_CANCELLABLE: null
}

export const validateTaskCancellationResult = (
  value: unknown,
  expectedTaskId: number,
  context: string
): TaskCancellationResult => {
  const result = requireRecord(value, context)
  const taskId = requireInteger(result, 'taskId', context, 1)
  if (taskId !== expectedTaskId) {
    throw new RunResponseContractError(context, 'taskId does not match the cancellation request')
  }
  const accepted = requireBoolean(result, 'cancellationAccepted', context)
  const mayStillBeStopping = requireBoolean(result, 'executionMayStillBeStopping', context)
  const outcome: unknown = result.cancellationOutcome
  if (typeof outcome !== 'string' || !Object.prototype.hasOwnProperty.call(EXPECTED_STATUSES, outcome)) {
    throw new RunResponseContractError(context, 'cancellationOutcome is invalid')
  }
  if (!isAsyncTaskStatus(result.taskStatus)) {
    throw new RunResponseContractError(context, 'taskStatus is invalid')
  }
  if (accepted !== (outcome === 'ACCEPTED')) {
    throw new RunResponseContractError(context, 'cancellationAccepted contradicts cancellationOutcome')
  }
  const expectedStatus = EXPECTED_STATUSES[outcome as TaskCancellationOutcome]
  if (expectedStatus && result.taskStatus !== expectedStatus) {
    throw new RunResponseContractError(context, 'taskStatus contradicts cancellationOutcome')
  }
  if (mayStillBeStopping && expectedStatus !== 'CANCELLED') {
    throw new RunResponseContractError(context, 'executionMayStillBeStopping contradicts cancellationOutcome')
  }
  return result as TaskCancellationResult
}
