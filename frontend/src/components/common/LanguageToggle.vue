<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { pendingLocale, setLocale } from '@/assets/i18n'
import HintTooltip from '@/components/common/HintTooltip.vue'

withDefaults(defineProps<{
  compact?: boolean
}>(), {
  compact: false
})

const { t, locale } = useI18n()
const changing = computed(() => pendingLocale.value !== null)
const failed = ref(false)
watch(locale, () => { failed.value = false })

// Show both choices and mark the current locale without changing the button width.
const isChinese = computed(() => locale.value === 'zh-CN')

// The accessible name states the destination in its own language.
const switchTargetDescription = computed(() =>
  locale.value === 'zh-CN' ? t('app.switchToEnglish') : t('app.switchToChinese'))

// setLocale owns persistence and the document language.
const toggleLocale = async () => {
  if (changing.value) return
  failed.value = false
  try {
    await setLocale(locale.value === 'zh-CN' ? 'en' : 'zh-CN')
  } catch (error) {
    console.error('Could not change the language:', error)
    failed.value = true
  }
}
</script>

<template>
  <div class="language-preference">
    <HintTooltip :content="changing ? t('app.loadingLanguage') : switchTargetDescription">
      <button
        type="button"
        class="header-preference language-toggle"
        :class="{ 'language-toggle--compact': compact }"
        :aria-label="switchTargetDescription"
        :aria-busy="changing ? 'true' : undefined"
        :aria-disabled="changing ? 'true' : undefined"
        :lang="isChinese ? 'en' : 'zh-CN'"
        @click="toggleLocale"
      >
        <span v-if="changing" class="language-toggle__spinner" aria-hidden="true"></span>
        <span v-else class="material-symbols-outlined language-toggle__icon" aria-hidden="true">language</span>
        <!-- aria-label already names the destination in a full sentence. -->
        <span class="language-toggle__label" aria-hidden="true">
          <span :class="['language-toggle__side', { 'language-toggle__side--active': isChinese }]">中</span>
          <span class="language-toggle__divider">·</span>
          <span :class="['language-toggle__side', { 'language-toggle__side--active': !isChinese }]">EN</span>
        </span>
      </button>
    </HintTooltip>
    <span role="status" class="language-preference__status">{{ changing ? t('app.loadingLanguage') : '' }}</span>
    <p v-if="failed" class="language-preference__error" role="alert">{{ t('app.languageLoadFailed') }}</p>
  </div>
</template>
