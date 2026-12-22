/** Save a version of a document, then verify a later one against it. */
import { FileDown, History, Save, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Analysis, Options } from '../lib/analyze'
import { compareVersions, similarityOfVersions, type Comparison, type Status } from '../lib/compare'
import type { Paper } from '../lib/paper'
import { paperReport, reportPdf } from '../lib/paperReport'
import { download, reportDocx, reportHtml, type Report } from '../lib/report'
import { verificationReport } from '../lib/verificationReport'
import { deleteDocument, listVersions, saveVersion, snapshot, type Version } from '../lib/versions'
import { Badge, Button, Card, Notice, type Tone } from './ui'

const STATUS: Record<Status, Tone> = {
  'Verified improvement': 'good',
  'Partial improvement': 'warn',
  'No material improvement detected': 'info',
  'Regression detected': 'bad',
  Inconclusive: 'info',
}
const DIRECTION: Record<string, Tone> = { better: 'good', worse: 'bad', same: 'info', 'not comparable': 'warn' }

const name = (v: Version) => `${v.paper.name}, version ${v.number} (${new Date(v.saved).toLocaleString()})`

/** `paper` and `analysis` are the document now on screen; without them only the saved versions are listed. */
export function Versions({ paper, analysis, options }: { paper?: Paper; analysis?: Analysis; options: Options }) {
  const [saved, setSaved] = useState<Version[]>([])
  const [current, setCurrent] = useState<Version>()
  const [chosen, setChosen] = useState<string>()
  const [savedId, setSavedId] = useState('')
  const [error, setError] = useState('')

  const refresh = () => listVersions().then(setSaved).catch(() => setError('This browser does not allow versions to be saved. Private windows often block it.'))
  useEffect(() => {
    void refresh()
  }, [])

  useEffect(() => {
    setCurrent(undefined)
    setSavedId('')
    setChosen(undefined)
    if (paper && analysis) void snapshot(paper, analysis, options).then(setCurrent)
    // the options are those of the run that produced this analysis
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis])

  const others = saved.filter((v) => v.id !== savedId)
  const likely = useMemo(() => {
    if (!current) return undefined
    const scored = others.map((v) => ({ v, score: similarityOfVersions(v, current) })).filter((x) => x.score >= 0.2)
    // the latest saved version of the closest document
    const best = scored.sort((x, y) => y.score - x.score)[0]?.v
    return best && others.filter((v) => v.documentId === best.documentId).at(-1)
  }, [current, saved, savedId])
  const earlier = others.find((v) => v.id === (chosen ?? likely?.id))
  const comparison = useMemo(() => (earlier && current ? compareVersions(earlier, current) : undefined), [earlier, current])

  async function save() {
    if (!paper || !analysis) return
    setError('')
    try {
      const version = await snapshot(paper, analysis, options, earlier, saved)
      await saveVersion(version)
      // keep comparing with the version chosen before saving
      setChosen(earlier?.id ?? '')
      setSavedId(version.id)
      await refresh()
    } catch {
      setError('The version could not be saved. The browser may be out of space or blocking storage.')
    }
  }

  async function remove(documentId: string, title: string) {
    if (!window.confirm(`Delete every saved version of “${title}” from this browser? This cannot be undone.`)) return
    await deleteDocument(documentId)
    setSavedId('')
    await refresh()
  }

  async function get(report: () => Report, file: string, format: 'pdf' | 'docx' | 'html') {
    try {
      const built = report()
      download(format === 'pdf' ? await reportPdf(built) : format === 'docx' ? await reportDocx(built) : new Blob([reportHtml(built)], { type: 'text/html' }), `${file}.${format}`)
    } catch {
      setError('The report could not be created. Try another format.')
    }
  }

  const documents = [...new Set(saved.map((v) => v.documentId))].map((id) => saved.filter((v) => v.documentId === id))
  if (!current && !saved.length) return null

  return (
    <Card>
      <div data-testid="versions">
        <h2 className="flex items-center gap-2 font-semibold">
          <History className="size-4" aria-hidden />
          Revision verification
        </h2>
        <p className="text-sm text-muted">
          Save this version, revise your document, then upload and analyse the new file. VERITY compares the two and says what improved, what got worse and what is still open. Saved versions stay in this browser.
        </p>
        {error && <div className="mt-2"><Notice tone="bad">{error}</Notice></div>}

        {current && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={save} disabled={!!savedId}>
              <Save className="size-4" aria-hidden />
              {savedId ? 'Version saved' : earlier ? `Save as a revision of ${earlier.paper.name}` : 'Save this version'}
            </Button>
            {others.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                Compare with
                <select value={chosen ?? likely?.id ?? ''} onChange={(e) => setChosen(e.target.value)} className="max-w-xs rounded-md border border-line bg-surface px-2 py-1">
                  <option value="">Nothing</option>
                  {others.map((v) => <option key={v.id} value={v.id}>{name(v)}</option>)}
                </select>
              </label>
            )}
          </div>
        )}

        {comparison && earlier && current && (
          <Result
            comparison={comparison}
            get={(format) => {
              const after = { ...current, number: earlier.number + 1 }
              if (format === 'json') download(new Blob([JSON.stringify({ earlier, later: after, comparison }, null, 2)], { type: 'application/json' }), 'verity-verification.json')
              else void get(() => verificationReport(earlier, after, comparison), 'verity-verification', format)
            }}
          />
        )}

        {documents.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium">Saved versions ({saved.length})</summary>
            {documents.map((versions) => (
              <div key={versions[0].documentId} className="mt-2 rounded-lg bg-sunken p-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <strong className="break-all">{versions[0].paper.name}</strong>
                  <Button variant="ghost" onClick={() => remove(versions[0].documentId, versions[0].paper.name)}>
                    <Trash2 className="size-4" aria-hidden />
                    Delete
                  </Button>
                </div>
                <ul>
                  {versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center gap-2 py-0.5">
                      <span>Version {v.number}, {new Date(v.saved).toLocaleString()}, {v.paper.words.toLocaleString()} words, {v.analysis.findings.length} findings</span>
                      <button type="button" className="text-accent underline" onClick={() => get(() => paperReport(v.paper, v.analysis), `verity-version-${v.number}`, 'pdf')}>Report (PDF)</button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        )}
      </div>
    </Card>
  )
}

function Result({ comparison: c, get }: { comparison: Comparison; get: (format: 'pdf' | 'docx' | 'html' | 'json') => void }) {
  const lists = [
    ['Resolved', c.findings.resolved],
    ['Gone because the passage was removed', c.findings.removed],
    ['Still open', c.findings.remaining],
    ['New in this version', c.findings.introduced],
  ] as const
  return (
    <div className="mt-4 space-y-3" data-testid="verification">
      <Notice tone={STATUS[c.status]}>
        <strong className="text-base">{c.status}</strong>
        <ul className="list-disc pl-5">{c.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      </Notice>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-muted">
              <th className="py-1 pr-3 font-medium">Measure</th>
              <th className="pr-3 font-medium">Earlier</th>
              <th className="pr-3 font-medium">Now</th>
              <th className="pr-3 font-medium">Change</th>
              <th className="font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {c.measures.map((m) => (
              <tr key={m.name} className="border-t border-line">
                <td className="py-1.5 pr-3" title={m.meaning}>{m.name}<span className="block text-xs text-muted">{m.meaning}</span></td>
                <td className="pr-3 tabular-nums">{m.before}</td>
                <td className="pr-3 tabular-nums">{m.after}</td>
                <td className="pr-3 tabular-nums">{m.change}</td>
                <td><Badge tone={DIRECTION[m.direction]}>{m.direction}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {c.concerns.length > 0 && (
        <Notice tone="warn">
          <strong>Check these before you rely on the result</strong>
          <ul className="list-disc break-words pl-5">{c.concerns.map((x) => <li key={x}>{x}</li>)}</ul>
        </Notice>
      )}

      {c.meaning.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Paragraphs whose claims changed ({c.meaning.length})</summary>
          <ul className="mt-2 space-y-2">
            {c.meaning.slice(0, 50).map((m, i) => (
              <li key={i} className="rounded-lg bg-sunken p-2 text-sm">
                <p className="text-xs text-muted">{m.where}: {m.changes}</p>
                <p className="mt-1 rounded bg-bad-soft p-1 font-serif">{m.before}</p>
                <p className="mt-1 rounded bg-good-soft p-1 font-serif">{m.after}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {c.wording.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Wording to read ({c.wording.length})</summary>
          <p className="mt-1 text-sm text-muted">No protected claim changed here, but words were replaced or moved. Check that each still says what you meant.</p>
          <ul className="mt-2 space-y-2">
            {c.wording.slice(0, 50).map((m, i) => (
              <li key={i} className="rounded-lg bg-sunken p-2 text-sm">
                <p className="text-xs text-muted">{m.where}: {m.changes}</p>
                <p className="mt-1 font-serif">{m.before}</p>
                <p className="mt-1 font-serif">{m.after}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {lists.map(([title, findings]) => (
        <details key={title}>
          <summary className="cursor-pointer text-sm font-medium">{title} ({findings.length})</summary>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {findings.slice(0, 100).map((f) => <li key={f.id}><span className="text-muted">{f.category}, {f.section}:</span> {f.excerpt && `“${f.excerpt}” `}{f.explanation}</li>)}
          </ul>
          {findings.length > 100 && <p className="text-sm text-muted">The downloads list all {findings.length}.</p>}
        </details>
      ))}

      <p className="text-xs text-muted">{c.paragraphs.unchanged} paragraphs unchanged, {c.paragraphs.revised} revised, {c.paragraphs.removed} removed, {c.paragraphs.added} added. {c.notes.join(' ')}</p>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-medium">Verification report</span>
        <Button variant="primary" onClick={() => get('pdf')}><FileDown className="size-4" aria-hidden />PDF</Button>
        <Button onClick={() => get('docx')}>Word</Button>
        <Button onClick={() => get('html')}>Web page</Button>
        <Button onClick={() => get('json')}>JSON</Button>
      </div>
    </div>
  )
}
