import detection from '../../../../data/benchmarks/detection_results.json'
import engines from '../../../../data/benchmarks/engine_results.json'
import { Card, PageTitle } from '../components/ui'
import { API_URL } from '../lib/api'

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card className="mb-4">
    <h2 className="font-serif text-xl font-semibold">{title}</h2>
    <div className="mt-2 space-y-2 text-sm leading-6">{children}</div>
  </Card>
)

const Table = ({ head, rows }: { head: string[]; rows: (string | number)[][] }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-left text-sm tabular-nums">
      <thead><tr className="border-b border-line">{head.map((h) => <th key={h} className="py-1.5 pr-4 font-semibold">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-line/60">{r.map((c, j) => <td key={j} className="py-1.5 pr-4">{c}</td>)}</tr>)}</tbody>
    </table>
  </div>
)

export function Privacy() {
  return (
    <div className="max-w-3xl">
      <PageTitle title="Privacy">What stays on your device, what is sent, and to whom.</PageTitle>
      <Section title="Stays in your browser">
        <p>Your draft, saved versions, writing profile and settings (local storage). Versions of research papers that you choose to save, with their text and results (IndexedDB), until you delete them. Grammar and spelling checks. File parsing. The optional language, meaning and rewriting models, which are downloaded from Hugging Face and run on your device.</p>
      </Section>
      <Section title="Sent to the VERITY server">
        <p>The text you submit for style analysis, rewriting, originality checks, comparison or AI analysis, plus any reference texts you attach. It is processed in memory and is not written to disk, logged or used for training. Background job results, if used, are held in memory for at most 15 minutes.</p>
        <p>The hosting provider records ordinary request metadata such as IP address and time.</p>
      </Section>
      <Section title="Sent to third parties">
        <p>Only when “Search public sources” is on: up to four short queries made of words from your text are sent to Wikipedia, OpenAlex, Crossref and arXiv. Turn it off for confidential work.</p>
        <p>The research paper analyzer reads your file in the browser and sends its text in pieces to the VERITY server. “Verify DOIs” sends only the DOIs in your reference list to Crossref.</p>
        <p>Model downloads contact Hugging Face and jsDelivr; your text is not included.</p>
      </Section>
      <Section title="Your controls">
        <p>Settings → “Delete all” removes everything VERITY stored in this browser. For sensitive material, run the whole stack yourself with Docker Compose.</p>
      </Section>
    </div>
  )
}

const pct = (v?: number) => (v === undefined ? '–' : `${(v * 100).toFixed(1)}%`)
const num = (v?: number) => (v === undefined ? '–' : v.toFixed(3))
const NAMES: Record<string, string> = { stylometry: 'Style statistics', 'fast-detectgpt': 'Fast-DetectGPT', perplexity: 'Perplexity', ensemble: 'Ensemble' }
type M = Record<string, number>

export function Methodology() {
  const rows = (block: Record<string, M>) =>
    Object.entries(block).map(([name, m]) => [NAMES[name] ?? name, m.n, num(m.auroc), pct(m['tpr@fpr1%']), pct(m['tpr@fpr5%']), pct(m['false_positive_rate@elevated']), pct(m['detection_rate@elevated']), num(m.ece)])
  const head = ['Detector', 'n', 'AUROC', 'TPR at 1% FPR', 'TPR at 5% FPR', 'False positives when “elevated”', 'AI caught when “elevated”', 'Calibration error']
  const toefl = detection.non_native_english_human_essays as unknown as Record<string, M>
  const s = engines.similarity as { corpus_documents: number; cases: number; results: { kind: string; recall: number; precision: number; median_ms: number }[] }
  const rewriting = engines.rewriting.results as { name: string; value: string }[]
  return (
    <div>
      <PageTitle title="Methodology and limitations">Every number on this page is read from the benchmark files in the repository, produced by the scripts in evaluation/.</PageTitle>

      <Section title="AI-text analysis">
        <p>Three signals: a logistic regression over {22} writing-style features; the Fast-DetectGPT analytic discrepancy; and mean token log-likelihood, the last two using an int8 distilgpt2 in your browser. Each score is fitted on a validation split of the public datasets below and combined with weights from its validation AUROC. When they disagree strongly the result is “inconclusive”.</p>
        <p><strong>Status: experimental.</strong> These general-text results did not carry over to research abstracts, so the scores are not calibrated likelihoods for academic writing. <a className="underline" href="#/validation">See the academic test</a>.</p>
        <p>Data: HC3 (ChatGPT, 2023) and a random sample of RAID. Split by question or source id. Test set results, generated {detection.generated_at.slice(0, 10)}:</p>
        <Table head={head} rows={rows(detection.test as unknown as Record<string, M>)} />
        <h3 className="pt-2 font-semibold">By dataset</h3>
        {Object.entries(detection.test_by_dataset).map(([name, block]) => (
          <div key={name}><p className="font-medium">{name}</p><Table head={head} rows={rows(block as unknown as Record<string, M>)} /></div>
        ))}
        <h3 className="pt-2 font-semibold">Human essays by non-native English writers (TOEFL, all human)</h3>
        <Table head={['Detector', 'n', 'Flagged above 0.5', 'Flagged “elevated”']} rows={Object.entries(toefl).map(([name, m]) => [NAMES[name] ?? name, m.n, pct(m['false_positive_rate@0.5']), pct(m['false_positive_rate@elevated'])])} />
        <p><strong>Read this before relying on a result.</strong> These detectors are much weaker than the headline numbers some products advertise. They miss a large share of machine text, especially outside the training domains, after paraphrasing, and from newer models that are not in the data. They can flag human writing. Nothing here supports an accusation.</p>
      </Section>

      <Section title="Originality and similarity">
        <p>Retrieval uses winnowing fingerprints (8-word guarantee), BM25, TF-IDF and MinHash/LSH; passages are located by seed-and-extend alignment with character offsets. Paraphrase candidates need high vocabulary overlap within one sentence. Meaning-based candidates use MiniLM embeddings in your browser and are never counted as overlap.</p>
        <p>Synthetic test: passages from {s.corpus_documents} corpus articles planted in unrelated text ({s.cases} cases per row).</p>
        <Table head={['Planted passage', 'Recall (passage found)', 'Precision', 'Median time']} rows={s.results.map((r) => [r.kind, pct(r.recall), pct(r.precision), `${r.median_ms} ms`])} />
        <p>Limits: the built-in corpus is tiny; live search returns abstracts and encyclopaedia pages, not full papers or student submissions; translated or heavily reworded copying is usually missed.</p>
      </Section>

      <Section title="Rewriting and humanization">
        <p>Deterministic rules propose individual edits. Quotations, citations, code, maths, links, reference lists and your terms are read-only, and each edit is checked for changes to numbers, citations and negation before it is offered. The optional neural rewriter (SmolLM2-360M) is small; its suggestions are discarded when a check fails or meaning similarity is below 0.80.</p>
        <Table head={['Regression measure', 'Result']} rows={rewriting.map((r) => [r.name, r.value])} />
        <p>These are automated checks on a small authored set, not a human editorial study. No human preference study has been run.</p>
      </Section>

      <Section title="What VERITY does not do">
        <p>It does not search proprietary databases, guarantee that text is original or human-written, help hide copying, or promise that any text will pass Turnitin or another detector. Only English is supported.</p>
      </Section>
    </div>
  )
}

export function Docs() {
  const endpoints = [
    ['GET /health, /version', 'Status and versions'],
    ['POST /v1/grammar/check', 'Mechanics suggestions'],
    ['POST /v1/writing/analyze', 'Readability and style findings'],
    ['POST /v1/rewrite', 'Edits with preservation checks'],
    ['POST /v1/writing/validate', 'Check a revision against its original'],
    ['POST /v1/similarity/check', 'Originality report (set background=true for a job)'],
    ['POST /v1/documents/compare', 'Compare two documents'],
    ['POST /v1/ai-detection/check', 'AI-text signals'],
    ['POST /v1/corpus/ingest', 'Operator only; disabled without an admin token'],
    ['GET /v1/jobs/{id}', 'Background job result'],
  ]
  return (
    <div className="max-w-3xl">
      <PageTitle title="Documentation" />
      <Section title="Using VERITY">
        <p><strong>Write:</strong> type, paste or open a .docx, .pdf, .txt or .md file (5 MB, 40,000 characters). Click an underline to see the suggestion.</p>
        <p><strong>Humanize:</strong> pick an objective and level, review each change, check meaning preservation, then apply. The previous version is kept in History.</p>
        <p><strong>Originality:</strong> attach the sources you used for the strongest result. Quote or cite before you paraphrase.</p>
        <p><strong>AI analysis:</strong> use at least 200 words and treat the output as one weak piece of evidence.</p>
      </Section>
      <Section title="API">
        <p>Interactive reference: <a className="text-accent underline" href={`${API_URL}/docs`}>{API_URL}/docs</a></p>
        <Table head={['Endpoint', 'Purpose']} rows={endpoints} />
        <p>Limits: 60 requests per minute per client, 40,000 characters per text.</p>
      </Section>
      <Section title="Network requirements">
        <p>HTTPS on port 443 to the site and API hosts. The optional models also need huggingface.co, its download CDN and cdn.jsdelivr.net. A firewall that blocks these hosts cannot be bypassed; self-host with Docker Compose instead.</p>
      </Section>
    </div>
  )
}
