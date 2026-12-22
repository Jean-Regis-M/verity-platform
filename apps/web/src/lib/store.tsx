import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { htmlToText, textToHtml } from './doc'
import type { Profile } from './profile'

export interface Snapshot {
  id: string
  title: string
  html: string
  savedAt: string
}
export interface Settings {
  autosave: boolean
  liveSearch: boolean
}
export interface Source {
  title: string
  text: string
  url: string
  author: string
}

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
export function store(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage full or blocked: the app keeps working in memory */
  }
}

function usePersisted<T>(key: string, fallback: T, enabled = true) {
  const [value, setValue] = useState<T>(() => load(key, fallback))
  useEffect(() => {
    if (enabled) store(key, value)
    else store(key, undefined)
  }, [key, value, enabled])
  return [value, setValue] as const
}

interface Store {
  html: string
  text: string
  setHtml: (html: string) => void
  /** bumps when the document is replaced from outside the editor */
  revision: number
  replaceHtml: (html: string) => void
  settings: Settings
  setSettings: (s: Settings) => void
  history: Snapshot[]
  saveSnapshot: () => void
  deleteSnapshot: (id: string) => void
  profile: Profile | null
  setProfile: (p: Profile | null) => void
  sources: Source[]
  setSources: (s: Source[]) => void
}

const Context = createContext<Store | null>(null)

export const SAMPLE = textToHtml(
  'It is important to note that in order to utilize modern research tools, students must understand how they work. Furthermore, the software — which was tested on 1,200 essays — is able to highlight overlapping passages (Smith, 2020). Furthermore, it does not decide whether a student has done anything wrong.\n\nIn today\'s world, writing is very important. The system performs an analysis of each sentence; however, the final judgement about what the highlighted passages actually mean must always be made by a careful human reader.',
)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = usePersisted<Settings>('verity.settings', { autosave: true, liveSearch: true })
  const [html, setHtml] = useState(() => load('verity.doc', ''))
  const [revision, setRevision] = useState(0)
  const [history, setHistory] = usePersisted<Snapshot[]>('verity.history', [])
  const [profile, setProfile] = usePersisted<Profile | null>('verity.profile', null)
  // reference texts stay in memory only
  const [sources, setSources] = useState<Source[]>([])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => store('verity.doc', settings.autosave ? html : undefined), 400)
  }, [html, settings.autosave])

  const text = useMemo(() => (html ? htmlToText(html) : ''), [html])

  const value: Store = {
    html,
    text,
    setHtml,
    revision,
    replaceHtml(next) {
      setHtml(next)
      setRevision((r) => r + 1)
    },
    settings,
    setSettings,
    history,
    saveSnapshot() {
      const title = text.trim().split('\n')[0].slice(0, 70) || 'Untitled'
      setHistory([{ id: crypto.randomUUID(), title, html, savedAt: new Date().toISOString() }, ...history].slice(0, 30))
    },
    deleteSnapshot: (id) => setHistory(history.filter((h) => h.id !== id)),
    profile,
    setProfile,
    sources,
    setSources,
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useStore() {
  const value = useContext(Context)
  if (!value) throw new Error('StoreProvider is missing')
  return value
}
