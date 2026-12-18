import { useState, type KeyboardEvent } from 'react'
import { AlertTriangle, Bug, CheckCircle2, FileCode2, LockKeyhole, StickyNote } from 'lucide-react'
import type { GraphNode, ProjectData } from '../types'

type Props = {
  project: ProjectData
  node: GraphNode | null
  onNote: (path: string, value: string) => void
  onOpen: (path: string, finding?: 'error' | 'security' | 'todo') => void
}

export function Inspector({ project, node, onNote, onOpen }: Props) {
  const savedNote = node ? project.notes[node.path] || '' : ''
  const [draft, setDraft] = useState(savedNote)
  const [isSaved, setIsSaved] = useState(true)

  if (!node) return <aside className="inspector"><div className="empty-inspector"><FileCode2 size={22}/><strong>Select a module</strong><span>Click any node to inspect its architecture, health, and notes.</span></div></aside>
  const incoming = project.edges.filter(edge => edge.target === node.id).length
  const outgoing = project.edges.filter(edge => edge.source === node.id).length
  const childCount = project.edges.filter(edge => edge.kind === 'contains' && edge.source === node.id).length
  const saveNote = () => {
    if (draft === savedNote) return
    onNote(node.path, draft)
    setIsSaved(true)
  }
  const handleNoteKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (!event.shiftKey || event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      saveNote()
    }
  }
  return <aside className="inspector">
    <div className="inspector-head"><span className={`language-dot ${node.kind === 'folder' ? 'folder-dot' : `lang-${node.language}`}`}/><small>{node.kind === 'folder' ? 'Folder' : node.language}</small></div>
    <h2>{node.label}</h2><code>{node.path}</code>
    <div className="metric-row"><div><strong>{node.kind === 'folder' ? childCount : node.lines}</strong><span>{node.kind === 'folder' ? 'children' : 'lines'}</span></div><div><strong>{incoming}</strong><span>incoming</span></div><div><strong>{outgoing}</strong><span>outgoing</span></div></div>
    {node.kind === 'file' && <div className="health-list">
      <button type="button" className={node.errors ? 'status-warning' : 'status-good'} aria-label={`Open code-pattern finding in ${node.path}`} onClick={() => onOpen(node.path, 'error')}>{node.errors ? <Bug size={15}/> : <CheckCircle2 size={15}/>}<span>{node.errors ? `${node.errors} suspicious code pattern${node.errors > 1 ? 's' : ''}` : 'No suspicious code patterns'}</span></button>
      <button type="button" className={node.security.length ? 'status-error' : 'status-good'} aria-label={`Open security finding in ${node.path}`} onClick={() => onOpen(node.path, 'security')}>{node.security.length ? <LockKeyhole size={15}/> : <CheckCircle2 size={15}/>}<span>{node.security.length ? `${node.security.length} security pattern${node.security.length > 1 ? 's' : ''}` : 'No security patterns'}</span></button>
      <button type="button" className={node.todos ? 'status-warning' : 'status-good'} aria-label={`Open TODO finding in ${node.path}`} onClick={() => onOpen(node.path, 'todo')}>{node.todos ? <AlertTriangle size={15}/> : <CheckCircle2 size={15}/>}<span>{node.todos ? `${node.todos} TODO marker${node.todos > 1 ? 's' : ''}` : 'No TODO markers'}</span></button>
      <button type="button" className={node.test ? 'status-good' : 'status-warning'} aria-label={`Open source for test status in ${node.path}`} onClick={() => onOpen(node.path)}>{node.test ? <CheckCircle2 size={15}/> : <AlertTriangle size={15}/>}<span>{node.test ? 'Test file' : 'No test naming match'}</span></button>
    </div>}
    <label className="note-label" htmlFor="architecture-note"><StickyNote size={14}/>{node.kind === 'folder' ? 'Folder note' : 'Architecture note'}</label>
    <textarea id="architecture-note" className="architecture-note" value={draft} onChange={event => { setDraft(event.target.value); setIsSaved(false) }} onKeyDown={handleNoteKeyDown} placeholder="Document intent, constraints, or follow-up work…"/>
    <div className="note-actions"><span aria-live="polite">{isSaved ? 'Saved on this device' : 'Unsaved changes'} · Enter saves; Shift+Enter adds a line</span><button type="button" onClick={saveNote} disabled={draft === savedNote}><StickyNote size={13}/>Save note</button></div>
  </aside>
}
