import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react'
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

const variants = {
  primary: 'bg-accent text-accent-ink hover:brightness-110 border-transparent',
  secondary: 'bg-surface text-ink border-line hover:bg-sunken',
  ghost: 'border-transparent text-muted hover:text-ink hover:bg-sunken',
}

export function Button({
  variant = 'secondary',
  busy,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-line bg-surface p-4 ${className}`}>{children}</section>
}

const tones = {
  info: { box: 'bg-info-soft text-info', Icon: Info },
  good: { box: 'bg-good-soft text-good', Icon: CheckCircle2 },
  warn: { box: 'bg-warn-soft text-warn', Icon: AlertTriangle },
  bad: { box: 'bg-bad-soft text-bad', Icon: XCircle },
}
export type Tone = keyof typeof tones

export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const { box, Icon } = tones[tone]
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={`flex gap-2.5 rounded-lg px-3 py-2.5 text-sm ${box}`}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function Badge({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${tones[tone].box}`}>{children}</span>
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg bg-sunken px-3 py-2" title={hint}>
      <div className="font-serif text-2xl tabular-nums">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
      <p className="font-serif text-lg">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</p>}
    </div>
  )
}

export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: T
  onChange: (value: T) => void
  options: [T, string][]
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-ink"
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const { key } = useLocation()
  // after moving within the app, put focus on the new heading so that a screen reader announces the page
  useEffect(() => {
    document.title = `${title} | Verity`
    if (key !== 'default') heading.current?.focus({ preventScroll: true })
  }, [title, key])
  return (
    <header className="mb-5">
      <h1 ref={heading} tabIndex={-1} className="font-serif text-3xl font-semibold tracking-tight outline-none">{title}</h1>
      {children && <p className="mt-1 max-w-3xl text-muted">{children}</p>}
    </header>
  )
}
