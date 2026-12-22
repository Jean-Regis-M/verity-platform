/** Promise wrapper around the model worker. Models load only when first used. */
let worker: Worker | undefined
let nextId = 0
const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()
let onProgress: (message: string) => void = () => {}

function start() {
  worker = new Worker(new URL('./ml.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    if (data.progress) return onProgress(data.progress)
    const job = pending.get(data.id)
    pending.delete(data.id)
    if (data.error) job?.reject(new Error(data.error))
    else job?.resolve(data.result as never)
  }
  worker.onerror = () => {
    pending.forEach((job) => job.reject(new Error('The in-browser model stopped. Your device may not have enough memory.')))
    pending.clear()
    worker?.terminate()
    worker = undefined
  }
  return worker
}

function call<T>(task: string, args: unknown[], progress?: (m: string) => void): Promise<T> {
  if (progress) onProgress = progress
  const id = ++nextId
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: never) => void, reject })
    ;(worker ?? start()).postMessage({ id, task, args })
  })
}

export const ml = {
  detect: (text: string, progress?: (m: string) => void) => call<Record<string, number>>('detect', [text], progress),
  embed: (sentences: string[], progress?: (m: string) => void) => call<number[][]>('embed', [sentences], progress),
  paraphrase: (sentences: string[], instruction: string, progress?: (m: string) => void) =>
    call<string[]>('paraphrase', [sentences, instruction], progress),
}
