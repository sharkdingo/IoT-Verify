import { loadLocaleMessages } from '@/assets/i18n'

// Component fixtures render directly in either language, outside the application bootstrap.
await Promise.all([loadLocaleMessages('zh-CN'), loadLocaleMessages('en')])
