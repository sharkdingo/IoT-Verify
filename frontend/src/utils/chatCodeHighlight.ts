const grammarLoaders = {
  json: () => import('@shikijs/langs/json'),
  shellscript: () => import('@shikijs/langs/bash'),
  vue: () => import('@shikijs/langs/vue'),
  typescript: () => import('@shikijs/langs/ts'),
  javascript: () => import('@shikijs/langs/javascript'),
  tsx: () => import('@shikijs/langs/tsx'),
  css: () => import('@shikijs/langs/css'),
  html: () => import('@shikijs/langs/html'),
  python: () => import('@shikijs/langs/python'),
  go: () => import('@shikijs/langs/go'),
  rust: () => import('@shikijs/langs/rust'),
  java: () => import('@shikijs/langs/java')
}

type Grammar = keyof typeof grammarLoaders
const grammarAliases = new Map<string, Grammar>([
  ['bash', 'shellscript'], ['sh', 'shellscript'], ['shell', 'shellscript'], ['zsh', 'shellscript'],
  ['ts', 'typescript'], ['cts', 'typescript'], ['mts', 'typescript'],
  ['js', 'javascript'], ['cjs', 'javascript'], ['mjs', 'javascript'],
  ['py', 'python'], ['rs', 'rust'],
  ['html-derivative', 'vue'], ['markdown-vue', 'vue'],
  ['vue-directives', 'vue'], ['vue-interpolations', 'vue'], ['vue-sfc-style-variable-injection', 'vue']
])

export const CHAT_CODE_THEME = 'chat-code'

const createHighlighter = async () => {
  const [core, oniguruma, wasm, stream] = await Promise.all([
    import('shiki/core'),
    import('shiki/engine/oniguruma'),
    import('shiki/onig.wasm?url'),
    import('shiki-stream/vue')
  ])
  const theme = core.createCssVariablesTheme({ name: CHAT_CODE_THEME, variablePrefix: '--chat-code-' })
  theme.tokenColors?.push(
    { scope: 'string.quoted.docstring.multi.python', settings: { foreground: 'var(--chat-code-token-string)' } },
    { scope: ['constant.numeric.decimal', 'constant.language.boolean', 'meta.var.exp.ts'],
      settings: { foreground: 'var(--chat-code-token-number)' } },
    { scope: 'support.variable.property', settings: { foreground: 'var(--chat-code-token-property)' } }
  )
  const highlighter = await core.createHighlighterCore({
    engine: oniguruma.createOnigurumaEngine(async () => {
      const response = await fetch(wasm.default)
      if (!response.ok) throw new Error('Unable to load the syntax engine')
      return response.arrayBuffer()
    }),
    themes: [theme],
    langs: []
  })
  return { highlighter, renderer: stream.ShikiCachedRenderer }
}

type Highlighting = Awaited<ReturnType<typeof createHighlighter>>
let highlighterPromise: Promise<Highlighting> | undefined
const loadedGrammars = new Map<Grammar, Promise<Highlighting>>()

export async function loadChatCodeHighlight(language: string) {
  const requested = language.toLowerCase()
  const grammar = grammarAliases.get(requested) ?? requested
  const supported = Object.prototype.hasOwnProperty.call(grammarLoaders, grammar)
  const key = supported ? grammar as Grammar : 'typescript'
  const lang = supported ? requested : 'typescript'
  let ready = loadedGrammars.get(key)
  if (!ready) {
    highlighterPromise ??= createHighlighter().catch(error => {
      highlighterPromise = undefined
      throw error
    })
    ready = Promise.all([highlighterPromise, grammarLoaders[key]()]).then(async ([loaded, module]) => {
      await loaded.highlighter.loadLanguage(module.default)
      return loaded
    }).catch(error => {
      loadedGrammars.delete(key)
      throw error
    })
    loadedGrammars.set(key, ready)
  }
  return { ...await ready, lang }
}
