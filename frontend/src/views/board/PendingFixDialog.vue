<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useModalAccessibility } from '@/composables/useModalAccessibility'

const props = defineProps<{
  getOpener: () => HTMLElement | null
  isRepairVisible: () => boolean
}>()
const emit = defineEmits<{ cancel: [] }>()
const { t } = useI18n()
const cancel = () => emit('cancel')
const { setDialogRef, handleModalKeydown } = useModalAccessibility(ref(true), cancel, undefined, {
  getOpener: props.getOpener,
  shouldRestoreFocus: () => !props.isRepairVisible()
})
</script>

<template>
  <div class="iot-dialog-overlay iot-dialog-overlay--nested" @click="cancel" @keydown="handleModalKeydown">
    <div :ref="setDialogRef" class="iot-dialog iot-dialog--md" role="dialog" aria-modal="true"
      aria-labelledby="fix-loading-title" tabindex="-1" autofocus data-testid="fix-loading-dialog" @click.stop>
      <header class="iot-dialog__header">
        <h3 id="fix-loading-title" class="iot-dialog__title">{{ t('app.fixSuggestions') }}</h3>
      </header>
      <div class="iot-dialog__body iot-scroll-region">
        <p class="board-text-muted flex items-center gap-2 text-sm" role="status">
          <span class="material-symbols-outlined motion-safe:animate-spin" aria-hidden="true">progress_activity</span>
          {{ t('app.loadingBoardSurface') }}
        </p>
      </div>
      <footer class="iot-dialog__footer">
        <button type="button" class="iot-dialog-btn iot-dialog-btn--secondary" @click="cancel">
          {{ t('app.cancel') }}
        </button>
      </footer>
    </div>
  </div>
</template>
