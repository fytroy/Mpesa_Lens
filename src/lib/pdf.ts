import { parseCsvStatement, parseStatementLines } from './parse'
import type { ParseResult } from './types'

export class PasswordNeeded extends Error {
  wrong: boolean
  constructor(wrong: boolean) {
    super(wrong ? 'Wrong password' : 'Password required')
    this.wrong = wrong
  }
}

/** Group pdf.js text items into visual lines by y position. */
async function pdfToLines(data: ArrayBuffer, password?: string): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker

  const task = pdfjs.getDocument({ data: new Uint8Array(data), password })
  let doc
  try {
    doc = await task.promise
  } catch (e: unknown) {
    const err = e as { name?: string; code?: number }
    if (err?.name === 'PasswordException') throw new PasswordNeeded(err.code === 2)
    throw e
  }
  const lines: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const items = content.items
      .filter((i): i is typeof i & { str: string; transform: number[] } => 'str' in i && i.str.trim() !== '')
      .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5] }))
    items.sort((a, b) => b.y - a.y || a.x - b.x)
    let curY: number | null = null
    let buf: { s: string; x: number }[] = []
    const flush = () => {
      if (buf.length) lines.push(buf.sort((a, b) => a.x - b.x).map((b) => b.s).join(' '))
      buf = []
    }
    for (const it of items) {
      if (curY === null || Math.abs(it.y - curY) > 3) {
        flush()
        curY = it.y
      }
      buf.push({ s: it.s, x: it.x })
    }
    flush()
  }
  await task.destroy()
  return lines
}

export async function parseFile(file: File, password?: string): Promise<ParseResult> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (isPdf) {
    const lines = await pdfToLines(await file.arrayBuffer(), password)
    return parseStatementLines(lines)
  }
  return parseCsvStatement(await file.text())
}
