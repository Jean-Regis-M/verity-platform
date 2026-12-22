import { FileDown, FileText, Printer } from 'lucide-react'
import { useState } from 'react'
import { download, printReport, reportDocx, reportHtml, type Report } from '../lib/report'
import { Button, Card, Notice } from './ui'

export function ReportDownload({ build, filename }: { build: () => Report; filename: string }) {
  const [error, setError] = useState('')
  const name = `${filename}-${new Date().toISOString().slice(0, 10)}`
  const word = async () => {
    try {
      download(await reportDocx(build()), `${name}.docx`)
      setError('')
    } catch {
      setError('The Word file could not be created. Download the web page version instead.')
    }
  }
  return (
    <Card className="flex flex-wrap items-center gap-2">
      <div className="mr-auto">
        <h3 className="font-semibold">Full report</h3>
        <p className="text-sm text-muted">Results, explanations, limitations and your text, made on your device.</p>
      </div>
      <Button variant="primary" onClick={word}><FileDown className="size-4" aria-hidden />Download Word</Button>
      <Button onClick={() => printReport(build())}><Printer className="size-4" aria-hidden />Save as PDF</Button>
      <Button onClick={() => download(new Blob([reportHtml(build())], { type: 'text/html' }), `${name}.html`)}><FileText className="size-4" aria-hidden />Download web page</Button>
      {error && <div className="w-full"><Notice tone="bad">{error}</Notice></div>}
    </Card>
  )
}
