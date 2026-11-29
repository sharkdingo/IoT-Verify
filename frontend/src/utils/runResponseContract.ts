export const RUN_RESPONSE_INCOMPLETE_CODE = 'RUN_RESPONSE_INCOMPLETE'

export class RunResponseContractError extends Error {
  readonly code = RUN_RESPONSE_INCOMPLETE_CODE

  constructor(context: string, detail: string) {
    super(`${context} returned an incomplete run result: ${detail}`)
    this.name = 'RunResponseContractError'
  }
}

export const requireRecord = (value: unknown, context: string, field = 'result'): Record<string, any> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new RunResponseContractError(context, `${field} must be an object`)
  }
  return value as Record<string, any>
}

export const requireBoolean = (value: Record<string, any>, field: string, context: string): boolean => {
  if (typeof value[field] !== 'boolean') {
    throw new RunResponseContractError(context, `${field} must be boolean`)
  }
  return value[field]
}

export const requireInteger = (
  value: Record<string, any>,
  field: string,
  context: string,
  min = 0
): number => {
  if (!Number.isSafeInteger(value[field]) || value[field] < min) {
    throw new RunResponseContractError(context, `${field} must be an integer >= ${min}`)
  }
  return value[field]
}
