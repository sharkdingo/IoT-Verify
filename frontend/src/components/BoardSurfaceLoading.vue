<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineOptions({ inheritAttrs: false })
defineProps<{ failed?: boolean }>()
const { t } = useI18n()
</script>

<template>
  <p v-if="failed" class="board-surface-warning board-text-warning m-3 rounded-md px-3 py-2 text-sm" role="alert">
    {{ t('app.boardSurfaceLoadFailed') }}
  </p>
  <p v-else class="board-text-muted m-3 flex items-center gap-2 text-sm" role="status">
    <span class="material-symbols-outlined motion-safe:animate-spin" aria-hidden="true">progress_activity</span>
    {{ t('app.loadingBoardSurface') }}
  </p>
</template>
