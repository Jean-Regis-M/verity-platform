/**
 * Fast-DetectGPT analytic discrepancy and mean log-likelihood from raw logits.
 * Mirrors LanguageModel.scores in evaluation/train_detectors.py, which follows
 * get_sampling_discrepancy_analytic in baoguangsheng/fast-detect-gpt (MIT).
 */
export function curvature(logits: Float32Array, vocabulary: number, ids: number[]) {
  let observed = 0
  let mean = 0
  let variance = 0
  const count = ids.length - 1
  if (count < 1) throw new Error('Text is too short to score.')
  for (let t = 0; t < count; t++) {
    const row = logits.subarray(t * vocabulary, (t + 1) * vocabulary)
    let max = -Infinity
    for (const v of row) if (v > max) max = v
    let sum = 0
    for (const v of row) sum += Math.exp(v - max)
    const logSum = Math.log(sum)
    let first = 0
    let second = 0
    for (const v of row) {
      const lp = v - max - logSum
      const p = Math.exp(lp)
      first += p * lp
      second += p * lp * lp
    }
    observed += row[ids[t + 1]] - max - logSum
    mean += first
    variance += second - first * first
  }
  return { 'fast-detectgpt': (observed - mean) / Math.sqrt(variance), perplexity: observed / count }
}

export const cosine = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0) // unit vectors
