<script setup lang="ts">
import { ref, computed, onUnmounted, shallowRef, watch } from 'vue';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons-vue';
import { useI18n } from 'vue-i18n';
import { CHAT_CODE_THEME, loadChatCodeHighlight } from '@/utils/chatCodeHighlight';

const props = defineProps<{
  source: string;
  language: string;
}>();

const copyState = ref<'idle' | 'copied' | 'failed'>('idle');
const syntax = shallowRef<Awaited<ReturnType<typeof loadChatCodeHighlight>> | null>(null);
const highlightVisible = ref(false);
const highlightKey = ref(0);
const { t } = useI18n();
let copyResetTimer: ReturnType<typeof setTimeout> | null = null;

watch(() => props.language, async (language, _, onCleanup) => {
  syntax.value = null;
  highlightVisible.value = false;
  let current = true;
  onCleanup(() => { current = false; });
  try {
    const loaded = await loadChatCodeHighlight(language);
    if (current) syntax.value = loaded;
  } catch {
    // Literal code remains readable and copyable if a syntax asset is unavailable.
  }
}, { immediate: true });

watch(() => props.source, (source, previous) => {
  // The streaming renderer only accepts appended text. Replacements need a new stream.
  if (!source.startsWith(previous)) {
    highlightVisible.value = false;
    highlightKey.value++;
  }
});

function showCopyState(state: 'copied' | 'failed') {
  copyState.value = state;
  if (copyResetTimer) clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    copyState.value = 'idle';
    copyResetTimer = null;
  }, 2000);
}

async function copyHandle() {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(props.source);
    showCopyState('copied');
  } catch {
    showCopyState('failed');
  }
}

onUnmounted(() => {
  if (copyResetTimer) clearTimeout(copyResetTimer);
});

const langLabel = computed(() => props.language?.toUpperCase() || "TEXT");
</script>

<template>
  <div class="code-block-container">
    <div class="code-header">
      <span class="lang-label">{{ langLabel }}</span>
      <button type="button" class="copy-btn" :aria-label="t('app.copy')" @click="copyHandle">
        <span v-if="copyState === 'copied'" class="copy-text" aria-live="polite">
          <CheckOutlined /> {{ t('app.copied') }}
        </span>
        <span v-else-if="copyState === 'failed'" class="copy-text" aria-live="polite">
          <CopyOutlined /> {{ t('app.copyFailed') }}
        </span>
        <span v-else class="copy-text" aria-live="polite">
          <CopyOutlined /> {{ t('app.copy') }}
        </span>
      </button>
    </div>

    <div class="code-content">
      <pre v-if="!highlightVisible" class="literal-code"><code>{{ source }}</code></pre>
      <component
        :is="syntax.renderer"
        v-if="syntax"
        :key="highlightKey"
        :highlighter="syntax.highlighter"
        :lang="syntax.lang"
        :theme="CHAT_CODE_THEME"
        :code="source"
        :style="{ background: 'var(--chat-code-background)', color: 'var(--chat-code-foreground)' }"
        @stream-start="highlightVisible = true"
      />
    </div>
  </div>
</template>

<style scoped>
.code-block-container {
  --chat-code-background: hsl(0 0% 93%);
  --chat-code-foreground: hsl(0 0% 9%);
  --chat-code-token-constant: oklch(53.18% 0.2399 256.99);
  --chat-code-token-string: oklch(51.75% 0.1453 147.65);
  --chat-code-token-comment: hsl(0 0% 40%);
  --chat-code-token-keyword: oklch(53.5% 0.2058 2.84);
  --chat-code-token-parameter: oklch(52.79% 0.1496 54.65);
  --chat-code-token-function: oklch(47.18% 0.2579 304);
  --chat-code-token-string-expression: var(--chat-code-token-string);
  --chat-code-token-punctuation: var(--chat-code-foreground);
  --chat-code-token-link: var(--chat-code-token-string);
  --chat-code-token-number: #111;
  --chat-code-token-property: var(--chat-code-token-constant);
  margin: var(--iot-space-lg) 0;
  border-radius: var(--iot-radius-action);
  overflow: hidden;
  border: 1px solid var(--border);
  background: var(--surface-muted);
  transition: border-color var(--iot-motion-fast);
}

.dark .code-block-container {
  --chat-code-background: hsl(0 0% 9%);
  --chat-code-foreground: hsl(0 0% 93%);
  --chat-code-token-constant: oklch(71.7% 0.1648 250.79);
  --chat-code-token-string: oklch(73.1% 0.2158 148.29);
  --chat-code-token-comment: hsl(0 0% 63%);
  --chat-code-token-keyword: oklch(69.36% 0.2223 3.91);
  --chat-code-token-parameter: oklch(77.21% 0.1991 64.28);
  --chat-code-token-function: oklch(69.87% 0.2037 309.51);
  --chat-code-token-number: #fff;
}

/* Header shares the application surface in both themes. */
.code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--surface-control);
  padding: var(--iot-space-xs) var(--iot-space-md);
  color: var(--text-muted);
  border-bottom: 1px solid var(--border);
  user-select: none;
}

.lang-label {
  font-size: var(--iot-font-caption);
  font-weight: 600;
  color: var(--text-muted);
}

.copy-btn {
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: var(--iot-target-min);
  min-height: var(--iot-target-min);
  font-size: var(--iot-font-caption);
  color: var(--text-muted);
  transition: color var(--iot-motion-fast);
  padding: var(--iot-space-2xs);
  border: 0;
  background: transparent;
}

.copy-btn:hover {
  color: var(--text);
}

.copy-btn:focus-visible {
  outline: 2px solid var(--accent-border);
  outline-offset: 2px;
}

.copy-text {
  display: flex;
  align-items: center;
  gap: var(--iot-space-2xs);
}

.code-content {
  overflow-x: auto;
  font-family: Consolas, Monaco, 'Andale Mono', monospace;
  font-size: var(--iot-font-control);
  line-height: 1.5;
  /* Shiki owns syntax colors; unhighlighted text follows the theme. */
  color: var(--text);
}

/* Shiki's syntax ink and background form a pair; keep the padding on that painted surface. */
:deep(pre.shiki), .literal-code {
  margin: 0;
  padding: var(--iot-space-md) var(--iot-space-lg);
}
</style>
