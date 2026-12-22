import { useState } from 'react'
import type { Analysis } from '../lib/analyze'
import { compareVersions } from '../lib/compare'
import { coverage, documentMetrics, METRICS_VERSION, metricChanges, shown, type Metric } from '../lib/metrics'
import type { Paper } from '../lib/paper'
import { listVersions, type Version } from '../lib/versions'
import { Button, Card, Notice } from './ui'

const measure = (v: Version) => documentMetrics(v.paper as Paper, v.analysis, v.options)

export function Metrics({ paper, analysis, grammar, reviewed }: { paper: Paper; analysis: Analysis; grammar: boolean; reviewed: Set<string> }) {
  const [versions, setVersions] = useState<Version[]>()
  const [historyError, setHistoryError] = useState('')
  const metrics = documentMetrics(paper, analysis, { grammar }, reviewed)
  const scope = coverage(paper, analysis)

  async function history() {
    try {
      setVersions((await listVersions()).filter((v) => v.paper.name === paper.name))
      setHistoryError('')
    } catch {
      setHistoryError('Saved versions could not be read in this browser.')
    }
  }

  return (
    <Card>
      <h2 className="font-semibold">Document measures</h2>
      <p className="text-sm text-muted">
        Computed {new Date(analysis.started).toLocaleString()} with {METRICS_VERSION}. Writing and coherence scores are rule-based and have not been compared with human markers. There is no overall score.
      </p>
      <p className="mt-2 text-sm" data-testid="coverage">
        Read from the file: {scope.words.toLocaleString()} words, {scope.paragraphs} paragraphs, {scope.sections} sections. Reference list: {scope.referenceWords.toLocaleString()} words, not scored as prose. AI-signal analysis ran on {scope.analysedSections} sections
        {scope.shortSections.length > 0 && `; too short: ${scope.shortSections.join(', ')}`}.
      </p>
      <ul className="mt-3 grid gap-2 md:grid-cols-2">
        {metrics.map((m: Metric) => (
          <li key={m.id} className="rounded-lg bg-sunken p-3 text-sm" data-testid={`metric-${m.id}`}>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-medium">{m.name}</h3>
              <span className="text-lg tabular-nums">{shown(m)}</span>
            </div>
            <p className="text-muted">{m.interpretation}</p>
            <details className="mt-1">
              <summary className="cursor-pointer">How {m.name.toLowerCase()} is measured{m.evidence.length > 0 && ` (${m.evidence.length} places)`}</summary>
              <p className="mt-1">{m.definition}</p>
              <p className="mt-1 text-muted">{m.formula}</p>
              {m.evidence.length > 0 && (
                <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5" tabIndex={0} aria-label={`Evidence for ${m.name}`}>
                  {m.evidence.map((e, i) => <li key={i}><span className="font-medium">{e.where}</span>: {e.detail}</li>)}
                </ul>
              )}
            </details>
          </li>
        ))}
      </ul>

      <div className="mt-3">
        <Button onClick={history}>Show change over saved versions</Button>
        {historyError && <Notice tone="bad">{historyError}</Notice>}
        {versions && versions.length === 0 && <p className="mt-2 text-sm text-muted" role="status">No saved versions of “{paper.name}” yet.</p>}
        {versions && versions.length > 0 && <History versions={versions} now={metrics} engine={versions[versions.length - 1].engine} />}
      </div>
    </Card>
  )
}

function History({ versions, now, engine }: { versions: Version[]; now: Metric[]; engine: string }) {
  const past = versions.map((v) => ({ version: v, metrics: measure(v) }))
  const last = versions[versions.length - 1]
  const first = versions[0]
  const changes = metricChanges(past[past.length - 1].metrics, now)
  const meaning = first === last ? undefined : documentMetrics(last.paper as Paper, last.analysis, last.options, new Set(), compareVersions(first, last)).find((m) => m.id === 'semantic-preservation')
  return (
    <div role="status">
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="text-left text-muted">Each saved version, measured with {METRICS_VERSION}. A difference between analysis versions can come from the tool, not the document.</caption>
          <thead>
            <tr className="text-muted">
              <th scope="col" className="py-1 pr-3 font-medium">Measure</th>
              {past.map(({ version: v }) => <th scope="col" key={v.id} className="pr-3 font-medium">Version {v.number}, {v.saved.slice(0, 10)}, analysis {v.engine}</th>)}
              <th scope="col" className="font-medium">Now</th>
            </tr>
          </thead>
          <tbody>
            {now.map((m, i) => (
              <tr key={m.id} className="border-t border-line">
                <th scope="row" className="py-1 pr-3 font-medium">{m.name}</th>
                {past.map((p) => <td key={p.version.id} className="pr-3 tabular-nums">{shown(p.metrics[i])}</td>)}
                <td className="tabular-nums">{shown(m)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-sm font-medium">Since the last saved version (analysis {engine}):</p>
      {changes.length === 0 ? (
        <p className="text-sm text-muted">No measure changed by 2 points or more.</p>
      ) : (
        <ul className="list-disc pl-5 text-sm">
          {changes.map((c) => <li key={c.name}>{c.regression ? 'Regression: ' : 'Better: '}{c.name} {c.points > 0 ? 'rose' : 'fell'} by {Math.abs(c.points)} points.</li>)}
        </ul>
      )}
      {meaning && meaning.value !== null && <p className="mt-1 text-sm">{meaning.name} from the first to the last saved version: {shown(meaning)}. {meaning.interpretation}</p>}
    </div>
  )
}
