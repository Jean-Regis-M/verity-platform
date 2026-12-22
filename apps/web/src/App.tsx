import {
  BookOpen, ClipboardCheck, Code, FileSearch, FlaskConical, Gauge, GitCompare, GraduationCap, History, Menu, Microscope, Moon, PenLine, Radar, Settings, ShieldCheck, Shuffle, Sigma,
  Sparkles, Sun, UserRound, X,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { HashRouter, Link, Route, Routes, useLocation } from 'react-router-dom'
import { Wordmark } from './components/Logo'
import Landing from './pages/Landing'
import { StoreProvider } from './lib/store'

const Write = lazy(() => import('./pages/Write'))
const Humanize = lazy(() => import('./pages/Humanize'))
const Originality = lazy(() => import('./pages/Originality'))
const Analysis = lazy(() => import('./pages/Analysis'))
const Compare = lazy(() => import('./pages/Compare'))
const Studio = lazy(() => import('./pages/Studio'))
const ValidationPage = lazy(() => import('./pages/Validation'))
const PaperPage = lazy(() => import('./pages/Paper'))
const LatexPage = lazy(() => import('./pages/Latex'))
const manage = () => import('./pages/Manage')
const info = () => import('./pages/Info')
const ProfilePage = lazy(() => manage().then((m) => ({ default: m.ProfilePage })))
const HistoryPage = lazy(() => manage().then((m) => ({ default: m.HistoryPage })))
const SettingsPage = lazy(() => manage().then((m) => ({ default: m.SettingsPage })))
const Privacy = lazy(() => info().then((m) => ({ default: m.Privacy })))
const Methodology = lazy(() => info().then((m) => ({ default: m.Methodology })))
const Docs = lazy(() => info().then((m) => ({ default: m.Docs })))

const NAV = [
  ['Check', [
    ['/paper', 'Research paper analyzer', Microscope],
    ['/originality', 'Plagiarism checker', FileSearch],
    ['/analysis', 'AI-content detector', Gauge],
    ['/compare', 'Document comparison', GitCompare],
  ]],
  ['Write', [
    ['/write', 'Grammar and style', PenLine],
    ['/latex', 'LaTeX workspace', Sigma],
    ['/humanize', 'Humanizer', Sparkles],
    ['/humanize?goal=paraphrase', 'Paraphraser', Shuffle],
    ['/humanize?goal=academic', 'Academic assistant', GraduationCap],
  ]],
  ['Yours', [
    ['/profile', 'Writing profile', UserRound],
    ['/history', 'History', History],
    ['/settings', 'Settings', Settings],
  ]],
  ['About', [
    ['/studio', 'Intelligence studio', Radar],
    ['/methodology', 'Methodology', FlaskConical],
    ['/validation', 'Validation', ClipboardCheck],
    ['/privacy', 'Privacy', ShieldCheck],
    ['/docs', 'Documentation', BookOpen],
  ]],
] as const

function Shell() {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [theme, setTheme] = useState(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
  const here = location.pathname + location.search

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.classList.toggle('dark', next === 'dark')
    try { localStorage.setItem('verity.theme', next) } catch { /* storage blocked */ }
    setTheme(next)
  }

  useEffect(() => {
    setOpen(false)
    window.scrollTo(0, 0)
  }, [here])

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }} className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-3">
        Skip to content
      </a>
      <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <Link to="/" aria-label="Verity home"><Wordmark compact /></Link>
        <button type="button" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="rounded-md p-2">
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </header>
      <nav aria-label="Main" className={`no-print ${open ? 'block' : 'hidden'} border-r border-line bg-surface px-3 py-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto`}>
        <Link to="/" aria-label="Verity home" className="mb-5 hidden border-b border-line px-2 pb-4 lg:block">
          <Wordmark />
        </Link>
        {NAV.map(([group, items]) => (
          <div key={group} className="mb-4">
            <p className="px-2 pb-1 text-xs font-semibold text-muted">{group}</p>
            {items.map(([to, label, Icon]) => (
              <Link key={to} to={to} aria-current={here === to ? 'page' : undefined} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm ${here === to ? 'bg-accent-soft font-semibold text-accent' : 'text-muted hover:bg-sunken hover:text-ink'}`}>
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            ))}
          </div>
        ))}
        <a href="https://github.com/Jean-Regis-M/verity-platform" target="_blank" rel="noreferrer noopener" className="mt-auto flex items-center gap-2.5 rounded-lg border border-line px-2 py-2 text-sm font-medium hover:bg-sunken">
          <Code className="size-4" aria-hidden />
          Source code on GitHub
        </a>
        <button type="button" onClick={toggleTheme} className="mt-2 flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-sunken">
          {theme === 'dark' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          {theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </nav>
      <main id="main" tabIndex={-1} className="min-w-0 px-4 py-6 outline-none sm:px-8">
        <div className="mx-auto max-w-6xl">
          <Suspense fallback={<p role="status" className="text-muted">Loading…</p>}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/write" element={<Write />} />
              <Route path="/humanize" element={<Humanize key={location.search} />} />
              <Route path="/originality" element={<Originality />} />
              <Route path="/analysis" element={<Analysis />} />
              <Route path="/compare" element={<Compare />} />
              <Route path="/studio" element={<Studio />} />
              <Route path="/paper" element={<PaperPage />} />
              <Route path="/latex" element={<LatexPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/settings" element={<SettingsPage theme={theme} toggleTheme={toggleTheme} />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/validation" element={<ValidationPage />} />
              <Route path="/methodology" element={<Methodology />} />
              <Route path="/docs" element={<Docs />} />
              <Route path="*" element={<p>Page not found. <Link className="text-accent underline" to="/">Home</Link></p>} />
            </Routes>
          </Suspense>
        </div>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </StoreProvider>
  )
}
