/** Harper grammar checking (Apache-2.0), compiled to WebAssembly and run in a browser worker. */
import { toUtf16Offsets } from './text'

export interface Suggestion {
  id: string
  start: number
  end: number
  problem: string
  message: string
  kind: string
  replacements: { label: string; start: number; end: number; text: string }[]
}

let linter: Promise<import('harper.js').Linter> | undefined

async function getLinter() {
  linter ??= (async () => {
    const [{ WorkerLinter, createBinaryModuleFromUrl }, { binary }] = await Promise.all([import('harper.js'), import('harper.js/binary')])
    // Harper loads its 20 MB engine twice at once (page and worker). The two downloads can abort each
    // other in the browser cache, so fetch it once and hand both the same in-memory copy.
    const response = await fetch(binary.url)
    if (!response.ok) throw new Error('Could not download the grammar engine')
    const local = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'application/wasm' }))
    const instance = new WorkerLinter({ binary: createBinaryModuleFromUrl(local, 'full') })
    await instance.setup()
    return instance
  })().catch((error) => {
    linter = undefined
    throw error
  })
  return linter
}

export async function lint(text: string): Promise<Suggestion[]> {
  const lints = await (await getLinter()).lint(text, { language: 'plaintext' })
  const at = toUtf16Offsets(text)
  return lints.map((item, index) => {
    const span = item.span()
    const start = at(span.start)
    const end = at(span.end)
    const replacements = item.suggestions().map((s) => {
      const value = s.get_replacement_text()
      // SuggestionKind: 0 replace, 1 remove, 2 insert after
      if (s.kind() === 2) return { label: `insert “${value}”`, start: end, end, text: value }
      return { label: s.kind() === 1 || !value ? 'remove' : value, start, end, text: s.kind() === 1 ? '' : value }
    })
    return {
      id: `h${index}`,
      start,
      end,
      problem: item.get_problem_text(),
      message: item.message(),
      kind: item.lint_kind_pretty(),
      replacements: replacements.slice(0, 4),
    }
  })
}
