import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Copy, FileCode2, X } from 'lucide-react'
import type { SourceFile } from '../types'

type Props = { file: SourceFile | null; line: number | null; onClose: () => void }

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character] || character))

const highlight = (line: string) => {
  const pattern = /(\/\/.*$|#.*$|'(?:\\.|[^'])*'|"(?:\\.|[^"])*"|\b(?:import|from|export|const|let|var|function|return|if|else|for|while|class|extends|async|await|try|catch|throw|new|interface|type)\b|\b(?:true|false|null|undefined)\b)/g
  let output = ''
  let cursor = 0
  for (const match of line.matchAll(pattern)) {
    const index = match.index ?? 0
    output += escapeHtml(line.slice(cursor, index))
    const token = match[0]
    const kind = /^\/\/|^#/.test(token) ? 'comment' : /^['"]/.test(token) ? 'string' : /^(true|false|null|undefined)$/.test(token) ? 'literal' : 'keyword'
    output += `<span class="syntax-${kind}">${escapeHtml(token)}</span>`
    cursor = index + token.length
  }
  return output + escapeHtml(line.slice(cursor))
}

export function CodeViewer({ file, line, onClose }: Props) {
  const [expanded, setExpanded] = useState(true)
  const [copied, setCopied] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const lines = useMemo(() => file?.content.split(/\r?\n/) || [], [file])
  useEffect(() => {
    if (!line || !scrollRef.current) return
    const target = scrollRef.current.querySelector<HTMLElement>(`[data-line="${line}"]`)
    if (!target) return
    target.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [line, file])
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])
  if (!file) return null
  const copy = async () => {
    await navigator.clipboard.writeText(file.content)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }
  return <section className="code-viewer">
    <header>
      <button onClick={() => setExpanded(!expanded)}>{expanded ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</button>
      <FileCode2 size={15}/>
      <div><strong>{file.name}</strong><code>{file.path}</code></div>
      <button onClick={copy}>{copied ? 'Copied' : <Copy size={14}/>}</button>
      <button aria-label="Close source viewer" title="Close source viewer" onClick={onClose}><X size={15}/></button>
    </header>
    {expanded && <div ref={scrollRef} className="code-scroll">
      {!file.readable ? <p className="unavailable-preview">Preview unavailable for binary files or files larger than 2 MB. The file is still included in the project graph.</p> : lines.map((lineText, index) => <div className={`code-line ${line === index + 1 ? 'target-line' : ''}`} key={`${index}-${lineText}`} data-line={index + 1}>
        <span className="line-number">{index + 1}</span>
        <code dangerouslySetInnerHTML={{ __html: highlight(lineText) || ' ' }} />
      </div>)}
    </div>}
  </section>
}
