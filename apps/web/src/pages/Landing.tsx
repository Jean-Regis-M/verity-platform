import { ArrowRight, FileSearch, Gauge, PenLine, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

const engines = [
  { Icon: PenLine, title: 'Writing intelligence', to: '/write', text: 'Grammar and spelling checked on your device as you type, with style and readability diagnosis that names the exact problem.' },
  { Icon: Sparkles, title: 'Humanize and paraphrase', to: '/humanize', text: 'Cut filler, mechanical punctuation and formulaic habits. Facts, citations, quotations and numbers are protected and checked.' },
  { Icon: FileSearch, title: 'Originality', to: '/originality', text: 'Winnowing fingerprints and passage alignment against stated sources, showing where wording matches and whether it is attributed.' },
  { Icon: Gauge, title: 'AI-text analysis', to: '/analysis', text: 'Several calibrated signals with their disagreement and measured error rates, never a verdict about a person.' },
]

export default function Landing() {
  return (
    <div className="mx-auto max-w-5xl py-6 sm:py-14">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-accent">Writing intelligence and originality analysis</p>
      <h1 className="mt-3 max-w-3xl font-serif text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
        Better writing you can <em className="text-accent">stand behind</em>.
      </h1>
      <p className="mt-5 max-w-2xl text-lg text-muted">
        VERITY helps you write clearly, credit your sources and understand what automated checks can and cannot tell you. It shows its evidence
        and its limits.
      </p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Link to="/write" className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-3 font-medium text-accent-ink hover:brightness-110">
          Open the writing workspace <ArrowRight className="size-4" aria-hidden />
        </Link>
        <Link to="/methodology" className="rounded-lg border border-line bg-surface px-5 py-3 font-medium hover:bg-sunken">
          How it works and where it fails
        </Link>
      </div>

      <div className="mt-14 grid gap-4 sm:grid-cols-2">
        {engines.map(({ Icon, title, to, text }) => (
          <Link key={title} to={to} className="group rounded-2xl border border-line bg-surface p-6 transition hover:border-accent">
            <Icon className="size-6 text-accent" aria-hidden />
            <h2 className="mt-3 font-serif text-2xl font-semibold">{title}</h2>
            <p className="mt-1 text-muted">{text}</p>
            <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent">Open <ArrowRight className="size-3.5 transition group-hover:translate-x-1" aria-hidden /></span>
          </Link>
        ))}
      </div>

      <div className="mt-12 grid gap-6 border-t border-line pt-8 text-sm sm:grid-cols-3">
        <div><h3 className="font-semibold">Private by default</h3><p className="text-muted">Documents are not stored on the server or used for training. History and profiles stay in your browser.</p></div>
        <div><h3 className="font-semibold">Honest coverage</h3><p className="text-muted">A small open corpus plus public scholarly search. Not the whole web, and no private student-paper archive.</p></div>
        <div><h3 className="font-semibold">No evasion promises</h3><p className="text-muted">Rewriting improves your prose. It does not hide copying or guarantee any detector result.</p></div>
      </div>
      <p className="mt-10 text-xs text-muted">
        <Link className="underline" to="/privacy">Privacy</Link> · <Link className="underline" to="/docs">Documentation</Link> ·{' '}
        <a className="underline" href="https://github.com/Jean-Regis-M/verity-platform">Source code</a>
      </p>
    </div>
  )
}
