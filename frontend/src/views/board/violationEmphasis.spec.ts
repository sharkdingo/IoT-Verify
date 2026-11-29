import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import postcss from 'postcss'

/**
 * Arriving at the violating step must change the canvas, not only the rail.
 *
 * The rail marked the step with a ring and an 11px label from the start of playback, but during playback
 * the eye is on the canvas — and reaching the violating state changed nothing there: autoplay simply
 * stopped on the last state. The run's whole purpose arrived in silence.
 *
 * Measured in a browser on `acceptance-demo-scene.json`: step 0 → 0 emphasised nodes, step 1 →
 * 1 (`camera_1`, the device the violated specification binds), returning to step 0 → 0 again.
 */
describe('violation emphasis reaches the canvas', () => {
  const root = process.cwd()
  const board = readFileSync(join(root, 'src/views/Board.vue'), 'utf8')
  const css = readFileSync(join(root, 'src/styles/board.css'), 'utf8')

  it('shows the playback header chip for a counterexample, not only an exploration finding', () => {
    // The chip hand-rolled its own predicate against `activeFuzzingFinding.firstViolationStep`, so it
    // appeared for a fuzz finding and never for a verification counterexample — while the rail directly
    // beneath it marked that very step. Two surfaces in the same header, one step apart, disagreeing about
    // whether the step the user is standing on is the violation.
    //
    // The helper is a strict superset of the old test: it returns the fuzz wording when a finding is
    // active, the safety word otherwise, and the cycle word inside a liveness loop.
    expect(board, 'the chip reads the one owner of "does this step carry a violation word"')
      .toMatch(/v-if="traceStateViolationLabel\(activePlaybackStateIndex\)"/)
    expect(board, 'and prints what that helper returns rather than a hardcoded fuzz string')
      .toMatch(/\{\{ traceStateViolationLabel\(activePlaybackStateIndex\) \}\}/)
    // The finding-only predicate must be gone, not merely supplemented: leaving it would keep two owners.
    expect(board, 'no second, finding-only violation predicate remains in the header')
      .not.toContain('activePlaybackStateIndex === activeFuzzingFinding.firstViolationStep')
    // The old testid named exploration only; the chip is now kind-agnostic, so the id must be too. A
    // stale selector elsewhere would address a control that no longer exists.
    expect(board, 'the testid no longer claims the chip is exploration-only')
      .not.toContain('data-testid="fuzzing-timeline-first-violation"')
    expect(board).toContain('data-testid="trace-timeline-violation-chip"')
  })

  it('keeps the ring under reduced motion while dropping the arrival flash', () => {
    // Reduced motion may remove animation, never information: the ring states "this is the violating
    // step", so only the flash is suppressed.
    expect(css).toContain('.iot-board .device-node.device-at-violation')
    expect(css, 'the persistent statement is an outline, not an animation')
      .toMatch(/\.device-node\.device-at-violation\s*\{[^}]*outline:\s*3px solid var\(--danger-fill\)/)
    let flashSuppressed = false
    postcss.parse(css).walkAtRules('media', media => {
      if (!media.params.includes('prefers-reduced-motion: reduce')) return
      media.walkRules(rule => {
        const selectors = rule.selectors.map(selector => selector.replace(/\/\*[\s\S]*?\*\//g, '').trim())
        if (!selectors.includes('.iot-board .device-node.device-at-violation')) return
        rule.walkDecls('animation', declaration => {
          if (declaration.value === 'none' && declaration.important) flashSuppressed = true
        })
      })
    })
    expect(flashSuppressed, 'the flash must be suppressed throughout the reduced-motion block').toBe(true)
  })

})
