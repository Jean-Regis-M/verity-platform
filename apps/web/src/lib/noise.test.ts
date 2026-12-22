import { describe, expect, it } from 'vitest'
import type { Suggestion } from './harper'
import { falseAlarm, stripFurniture, vocabulary } from './noise'
import { structure } from './paper'

const alert = (text: string, problem: string, kind = 'Spelling'): Suggestion => {
  const start = text.indexOf(problem)
  return { id: 'h', start, end: start + problem.length, problem, message: '', kind, replacements: [] }
}
const check = (text: string, problem: string, kind = 'Spelling', pdf = true, context = text) => falseAlarm(alert(text, problem, kind), text, vocabulary(context), pdf)

describe('grammar noise', () => {
  it('hides names, identifiers, repeated terms, symbols, addresses, tables and PDF layout', () => {
    expect(check('We compare DetectGPT with others.', 'DetectGPT')).toBe('identifier or acronym')
    expect(check('The method of Zhang is simple.', 'Zhang')).toBe('name')
    expect(check('A sampler draws lprobs here.', 'lprobs', 'Spelling', true, 'lprobs lprobs lprobs')).toBe('term used throughout the document')
    expect(check('A model with 6 B parameters.', 'B', 'Word Choice')).toBe('symbol or initial')
    expect(check('See github.com/baoguangsheng today.', 'baoguangsheng')).toBe('web or email address')
    expect(check('GPT 0.91 0.88 0.77 0.66 teh 0.5', 'teh')).toBe('table, equation or figure text')
    expect(check('A line ends . ', ' ', 'Formatting')).toBe('layout of the PDF')
  })
  it('keeps real mistakes', () => {
    expect(check('The results was recieved late.', 'recieved')).toBeNull()
    expect(check('The the model works.', 'The the', 'Repetition')).toBeNull()
    expect(check('Teh model works.', 'Teh')).toBeNull()
    expect(check('A line ends . ', ' ', 'Formatting', false)).toBeNull()
  })
  it('removes running headers and page numbers but not body text', () => {
    const pages = [1, 2, 3, 4].map((n) => `Published at a conference\nBody of page ${'abcd'[n - 1]} is here.\nA second line about ${'efgh'[n - 1]}.\n${n}`)
    const out = stripFurniture(pages)
    expect(out.removed).toBe(8)
    expect(out.pages[0]).toBe('Body of page a is here.\nA second line about e.')
    const glued = [1, 2, 3].map((n) => (n < 3 ? `Published at a conference\nText ${'ab'[n - 1]}.\nMore ${'cd'[n - 1]}.` : 'Published at a conference\nMore text.\nEnd.'))
    expect(stripFurniture([...glued, 'Published at a conferenceRunning straight on.\nx.\ny.']).pages[3]).toBe('Running straight on.\nx.\ny.')
  })
  it('keeps the hyphen of a compound split across lines', () => {
    const paper = structure('a.pdf', 'PDF', ['We study machine-generated text. Such machine-\ngenerated text is com-\nmon.'])
    expect(paper.blocks[0].text).toContain('Such machine-generated text is common.')
  })
})
