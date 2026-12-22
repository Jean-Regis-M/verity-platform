import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, fixOffsets } from './api'
import { applyToHtml, htmlToText, textToHtml } from './doc'
import { importFile } from './files'
import { buildProfile, compareToProfile } from './profile'
import { cosine, curvature } from './stats'
import { applyEdits, countWords, segment, splitSentences, toUtf16Offsets } from './text'

describe('offsets and text', () => {
  it('converts code-point offsets when the text has astral characters', () => {
    const text = '😀 in order to go'
    const [item] = fixOffsets(text, [{ start: 2, end: 13 }])
    expect(text.slice(item.start, item.end)).toBe('in order to')
    expect(toUtf16Offsets(text)(999)).toBe(text.length)
  })
  it('applies edits from the end so earlier offsets stay valid', () => {
    expect(applyEdits('aaa bbb ccc', [{ start: 0, end: 3, replacement: 'x' }, { start: 8, end: 11, replacement: 'longer' }])).toBe('x bbb longer')
  })
  it('segments highlights and skips overlaps', () => {
    const parts = segment('hello world', [{ start: 0, end: 5, id: 'a' }, { start: 3, end: 8, id: 'b' }])
    expect(parts.map((p) => p.id ?? '-')).toEqual(['a', '-'])
  })
  it('counts words and splits sentences with offsets', () => {
    expect(countWords("Don't stop — ever.")).toBe(3)
    const text = 'One here.  Two there.'
    expect(splitSentences(text).map((s) => text.slice(s.start, s.end))).toEqual(['One here.', 'Two there.'])
  })
})

describe('rich text bridge', () => {
  const html = '<h2>Title</h2><p>We <strong>utilize</strong> it.</p><ul><li><p>in order to win</p></li></ul>'
  it('extracts blocks separated by blank lines', () => {
    expect(htmlToText(html)).toBe('Title\n\nWe utilize it.\n\nin order to win')
  })
  it('applies suggestions without losing formatting', () => {
    const text = htmlToText(html)
    const at = (s: string) => ({ start: text.indexOf(s), end: text.indexOf(s) + s.length })
    const out = applyToHtml(html, [{ ...at('utilize'), replacement: 'use' }, { ...at('in order to'), replacement: 'to' }])
    expect(out).toContain('<h2>Title</h2>')
    expect(out).toContain('<strong>use</strong>')
    expect(out).toContain('<li><p>to win</p></li>')
  })
  it('escapes pasted markup and drops scripts from imported HTML', () => {
    expect(textToHtml('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>')
    expect(applyToHtml('<p>ok<script>alert(1)</script><a href="javascript:alert(1)">x</a></p>', [])).not.toMatch(/script|javascript:/)
  })
  it('refuses unsupported and oversized files', async () => {
    await expect(importFile(new File(['x'], 'a.exe'))).rejects.toThrow('Supported files')
    await expect(importFile(new File([new Uint8Array(6 * 1024 * 1024)], 'a.txt'))).rejects.toThrow('5 MB')
  })
})

describe('language-model statistics', () => {
  it('matches the analytic discrepancy for a tiny distribution', () => {
    // two positions, vocabulary of two, logits favouring token 0
    const logits = new Float32Array([Math.log(0.8), Math.log(0.2), Math.log(0.8), Math.log(0.2), 0, 0])
    const out = curvature(logits, 2, [0, 0, 0])
    const mean = 0.8 * Math.log(0.8) + 0.2 * Math.log(0.2)
    const variance = 0.8 * Math.log(0.8) ** 2 + 0.2 * Math.log(0.2) ** 2 - mean ** 2
    expect(out.perplexity).toBeCloseTo(Math.log(0.8), 5)
    expect(out['fast-detectgpt']).toBeCloseTo((2 * Math.log(0.8) - 2 * mean) / Math.sqrt(2 * variance), 5)
    expect(() => curvature(logits, 2, [0])).toThrow()
    expect(cosine([1, 0], [1, 0])).toBe(1)
  })
})

describe('writing profile', () => {
  it('keeps only aggregates and reports drift', () => {
    const sample = 'We measured the sensor. We logged the sensor output. We checked the sensor twice. '.repeat(10)
    const profile = buildProfile([sample])
    expect(JSON.stringify(profile)).not.toContain('We measured the sensor')
    expect(profile.terms).toContain('sensor')
    expect(compareToProfile(profile, sample)).toEqual([])
    const formal = 'Notwithstanding considerable methodological heterogeneity; the aggregated observations, taken collectively, demonstrate (albeit tentatively) substantial correspondence. '.repeat(5)
    expect(compareToProfile(profile, formal).length).toBeGreaterThan(2)
  })
})

describe('api client', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('explains network failure after one retry', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('offline'))
    vi.stubGlobal('fetch', fetch)
    await expect(api('/health')).rejects.toThrow(ApiError)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('surfaces server validation messages', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: [{ field: 'text', message: 'too long' }] }), { status: 422 })))
    await expect(api('/v1/rewrite', {})).rejects.toThrow('text: too long')
  })
})
