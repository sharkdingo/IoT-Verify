import { createApp } from 'vue'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import '@fontsource/material-symbols-outlined/400.css'
import '@fontsource/material-icons-round/400.css'
import 'element-plus/theme-chalk/el-icon.css'
import 'element-plus/theme-chalk/el-message.css'
import 'element-plus/theme-chalk/el-message-box.css'
import 'element-plus/theme-chalk/el-notification.css'
import './styles/base.css'
import './style.css'
import './styles/tailwind.css'
import './styles/board.css'
import './styles/device-motion.css'
import './styles/header-controls.css'
// After tailwind, so a utility in dialog markup can still override a shared dialog rule locally.
import './styles/dialog.css'
import App from './App.vue'
import {router} from './router';
import { i18n, loadInitialLocale } from './assets/i18n'
import { initializeTheme } from '@/composables/useTheme';

initializeTheme();

async function startApp() {
  document.getElementById('app-startup')?.setAttribute('data-entry-started', '')
  const english = i18n.global.locale.value === 'en'
  const message = document.getElementById('app-startup-message')
  if (message) message.textContent = english ? 'Loading…' : '正在加载…'

  const appProps = { startupNavigationError: null as unknown }
  // Route loading starts with locale loading. App owns route errors once it mounts.
  const stopListening = router.onError(error => { appProps.startupNavigationError = error })
  const catalogue = loadInitialLocale()
  const app = createApp(App, appProps).use(router).use(i18n)
  const route = router.isReady().catch(() => undefined)
  try {
    await Promise.all([catalogue, route])
  } catch (error) {
    console.error('Could not load the initial language:', error)
    if (message) {
      message.setAttribute('role', 'alert')
      message.textContent = english ? 'Could not load IoT-Verify.' : '无法加载 IoT-Verify。'
    }
    const reload = document.getElementById('app-startup-reload')
    if (reload) {
      reload.textContent = english ? 'Reload page' : '重新加载页面'
      reload.hidden = false
      reload.addEventListener('click', () => window.location.reload())
    }
    return
  } finally {
    stopListening()
  }
  app.mount('#app')
}

void startApp()
