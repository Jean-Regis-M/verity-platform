/* Optional language models, run entirely in the browser. Text never leaves the device. */
import { AutoModelForCausalLM, AutoTokenizer, env, pipeline } from '@huggingface/transformers'
import { curvature } from './stats'

env.allowLocalModels = false

// pinned: the calibration was measured on these exact files. services/api/verity/intelligence/sources.py lists the same values.
const REVISION = {
  'Xenova/distilgpt2': 'a41c10485c18a64b6606729b6a082330cbd8f49e',
  'Xenova/all-MiniLM-L6-v2': '751bff37182d3f1213fa05d7196b954e230abad9',
  'HuggingFaceTB/SmolLM2-360M-Instruct': 'a10cc1512eabd3dde888204e902eca88bddb4951',
} as const

const progress = (label: string) => (p: { status: string; file?: string; progress?: number }) => {
  if (p.status === 'progress' && p.file?.endsWith('.onnx')) self.postMessage({ progress: `${label} ${Math.round(p.progress ?? 0)}%` })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cache = new Map<string, Promise<any>>()
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  if (!cache.has(key)) cache.set(key, load().catch((e) => { cache.delete(key); throw e }))
  return cache.get(key) as Promise<T>
}

const scorer = () =>
  once('lm', async () => ({
    tokenizer: await AutoTokenizer.from_pretrained('Xenova/distilgpt2', { revision: REVISION['Xenova/distilgpt2'] }),
    // the same int8 file the calibration in evaluation/train_detectors.py was fitted on
    model: await AutoModelForCausalLM.from_pretrained('Xenova/distilgpt2', {
      revision: REVISION['Xenova/distilgpt2'],
      dtype: 'q8',
      model_file_name: 'decoder_model',
      progress_callback: progress('Downloading language model'),
    }),
  }))

const embedder = () =>
  once('embed', () =>
    pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { revision: REVISION['Xenova/all-MiniLM-L6-v2'], dtype: 'q8', progress_callback: progress('Downloading embedding model') }),
  )

const generator = () =>
  once('gen', () =>
    pipeline('text-generation', 'HuggingFaceTB/SmolLM2-360M-Instruct', { revision: REVISION['HuggingFaceTB/SmolLM2-360M-Instruct'], dtype: 'q8', progress_callback: progress('Downloading rewriting model') }),
  )

async function detect(text: string) {
  const { tokenizer, model } = await scorer()
  const normalised = text.replace(/\s+/g, ' ').replace(/ ([.,;:!?%)\]])/g, '$1').trim()
  const inputs = await tokenizer(normalised, { truncation: true, max_length: 256 })
  const { logits } = await model(inputs)
  const ids = Array.from(inputs.input_ids.data as BigInt64Array, Number)
  return curvature(logits.data as Float32Array, logits.dims[2], ids)
}

async function embed(sentences: string[]) {
  const extractor = await embedder()
  const out: number[][] = []
  for (let i = 0; i < sentences.length; i += 16) {
    const tensor = await extractor(sentences.slice(i, i + 16), { pooling: 'mean', normalize: true })
    out.push(...(tensor.tolist() as number[][]))
  }
  return out
}

async function paraphrase(sentences: string[], instruction: string) {
  const generate = await generator()
  const out: string[] = []
  for (const [index, sentence] of sentences.entries()) {
    self.postMessage({ progress: `Rewriting sentence ${index + 1} of ${sentences.length}` })
    const messages = [
      { role: 'system', content: 'You edit prose. Reply with the rewritten sentence only. Keep every fact, number, name, citation and negation. Add nothing.' },
      { role: 'user', content: `${instruction}\n\nSentence: ${sentence}` },
    ]
    const result = await generate(messages, { max_new_tokens: Math.min(200, Math.ceil(sentence.length / 2)), do_sample: false, repetition_penalty: 1.1 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const reply = (result as any)[0].generated_text.at(-1).content as string
    out.push(reply.trim().split('\n')[0].replace(/^["“](.*)["”]$/, '$1').replace(/^(Rewritten( sentence)?|Sentence):\s*/i, ''))
  }
  return out
}

self.onmessage = async (event: MessageEvent) => {
  const { id, task, args } = event.data
  try {
    const result =
      task === 'detect' ? await detect(args[0]) : task === 'embed' ? await embed(args[0]) : await paraphrase(args[0], args[1])
    self.postMessage({ id, result })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
