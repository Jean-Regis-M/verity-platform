import { FileUp, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { htmlToText, textToHtml } from '../lib/doc'
import { importFile, MAX_CHARS } from '../lib/files'
import { SAMPLE, useStore } from '../lib/store'
import { CopyButton } from './CopyButton'
import { Button, Card, Notice } from './ui'

const words = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0

/** Type, paste or open the text that every tool works on. It is the same document as the editor. */
export function DocumentInput({ label = 'Your text', rows = 9 }: { label?: string; rows?: number }) {
  const store = useStore()
  const [value, setValue] = useState(store.text)
  const [error, setError] = useState('')

  // Follow changes made elsewhere without disturbing what is being typed here.
  useEffect(() => {
    setValue((current) => ((current && htmlToText(textToHtml(current)) === store.text) || current === store.text ? current : store.text))
  }, [store.text])

  const change = (next: string) => {
    // typing here keeps plain paragraphs only, so keep a copy of a formatted document first
    if (/<(h\d|ul|ol|table|blockquote|strong|em)\b/.test(store.html)) store.saveSnapshot()
    setValue(next)
    store.replaceHtml(next ? textToHtml(next) : '')
  }

  async function open(file?: File) {
    if (!file) return
    try {
      const html = await importFile(file)
      if (store.text.trim()) store.saveSnapshot()
      setValue(htmlToText(html))
      store.replaceHtml(html)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Card className="mb-4">
      <label className="block">
        <span className="text-sm font-semibold">{label}</span>
        <textarea
          value={value}
          onChange={(e) => change(e.target.value)}
          rows={rows}
          spellCheck
          placeholder="Type or paste your text here"
          className="mt-2 w-full resize-y rounded-lg border border-line bg-surface p-3 font-serif text-lg leading-8"
        />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3.5 py-2 text-sm font-medium hover:bg-sunken focus-within:outline-2 focus-within:outline-accent">
          <FileUp className="size-4" aria-hidden />
          Open a file
          <input data-testid="file-upload" type="file" accept=".docx,.pdf,.txt,.md" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {!value && <Button variant="ghost" onClick={() => { setValue(htmlToText(SAMPLE)); store.replaceHtml(SAMPLE) }}>Use a sample</Button>}
        {value && <CopyButton text={value} />}
        {value && <Button variant="ghost" onClick={() => { store.saveSnapshot(); change('') }}><Trash2 className="size-4" aria-hidden />Clear</Button>}
        <span className={`ml-auto text-sm tabular-nums ${store.text.length > MAX_CHARS ? 'text-bad' : 'text-muted'}`}>
          {words(value)} words, {value.length.toLocaleString()} of {MAX_CHARS.toLocaleString()} characters
        </span>
      </div>
      <p className="mt-1 text-xs text-muted">Word, PDF, text and Markdown files are read on your device.</p>
      {error && <div className="mt-2"><Notice tone="bad">{error}</Notice></div>}
    </Card>
  )
}
