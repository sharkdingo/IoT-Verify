import { createI18n } from 'vue-i18n'
import { readonly, ref } from 'vue'

const catalogues = {
    'zh-CN': () => import('./locales/zh-CN'),
    en: () => import('./locales/en')
}
type AppLocale = keyof typeof catalogues
type Catalogue = typeof import('./locales/en').default

export const defaultLocale = 'zh-CN'
const fallbackLocale = 'en'
const storedLocale = typeof localStorage === 'undefined' ? null : localStorage.getItem('locale')
const initialLocale = !storedLocale || storedLocale === defaultLocale ? defaultLocale : fallbackLocale

export const i18n = createI18n({
    legacy: false,
    locale: initialLocale,
    fallbackLocale,
    messages: {} as Partial<Record<AppLocale, Catalogue>>
})

// Screen readers use the document language, which must follow the active locale.
export const syncDocumentLanguage = (locale: string) => {
    if (typeof document === 'undefined') return
    document.documentElement.lang = locale
}

syncDocumentLanguage(initialLocale)

export const loadLocaleMessages = async (locale: AppLocale) => {
    if (i18n.global.availableLocales.includes(locale)) return
    const { default: messages } = await catalogues[locale]()
    i18n.global.setLocaleMessage(locale, messages)
}

export const loadInitialLocale = () => loadLocaleMessages(initialLocale)

let languageChange = 0
const changingLocale = ref<AppLocale | null>(null)
export const pendingLocale = readonly(changingLocale)

export const setLocale = async (locale: AppLocale) => {
    const change = ++languageChange
    changingLocale.value = i18n.global.availableLocales.includes(locale) ? null : locale
    try {
        if (changingLocale.value) await loadLocaleMessages(locale)
        if (change !== languageChange) return
        // Update the interface only after its translations are available.
        localStorage.setItem('locale', locale)
        syncDocumentLanguage(locale)
        i18n.global.locale.value = locale
    } finally {
        if (change === languageChange) changingLocale.value = null
    }
}

export default i18n
