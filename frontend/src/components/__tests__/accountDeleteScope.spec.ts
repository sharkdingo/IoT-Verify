// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import englishMessages from '@/assets/locales/en'
import chineseMessages from '@/assets/locales/zh-CN'

/** Scene contents may be grouped, but complete deletion and irrecoverable result/history loss stay explicit. */

const englishWarning = englishMessages.app.deleteAccountDataWarning.toLowerCase()
const chineseWarning = chineseMessages.app.deleteAccountDataWarning

describe('account deletion scope', () => {
  it('states all account data is removed and names the principal artifact groups in English', () => {
    expect(englishWarning).toContain('your account and all its data')
    for (const category of [
      'scene', 'template', 'run and edit history', 'counterexample', 'ai conversation'
    ]) {
      expect(englishWarning, `the warning should name "${category}"`).toContain(category)
    }
  })

  it('states all account data is removed and names the principal artifact groups in Chinese', () => {
    expect(chineseWarning).toContain('账号及其全部数据')
    for (const category of ['场景', '模板', '运行和编辑历史', '反例', 'AI 会话']) {
      expect(chineseWarning, `警告文案应包含「${category}」`).toContain(category)
    }
  })

  it('says the loss cannot be recovered, not only that it is permanent', () => {
    expect(englishWarning).toContain('cannot be recovered')
    expect(chineseWarning).toContain('无法恢复')
  })

  it('keeps the destructive control disarmed and looking disarmed', () => {
    const dialog = readFileSync(join(__dirname, '../AccountDeleteDialog.vue'), 'utf8')

    // Disabled until both the identifier and the password are supplied.
    expect(dialog).toContain(':disabled="!canConfirm"')

    // And visibly so. `opacity: 0.58` alone left the button saturated red with its glow intact, and all three
    // reviews read it as enabled while measurement showed `disabled: true` — the control was right and its
    // appearance was not, which on an irreversible action is the worse failure.
    const disabledRule = dialog.slice(dialog.indexOf('.account-delete-confirm:disabled'))
    expect(disabledRule.slice(0, disabledRule.indexOf('}'))).toContain('box-shadow: none')

    // Desaturated to a neutral, not tinted toward the danger hue and not faded. Both of the treatments this
    // replaced were measured illegible: `opacity: 0.58` over a saturated red still read as armed, and mixing
    // danger 34% into the white surface produced a pink wash under white ink.
    const sheet = readFileSync(join(__dirname, '../../styles/dialog.css'), 'utf8')
    const shared = sheet.slice(sheet.indexOf('.iot-dialog-btn--danger:disabled'))
    expect(shared.slice(0, shared.indexOf('}'))).toContain('var(--accent-fill-disabled)')
  })

})
