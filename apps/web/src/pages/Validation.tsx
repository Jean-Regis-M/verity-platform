/** The validation dashboard. Every figure comes from a recorded result file in data/; nothing is typed in here. */
import academic from '../../../../data/benchmarks/academic_validation.json'
import meaningFirst from '../../../../data/benchmarks/meaning_baseline.json'
import similarity from '../../../../data/benchmarks/similarity_validation.json'
import ledger from '../../../../data/validation/ledger.json'
import { Badge, Card, PageTitle } from '../components/ui'

const CONFIGS = [
  ['server-only', 'Style statistics only', '[--series:#2a78d6] dark:[--series:#3987e5]', ''],
  ['with-browser-model', 'With the browser language model', '[--series:#eb6834] dark:[--series:#d95926]', '6 4'],
] as const
const STATUSES = ['Passed', 'Failed', 'Blocked', 'Not tested', 'Not applicable'] as const
const pct = (v: number) => `${(100 * v).toFixed(1)}%`
const config = (name: (typeof CONFIGS)[number][0]) => academic.configurations[name]

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={head.join(', ')}>
      <table className="w-full text-left text-sm">
        <thead><tr className="text-muted">{head.map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line align-top">{r.map((c, j) => <td key={j} className="py-1.5 pr-3 tabular-nums">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

const tone = (status: string) => (status === 'Passed' ? 'good' : status === 'Failed' ? 'bad' : status === 'Blocked' ? 'warn' : 'info')

/** Of the abstracts given a signal in each tenth, what share were really machine-written? */
function Reliability() {
  const x = (v: number) => 44 + v * 300
  const y = (v: number) => 310 - v * 300
  return (
    <figure className="max-w-md">
      <svg viewBox="0 0 356 352" role="img" aria-label="Reliability diagram: detector signal against the observed share of machine-written abstracts, before calibration" className="w-full">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t} className="text-muted">
            <line x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} className="stroke-line" />
            <text x={x(0) - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="currentColor">{100 * t}%</text>
            <text x={x(t)} y={y(0) + 16} textAnchor="middle" fontSize="11" fill="currentColor">{t}</text>
          </g>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} className="stroke-muted" strokeDasharray="2 3" />
        {CONFIGS.map(([name, label, colour, dash]) => {
          const bins = config(name).methods.none.reliability
          return (
            <g key={name} className={colour}>
              <polyline points={bins.map((b) => `${x(b.mean_signal)},${y(b.share_ai)}`).join(' ')} fill="none" stroke="var(--series)" strokeWidth="2" strokeDasharray={dash} />
              {bins.map((b) => (
                <circle key={b.from} cx={x(b.mean_signal)} cy={y(b.share_ai)} r="4.5" fill="var(--series)" className="stroke-surface" strokeWidth="2">
                  <title>{`${label}: signal ${b.mean_signal.toFixed(2)}, ${pct(b.share_ai)} machine-written (${b.n} abstracts)`}</title>
                </circle>
              ))}
            </g>
          )
        })}
        <text x={x(0.5)} y={348} textAnchor="middle" fontSize="12" className="fill-muted">Detector signal</text>
      </svg>
      <figcaption className="space-y-1 text-sm">
        {CONFIGS.map(([name, label, colour, dash]) => (
          <span key={name} className={`mr-4 inline-flex items-center gap-2 ${colour}`}>
            <svg width="24" height="8" aria-hidden><line x1="0" y1="4" x2="24" y2="4" stroke="var(--series)" strokeWidth="2" strokeDasharray={dash} /></svg>
            {label}
          </span>
        ))}
        <span className="block text-muted">The dotted diagonal is what a calibrated likelihood would follow. Vertical axis: share of abstracts that were machine-written.</span>
      </figcaption>
    </figure>
  )
}

export default function Validation() {
  const rows = ledger.tests
  const count = (status: string, phase?: number) => rows.filter((t) => t.status === status && (phase === undefined || t.phase === phase)).length
  const executed = count('Passed') + count('Failed')
  const stages = ['A: experimental', 'B: calibration in progress', 'C: academically calibrated', 'D: production monitored']
  return (
    <div className="space-y-4">
      <PageTitle title="Validation">What has been tested, what failed, and what is not yet known. All figures are read from result files in the repository.</PageTitle>

      <Card>
        <h2 className="font-semibold">AI detector readiness</h2>
        <ol className="mt-2 flex flex-wrap gap-2">
          {stages.map((s) => <li key={s}><Badge tone={s.startsWith(academic.stage) ? 'warn' : 'info'}>{s}{s.startsWith(academic.stage) ? ' (current)' : ''}</Badge></li>)}
        </ol>
        <p className="mt-2 text-sm">Tested {academic.generated_at.slice(0, 10)} on research abstracts: {academic.data.test.human} human and {academic.data.test.ai} machine-written, held out from calibration. Model {academic.model_version}. Scores are not calibrated likelihoods.</p>
      </Card>

      {CONFIGS.map(([name, label]) => {
        const c = config(name)
        const m = c.methods.none.metrics
        const k = c['confusion_at_0.5']
        return (
          <Card key={name}>
            <h2 className="font-semibold">{label}</h2>
            <Table head={['Criterion', 'Measured', 'Result']} rows={c.criteria.map((x) => [`${x.id}. ${x.criterion}`, x.value, x.passed ? 'Passed' : 'Failed'])} />
            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-medium">Confusion at a 0.5 cut</h3>
                <Table head={['Truly', 'Read as human', 'Read as machine']} rows={[['Human', k.human_as_human, k.human_as_ai], ['Machine', k.ai_as_human, k.ai_as_ai]]} />
              </div>
              <div>
                <h3 className="text-sm font-medium">Before calibration</h3>
                <Table head={['ROC-AUC', 'False positives', 'Missed', 'Calibration error', 'Brier']} rows={[[m.roc_auc.toFixed(3), pct(m.false_positive_rate), pct(m.false_negative_rate), m.ece.toFixed(3), m.brier.toFixed(3)]]} />
                <p className="mt-1 text-xs text-muted">Best method on the calibration half: {c.chosen_method}, giving calibration error {c.methods[c.chosen_method as 'platt'].metrics.ece.toFixed(3)} on test.</p>
              </div>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-medium">By generator and by length</summary>
              <Table head={['Writer', 'Abstracts', 'Mean signal', 'Reached “elevated”']} rows={Object.entries(c.by_generator).map(([g, v]) => [g, v.n, v.mean_signal.toFixed(2), pct(v.share_elevated)])} />
              <Table head={['Length', 'Abstracts', 'ROC-AUC', 'False positives']} rows={Object.entries(c.by_length).map(([g, v]) => [g, v.n, v.roc_auc.toFixed(3), pct(v.false_positive_rate)])} />
            </details>
          </Card>
        )
      })}

      <Card>
        <h2 className="mb-2 font-semibold">Reliability of the signal</h2>
        <Reliability />
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium">The same figures as a table</summary>
          <Table head={['Configuration', 'Signal range', 'Abstracts', 'Mean signal', 'Machine-written']} rows={CONFIGS.flatMap(([name, label]) => config(name).methods.none.reliability.map((b) => [label, `${b.from} to ${b.to}`, b.n, b.mean_signal.toFixed(2), pct(b.share_ai)]))} />
        </details>
        <h3 className="mt-3 text-sm font-medium">Harmless changes that moved the result</h3>
        <Table head={['Change', 'Label changed (style only)', 'Label changed (with browser model)']} rows={Object.entries(academic.robustness).map(([k, v]) => [k, pct(v['server-only'].label_changed), pct(v['with-browser-model'].label_changed)])} />
      </Card>

      <Card>
        <h2 className="font-semibold">Similarity search</h2>
        <p className="text-sm text-muted">{similarity.corpus.documents} {similarity.corpus.collection} documents, no live search. {similarity.note}</p>
        <Table head={['Kind of overlap', 'Cases', 'Found', 'Right type', 'Position overlap']} rows={Object.entries(similarity.cases).map(([k, v]) => [k, v.cases, pct(v.match_found), v.right_type_when_found === null ? 'none found' : pct(v.right_type_when_found), v.mean_localisation_iou === null ? 'none found' : pct(v.mean_localisation_iou)])} />
        <p className="mt-2 text-sm">Unrelated human abstracts flagged: {similarity.negatives.needing_attention} of {similarity.negatives.cases}.</p>
      </Card>

      <Card>
        <h2 className="font-semibold">Test record</h2>
        <p className="text-sm">
          Completion: {executed} of {rows.length} planned checks run ({pct(executed / rows.length)}). Pass rate: {count('Passed')} of {executed} run ({pct(count('Passed') / executed)}). Blocked and untested checks are not counted as passed.
        </p>
        <Table head={['Phase', ...STATUSES]} rows={ledger.phases.map((p) => [`${p.id}. ${p.name}`, ...STATUSES.map((s) => count(s, p.id))])} />
        <h3 className="mt-3 text-sm font-medium">Not passed</h3>
        <ul className="mt-1 space-y-2 text-sm">
          {rows.filter((t) => t.status !== 'Passed').map((t) => (
            <li key={t.id}><Badge tone={tone(t.status)}>{t.status}</Badge> <strong>{t.id}</strong> {t.description}. <span className="text-muted">{t.actual}</span></li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">The meaning checks first missed {meaningFirst.browser_lock.missed} (browser) and {meaningFirst.server_validate_fail_only.missed} (server) of {meaningFirst.browser_lock.changed} changes.</p>
      </Card>
    </div>
  )
}
