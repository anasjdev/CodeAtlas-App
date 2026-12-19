import type { ReactNode } from 'react'

function safeHref(href: string) {
  const trimmed = href.trim()
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) return trimmed
  if (!trimmed.includes(':') && !trimmed.startsWith('//') && !trimmed.includes('\\')) return trimmed
  return null
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const tokenPattern = /(\[[^\]]+\]\([^)]+\)|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_)/g
  let lastIndex = 0
  let tokenIndex = 0

  for (const match of text.matchAll(tokenPattern)) {
    const value = match[0]
    const index = match.index || 0
    if (index > lastIndex) nodes.push(text.slice(lastIndex, index))

    if (value.startsWith('[')) {
      const linkMatch = value.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      const href = linkMatch ? safeHref(linkMatch[2]) : null
      nodes.push(linkMatch && href
        ? <a key={`link-${tokenIndex}`} href={href} target={/^https?:\/\//i.test(href) ? '_blank' : undefined} rel={/^https?:\/\//i.test(href) ? 'noopener noreferrer' : undefined}>{renderInline(linkMatch[1])}</a>
        : value)
    } else if (value.startsWith('`')) {
      nodes.push(<code key={`code-${tokenIndex}`}>{value.slice(1, -1)}</code>)
    } else if (value.startsWith('**') || value.startsWith('__')) {
      nodes.push(<strong key={`strong-${tokenIndex}`}>{renderInline(value.slice(2, -2))}</strong>)
    } else if (value.startsWith('~~')) {
      nodes.push(<del key={`del-${tokenIndex}`}>{renderInline(value.slice(2, -2))}</del>)
    } else {
      nodes.push(<em key={`em-${tokenIndex}`}>{renderInline(value.slice(1, -1))}</em>)
    }

    lastIndex = index + value.length
    tokenIndex += 1
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

function isBlockStart(line: string) {
  return /^```|^#{1,6}\s|^\s*([-*+]\s|\d+[.)]\s)|^>\s|^([-*_]\s*){3,}$/.test(line)
}

export function MarkdownMessage({ text }: { text: string }) {
  const lines = text.split(/\r?\n/)
  const blocks: ReactNode[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }

    if (line.startsWith('```')) {
      const codeLines: string[] = []
      index += 1
      while (index < lines.length && !lines[index].startsWith('```')) {
        codeLines.push(lines[index])
        index += 1
      }
      if (index < lines.length) index += 1
      blocks.push(<pre key={`pre-${index}`}><code>{codeLines.join('\n')}</code></pre>)
      continue
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      const level = Math.min(3 + heading[1].length - 1, 6)
      const content = renderInline(heading[2])
      if (level === 3) blocks.push(<h3 key={`heading-${index}`}>{content}</h3>)
      else if (level === 4) blocks.push(<h4 key={`heading-${index}`}>{content}</h4>)
      else if (level === 5) blocks.push(<h5 key={`heading-${index}`}>{content}</h5>)
      else blocks.push(<h6 key={`heading-${index}`}>{content}</h6>)
      index += 1
      continue
    }

    if (/^\s*([-*+]\s|\d+[.)]\s)/.test(line)) {
      const ordered = /^\s*\d+[.)]\s/.test(line)
      const items: string[] = []
      while (index < lines.length && /^\s*([-*+]\s|\d+[.)]\s)/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*(?:[-*+]\s|\d+[.)]\s)/, ''))
        index += 1
      }
      const content = items.map((item, itemIndex) => <li key={`item-${itemIndex}`}>{renderInline(item)}</li>)
      blocks.push(ordered ? <ol key={`list-${index}`}>{content}</ol> : <ul key={`list-${index}`}>{content}</ul>)
      continue
    }

    if (line.startsWith('> ')) {
      const quote: string[] = []
      while (index < lines.length && lines[index].startsWith('> ')) {
        quote.push(lines[index].slice(2))
        index += 1
      }
      blocks.push(<blockquote key={`quote-${index}`}>{quote.map((value, quoteIndex) => <p key={`quote-line-${quoteIndex}`}>{renderInline(value)}</p>)}</blockquote>)
      continue
    }

    if (/^([-*_]\s*){3,}$/.test(line)) {
      blocks.push(<hr key={`rule-${index}`}/>)
      index += 1
      continue
    }

    const paragraph: string[] = [line]
    index += 1
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraph.push(lines[index])
      index += 1
    }
    blocks.push(<p key={`paragraph-${index}`}>{renderInline(paragraph.join(' '))}</p>)
  }

  return <div className="ai-markdown">{blocks}</div>
}
