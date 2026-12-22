/**
 * Saved versions of a document, kept in this browser only (IndexedDB). A version is written once and
 * never changed: `add` fails if the id already exists. Nothing is saved unless the user asks.
 */
import { sha256, type Analysis, type Options } from './analyze'
import type { Paper } from './paper'

/** Raise when an analysis rule changes, so that a comparison can say the tool changed too. */
export const ENGINE = '2026.12.3'

export interface Inventory {
  citations: string[]
  equations: string[]
  labels: string[]
  numbers: string[]
  references: string[]
}

export interface Version {
  id: string
  documentId: string
  parentId: string | null
  number: number
  saved: string
  engine: string
  options: Options
  /** of the analysed text, including LaTeX maths and tables that the prose analysis leaves out */
  fingerprint: string
  paper: Pick<Paper, 'name' | 'format' | 'sections' | 'blocks' | 'words' | 'notes'>
  analysis: Analysis
  inventory: Inventory
}

const CITATION = /\[\d[\d,;\s–-]*\]|\(\p{Lu}[^()]*?(?:19|20)\d\d[a-z]?\)/gu
const DISPLAY = /\$\$[\s\S]*?\$\$|(?<![\\$])\$(?!\$)(?:\\.|[^$\\])+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\\begin\{(equation|align|gather|multline|eqnarray|tabular)\*?\}[\s\S]*?\\end\{\1\*?\}/g

export function inventory(paper: Paper, analysis: Analysis): Inventory {
  const text = paper.blocks.map((b) => b.text).join('\n')
  const docs = paper.latex?.files.map((f) => f.doc) ?? []
  const sources = docs.map((d) => d.source.replace(/(?<!\\)%.*$/gm, ''))
  return {
    citations: docs.length ? docs.flatMap((d) => d.citeKeys) : (text.match(CITATION) ?? []),
    equations: sources.flatMap((s) => s.match(DISPLAY) ?? []).map((e) => e.replace(/\s+/g, ' ')),
    labels: docs.flatMap((d) => d.labels),
    // placeholders such as X1 stand for maths and citations and are not numbers of the paper
    numbers: text.replace(/\bX\d+\b/g, '').match(/\d+(?:[.,]\d+)*%?/g) ?? [],
    references: analysis.citations.references.map((r) => r.doi || r.text.replace(/^\[\d+\]\s*/, '').slice(0, 80)),
  }
}

export async function snapshot(paper: Paper, analysis: Analysis, options: Options, parent?: Version, siblings: Version[] = []): Promise<Version> {
  const found = inventory(paper, analysis)
  return {
    id: crypto.randomUUID(),
    documentId: parent?.documentId ?? crypto.randomUUID(),
    parentId: parent?.id ?? null,
    number: 1 + Math.max(0, ...siblings.filter((v) => v.documentId === parent?.documentId).map((v) => v.number)),
    saved: new Date().toISOString(),
    engine: ENGINE,
    options: { ...options },
    fingerprint: await sha256([analysis.fingerprint, ...found.equations].join('\n')),
    paper: { name: paper.name, format: paper.format, sections: paper.sections, blocks: paper.blocks, words: paper.words, notes: paper.notes },
    analysis,
    inventory: found,
  }
}

const DB = 'verity-versions'
const STORE = 'versions'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = run(tx.objectStore(STORE))
    tx.oncomplete = () => {
      db.close()
      resolve(request ? request.result : undefined)
    }
    tx.onabort = tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

export const listVersions = async () =>
  (((await transaction('readonly', (s) => s.getAll())) ?? []) as Version[]).sort((a, b) => a.saved.localeCompare(b.saved))

export const saveVersion = (version: Version) => transaction('readwrite', (s) => s.add(version))

export async function deleteDocument(documentId: string) {
  const ids = (await listVersions()).filter((v) => v.documentId === documentId).map((v) => v.id)
  await transaction('readwrite', (s) => ids.forEach((id) => s.delete(id)))
}

export const deleteAllVersions = () => transaction('readwrite', (s) => void s.clear())
