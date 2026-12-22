import { useNavigate, Link } from 'react-router-dom'
import { DocumentInput } from '../components/DocumentInput'
import { Button } from '../components/ui'
import { useStore } from '../lib/store'

const TOOLS = [
  ['/originality', 'Plagiarism checker', 'Matching and paraphrased passages with their source, author and address, and whether each one is quoted and cited.'],
  ['/analysis', 'AI-content detector', 'Three independent signals with their disagreement and measured error rates.'],
  ['/write', 'Grammar and style', 'Spelling and grammar checked on your device as you type, plus readability.'],
  ['/humanize', 'Humanizer and paraphraser', 'Clearer, more natural prose. You approve each change; facts and citations are protected.'],
  ['/compare', 'Document comparison', 'Shared passages and word-by-word differences between two texts.'],
]

export default function Landing() {
  const store = useStore()
  const navigate = useNavigate()
  const go = (to: string) => navigate(to, { state: { run: true } })
  const ready = !!store.text.trim()

  return (
    <div className="mx-auto max-w-4xl py-4 sm:py-10">
      <h1 className="font-serif text-4xl font-semibold leading-tight tracking-tight text-balance sm:text-5xl">Check your writing before someone else does</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">
        Find unattributed wording, review AI-content signals and tighten your prose. Every result shows its evidence and can be downloaded as a report.
      </p>

      <div className="mt-7">
        <DocumentInput rows={10} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" className="px-5 py-3" disabled={!ready} onClick={() => go('/originality')}>Check for plagiarism</Button>
          <Button variant="primary" className="px-5 py-3" disabled={!ready} onClick={() => go('/analysis')}>Detect AI content</Button>
          <Button className="px-5 py-3" disabled={!ready} onClick={() => go('/humanize')}>Improve the writing</Button>
          <Link to="/write" className="inline-flex items-center rounded-lg px-4 py-3 text-sm font-medium text-accent underline">Open the full editor</Link>
        </div>
      </div>

      <dl className="mt-14 border-t border-line">
        {TOOLS.map(([to, name, text]) => (
          <div key={to} className="grid gap-1 border-b border-line py-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-6">
            <dt><Link to={to} className="font-serif text-xl font-semibold text-accent hover:underline">{name}</Link></dt>
            <dd className="break-words text-muted">{text}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-8 max-w-3xl text-sm text-muted">
        Documents are not stored on the server or used for training. Plagiarism checks cover a small open corpus, your references and public
        scholarly search, not the whole web or private student-paper archives. No tool can prove who wrote a text.
      </p>
      <p className="mt-4 flex flex-wrap gap-4 text-sm text-muted">
        <Link className="underline" to="/methodology">Methodology</Link>
        <Link className="underline" to="/privacy">Privacy</Link>
        <Link className="underline" to="/docs">Documentation</Link>
        <a className="underline" href="https://github.com/Jean-Regis-M/verity-platform">Source code</a>
      </p>
    </div>
  )
}
