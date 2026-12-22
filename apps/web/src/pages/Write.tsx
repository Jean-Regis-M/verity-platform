import type { Editor as TiptapEditor } from '@tiptap/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CopyButton } from '../components/CopyButton'
import { Editor, type Mark } from '../components/Editor'
import { Badge, Button, Card, Empty, Notice, PageTitle, Stat } from '../components/ui'
import { api, fixOffsets, type Finding, type Readability } from '../lib/api'
import { applyToEditor } from '../lib/doc'
import { MAX_CHARS } from '../lib/files'
import { lint, type Suggestion } from '../lib/harper'
import { compareToProfile } from '../lib/profile'
import { SAMPLE, useStore } from '../lib/store'

export default function Write() {
  const store = useStore()
  const editor = useRef<TiptapEditor>(null)
  const onReady = useCallback((e: TiptapEditor) => void (editor.current = e), [])
  const [tab, setTab] = useState<'grammar' | 'style'>('grammar')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [checking, setChecking] = useState(false)
  const [grammarError, setGrammarError] = useState('')
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<string>()
  const [report, setReport] = useState<{ readability: Readability; findings: Finding[]; text: string }>()
  const [styleState, setStyleState] = useState<{ busy?: boolean; error?: string; slow?: boolean }>({})

  // Local grammar check, debounced; stale results are discarded.
  useEffect(() => {
    let stale = false
    const timer = setTimeout(async () => {
      if (!store.text.trim()) return setSuggestions([])
      setChecking(true)
      try {
        const found = await lint(store.text)
        if (!stale) {
          setSuggestions(found)
          setGrammarError('')
        }
      } catch {
        if (!stale) setGrammarError('The in-browser grammar checker could not start. Your browser may block WebAssembly.')
      } finally {
        if (!stale) setChecking(false)
      }
    }, 350)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [store.text])

  const ignoreKey = (s: Suggestion) => `${s.kind}|${s.problem}|${s.message}`
  const visible = useMemo(() => suggestions.filter((s) => !dismissed.has(ignoreKey(s))), [suggestions, dismissed])
  const findings = report && report.text === store.text ? report.findings : []

  const marks: Mark[] = useMemo(
    () =>
      tab === 'grammar'
        ? visible.map((s) => ({ id: s.id, start: s.start, end: s.end, className: s.kind === 'Spelling' ? 'hl-spelling' : 'hl-grammar' }))
        : findings.map((f, i) => ({ id: `f${i}`, start: f.start, end: f.end, className: 'hl-style' })),
    [tab, visible, findings],
  )

  async function analyse() {
    const text = store.text
    setStyleState({ busy: true })
    try {
      const result = await api<{ readability: Readability; findings: Finding[] }>(
        '/v1/writing/analyze',
        { text },
        { slow: () => setStyleState({ busy: true, slow: true }) },
      )
      setReport({ ...result, findings: fixOffsets(text, result.findings), text })
      setStyleState({})
    } catch (e) {
      setStyleState({ error: (e as Error).message })
    }
  }

  const drift = store.profile && store.text.length > 200 ? compareToProfile(store.profile, store.text) : []

  return (
    <>
      <PageTitle title="Writing workspace">
        Grammar and spelling are checked on your device as you type. Style analysis runs on the VERITY server.
      </PageTitle>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <Editor marks={marks} focus={focus} onMarkClick={setFocus} onReady={onReady} />
          {store.text && (
            <div className="mt-2 flex justify-end">
              <CopyButton text={store.text} label="Copy whole document" variant="primary" />
            </div>
          )}
          {!store.text && (
            <Button variant="ghost" className="mt-2" onClick={() => store.replaceHtml(SAMPLE)}>
              Load a sample document
            </Button>
          )}
        </div>
        <aside className="space-y-3" aria-label="Writing suggestions">
          <div role="tablist" className="flex gap-1 rounded-lg bg-sunken p-1">
            {(['grammar', 'style'] as const).map((name) => (
              <button
                key={name}
                role="tab"
                aria-selected={tab === name}
                onClick={() => { setTab(name); setFocus(undefined) }}
                className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === name ? 'bg-surface shadow-sm' : 'text-muted'}`}
              >
                {name === 'grammar' ? `Grammar (${visible.length})` : 'Style and clarity'}
              </button>
            ))}
          </div>

          {tab === 'grammar' && (
            <div className="space-y-2 lg:max-h-[70vh] lg:overflow-y-auto" data-testid="grammar-list">
              {grammarError && <Notice tone="bad">{grammarError}</Notice>}
              {!visible.length && !grammarError && (
                <Empty title={checking ? 'Checking…' : store.text ? 'No issues found' : 'Nothing to check yet'}>
                  Spelling, grammar and punctuation suggestions appear here.
                </Empty>
              )}
              {visible.map((s) => (
                <Card key={s.id + s.start} className={focus === s.id ? 'ring-2 ring-accent' : ''}>
                  <div onClick={() => setFocus(s.id)}>
                    <Badge tone={s.kind === 'Spelling' ? 'bad' : 'info'}>{s.kind}</Badge>
                    <p className="mt-1.5 font-serif">“{s.problem}”</p>
                    <p className="text-sm text-muted">{s.message}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {s.replacements.map((r, i) => (
                      <Button
                        key={i}
                        variant="primary"
                        onClick={() => editor.current && applyToEditor(editor.current, [{ start: r.start, end: r.end, replacement: r.text }])}
                      >
                        {r.label}
                      </Button>
                    ))}
                    <Button variant="ghost" onClick={() => setDismissed(new Set(dismissed).add(ignoreKey(s)))}>
                      Ignore
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {tab === 'style' && (
            <div className="space-y-2">
              <Button variant="primary" className="w-full" busy={styleState.busy} disabled={!store.text.trim() || store.text.length > MAX_CHARS} onClick={analyse}>
                Analyse style and readability
              </Button>
              {styleState.slow && <Notice>The free server is waking up. This can take up to a minute.</Notice>}
              {styleState.error && <Notice tone="bad">{styleState.error}</Notice>}
              {report && report.text !== store.text && <Notice tone="warn">The text changed. Analyse again for current results.</Notice>}
              {report && report.text === store.text && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <Stat label="Reading ease (Flesch)" value={report.readability.flesch_reading_ease} hint="Higher is easier; 30 to 50 is typical for academic prose." />
                    <Stat label="Grade level" value={report.readability.flesch_kincaid_grade} />
                    <Stat label="Words per sentence" value={report.readability.mean_sentence_length} />
                    <Stat label="Sentences" value={report.readability.sentences} />
                  </div>
                  {!report.findings.length && <Empty title="No patterns flagged" />}
                  <div className="space-y-2 lg:max-h-[50vh] lg:overflow-y-auto">
                    {report.findings.map((f, i) => (
                      <Card key={i} className={focus === `f${i}` ? 'ring-2 ring-accent' : ''}>
                        <button type="button" className="w-full text-left" onClick={() => setFocus(`f${i}`)}>
                          <Badge tone={f.severity === 'warning' ? 'warn' : 'info'}>{f.kind.replace(/-/g, ' ')}</Badge>
                          <p className="mt-1.5 line-clamp-2 font-serif">“{f.passage}”</p>
                          <p className="text-sm">{f.problem}</p>
                          <p className="text-sm text-muted">{f.suggestion}</p>
                        </button>
                      </Card>
                    ))}
                  </div>
                </>
              )}
              {drift.length > 0 && (
                <Card>
                  <h2 className="text-sm font-semibold">Different from your writing profile</h2>
                  <ul className="mt-1 text-sm text-muted">
                    {drift.map((d) => (
                      <li key={d.name}>{d.name}: {d.current} here, usually {d.usual}</li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )}
        </aside>
      </div>
    </>
  )
}
