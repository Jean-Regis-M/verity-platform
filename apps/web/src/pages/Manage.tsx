import { deleteAllVersions } from '../lib/versions'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Empty, Notice, PageTitle, Stat } from '../components/ui'
import { htmlToText } from '../lib/doc'
import { importFile } from '../lib/files'
import { buildProfile } from '../lib/profile'
import { useStore } from '../lib/store'
import { countWords } from '../lib/text'

export function ProfilePage() {
  const store = useStore()
  const [samples, setSamples] = useState('')
  const [error, setError] = useState('')
  const profile = store.profile
  const words = countWords(samples)

  return (
    <>
      <PageTitle title="Writing profile">
        Optional. Describe how you usually write so VERITY can point out where a draft drifts. It is computed in your browser; the samples are not
        stored or uploaded, and nothing trains a shared model. It cannot prove who wrote anything.
      </PageTitle>
      <Card>
        <label className="text-sm font-semibold">
          Writing samples (your own work, separated by blank lines)
          <textarea value={samples} onChange={(e) => setSamples(e.target.value)} rows={8} className="mt-1 w-full rounded-lg border border-line bg-surface p-3 font-serif font-normal" />
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={words < 200} onClick={() => { store.setProfile(buildProfile(samples.split(/\n{2,}/).filter((s) => s.trim()))); setSamples('') }}>
            {profile ? 'Replace profile' : 'Create profile'}
          </Button>
          <label className="cursor-pointer rounded-lg border border-line px-3 py-2 text-sm hover:bg-sunken">
            Add from file
            <input type="file" accept=".docx,.pdf,.txt,.md" className="sr-only" onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try { const text = htmlToText(await importFile(file)); setSamples((s) => `${s}\n\n${text}`.trim()) } catch (x) { setError((x as Error).message) }
            }} />
          </label>
          <span className="text-sm text-muted">{words} words (at least 200)</span>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
      </Card>

      {profile ? (
        <Card className="mt-4">
          <h2 className="font-semibold">Your profile</h2>
          <p className="text-xs text-muted">Built {new Date(profile.createdAt).toLocaleDateString()} from {profile.words} words.</p>
          <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-5">
            {Object.entries(profile.metrics).map(([name, value]) => <Stat key={name} label={name} value={value} />)}
          </div>
          <p className="text-sm"><strong>Transitions you use:</strong> {profile.transitions.join(', ') || 'none detected'}</p>
          <label className="mt-2 block text-sm font-semibold">
            Preferred terminology (editable)
            <input
              value={profile.terms.join(', ')}
              onChange={(e) => store.setProfile({ ...profile, terms: e.target.value.split(',').map((t) => t.trimStart()) })}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 font-normal"
            />
          </label>
          <Button className="mt-3" onClick={() => store.setProfile(null)}>Delete profile</Button>
        </Card>
      ) : (
        <div className="mt-4"><Empty title="No profile" /></div>
      )}
    </>
  )
}

export function HistoryPage() {
  const store = useStore()
  const navigate = useNavigate()
  return (
    <>
      <PageTitle title="Document history">Saved versions live only in this browser. Clearing browser data removes them.</PageTitle>
      {!store.history.length && <Empty title="No saved versions">Use “Save version” in the editor.</Empty>}
      <ul className="space-y-2">
        {store.history.map((h) => (
          <li key={h.id}>
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-serif text-lg">{h.title}</p>
                <p className="text-xs text-muted">{new Date(h.savedAt).toLocaleString()}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => { store.replaceHtml(h.html); navigate('/write') }}>Restore</Button>
                <Button onClick={() => store.deleteSnapshot(h.id)}>Delete</Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  )
}

export function SettingsPage({ theme, toggleTheme }: { theme: string; toggleTheme: () => void }) {
  const store = useStore()
  const [cleared, setCleared] = useState(false)
  const row = 'flex items-center justify-between gap-4 py-3'
  return (
    <>
      <PageTitle title="Settings" />
      <Card className="max-w-2xl divide-y divide-line">
        <label className={row}>
          <span><strong className="block text-sm">Dark theme</strong></span>
          <input type="checkbox" checked={theme === 'dark'} onChange={toggleTheme} />
        </label>
        <label className={row}>
          <span><strong className="block text-sm">Autosave the current document in this browser</strong><span className="text-sm text-muted">Turning this off removes the saved draft.</span></span>
          <input type="checkbox" checked={store.settings.autosave} onChange={(e) => store.setSettings({ ...store.settings, autosave: e.target.checked })} />
        </label>
        <label className={row}>
          <span><strong className="block text-sm">Search public sources by default</strong><span className="text-sm text-muted">Sends short search queries taken from your text to public APIs.</span></span>
          <input type="checkbox" checked={store.settings.liveSearch} onChange={(e) => store.setSettings({ ...store.settings, liveSearch: e.target.checked })} />
        </label>
        <div className={row}>
          <span><strong className="block text-sm">Delete everything stored in this browser</strong><span className="text-sm text-muted">Draft, history, saved versions, profile and settings.</span></span>
          <Button onClick={async () => {
            await deleteAllVersions().catch(() => {})
            store.replaceHtml('')
            store.setProfile(null)
            store.setSources([])
            store.history.forEach((h) => store.deleteSnapshot(h.id))
            Object.keys(localStorage).filter((k) => k.startsWith('verity.')).forEach((k) => localStorage.removeItem(k))
            setCleared(true)
            setTimeout(() => location.reload(), 600)
          }}>Delete all</Button>
        </div>
      </Card>
      {cleared && <div className="mt-3"><Notice tone="good">Local data deleted.</Notice></div>}
    </>
  )
}
