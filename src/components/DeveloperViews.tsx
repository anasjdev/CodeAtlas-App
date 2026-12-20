import { useDeferredValue, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, BarChart3, Check, CheckCircle2, CircleDot, Copy, FileCode2, FileSearch, FlaskConical, FolderOpen, GitBranch, HardDrive, Layers3, ListTodo, Package, Search } from 'lucide-react'
import { analyzeDependencies, collectTodoItems, discoverTestCommands, discoverTests, getDependencyReachability, isProjectManifest } from '../developerAnalysis'
import type { ProjectData, SourceFile, TodoWorkflowState } from '../types'

export type DeveloperViewName = 'dependencies' | 'search' | 'todos' | 'tests' | 'overview'

type DeveloperViewProps = {
  view: DeveloperViewName
  project: ProjectData
  selectedPath: string | null
  onOpenSource: (path: string, line?: number) => void
  onUpdateTodo: (id: string, state: TodoWorkflowState) => void
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function PathButton({ path, onOpen, line, possible = false }: { path: string; onOpen: DeveloperViewProps['onOpenSource']; line?: number; possible?: boolean }) {
  return <button className="developer-path" type="button" onClick={() => onOpen(path, line)}>
    <FileCode2 size={14}/><span>{path}</span>{line && <small>:{line}</small>}{possible && <small className="possible-match">possible</small>}
  </button>
}

function EmptyState({ children }: { children: string }) {
  return <div className="developer-empty">{children}</div>
}

function DependenciesView({ project, selectedPath, onOpenSource }: Omit<DeveloperViewProps, 'view' | 'onUpdateTodo'>) {
  const analysis = useMemo(() => analyzeDependencies(project.files, project.edges), [project.files, project.edges])
  const [chosenPath, setChosenPath] = useState('')
  const [moduleSearch, setModuleSearch] = useState('')
  const activeFile = project.files.find(file => file.path === chosenPath)
    || project.files.find(file => file.path === selectedPath)
    || project.files[0]
  const suggestions = moduleSearch.trim()
    ? project.files.filter(file => file.path.toLowerCase().includes(moduleSearch.trim().toLowerCase())).slice(0, 8)
    : []
  const transitive = useMemo(() => activeFile
    ? getDependencyReachability(activeFile.path, analysis.uses, analysis.inferredEdges)
    : { paths: [], inferredOnly: new Set<string>() },
  [activeFile, analysis.uses, analysis.inferredEdges])
  const impacted = useMemo(() => activeFile
    ? getDependencyReachability(activeFile.path, analysis.usedBy, analysis.inferredEdges, true)
    : { paths: [], inferredOnly: new Set<string>() },
  [activeFile, analysis.usedBy, analysis.inferredEdges])
  const directUses = activeFile ? [...(analysis.uses.get(activeFile.path) || [])].sort() : []
  const directUseSet = new Set(directUses)
  const indirectUses = transitive.paths.filter(path => !directUseSet.has(path))
  const directDependents = activeFile ? [...(analysis.usedBy.get(activeFile.path) || [])].sort() : []
  const inferredDirectUses = new Set(directUses.filter(path => analysis.inferredEdges.has(`${activeFile?.path}\0${path}`)))
  const inferredDirectDependents = new Set(directDependents.filter(path => analysis.inferredEdges.has(`${path}\0${activeFile?.path}`)))

  const renderRelations = (paths: string[], empty: string, inferredOnly = new Set<string>()) => paths.length
    ? <div className="developer-path-list">{paths.map(path => <PathButton key={path} path={path} onOpen={onOpenSource} possible={inferredOnly.has(path)}/>)}</div>
    : <EmptyState>{empty}</EmptyState>

  return <div className="developer-view dependencies-view">
    <div className="developer-heading"><div className="developer-heading-icon"><GitBranch size={19}/></div><div><h2>Dependencies &amp; Impact</h2><p>Trace local import relationships and estimate which modules are affected by a change.</p></div></div>
    <div className="developer-callout"><AlertTriangle size={15}/><span>Static imports, literal dynamic imports, CommonJS, Python imports, and configured TypeScript aliases are scanned. A “possible” label means the local file match is inferred, not certain; external packages and computed imports may be missing.</span></div>
    <label className="developer-field"><span>Analyze a module</span><input value={moduleSearch || activeFile?.path || ''} onChange={event => setModuleSearch(event.target.value)} placeholder="Search a project file…"/></label>
    {suggestions.length > 0 && <div className="module-suggestions">{suggestions.map(file => <button type="button" key={file.path} onClick={() => { setChosenPath(file.path); setModuleSearch('') }}><FileCode2 size={13}/>{file.path}</button>)}</div>}
    {activeFile ? <>
      <div className="dependency-active"><span>SELECTED MODULE</span><code>{activeFile.path}</code></div>
      <div className="developer-metric-grid">
        <div><strong>{directUses.length}</strong><span>direct dependencies</span></div>
        <div><strong>{indirectUses.length}</strong><span>indirect dependencies</span></div>
        <div><strong>{impacted.paths.length}</strong><span>potentially affected</span></div>
      </div>
      <div className="dependency-columns">
        <section><h3><ArrowRight size={14}/>Direct dependencies</h3>{renderRelations(directUses, 'No local imports discovered.', inferredDirectUses)}</section>
        <section><h3><Layers3 size={14}/>Indirect dependencies</h3>{renderRelations(indirectUses, 'No indirect imports discovered.', transitive.inferredOnly)}</section>
        <section><h3><ArrowRight className="reverse-arrow" size={14}/>Direct dependents</h3>{renderRelations(directDependents, 'No direct dependents discovered.', inferredDirectDependents)}</section>
        <section><h3><Layers3 size={14}/>Change impact</h3>{renderRelations(impacted.paths, 'No other modules currently depend on this file.', impacted.inferredOnly)}</section>
      </div>
    </> : <EmptyState>No files are available for dependency analysis.</EmptyState>}
    <section className="cycle-section"><div className="developer-section-heading"><h3>Import cycles</h3><span>{analysis.cycles.length} detected</span></div>
      {analysis.cycles.length
        ? <div className="cycle-list">{analysis.cycles.slice(0, 30).map((cycle, index) => <div key={`${cycle[0]}-${index}`}><div className="cycle-label">CYCLE GROUP {index + 1} · {cycle.length} MODULES</div><div>{cycle.map((path, pathIndex) => <span key={path}><button type="button" onClick={() => onOpenSource(path)}>{path}</button>{pathIndex < cycle.length - 1 && <b> · </b>}</span>)}</div></div>)}</div>
        : <EmptyState>No circular local imports detected.</EmptyState>}
    </section>
  </div>
}

function CodeSearchView({ project, onOpenSource }: Omit<DeveloperViewProps, 'view' | 'selectedPath' | 'onUpdateTodo'>) {
  const [query, setQuery] = useState('')
  const [pathFilter, setPathFilter] = useState('')
  const [language, setLanguage] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const deferredQuery = useDeferredValue(query.trim())
  const languages = useMemo(() => [...new Set(project.files.map(file => file.language))].sort(), [project.files])
  const matches = useMemo(() => {
    if (!deferredQuery) return { count: 0, rows: [] as { file: SourceFile; line: number; text: string }[] }
    const needle = caseSensitive ? deferredQuery : deferredQuery.toLowerCase()
    const wordPattern = wholeWord ? new RegExp(`\\b${deferredQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, caseSensitive ? '' : 'i') : null
    const rows: { file: SourceFile; line: number; text: string }[] = []
    let count = 0
    project.files.filter(file => file.readable
      && (!language || file.language === language)
      && file.path.toLowerCase().includes(pathFilter.trim().toLowerCase()))
      .forEach(file => file.content.split(/\r?\n/).forEach((text, index) => {
        const found = wordPattern
          ? wordPattern.test(text)
          : (caseSensitive ? text : text.toLowerCase()).includes(needle)
        if (found) {
          count += 1
          if (rows.length < 200) rows.push({ file, line: index + 1, text: text.trim() })
        }
      }))
    return { count, rows }
  }, [project.files, deferredQuery, pathFilter, language, caseSensitive, wholeWord])

  return <div className="developer-view code-search-view">
    <div className="developer-heading"><div className="developer-heading-icon"><FileSearch size={19}/></div><div><h2>Code Search</h2><p>Find text across readable project files and jump straight to matching lines.</p></div></div>
    <div className="code-search-controls">
      <label className="developer-field"><span>Search source</span><div className="developer-input-with-icon"><Search size={15}/><input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search for a function, symbol, or string…"/></div></label>
      <div className="code-search-filters">
        <label className="developer-field"><span>Path contains</span><input value={pathFilter} onChange={event => setPathFilter(event.target.value)} placeholder="src/components"/></label>
        <label className="developer-field"><span>Language</span><select value={language} onChange={event => setLanguage(event.target.value)}><option value="">All languages</option>{languages.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
      </div>
      <div className="search-toggles"><label><input type="checkbox" checked={caseSensitive} onChange={event => setCaseSensitive(event.target.checked)}/>Match case</label><label><input type="checkbox" checked={wholeWord} onChange={event => setWholeWord(event.target.checked)}/>Whole word</label></div>
    </div>
    <div className="developer-section-heading search-result-heading"><h3>Matches</h3><span>{matches.count} matching line{matches.count === 1 ? '' : 's'}{matches.count > matches.rows.length ? ' · first 200 shown' : ''}</span></div>
    {!deferredQuery ? <EmptyState>Enter a search term to find matching source lines.</EmptyState> : matches.rows.length
      ? <div className="search-results">{matches.rows.map((row, index) => <button type="button" key={`${row.file.path}:${row.line}:${index}`} onClick={() => onOpenSource(row.file.path, row.line)}><span className="search-result-location"><code>{row.file.path}</code><small>Line {row.line}</small></span><code className="search-result-snippet">{row.text || ' '}</code></button>)}</div>
      : <EmptyState>No readable source lines match these filters.</EmptyState>}
  </div>
}

function TodosView({ project, onOpenSource, onUpdateTodo }: Omit<DeveloperViewProps, 'view' | 'selectedPath'>) {
  const items = useMemo(() => collectTodoItems(project.files), [project.files])
  const [statusFilter, setStatusFilter] = useState('all')
  const [markerFilter, setMarkerFilter] = useState('all')
  const [unfinishedOnly, setUnfinishedOnly] = useState(false)
  const statusOf = (id: string) => project.todoWorkflow?.[id]?.status || 'open'
  const counts = {
    open: items.filter(item => statusOf(item.id) === 'open').length,
    progress: items.filter(item => statusOf(item.id) === 'in-progress').length,
    done: items.filter(item => statusOf(item.id) === 'done').length,
  }
  const visible = items.filter(item => (statusFilter === 'all' || statusOf(item.id) === statusFilter)
    && (markerFilter === 'all' || item.marker === markerFilter)
    && (!unfinishedOnly || statusOf(item.id) !== 'done'))

  return <div className="developer-view todos-view">
    <div className="developer-heading"><div className="developer-heading-icon"><ListTodo size={19}/></div><div><h2>TODOs &amp; Work</h2><p>Turn inline TODO, FIXME, and XXX markers into a lightweight local work queue.</p></div></div>
    <div className="todo-summary">
      <div><strong>{items.length}</strong><span>markers found</span></div><div><strong>{counts.open}</strong><span>open</span></div><div><strong>{counts.progress}</strong><span>in progress</span></div><div><strong>{counts.done}</strong><span>done</span></div>
    </div>
    <div className="todo-filters">
      <label className="developer-field"><span>Status</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="open">Open</option><option value="in-progress">In progress</option><option value="done">Done</option></select></label>
      <label className="developer-field"><span>Marker</span><select value={markerFilter} onChange={event => setMarkerFilter(event.target.value)}><option value="all">All markers</option><option value="TODO">TODO</option><option value="FIXME">FIXME</option><option value="XXX">XXX</option></select></label>
      <label className="todo-unfinished-filter"><input type="checkbox" checked={unfinishedOnly} onChange={event => setUnfinishedOnly(event.target.checked)}/>Show unfinished only</label>
    </div>
    {visible.length ? <div className="todo-list">{visible.map(item => {
      const state = project.todoWorkflow?.[item.id] || { status: 'open', priority: 'normal', dueDate: '', note: '' } satisfies TodoWorkflowState
      const extraSummary = [
        state.dueDate ? `Due ${state.dueDate}` : '',
        state.note ? 'Note saved' : '',
      ].filter(Boolean).join(' · ') || 'Add due date or note'
      return <article className={`todo-item todo-${state.status}`} key={item.id}>
        <button type="button" className="todo-source" onClick={() => onOpenSource(item.path, item.line)}>
          {state.status === 'done' ? <CheckCircle2 size={16}/> : <CircleDot size={16}/>}
          <span className="todo-item-copy"><span><b className={`todo-marker marker-${item.marker.toLowerCase()}`}>{item.marker}</b><code>{item.path}:{item.line}</code></span><span className="todo-source-text">{item.text}</span></span>
        </button>
        <details className="todo-extra-fields">
          <summary>{extraSummary}</summary>
          <div>
            <label>Due date<input type="date" value={state.dueDate || ''} onChange={event => onUpdateTodo(item.id, { ...state, dueDate: event.target.value })}/></label>
            <label>Personal note<textarea rows={2} value={state.note || ''} onChange={event => onUpdateTodo(item.id, { ...state, note: event.target.value })} placeholder="Add context for this task…"/></label>
          </div>
        </details>
        <div className="todo-item-controls">
          <label><span className="sr-only">Status</span><select aria-label={`Status for ${item.path} line ${item.line}`} value={state.status} onChange={event => onUpdateTodo(item.id, { ...state, status: event.target.value as TodoWorkflowState['status'] })}><option value="open">Open</option><option value="in-progress">In progress</option><option value="done">Done</option></select></label>
          <label><span className="sr-only">Priority</span><select aria-label={`Priority for ${item.path} line ${item.line}`} value={state.priority} onChange={event => onUpdateTodo(item.id, { ...state, priority: event.target.value as TodoWorkflowState['priority'] })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label>
        </div>
      </article>
    })}</div> : <EmptyState>No TODO, FIXME, or XXX markers match these filters.</EmptyState>}
  </div>
}

function TestsView({ project, onOpenSource }: Omit<DeveloperViewProps, 'view' | 'selectedPath' | 'onUpdateTodo'>) {
  const discovery = useMemo(() => discoverTests(project.files), [project.files])
  const testCommands = useMemo(() => discoverTestCommands(project.files), [project.files])
  const sourceFiles = project.files.filter(file => file.readable && !file.test && ['typescript', 'javascript', 'python', 'shell'].includes(file.language))
  const pairedSources = new Set(discovery.flatMap(item => item.source ? [item.source.path] : []))
  const unpairedSources = sourceFiles.filter(file => !pairedSources.has(file.path))
  const pairedTests = discovery.filter(item => item.source)
  const unmatchedTests = discovery.filter(item => !item.source && !item.ambiguous.length)
  const ambiguousTests = discovery.filter(item => item.ambiguous.length)
  const testsBySource = useMemo(() => {
    const matches = new Map<string, { test: SourceFile; confidence: 'likely' | 'possible' | 'ambiguous' }[]>()
    discovery.forEach(item => {
      const pairedPaths = item.source
        ? [{ path: item.source.path, confidence: item.confidence || 'possible' as const }]
        : item.ambiguous.map(file => ({ path: file.path, confidence: 'ambiguous' as const }))
      pairedPaths.forEach(pair => {
        const sourceMatches = matches.get(pair.path) || []
        sourceMatches.push({ test: item.test, confidence: pair.confidence })
        matches.set(pair.path, sourceMatches)
      })
    })
    return matches
  }, [discovery])
  const [filter, setFilter] = useState('')
  const [copiedCommand, setCopiedCommand] = useState('')
  const [copyError, setCopyError] = useState('')
  const copyCommand = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command)
      setCopiedCommand(command)
      setCopyError('')
      window.setTimeout(() => setCopiedCommand(current => current === command ? '' : current), 1800)
    } catch {
      setCopiedCommand('')
      setCopyError('Clipboard access is unavailable. Select and copy the command manually.')
    }
  }
  const normalizedFilter = filter.trim().toLowerCase()
  const visibleTests = discovery.filter(item => `${item.test.path} ${item.source?.path || ''}`.toLowerCase().includes(normalizedFilter)).slice(0, 200)
  const visibleUnpaired = unpairedSources.filter(file => file.path.toLowerCase().includes(normalizedFilter)).slice(0, 200)
  const visibleSourcePairs = sourceFiles.filter(file => file.path.toLowerCase().includes(normalizedFilter)
    || (testsBySource.get(file.path) || []).some(match => match.test.path.toLowerCase().includes(normalizedFilter))).slice(0, 200)

  return <div className="developer-view tests-view">
    <div className="developer-heading"><div className="developer-heading-icon"><FlaskConical size={19}/></div><div><h2>Test Explorer</h2><p>Browse test-named files and likely source pairings in this project.</p></div></div>
    <div className="developer-callout"><AlertTriangle size={15}/><span>CodeAtlas runs as a static browser app and cannot launch local test processes. Use the detected commands below in your project terminal; test-file pairings are filename-based suggestions.</span></div>
    <section className="test-commands" aria-labelledby="test-commands-title">
      <div className="developer-section-heading"><h3 id="test-commands-title">Project test commands</h3><span>{testCommands.length} detected</span></div>
      {testCommands.length ? <div className="test-command-list">{testCommands.map(({ path, script, command }) => <article key={`${path}:${script}`}>
        <div><code>{path}</code><span>{script}</span></div>
        <code className="test-command-value">{command}</code>
        <button type="button" onClick={() => void copyCommand(command)} aria-label={`Copy ${command}`}><Copy size={13}/>{copiedCommand === command ? <><Check size={13}/>Copied</> : 'Copy command'}</button>
      </article>)}</div> : <EmptyState>No test scripts were found in readable package.json files.</EmptyState>}
      {copyError && <p className="test-command-error" role="status">{copyError}</p>}
      {testCommands.length > 0 && <p className="developer-footnote">Commands are read from project package.json files and are not executed by CodeAtlas. Run them from the corresponding project directory.</p>}
    </section>
    <div className="todo-summary test-summary">
      <div><strong>{discovery.length}</strong><span>test-named files</span></div><div><strong>{pairedTests.length}</strong><span>likely pairings</span></div><div><strong>{ambiguousTests.length}</strong><span>ambiguous matches</span></div><div><strong>{unpairedSources.length}</strong><span>sources without match</span></div>
    </div>
    <label className="developer-field test-filter"><span>Filter paths</span><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Search tests and source files…"/></label>
    <div className="developer-section-heading"><h3>Discovered test files</h3><span>{discovery.length} found{discovery.length > visibleTests.length ? ' · first 200 shown' : ''}</span></div>
    {visibleTests.length ? <div className="test-list">{visibleTests.map(item => <article key={item.test.path}>
      <div><span className="test-status"><FlaskConical size={14}/>{item.source ? item.confidence === 'likely' ? 'Likely source match' : 'Possible source match' : item.ambiguous.length ? 'Ambiguous match' : 'No source match'}</span><PathButton path={item.test.path} onOpen={onOpenSource}/></div>
      <div className="test-pairing">{item.source ? <><span>Possible source file</span><PathButton path={item.source.path} onOpen={onOpenSource}/></> : item.ambiguous.length ? <><span>Possible files</span>{item.ambiguous.slice(0, 5).map(file => <PathButton key={file.path} path={file.path} onOpen={onOpenSource}/>)}</> : <span>No likely paired source file found from naming alone.</span>}</div>
    </article>)}</div> : <EmptyState>No test-named files were discovered.</EmptyState>}
    <div className="developer-section-heading source-test-heading"><h3>Test files that may cover each source</h3><span>{sourceFiles.length} source files{sourceFiles.length > visibleSourcePairs.length ? ' · first 200 shown' : ''}</span></div>
    {visibleSourcePairs.length ? <div className="source-test-matches">{visibleSourcePairs.map(file => {
      const matches = testsBySource.get(file.path) || []
      return <article key={file.path}>
        <PathButton path={file.path} onOpen={onOpenSource}/>
        <div>{matches.length ? matches.map(match => <div className="source-test-match" key={match.test.path}><span className={`test-match-confidence ${match.confidence}`}>{match.confidence}</span><PathButton path={match.test.path} onOpen={onOpenSource}/></div>) : <span className="no-test-match">No test filename match found.</span>}</div>
      </article>
    })}</div> : <EmptyState>No source files match this filter.</EmptyState>}
    <div className="developer-section-heading unpaired-heading"><h3>Source files without a discovered test match</h3><span>{unpairedSources.length} files{unpairedSources.length > visibleUnpaired.length ? ' · first 200 shown' : ''}</span></div>
    {visibleUnpaired.length ? <div className="developer-path-list unpaired-list">{visibleUnpaired.map(file => <PathButton key={file.path} path={file.path} onOpen={onOpenSource}/>)}</div> : <EmptyState>All supported source files have a likely test filename match, or none are available.</EmptyState>}
    {unmatchedTests.length > 0 && <p className="developer-footnote">{unmatchedTests.length} discovered test file{unmatchedTests.length === 1 ? '' : 's'} have no likely source pairing. Pairings are suggestions based on paths and names.</p>}
  </div>
}

function OverviewView({ project, onOpenSource }: Omit<DeveloperViewProps, 'view' | 'selectedPath' | 'onUpdateTodo'>) {
  const files = project.files
  const languageCounts = useMemo(() => {
    const counts = new Map<string, number>()
    files.forEach(file => counts.set(file.language, (counts.get(file.language) || 0) + 1))
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [files])
  const largestFiles = useMemo(() => [...files].sort((a, b) => b.size - a.size).slice(0, 10), [files])
  const folders = useMemo(() => {
    const stats = new Map<string, { files: number; lines: number; bytes: number }>()
    files.forEach(file => {
      const parts = file.path.split('/')
      for (let index = 1; index < parts.length; index += 1) {
        const path = parts.slice(0, index).join('/')
        const current = stats.get(path) || { files: 0, lines: 0, bytes: 0 }
        current.files += 1
        current.lines += file.lines
        current.bytes += file.size
        stats.set(path, current)
      }
    })
    return [...stats].sort((a, b) => b[1].files - a[1].files || a[0].localeCompare(b[0])).slice(0, 10)
  }, [files])
  const entryPoints = files.filter(file => /^(?:index|main|app|server|cli|manage|entry)\.[^.]+$/i.test(file.name)).slice(0, 20)
  const manifests = files.filter(isProjectManifest)
  const totalBytes = files.reduce((total, file) => total + file.size, 0)
  const totalLines = files.reduce((total, file) => total + file.lines, 0)
  const todoCount = useMemo(() => collectTodoItems(files).length, [files])
  const dependencyCount = project.edges.filter(edge => edge.kind === 'dependency').length

  return <div className="developer-view overview-view">
    <div className="developer-heading"><div className="developer-heading-icon"><BarChart3 size={19}/></div><div><h2>Project Overview</h2><p>A local snapshot of project shape, languages, entry points, manifests, and file hotspots.</p></div></div>
    <div className="overview-metrics">
      <div><FileCode2 size={16}/><strong>{files.length.toLocaleString()}</strong><span>files</span></div>
      <div><FolderOpen size={16}/><strong>{project.folders.length.toLocaleString()}</strong><span>folders</span></div>
      <div><GitBranch size={16}/><strong>{dependencyCount.toLocaleString()}</strong><span>local imports</span></div>
      <div><ListTodo size={16}/><strong>{todoCount.toLocaleString()}</strong><span>work markers</span></div>
      <div><HardDrive size={16}/><strong>{formatBytes(totalBytes)}</strong><span>scanned size</span></div>
      <div><Layers3 size={16}/><strong>{totalLines.toLocaleString()}</strong><span>readable lines</span></div>
    </div>
    <div className="overview-columns">
      <section className="overview-card"><div className="developer-section-heading"><h3>Languages</h3><span>{languageCounts.length} types</span></div>
        {languageCounts.map(([name, count]) => <div className="language-row" key={name}><span>{name}</span><div><i style={{ width: `${files.length ? Math.max(2, count / files.length * 100) : 0}%` }}/></div><b>{count}</b></div>)}
      </section>
      <section className="overview-card"><div className="developer-section-heading"><h3>Largest files</h3><span>by file size</span></div>
        {largestFiles.map(file => <div className="overview-file-row" key={file.path}><PathButton path={file.path} onOpen={onOpenSource}/><span>{formatBytes(file.size)}</span></div>)}
      </section>
      <section className="overview-card"><div className="developer-section-heading"><h3>Largest folders</h3><span>by file count</span></div>
        {folders.length ? folders.map(([path, stats]) => <div className="folder-stat-row" key={path}><span><FolderOpen size={13}/><code>{path}</code></span><small>{stats.files} files · {stats.lines.toLocaleString()} lines</small></div>) : <EmptyState>No nested folders were found.</EmptyState>}
      </section>
      <section className="overview-card"><div className="developer-section-heading"><h3>Entry points</h3><span>name-based hints</span></div>
        {entryPoints.length ? <div className="developer-path-list">{entryPoints.map(file => <PathButton key={file.path} path={file.path} onOpen={onOpenSource}/>)}</div> : <EmptyState>No common entry-point filenames found.</EmptyState>}
      </section>
      <section className="overview-card overview-manifests"><div className="developer-section-heading"><h3>Project manifests</h3><span>{manifests.length} found</span></div>
        {manifests.length ? <div className="developer-path-list">{manifests.map(file => <PathButton key={file.path} path={file.path} onOpen={onOpenSource}/>)}</div> : <EmptyState>No recognized project manifests found.</EmptyState>}
      </section>
    </div>
    <p className="developer-footnote"><Package size={13}/>Overview values come from files scanned in this browser session; excluded folders and unreadable content may affect totals.</p>
  </div>
}

export function DeveloperView(props: DeveloperViewProps) {
  switch (props.view) {
    case 'dependencies':
      return <DependenciesView {...props}/>
    case 'search':
      return <CodeSearchView {...props}/>
    case 'todos':
      return <TodosView {...props}/>
    case 'tests':
      return <TestsView {...props}/>
    case 'overview':
      return <OverviewView {...props}/>
  }
}
