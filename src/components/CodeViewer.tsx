import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Copy, FileCode2, X } from 'lucide-react'
import type { SourceFile } from '../types'

type Props = { file: SourceFile | null; onClose: () => void }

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

export function CodeViewer({ file, onClose }: Props) {
  const [expanded, setExpanded] = useState(true)
  const [copied, setCopied] = useState(false)
  const lines = useMemo(() => file?.content.split(/\r?\n/) || [], [file])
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
      <button onClick={onClose}><X size={15}/></button>
    </header>
    {expanded && <div className="code-scroll">
      {lines.map((line, index) => <div className="code-line" key={`${index}-${line}`} data-line={index + 1}>
        <span className="line-number">{index + 1}</span>
        <code dangerouslySetInnerHTML={{ __html: highlight(line) || ' ' }} />
      </div>)}
    </div>}
  </section>
}
