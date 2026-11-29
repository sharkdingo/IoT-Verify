<script setup lang="ts">
import { computed, h } from 'vue';
import { Fragment, jsx } from 'vue/jsx-runtime';
import { toJsxRuntime, type Jsx } from 'hast-util-to-jsx-runtime';
import { unified } from 'unified';
import CodeBlock from '@/components/CodeBlock.vue';
import 'katex/dist/katex.min.css';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import remarkMath from 'remark-math';
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly';
import remarkCjkFriendlyStrikethrough from 'remark-cjk-friendly-gfm-strikethrough/parseOnly';
import rehypeKatex from 'rehype-katex';
import { safeMarkdownPlugin } from '@/utils/safeMarkdown';
import { remarkLatexMath } from '@/utils/remarkLatexMath';
import { remarkLiteralCode } from '@/utils/remarkLiteralCode';

const props = defineProps<{
  source: string;
}>();

const processor = unified()
  .use(remarkParse).use(remarkGfm)
  .use(remarkMath).use(remarkLatexMath).use(remarkLiteralCode)
  .use(remarkCjkFriendly).use(remarkCjkFriendlyStrikethrough)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeKatex).use(safeMarkdownPlugin);

type Element = ReturnType<typeof processor.runSync>['children'][number];
const MarkdownCode = ({ node }: { node: Element }) => {
  const code = node.type === 'element' ? node.children[0] : undefined;
  if (code?.type !== 'element' || code.tagName !== 'code') return h('pre');
  const classNames = code.properties.className;
  const languageClass = Array.isArray(classNames)
    ? classNames.find(name => typeof name === 'string' && name.startsWith('language-'))
    : undefined;
  const language = typeof languageClass === 'string' ? languageClass.slice('language-'.length) : '';
  const source = code.children.map(child => child.type === 'text' ? child.value : '').join('').replace(/\n$/, '');
  return source ? h(CodeBlock, { source, language }) : null;
};
MarkdownCode.inheritAttrs = false;

const renderNode: Jsx = (type, attributes, key) => {
  if (type === MarkdownCode) delete attributes.children;
  return (jsx as Jsx)(type, attributes, key);
};

const rendered = computed(() => {
  const tree = processor.runSync(processor.parse(props.source), props.source);
  return toJsxRuntime(tree, {
    Fragment, jsx: renderNode, jsxs: renderNode,
    components: { pre: MarkdownCode },
    passNode: true
  });
});
</script>

<template>
  <component :is="rendered" />
</template>

<style scoped>
:deep(.markdown-image-alt) {
  /* `--chat-muted` is the token `ChatView` actually declares. This read `--chat-text-muted`, which is
     defined nowhere — a name that never existed, held up by its own fallback. It happened to render the
     right colour because `--chat-muted` resolves to `var(--text-muted)` too, so the typo was invisible;
     it would have surfaced the first time the chat panel's muted tone diverged from the page's. */
  color: var(--chat-muted);
  font-style: italic;
}
</style>
