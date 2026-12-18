import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Archive, Bug, Code2, Download, ExternalLink, FileJson, FolderOpen, LockKeyhole, Menu, Network, Search, ShieldCheck, StickyNote, Wrench, X } from 'lucide-react'
import { GraphCanvas } from './components/GraphCanvas'
import { Inspector } from './components/Inspector'
import { CodeViewer } from './components/CodeViewer'
import { buildProject, readFileList } from './parser'
import { loadProject, saveProject } from './indexedDbStorage'
import type { HealthIssue, ProjectData, SourceFile } from './types'

const download = (name: string, content: string, type: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character] || character))

function App() {
  const [project, setProject] = useState<ProjectData | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState<'graph' | 'health' | 'notes'>('graph')
  const [healthFilter, setHealthFilter] = useState<'all' | 'errors' | 'security' | 'maintenance'>('all')
  const [openFile, setOpenFile] = useState<string | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    loadProject().then(saved => {
      if (saved) setProject(saved)
    }).catch(() => setError('The saved project could not be opened.'))
  }, [])

  useEffect(() => {
    fileInput.current?.setAttribute('webkitdirectory', '')
  }, [])

  useEffect(() => {
    if (project) saveProject(project).catch(() => setError('The project could not be saved locally.'))
  }, [project])

  const importFiles = async (files: SourceFile[], projectName?: string) => {
    if (!files.length) {
      setError('No supported source files were found in that folder.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const name = projectName || files[0].path.split('/')[0] || 'Untitled project'
      setProject(buildProject(name, files))
      setSelected(null)
      setView('graph')
    } finally {
      setLoading(false)
    }
  }

  const openDirectory = () => {
    setError('')
    if (!fileInput.current) {
      setError('This browser cannot open a project folder.')
      return
    }
    fileInput.current.click()
  }

  const fileFallback = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!event.target.files?.length) return
    setLoading(true)
    setError('')
    try {
      const selectedFiles = [...event.target.files]
      const relativePath = (selectedFiles[0] as File & { webkitRelativePath?: string }).webkitRelativePath
      const projectName = relativePath?.split('/')[0]
      await importFiles(await readFileList(event.target.files), projectName)
    } catch {
      setError('The selected folder could not be parsed.')
    } finally {
      setLoading(false)
      event.target.value = ''
    }
  }

  const selectedNode = project?.nodes.find(node => node.id === selected) || null
  const openSourceFile = project?.files.find(file => file.path === openFile) || null
  const searchMatches = useMemo(() => {
    if (!project) return []
    const normalized = query.trim().toLowerCase()
    if (!normalized) return project.nodes
    return project.nodes.filter(node => `${node.label} ${node.path} ${node.group}`.toLowerCase().includes(normalized))
  }, [project, query])
  const issues = useMemo<HealthIssue[]>(() => {
    if (!project) return []
    const output: HealthIssue[] = []
    project.nodes.forEach(node => {
      const source = project.files.find(file => file.path === node.path)
      const sourceLines = source?.content.split(/\r?\n/) || []
      const errorLine = sourceLines.findIndex(line => /console\.error|throw\s+new\s+Error|catch\s*\([^)]*\)\s*\{\s*\}/.test(line))
      const securityLine = sourceLines.findIndex(line => /(?:sk-|AKIA|ASIA|gh[pousr]_|github_pat_|AIza|postgres:\/\/|mysql:\/\/|mongodb|redis:\/\/|BEGIN .*PRIVATE KEY|api[_-]?key|secret|token|password)\s*[:=]?/.test(line))
      const todoLine = sourceLines.findIndex(line => /TODO|FIXME/.test(line))
      if (node.errors) output.push({ type: 'error', category: 'errors', severity: 'high', label: `${node.errors} likely error pattern${node.errors > 1 ? 's' : ''}`, detail: node.path, path: node.path, line: errorLine >= 0 ? errorLine + 1 : undefined, snippet: errorLine >= 0 ? sourceLines[errorLine].trim() : undefined })
      if (node.security.length) output.push({ type: 'security', category: 'security', severity: 'high', label: `${node.security.length} security pattern${node.security.length > 1 ? 's' : ''}`, detail: `${node.path} · ${node.security.join(', ')}`, path: node.path, line: securityLine >= 0 ? securityLine + 1 : undefined, snippet: securityLine >= 0 ? sourceLines[securityLine].trim() : undefined })
      if (node.todos) output.push({ type: 'todo', category: 'maintenance', severity: 'low', label: `${node.todos} TODO marker${node.todos > 1 ? 's' : ''}`, detail: node.path, path: node.path, line: todoLine >= 0 ? todoLine + 1 : undefined, snippet: todoLine >= 0 ? sourceLines[todoLine].trim() : undefined })
      if (node.lines > 500) output.push({ type: 'large', category: 'maintenance', severity: 'medium', label: 'Large module', detail: `${node.lines} lines`, path: node.path })
      if (!node.test && node.language !== 'css' && node.language !== 'json') output.push({ type: 'test', category: 'maintenance', severity: 'low', label: 'No test naming match', detail: node.path, path: node.path })
    })
    project.nodes.forEach(node => {
      const connected = project.edges.some(edge => edge.source === node.id || edge.target === node.id)
      if (!connected) output.push({ type: 'orphan', category: 'maintenance', severity: 'low', label: 'Orphan module', detail: node.path, path: node.path })
    })
    return output
  }, [project])

  const visibleIssues = issues.filter(issue => healthFilter === 'all' || issue.category === healthFilter)

  const exportJson = () => {
    if (!project) {
      setError('Open a project before exporting.')
      return
    }
    download(`${project.name}-codeatlas.json`, JSON.stringify(project, null, 2), 'application/json')
  }

  const exportMarkdown = () => {
    if (!project) {
      setError('Open a project before exporting.')
      return
    }
    const lines = [`# ${project.name} — Architecture Report`, '', `Generated ${new Date().toLocaleString()}`, '', `- ${project.nodes.length} modules`, `- ${project.edges.length} dependencies`, `- ${issues.length} health findings`, '', '## Modules']
    project.nodes.forEach(node => lines.push(`- \`${node.path}\` — ${node.lines} lines, ${node.language}`))
    lines.push('', '## Architecture Notes')
    Object.entries(project.notes).forEach(([path, note]) => lines.push(`### ${path}`, '', note || '_No note_', ''))
    download(`${project.name}-architecture.md`, lines.join('\n'), 'text/markdown')
  }

  const exportHtml = () => {
    if (!project) {
      setError('Open a project before exporting.')
      return
    }
    const rows = project.nodes.map(node => `<tr><td>${escapeHtml(node.path)}</td><td>${escapeHtml(node.language)}</td><td>${node.lines}</td><td>${node.todos}</td></tr>`).join('')
    const name = escapeHtml(project.name)
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${name} — CodeAtlas Report</title><style>body{font:14px/1.6 system-ui;max-width:900px;margin:48px auto;padding:0 24px;color:#18181b}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:10px;text-align:left}code{background:#eee;padding:2px 5px}</style></head><body><h1>${name}</h1><p>Architecture report generated by CodeAtlas.</p><h2>Summary</h2><p>${project.nodes.length} modules · ${project.edges.length} dependencies · ${issues.length} findings</p><table><thead><tr><th>Module</th><th>Language</th><th>Lines</th><th>TODOs</th></tr></thead><tbody>${rows}</tbody></table></body></html>`
    download(`${project.name}-architecture.html`, html, 'text/html')
  }

  const updateNote = (path: string, value: string) => {
    if (!project) return
    setProject({ ...project, notes: { ...project.notes, [path]: value } })
  }

  const navigateView = (nextView: 'graph' | 'health' | 'notes') => {
    if (!project) {
      setError('Open a project to use this view.')
      return
    }
    if (nextView === 'health') setOpenFile(null)
    setView(nextView)
    setMobileNav(false)
  }

  return <div className="codeatlas">
    <header className="topbar">
      <button className="mobile-menu" onClick={() => setMobileNav(!mobileNav)}><Menu size={18}/></button>
      <div className="wordmark"><span><Network size={18}/></span><strong>CodeAtlas</strong><small>LOCAL ARCHITECTURE</small></div>
      <div className="top-actions">
        <button onClick={openDirectory} disabled={loading}><FolderOpen size={15}/>{loading ? 'Reading…' : 'Open folder'}</button>
        <button onClick={exportJson}><FileJson size={15}/>JSON</button>
        <button onClick={exportMarkdown}><Download size={15}/>Markdown</button>
        <button onClick={exportHtml}><Archive size={15}/>Export</button>
      </div>
    </header>
    <input ref={fileInput} hidden type="file" multiple accept=".ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.css,.scss,.sass,.html,.json" onChange={fileFallback}/>
    <aside className={`navrail ${mobileNav ? 'open' : ''}`}>
      <button className={view === 'graph' ? 'active' : ''} onClick={() => navigateView('graph')}><Network size={18}/><span>Graph</span></button>
      <button className={view === 'health' ? 'active' : ''} onClick={() => navigateView('health')}><ShieldCheck size={18}/><span>Health & Security</span></button>
      <button className={view === 'notes' ? 'active' : ''} onClick={() => navigateView('notes')}><StickyNote size={18}/><span>Notes</span></button>
      <div/>
      <button onClick={openDirectory}><FolderOpen size={18}/><span>Import</span></button>
    </aside>
    <main>
      {error && <div className="error-banner"><AlertTriangle size={15}/><span>{error}</span><button onClick={() => setError('')}><X size={14}/></button></div>}
      {!project ? <section className="welcome">
        <div className="welcome-content">
          <span className="eyebrow">PRIVATE · LOCAL · OFFLINE</span>
          <h1>See your codebase<br/>as an <em>architecture.</em></h1>
          <p>Open a project folder. CodeAtlas maps modules, dependencies, tests, TODOs, and architecture decisions—without uploading a single file.</p>
          <button className="primary" onClick={openDirectory}><FolderOpen size={17}/>Open local project</button>
          <div className="trust-row"><span><ShieldCheck size={14}/>Nothing leaves your browser</span><span><Code2 size={14}/>No account required</span></div>
        </div>
      </section> : <section className="workspace">
        <div className="workspace-head">
          <div><small>PROJECT</small><h1>{project.name}</h1></div>
          <div className="project-stats"><span><strong>{project.nodes.length}</strong>modules</span><span><strong>{project.edges.length}</strong>dependencies</span><span><strong>{issues.length}</strong>findings</span></div>
          <label className="search"><Search size={14}/><input aria-label="Search modules and file paths" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find index.html or a file…"/>{query && <span className="search-count">{searchMatches.length} match{searchMatches.length === 1 ? '' : 'es'}</span>}<button className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}><X size={13}/></button></label>
        </div>
        {view === 'graph' && <div className="workspace-body"><GraphCanvas project={project} selected={selected} onSelect={setSelected} onOpen={id => setOpenFile(id)} query={query}/><Inspector project={project} node={selectedNode} onNote={updateNote}/></div>}
        {view === 'health' && <div className="health-view">
          <div className="health-summary"><ShieldCheck size={28}/><h2>Health & Security</h2><p>{issues.length === 0 ? 'No automated findings.' : `${issues.length} findings worth reviewing.`}</p></div>
          <div className="health-tabs">
            <button className={healthFilter === 'all' ? 'active' : ''} onClick={() => setHealthFilter('all')}><Wrench size={13}/>All findings</button>
            <button className={healthFilter === 'errors' ? 'active' : ''} onClick={() => setHealthFilter('errors')}><Bug size={13}/>Bugs & Errors</button>
            <button className={healthFilter === 'security' ? 'active' : ''} onClick={() => setHealthFilter('security')}><LockKeyhole size={13}/>Security</button>
            <button className={healthFilter === 'maintenance' ? 'active' : ''} onClick={() => setHealthFilter('maintenance')}><Wrench size={13}/>Maintenance</button>
          </div>
          <div className="issue-grid">{visibleIssues.map((issue,index) => <button key={`${issue.path}-${index}`} className={`severity-${issue.severity}`} title={issue.snippet || issue.detail} onClick={() => { setSelected(issue.path || null); setOpenFile(issue.path || null); setView('graph') }}><AlertTriangle size={15}/><div><strong>{issue.label}</strong><span>{issue.detail}</span>{issue.line && <code>Line {issue.line}: {issue.snippet}</code>}</div></button>)}</div>
          {visibleIssues.length === 0 && <div className="empty-notes"><ShieldCheck size={24}/><span>No findings in this category.</span></div>}
        </div>}
        {view === 'notes' && <div className="notes-view"><h2>Architecture notes</h2><p>Decision records and implementation context attached to modules.</p>{Object.entries(project.notes).filter(([,note]) => note).map(([path,note]) => <article key={path}><code>{path}</code><p>{note}</p></article>)}{Object.values(project.notes).every(note => !note) && <div className="empty-notes"><StickyNote size={24}/><span>Select a module in the graph and add its first architecture note.</span></div>}</div>}
      </section>}
      {openSourceFile && <CodeViewer file={openSourceFile} onClose={() => setOpenFile(null)}/>}
    </main>
    <footer><span><ShieldCheck size={13}/>Your project stays on this device</span><a href="https://anasjdev.github.io/MY_SKILLS/" target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>Built by Anas Interactive</a></footer>
  </div>
}

export default App
