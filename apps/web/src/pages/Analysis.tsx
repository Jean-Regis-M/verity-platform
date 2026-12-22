import { useState } from 'react'
import { DocumentInput } from '../components/DocumentInput'
import { ReportDownload } from '../components/ReportDownload'
import { useAutoRun } from '../lib/autorun'
import { Badge, Button, Card, Empty, Notice, PageTitle, type Tone } from '../components/ui'
import { api, type DetectionResult } from '../lib/api'
import { MAX_CHARS } from '../lib/files'
import { ml } from '../lib/ml'
import { detectionReport } from '../lib/report'
import { useStore } from '../lib/store'
import { toUtf16Offsets } from '../lib/text'
import { DETECTOR_STATUS, DETECTOR_STATUS_DETAIL, STRENGTH } from '../lib/detectorStatus'

const TONE: Record<string, Tone> = { elevated: 'warn', mixed: 'info', 'no-strong-signal': 'good' }
const NAMES: Record<string, string> = {
  stylometry: 'Writing-style statistics',
  'fast-detectgpt': 'Fast-DetectGPT curvature',
  perplexity: 'Language-model perplexity',
}

export default function Analysis() {
  const store = useStore()
  const [useModel, setUseModel] = useState(false)
  const [state, setState] = useState<{ busy?: string; error?: string; warning?: string }>({})
  const [result, setResult] = useState<DetectionResult & { text: string }>()
  const current = result && result.text === store.text ? result : undefined

  async function run() {
    const text = store.text
    setState({ busy: 'Analysing' })
    let scores: Record<string, number> = {}
    let warning: string | undefined
    if (useModel) {
      try {
        setState({ busy: 'Loading the language model (about 85 MB on first use)' })
        scores = await ml.detect(text, (busy) => setState({ busy }))
      } catch (e) {
        warning = `The in-browser model could not run, so only the server detector was used. ${(e as Error).message}`
      }
    }
    try {
      const data = await api<DetectionResult>(
        '/v1/ai-detection/check',
        { text, browser_scores: scores },
        { slow: () => setState({ busy: 'The free server is waking up' }) },
      )
      const at = toUtf16Offsets(text)
      setResult({ ...data, sections: data.sections.map((s) => ({ ...s, start: at(s.start), end: at(s.end) })), text })
      setState({ warning })
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  useAutoRun(run)

  const a = current?.assessment
  return (
    <>
      <PageTitle title="AI-content detector">
        Statistical signals associated with machine-generated English. These are probabilistic, can be wrong in both directions, and are never
        proof of authorship or misconduct.
      </PageTitle>
      <DocumentInput label="Text to analyse" />
      <Card>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={useModel} onChange={(e) => setUseModel(e.target.checked)} />
          <span>
            <strong>Also run the language-model detectors on this device.</strong> Downloads about 85 MB once. Adds two independent signals;
            your text is not sent anywhere extra.
          </span>
        </label>
        <Button variant="primary" className="mt-3" busy={!!state.busy} disabled={!store.text.trim() || store.text.length > MAX_CHARS} onClick={run}>
          Detect AI content
        </Button>
      </Card>
      <div className="mt-4 space-y-3">
        {state.busy && <Notice>{state.busy}…</Notice>}
        {state.error && <Notice tone="bad">{state.error}</Notice>}
        {state.warning && <Notice tone="warn">{state.warning}</Notice>}
        {result && !current && <Notice tone="warn">The document changed since this analysis. Run it again.</Notice>}
        {!result && !state.busy && <Empty title="No analysis yet">At least 80 words are needed. Longer texts give steadier results.</Empty>}
      </div>

      {current && a && (
        <div className="mt-4 space-y-4" data-testid="detection">
          <Card>
            <Badge tone={TONE[a.label] ?? 'info'}>Uncertainty: {a.uncertainty}</Badge>
            <h2 className="mt-2 font-serif text-2xl font-semibold">{a.headline}</h2>
            <p className="mt-2 text-sm"><strong>Signal strength:</strong> {STRENGTH[a.label] ?? 'Not assessed'}. <strong>Model status:</strong> {DETECTOR_STATUS}.</p>
            <p className="mt-1 text-xs text-muted">{DETECTOR_STATUS_DETAIL} <a className="underline" href="#/validation">See the test results</a>.</p>
            {a.score !== null && (
              <p className="mt-1 text-xs text-muted">
                Uncalibrated model score {a.score.toFixed(2)} (range 0 to 1, disagreement {a.disagreement.toFixed(2)}). It is not the probability that you, or anyone, used AI.
              </p>
            )}
            {a.reasons.map((r) => <p key={r} className="mt-1 text-sm">{r}</p>)}
          </Card>

          <div className="grid gap-4 md:grid-cols-3">
            {current.detectors.map((d) => (
              <Card key={d.name}>
                <h3 className="font-semibold">{NAMES[d.name] ?? d.name}</h3>
                {d.error ? (
                  <Notice tone="bad">{d.error}</Notice>
                ) : (
                  <>
                    <p className="mt-1 font-serif text-3xl tabular-nums">{d.calibrated?.toFixed(2)}</p>
                    <p className="text-xs text-muted">
                      Uncalibrated score · raw {d.raw_score} · {d.processing_ms} ms<br />
                      {d.version}
                      {d.measured.auroc !== undefined && <><br />Validation AUROC {d.measured.auroc.toFixed(3)}</>}
                    </p>
                    {d.explanation.computed && <p className="mt-2 text-sm text-muted">Computed {d.explanation.computed} with {d.explanation.model}.</p>}
                    <ul className="mt-2 space-y-0.5 text-sm">
                      {d.explanation.signals?.map((s) => (
                        <li key={s.feature}>
                          <span className="capitalize">{s.feature}</span> <span className="text-muted">→ {s.pushes_towards} ({s.strength})</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </Card>
            ))}
          </div>

          {current.sections.length > 1 && (
            <Card>
              <h3 className="font-semibold">By paragraph</h3>
              <p className="text-xs text-muted">Style statistics only, for paragraphs of 80 words or more. Sentence-level scores are not offered because they were not validated.</p>
              <ul className="mt-2 space-y-2 text-sm">
                {current.sections.map((s) => (
                  <li key={s.start} className="flex gap-3">
                    <span className="w-12 shrink-0 tabular-nums font-semibold">{s.stylometry.toFixed(2)}</span>
                    <span className="line-clamp-2 font-serif text-muted">{current.text.slice(s.start, s.end)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <ReportDownload filename="verity-ai-report" build={() => detectionReport(current, NAMES)} />

          <Card>
            <h3 className="font-semibold">Was this wrong?</h3>
            <p className="text-sm text-muted">Feedback is optional and public. The link opens a GitHub issue containing only the result label and model version, never your text.</p>
            <a
              className="mt-1 inline-block text-sm text-accent underline"
              target="_blank"
              rel="noreferrer noopener"
              href={`https://github.com/Jean-Regis-M/verity-platform/issues/new?${new URLSearchParams({ title: 'Detector feedback', body: `Result shown: ${a.label}\nModel: ${current.model_version}\nWords: ${current.words}\n\nWhat was the text really? (human / AI / mixed):\n` })}`}
            >
              Report a wrong result
            </a>
          </Card>

          <Card>
            <h3 className="font-semibold">Important limitations</h3>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted">
              {current.limitations.map((l) => <li key={l}>{l}</li>)}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Model {current.model_version} · trained on {current.datasets.join(', ')} · {current.words} words · server time {current.processing_ms} ms ·{' '}
              <a className="underline" href="#/methodology">Methodology and measured error rates</a>
            </p>
          </Card>
        </div>
      )}
    </>
  )
}
