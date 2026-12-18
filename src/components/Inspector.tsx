import { AlertTriangle, Bug, CheckCircle2, FileCode2, LockKeyhole, StickyNote } from 'lucide-react'
import type { GraphNode, ProjectData } from '../types'

type Props = { project: ProjectData; node: GraphNode | null; onNote: (path: string, value: string) => void }

export function Inspector({ project, node, onNote }: Props) {
  if (!node) return <aside className="inspector"><div className="empty-inspector"><FileCode2 size={22}/><strong>Select a module</strong><span>Click any node to inspect its architecture, health, and notes.</span></div></aside>
  const incoming = project.edges.filter(edge => edge.target === node.id).length
  const outgoing = project.edges.filter(edge => edge.source === node.id).length
  const childCount = project.edges.filter(edge => edge.kind === 'contains' && edge.source === node.id).length
  return <aside className="inspector">
    <div className="inspector-head"><span className={`language-dot ${node.kind === 'folder' ? 'folder-dot' : `lang-${node.language}`}`}/><small>{node.kind === 'folder' ? 'Folder' : node.language}</small></div>
    <h2>{node.label}</h2><code>{node.path}</code>
    <div className="metric-row"><div><strong>{node.kind === 'folder' ? childCount : node.lines}</strong><span>{node.kind === 'folder' ? 'children' : 'lines'}</span></div><div><strong>{incoming}</strong><span>incoming</span></div><div><strong>{outgoing}</strong><span>outgoing</span></div></div>
    {node.kind === 'file' && <div className="health-list">
      <div className={node.errors ? 'status-error' : 'status-good'}>{node.errors ? <Bug size={15}/> : <CheckCircle2 size={15}/>}<span>{node.errors ? `${node.errors} likely error pattern${node.errors > 1 ? 's' : ''}` : 'No likely error patterns'}</span></div>
      <div className={node.security.length ? 'status-error' : 'status-good'}>{node.security.length ? <LockKeyhole size={15}/> : <CheckCircle2 size={15}/>}<span>{node.security.length ? `${node.security.length} security pattern${node.security.length > 1 ? 's' : ''}` : 'No security patterns'}</span></div>
      <div className={node.todos ? 'status-warning' : 'status-good'}>{node.todos ? <AlertTriangle size={15}/> : <CheckCircle2 size={15}/>}<span>{node.todos ? `${node.todos} TODO marker${node.todos > 1 ? 's' : ''}` : 'No TODO markers'}</span></div>
      <div className={node.test ? 'status-good' : 'status-warning'}>{node.test ? <CheckCircle2 size={15}/> : <AlertTriangle size={15}/>}<span>{node.test ? 'Test file' : 'No test naming match'}</span></div>
    </div>}
    <label className="note-label"><StickyNote size={14}/>{node.kind === 'folder' ? 'Folder note' : 'Architecture note'}</label>
    <textarea className="architecture-note" value={project.notes[node.path] || ''} onChange={e => onNote(node.path, e.target.value)} placeholder="Document intent, constraints, or follow-up work…"/>
  </aside>
}
