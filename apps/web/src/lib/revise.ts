/** Revision of a whole document: suggestions from the server, each passed through the preservation lock. */
import { api, ApiError, fixOffsets, type RewriteResult } from './api'
import { paragraphs, rewriteLatex, toSourceEdit, type Latex } from './latex'
import type { Paper } from './paper'
import { describeViolations, protectedChanges, sentenceAround } from './preservation'
import { applyEdits, type Edit } from './text'

export const GOALS = ['clarity', 'fluency', 'academic', 'concise', 'simplify', 'readability', 'paraphrase', 'technical'] as const
export type Goal = (typeof GOALS)[number]

export interface Proposal {
  edit: Edit
  blockId: string
  before: string
  after: string
  /** Empty when the change is allowed; otherwise what it would have altered. */
  blocked: string
}

/** Edits are returned with offsets inside each item's own text. */
export async function suggest(items: { id: string; text: string }[], goal: Goal, signal: AbortSignal, progress: (step: string) => void): Promise<Proposal[]> {
  const groups: { id: string; text: string }[][] = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (last && last.reduce((n, q) => n + q.text.length + 2, item.text.length) < 30_000) last.push(item)
    else groups.push([item])
  }
  const out: Proposal[] = []
  for (const [n, group] of groups.entries()) {
    progress(`Improving part ${n + 1} of ${groups.length}`)
    const text = group.map((p) => p.text).join('\n\n').slice(0, 40_000)
    let reply: RewriteResult | undefined
    for (let attempt = 0; !reply; attempt++) {
      try {
        reply = await api<RewriteResult>('/v1/rewrite', { text, goal }, { signal })
      } catch (error) {
        if (!(error instanceof ApiError) || !/rate|too many/i.test(error.message) || attempt >= 3) throw error
        progress('Waiting for the server’s request limit')
        await new Promise((resolve) => setTimeout(resolve, 20_000))
        signal.throwIfAborted()
      }
    }
    for (const edit of fixOffsets(text, reply.edits)) {
      let from = 0
      for (const item of group) {
        if (edit.start >= from && edit.end <= from + item.text.length) {
          const local = { ...edit, id: `${item.id}-${out.length}`, start: edit.start - from, end: edit.end - from }
          const [before, after] = sentenceAround(item.text, local.start, local.end, local.replacement)
          out.push({ edit: local, blockId: item.id, before, after, blocked: describeViolations(protectedChanges(before, after)) })
          break
        }
        from += item.text.length + 2
      }
    }
  }
  return out
}

export const revisedBlock = (text: string, blockId: string, accepted: Proposal[]) =>
  applyEdits(text, accepted.filter((p) => p.blockId === blockId).map((p) => p.edit))

/** Revised LaTeX sources: accepted changes are mapped back into each file, protected syntax untouched. */
export function revisedSources(paper: Paper, accepted: Proposal[]): { name: string; source: string; applied: number; refused: number }[] {
  if (!paper.latex) return []
  let n = 0
  return paper.latex.files.map(({ name, doc }: { name: string; doc: Latex }) => {
    // paragraph numbering follows the same order as latexPaper
    const edits: Edit[] = []
    let refused = 0
    for (const paragraph of paragraphs(doc)) {
      const id = `p${++n}`
      for (const proposal of accepted.filter((p) => p.blockId === id)) {
        const mapped = toSourceEdit(paragraph, proposal.edit)
        if (mapped) edits.push(mapped)
        else refused++
      }
    }
    const result = rewriteLatex(doc, edits)
    return { name, source: result.source, applied: result.applied.length, refused: refused + result.refused }
  })
}
