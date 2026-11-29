// Deferred scripts and the initial module graph have settled before DOMContentLoaded.
document.addEventListener('DOMContentLoaded', () => {
  const shell = document.getElementById('app-startup')
  if (!shell || shell.hasAttribute('data-entry-started')) return

  const message = document.getElementById('app-startup-message')
  const error = document.getElementById('app-entry-error')
  const reload = document.getElementById('app-startup-reload')
  if (message) message.hidden = true
  if (error) error.hidden = false
  if (reload) {
    reload.hidden = false
    reload.addEventListener('click', () => window.location.reload())
  }
}, { once: true })
