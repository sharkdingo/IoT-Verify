import type { Translate } from './portableScene'

export const requireIntegerInRange = (value: unknown, field: string, min: number, max: number, t: Translate): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(t('app.integerBetween', { field, min, max }))
  }
  return value
}
