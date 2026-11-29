// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Model-authored explanations and adjusted values must stay visible in every recommendation panel.
const panels = [
  { kind: 'rule', component: 'RuleRecommendations', field: 'rec.reason' },
  { kind: 'device', component: 'DeviceRecommendations', field: 'rec.reason' },
  { kind: 'spec', component: 'SpecRecommendations', field: 'rec.rationale' }
].map(panel => ({
  ...panel,
  source: readFileSync(join(__dirname, `../../views/board/${panel.component}.vue`), 'utf8')
}))

describe('recommendation panel evidence', () => {
  it('routes every model-authored explanation through the locale fallback', () => {
    /*
     * The rule card printed `rec.reason` raw while the other three wrapped theirs.
     *
     * A model-authored `reason`/`rationale` is not contractually in the UI locale, so `localizedRecommendationText`
     * swaps in a translated line when it does not match. The rule card skipped that call, and once its provenance
     * line became a `v-else` shown only when `reason` was absent, a Chinese-locale user reading an English reason
     * had no localized text left in the block at all. Four hand-maintained copies, three of them right.
     */
    for (const { kind, field, source } of panels) {
      const rendered = source.split(/\r?\n/).filter(row => row.includes('{{') && row.includes(field))
      expect(rendered.length, `${kind}: expected a line rendering ${field}`).toBeGreaterThan(0)
      for (const row of rendered) {
        expect(row, `${kind}: ${field} must go through localizedRecommendationText`)
          .toContain('localizedRecommendationText')
      }
    }
  })

  it('lets every panel surface the values the server completed for the user', () => {
    /*
     * All four panels must show their adjusted items, and the specification panel did not.
     *
     * It never read `adjustedItems`, so a server-completed value arrived, passed both validators, and vanished.
     * That is the panel where it matters most: `BoardStorageController:535` passes `requireAdjustments=false` for
     * specifications alone — rule and device pass `true` — so this is precisely the case where the recommender may
     * adjust a candidate silently. The user would then apply a value the system filled in, without the "review
     * before applying" notice the other three panels show.
     */
    for (const { kind, source } of panels) {
      expect(source, `the ${kind} panel should surface its adjusted items`)
        .toContain(`data-testid="${kind}-adjusted-items"`)
    }
  })
})
