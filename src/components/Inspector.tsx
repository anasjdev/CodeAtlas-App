import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AlertTriangle, Bug, CheckCircle2, ChevronDown, ChevronRight, FileCode2, Folder, FolderOpen, GitBranch, LockKeyhole, StickyNote, Trash2 } from 'lucide-react'
import type { GraphNode, ProjectData } from '../types'

type Props = {
  project: ProjectData
  node: GraphNode | null
  onNote: (path: string, value: string) => void
  onDeleteNote: (path: string) => void
  onOpen: (path: string, finding?: 'error' | 'security' | 'todo') => void
  onOpenFolder: (id: string) => void
  onFocus: (id: string) => void
}

type ProjectFilesProps = Pick<Props, 'project' | 'onOpen' | 'onOpenFolder' | 'onFocus'> & { selected: string | null }

function ProjectFiles({ project, selected, onOpen, onOpenFolder, onFocus }: ProjectFilesProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['folder:']))
  const expansionTimer = useRef<number | null>(null)
  useEffect(() => () => {
    if (expansionTimer.current !== null) window.clearTimeout(expansionTimer.current)
  }, [])
  const children = useMemo(() => {
    const nodes = new Map(project.nodes.map(node => [node.id, node]))
    const result = new Map<string, GraphNode[]>()
    project.edges.filter(edge => edge.kind === 'contains').forEach(edge => {
      const child = nodes.get(edge.target)
      if (!child) return
      const siblings = result.get(edge.source) || []
      siblings.push(child)
      result.set(edge.source, siblings)
    })
    result.forEach(siblings => siblings.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === 'folder' ? -1 : 1
      return left.label.localeCompare(right.label)
    }))
    return result
  }, [project.edges, project.nodes])

  const root = project.nodes.find(node => node.id === 'folder:')
  const renderNode = (node: GraphNode, depth: number): ReactNode => {
    const isFolder = node.kind === 'folder'
    const childNodes = children.get(node.id) || []
    const isExpanded = expanded.has(node.id)
    const label = isFolder ? (node.path ? node.label : project.name) : node.path.split('/').pop() || node.label
    return <div className="project-tree-item" key={node.id}>
      <button
        type="button"
        className={`project-tree-row ${selected === node.id ? 'selected' : ''}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        title={`${node.path || project.name}${isFolder ? ' — double-click to open in graph' : ''}`}
        aria-current={selected === node.id ? 'true' : undefined}
        aria-expanded={isFolder ? isExpanded : undefined}
        onClick={event => {
          if (isFolder) {
            onFocus(node.id)
            if (childNodes.length && event.detail === 1) {
              if (expansionTimer.current !== null) window.clearTimeout(expansionTimer.current)
              expansionTimer.current = window.setTimeout(() => {
                setExpanded(current => {
                  const next = new Set(current)
                  if (next.has(node.id)) next.delete(node.id)
                  else next.add(node.id)
                  return next
                })
                expansionTimer.current = null
              }, 220)
            } else if (event.detail > 1 && expansionTimer.current !== null) {
              window.clearTimeout(expansionTimer.current)
              expansionTimer.current = null
            }
          } else {
            onOpen(node.path)
          }
        }}
        onDoubleClick={() => {
          if (isFolder) {
            if (expansionTimer.current !== null) window.clearTimeout(expansionTimer.current)
            expansionTimer.current = null
            onOpenFolder(node.id)
          }
        }}
      >
        {isFolder && childNodes.length > 0
          ? isExpanded ? <ChevronDown size={13}/> : <ChevronRight size={13}/>
          : <span className="project-tree-disclosure"/>}
        {isFolder
          ? isExpanded ? <FolderOpen size={14} className="folder-dot"/> : <Folder size={14} className="folder-dot"/>
          : <FileCode2 size={14} className={`lang-${node.language}`}/>}
        <span className="project-tree-label">{label}</span>
      </button>
      {isFolder && isExpanded && childNodes.length > 0 && <div>{childNodes.map(child => renderNode(child, depth + 1))}</div>}
    </div>
  }

  return <div className="project-files-tree" aria-label="Project files">
    {root ? renderNode(root, 0) : <p className="project-tree-empty">No project files found.</p>}
  </div>
}

export function Inspector({ project, node, onNote, onDeleteNote, onOpen, onOpenFolder, onFocus }: Props) {
  const savedNote = node ? project.notes[node.path] || '' : ''
  const [activeTab, setActiveTab] = useState<'module' | 'files'>('module')
  const draftKey = `${project.createdAt}:${node?.id || ''}`
  const [draftState, setDraftState] = useState({ key: draftKey, value: savedNote, isSaved: true })
  const draft = draftState.key === draftKey ? draftState.value : savedNote
  const isSaved = draftState.key !== draftKey || draftState.isSaved

  const incoming = node ? project.edges.filter(edge => edge.target === node.id && (node.kind === 'folder' || edge.kind === 'dependency')).length : 0
  const outgoing = node ? project.edges.filter(edge => edge.source === node.id && (node.kind === 'folder' || edge.kind === 'dependency')).length : 0
  const childCount = node ? project.edges.filter(edge => edge.kind === 'contains' && edge.source === node.id).length : 0
  const dependencies = useMemo(() => {
    if (!node || node.kind !== 'file') return null
    const nodes = new Map(project.nodes.map(item => [item.id, item]))
    const uses = project.edges
      .filter(edge => edge.kind === 'dependency' && edge.source === node.id)
      .map(edge => nodes.get(edge.target))
      .filter((item): item is GraphNode => Boolean(item))
    const usedBy = project.edges
      .filter(edge => edge.kind === 'dependency' && edge.target === node.id)
      .map(edge => nodes.get(edge.source))
      .filter((item): item is GraphNode => Boolean(item))
    return { uses, usedBy }
  }, [node, project.edges, project.nodes])
  const saveNote = () => {
    if (!node || draft === savedNote) return
    onNote(node.path, draft)
    setDraftState({ key: draftKey, value: draft, isSaved: true })
  }
  const deleteNote = () => {
    if (!node || !savedNote) return
    onDeleteNote(node.path)
    setDraftState({ key: draftKey, value: '', isSaved: true })
  }
  const handleNoteKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (!event.shiftKey || event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      saveNote()
    }
  }

  return <aside className="inspector">
    <div className="inspector-tabs" role="tablist" aria-label="Inspector panels">
      <button type="button" role="tab" aria-selected={activeTab === 'module'} className={activeTab === 'module' ? 'active' : ''} onClick={() => setActiveTab('module')}>Module</button>
      <button type="button" role="tab" aria-selected={activeTab === 'files'} className={activeTab === 'files' ? 'active' : ''} onClick={() => setActiveTab('files')}>Project files</button>
    </div>
    {activeTab === 'files' ? <ProjectFiles key={project.createdAt} project={project} selected={node?.id || null} onOpen={onOpen} onOpenFolder={onOpenFolder} onFocus={onFocus}/> : !node
      ? <div className="empty-inspector"><FileCode2 size={22}/><strong>Select a module</strong><span>Choose a node in the graph or browse your project files.</span></div>
      : <>
        <div className="inspector-head"><span className={`language-dot ${node.kind === 'folder' ? 'folder-dot' : `lang-${node.language}`}`}/><small>{node.kind === 'folder' ? 'Folder' : node.language}</small></div>
        <h2>{node.label}</h2><code>{node.path}</code>
        <div className="metric-row"><div><strong>{node.kind === 'folder' ? childCount : node.lines}</strong><span>{node.kind === 'folder' ? 'children' : 'lines'}</span></div><div><strong>{incoming}</strong><span>incoming</span></div><div><strong>{outgoing}</strong><span>outgoing</span></div></div>
        {node.kind === 'file' && <div className="health-list">
          {node.errors
            ? <button type="button" className="status-warning" aria-label={`Open code-pattern finding in ${node.path}`} onClick={() => onOpen(node.path, 'error')}><Bug size={15}/><span>{node.errors} suspicious code pattern{node.errors > 1 ? 's' : ''}</span></button>
            : <div className="status-good"><CheckCircle2 size={15}/><span>No suspicious code patterns</span></div>}
          {node.security.length
            ? <button type="button" className="status-error" aria-label={`Open security finding in ${node.path}`} onClick={() => onOpen(node.path, 'security')}><LockKeyhole size={15}/><span>{node.security.length} security pattern{node.security.length > 1 ? 's' : ''}</span></button>
            : <div className="status-good"><CheckCircle2 size={15}/><span>No security patterns</span></div>}
          {node.todos
            ? <button type="button" className="status-warning" aria-label={`Open TODO finding in ${node.path}`} onClick={() => onOpen(node.path, 'todo')}><AlertTriangle size={15}/><span>{node.todos} TODO marker{node.todos > 1 ? 's' : ''}</span></button>
            : <div className="status-good"><CheckCircle2 size={15}/><span>No TODO markers</span></div>}
          <div className={node.test ? 'status-good' : 'status-warning'}>{node.test ? <CheckCircle2 size={15}/> : <AlertTriangle size={15}/>}<span>{node.test ? 'Test file' : 'No test naming match'}</span></div>
        </div>}
        {dependencies && <section className="dependency-inspector" aria-label="Module dependencies">
          <h3><GitBranch size={14}/>Dependencies</h3>
          {dependencies.uses.length === 0 && dependencies.usedBy.length === 0
            ? <p>No local dependency connections found.</p>
            : <>
              {(['uses', 'usedBy'] as const).map(direction => {
                const items = direction === 'uses' ? dependencies.uses : dependencies.usedBy
                return <div className="dependency-group" key={direction}>
                  <strong>{direction === 'uses' ? 'Uses' : 'Used by'} <span>{items.length}</span></strong>
                  {items.map(item => <button type="button" key={item.id} title={`Focus ${item.path} in graph`} onClick={() => onFocus(item.id)}>{item.path}</button>)}
                </div>
              })}
            </>}
        </section>}
        <label className="note-label" htmlFor="architecture-note"><StickyNote size={14}/>{node.kind === 'folder' ? 'Folder note' : 'Architecture note'}</label>
        <textarea id="architecture-note" className="architecture-note" value={draft} onChange={event => setDraftState({ key: draftKey, value: event.target.value, isSaved: false })} onKeyDown={handleNoteKeyDown} placeholder="Document intent, constraints, or follow-up work…"/>
        <div className="note-actions"><span aria-live="polite">{isSaved ? 'Saved on this device' : 'Unsaved changes'} · Enter saves; Shift+Enter adds a line</span><div><button type="button" onClick={saveNote} disabled={draft === savedNote}><StickyNote size={13}/>Save note</button>{savedNote && <button type="button" className="delete-note-button" onClick={deleteNote} aria-label={`Delete note for ${node.label}`} title="Delete note"><Trash2 size={13}/></button>}</div></div>
      </>}
  </aside>
}
