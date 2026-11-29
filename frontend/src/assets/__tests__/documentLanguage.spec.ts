import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultLocale, i18n, setLocale, syncDocumentLanguage } from '../i18n'

/**
 * The document must declare the language it is actually rendering.
 *
 * `index.html` hardcoded `lang="en"` and nothing ever updated it, while the app's default locale is
 * `zh-CN` — so the shipped default declared English while rendering Chinese, and a screen reader applied
 * English pronunciation rules to every Chinese string. That is WCAG 3.1.1, and it affected the whole
 * product rather than one control.
 *
 * These checks exist because the defect is completely invisible on screen: nothing about the rendered
 * page looks different, so only an assertion catches a regression.
 */
describe('document language declaration', () => {
  beforeEach(() => {
    document.documentElement.lang = ''
  })

  it('declares the locale the app starts in', () => {
    syncDocumentLanguage(String(i18n.global.locale.value))
    expect(document.documentElement.lang).toBe(String(i18n.global.locale.value))
  })

  it('re-declares it whenever the language is set', () => {
    setLocale('en')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('locale')).toBe('en')

    setLocale('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(localStorage.getItem('locale')).toBe('zh-CN')
  })

  it('keeps the current language and preference until the requested catalogue is available', async () => {
    localStorage.setItem('locale', 'zh-CN')
    vi.resetModules()
    const fresh = await import('../i18n')

    await fresh.loadInitialLocale()
    expect(fresh.i18n.global.availableLocales).toContain('zh-CN')
    expect(fresh.i18n.global.availableLocales).not.toContain('en')
    const change = fresh.setLocale('en')
    expect(fresh.pendingLocale.value).toBe('en')
    expect(fresh.i18n.global.locale.value).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(localStorage.getItem('locale')).toBe('zh-CN')

    await change
    expect(fresh.pendingLocale.value).toBeNull()
    expect(fresh.i18n.global.te('app.switchToChinese', 'en')).toBe(true)
    expect(fresh.i18n.global.locale.value).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('locale')).toBe('en')
  })

  it('clears the busy state after a catalogue fails and retains the current language', async () => {
    const failure = new Error('Language catalogue unavailable')
    localStorage.setItem('locale', 'zh-CN')
    vi.resetModules()
    vi.doMock('../locales/en', () => { throw failure })
    try {
      const fresh = await import('../i18n')
      await fresh.loadInitialLocale()
      const change = fresh.setLocale('en')
      expect(fresh.pendingLocale.value).toBe('en')
      await expect(change).rejects.toMatchObject({ cause: failure })
      expect(fresh.pendingLocale.value).toBeNull()
      expect(fresh.i18n.global.locale.value).toBe('zh-CN')
      expect(document.documentElement.lang).toBe('zh-CN')
      expect(localStorage.getItem('locale')).toBe('zh-CN')
    } finally {
      vi.doUnmock('../locales/en')
    }
  })

  it('keeps the static default in step with the app default', () => {
    // If these drift, the first paint declares one language and the app renders another.
    const html = readFileSync(join(__dirname, '../../../index.html'), 'utf8')
    const declared = html.match(/<html lang="([^"]+)"/)?.[1]
    expect(declared).toBe(defaultLocale)
  })

  it('routes every language change through the single owner', () => {
    // A second writer that only persisted the choice would silently reintroduce the original defect,
    // because nothing on screen would look wrong.
    const toggle = readFileSync(
      join(__dirname, '../../components/common/LanguageToggle.vue'), 'utf8')
    expect(toggle).toContain('setLocale(')
    expect(toggle).not.toMatch(/localStorage\.setItem\('locale'/)
  })

  it('marks the switch control with the language of its own accessible name', () => {
    // Its `aria-label` is deliberately written in the language it leads to ("Switch to English" while
    // the interface is Chinese), so without `lang` a screen reader reads those words with the
    // surrounding document's rules — the one control where that is guaranteed to be wrong.
    const toggle = readFileSync(
      join(__dirname, '../../components/common/LanguageToggle.vue'), 'utf8')
    expect(toggle).toMatch(/:lang="isChinese \? 'en' : 'zh-CN'"/)
  })
})

describe('static startup recovery', () => {
  it.each([false, true])('offers reload only if the entry failed to start (started=%s)', started => {
    const html = readFileSync(join(__dirname, '../../../index.html'), 'utf8')
    const shellDocument = new DOMParser().parseFromString(html, 'text/html')
    const helper = shellDocument.querySelector('script[src="/startup.js"][defer]')
    expect(helper).not.toBeNull()
    const source = readFileSync(join(__dirname, '../../../public/startup.js'), 'utf8')
    const reload = vi.fn()
    const shell = shellDocument.querySelector('#app-startup')!
    const message = shellDocument.querySelector<HTMLParagraphElement>('#app-startup-message')!
    const error = shellDocument.querySelector<HTMLParagraphElement>('#app-entry-error')!
    const button = shellDocument.querySelector<HTMLButtonElement>('#app-startup-reload')!
    if (started) shell.setAttribute('data-entry-started', '')

    new Function('document', 'window', source)(shellDocument, { location: { reload } })
    expect(message.hidden).toBe(false)
    expect(button.hidden).toBe(true)
    shellDocument.dispatchEvent(new Event('DOMContentLoaded'))

    expect(message.hidden).toBe(!started)
    expect(error.hidden).toBe(started)
    expect(button.hidden).toBe(started)
    if (!started) {
      expect(error.getAttribute('role')).toBe('alert')
      button.click()
      expect(reload).toHaveBeenCalledOnce()
    }
  })
})
