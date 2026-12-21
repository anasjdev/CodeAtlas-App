import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AlertTriangle, Archive, BarChart3, Bug, CircleHelp, Code2, Download, ExternalLink, FileJson, FileSearch, FlaskConical, FolderOpen, GitBranch, ListTodo, LockKeyhole, Menu, Network, Pin, PinOff, Search, ShieldCheck, Sparkles, StickyNote, Trash2, Wrench, X } from 'lucide-react'
import { GraphCanvas } from './components/GraphCanvas'
import { Inspector } from './components/Inspector'
import { CodeViewer } from './components/CodeViewer'
import { AiFixDialog } from './components/AiFixDialog'
import { AiSettingsDialog } from './components/AiSettingsDialog'
import { AiStudio } from './components/AiStudio'
import { OnboardingGuide } from './components/OnboardingGuide'
import { DeveloperView, type DeveloperViewName } from './components/DeveloperViews'
import { buildProject, findFindingLocations, getSecurityGuidance, parseFile, readFileList } from './parser'
import { loadAiChats, loadProject, saveAiChat, saveProject } from './indexedDbStorage'
import { collectTodoItems } from './developerAnalysis'
import type { HealthIssue, ProjectData, SourceFile, TodoWorkflowState } from './types'
import type { AiChatTurn, AiConversation, AiFileChange } from './aiChat'
import type { AiProviderConfig } from './aiProvider'
import { usePageSeo } from './seo'

const ONBOARDING_SEEN_KEY = 'codeatlas:basics-onboarding-seen'
const NAV_LABELS_PINNED_KEY = 'codeatlas:nav-labels-pinned'
const NAV_LABELS_PINNED_EVENT = 'codeatlas:nav-labels-pinned-change'
type WorkspaceView = 'graph' | 'health' | 'notes' | 'ai' | DeveloperViewName
const isDeveloperView = (view: WorkspaceView): view is DeveloperViewName => (
  view === 'dependencies' || view === 'search' || view === 'todos' || view === 'tests' || view === 'overview'
)

function subscribeNavLabelsPinned(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener(NAV_LABELS_PINNED_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(NAV_LABELS_PINNED_EVENT, onChange)
  }
}

function getNavLabelsPinned() {
  return localStorage.getItem(NAV_LABELS_PINNED_KEY) !== 'false'
}

const download = (name: string, content: string, type: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const createAiConversationId = () => typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`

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
  const [scanProgress, setScanProgress] = useState<{ completed: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [view, setView] = useState<WorkspaceView>('graph')
  const [aiConfig, setAiConfig] = useState<AiProviderConfig | null>(null)
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false)
  const [pendingAiStudio, setPendingAiStudio] = useState(false)
  const [aiStudioAutoRequest, setAiStudioAutoRequest] = useState<{ id: string; prompt: string } | null>(null)
  const [aiFixIssue, setAiFixIssue] = useState<HealthIssue | null>(null)
  const [aiChats, setAiChats] = useState<AiConversation[]>([])
  const [activeAiChatId, setActiveAiChatId] = useState<string | null>(null)
  const [aiChatsLoaded, setAiChatsLoaded] = useState(false)
  const [aiChatTurns, setAiChatTurns] = useState<AiChatTurn[]>([])
  const [guideOpen, setGuideOpen] = useState(false)
  const [healthFilter, setHealthFilter] = useState<'all' | 'errors' | 'security' | 'maintenance'>('all')
  const [openFile, setOpenFile] = useState<string | null>(null)
  const [openLine, setOpenLine] = useState<number | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const navLabelsPinned = useSyncExternalStore(subscribeNavLabelsPinned, getNavLabelsPinned, () => true)
  const [focusRequest, setFocusRequest] = useState<{ id: string; revision: number } | null>(null)
  const [folderScope, setFolderScope] = useState<string | null>(null)
  usePageSeo()
  const focusRevision = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const projectImportCommitted = useRef(false)
  const aiSettingsSavePending = useRef(false)
  const activeAiChatIdRef = useRef<string | null>(null)
  const aiChatsRef = useRef<AiConversation[]>([])

  useEffect(() => {
    loadProject().then(saved => {
      if (saved && !projectImportCommitted.current) setProject(saved)
    }).catch(() => {
      if (!projectImportCommitted.current) setError('The saved project could not be opened.')
    })
  }, [])

  useEffect(() => {
    let active = true
    loadAiChats().then(chats => {
      if (!active) return
      const sortedChats = chats.sort((left, right) => right.updatedAt - left.updatedAt)
      const mergedChats = [...sortedChats, ...aiChatsRef.current.filter(chat => !sortedChats.some(saved => saved.id === chat.id))]
        .sort((left, right) => right.updatedAt - left.updatedAt)
      aiChatsRef.current = mergedChats
      setAiChats(mergedChats)
      if (!activeAiChatIdRef.current) {
        const latestChat = sortedChats[0]
        activeAiChatIdRef.current = latestChat?.id || null
        setActiveAiChatId(latestChat?.id || null)
        setAiChatTurns(latestChat?.turns || [])
      }
      setAiChatsLoaded(true)
    }).catch(() => {
      if (!active) return
      setError('Saved AI chats could not be loaded from this browser.')
      setAiChatsLoaded(true)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    fileInput.current?.setAttribute('webkitdirectory', '')
  }, [])

  useEffect(() => {
    if (project) saveProject(project).catch(() => setError('The project could not be saved locally.'))
  }, [project])

  const activeAiChat = aiChats.find(chat => chat.id === activeAiChatId)
  useEffect(() => {
    if (!aiChatsLoaded || !activeAiChat) return
    saveAiChat(activeAiChat).catch(() => setError('The AI chat could not be saved in this browser.'))
  }, [activeAiChat, aiChatsLoaded])

  const startNewAiChat = () => {
    const now = Date.now()
    const conversation: AiConversation = {
      id: createAiConversationId(),
      title: 'New chat',
      createdAt: now,
      updatedAt: now,
      turns: [],
    }
    activeAiChatIdRef.current = conversation.id
    const updatedChats = [conversation, ...aiChatsRef.current]
    aiChatsRef.current = updatedChats
    setAiChats(updatedChats)
    setActiveAiChatId(conversation.id)
    setAiChatTurns([])
    return conversation.id
  }

  const ensureActiveAiChat = () => {
    if (activeAiChatIdRef.current) return activeAiChatIdRef.current
    return startNewAiChat()
  }

  const selectAiChat = (id: string) => {
    const conversation = aiChats.find(chat => chat.id === id)
    if (!conversation) return
    activeAiChatIdRef.current = id
    setActiveAiChatId(id)
    setAiChatTurns(conversation.turns)
  }

  const updateAiChatTitle = (id: string, title: string) => {
    const previous = aiChatsRef.current.find(chat => chat.id === id)
    if (!previous || previous.title === title) return
    const updatedConversation = { ...previous, title, updatedAt: Date.now() }
    const updatedChats = aiChatsRef.current.map(chat => chat.id === id ? updatedConversation : chat)
      .sort((left, right) => right.updatedAt - left.updatedAt)
    aiChatsRef.current = updatedChats
    setAiChats(updatedChats)
    saveAiChat(updatedConversation).catch(() => setError('The AI chat title could not be saved in this browser.'))
  }

  const updateAiChatTurns = (turns: AiChatTurn[]) => {
    let id = activeAiChatIdRef.current
    if (!id) {
      id = createAiConversationId()
      activeAiChatIdRef.current = id
      setActiveAiChatId(id)
    }
    const chatId = id
    const updatedAt = Date.now()
    const previous = aiChatsRef.current.find(chat => chat.id === chatId)
    const title = previous?.title || 'New chat'
    const conversation: AiConversation = {
      id: chatId,
      title,
      createdAt: previous?.createdAt || updatedAt,
      updatedAt,
      turns,
    }
    const updatedChats = [conversation, ...aiChatsRef.current.filter(chat => chat.id !== chatId)]
      .sort((left, right) => right.updatedAt - left.updatedAt)
    aiChatsRef.current = updatedChats
    setAiChatTurns(turns)
    setAiChats(updatedChats)
  }

  const importFiles = async (files: SourceFile[], projectName?: string, folders: string[] = []) => {
    if (!files.length && !folders.length) {
      setError('No files or folders were found in that project.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const name = projectName || files[0]?.path.split('/')[0] || 'Untitled project'
      const nextProject = buildProject(name, files, folders)
      projectImportCommitted.current = true
      setProject(nextProject)
      setSelected(null)
      startNewAiChat()
      setFocusRequest(null)
      setFolderScope(null)
      setQuery('')
      setOpenFile(null)
      setOpenLine(null)
      setView('graph')
      if (!project && localStorage.getItem(ONBOARDING_SEEN_KEY) !== 'true') {
        setGuideOpen(true)
        if (window.innerWidth <= 820) setMobileNav(true)
      }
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
    fileInput.current.value = ''
    fileInput.current.click()
  }

  const openSampleProject = () => {
    const files = [
      parseFile('package.json', '{\n  "name": "codeatlas-sample",\n  "scripts": { "test": "node test/app.test.js" }\n}', undefined, true),
      parseFile('README.md', '# CodeAtlas Sample\n\nA small project for exploring graphs, dependencies, TODOs, and test discovery.\n'),
      parseFile('src/app.js', 'import { formatName } from "./utils/format.js"\n\nexport function greet(name) {\n  // TODO: add validation for guest names\n  return `Hello, ${formatName(name)}`\n}\n'),
      parseFile('src/utils/format.js', 'export function formatName(name) {\n  return String(name || "Guest").trim()\n}\n'),
      parseFile('test/app.test.js', 'import { greet } from "../src/app.js"\n\nconsole.log(greet("Developer"))\n'),
    ]
    void importFiles(files, 'CodeAtlas Sample')
  }

  const fileFallback = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!event.target.files?.length) return
    setLoading(true)
    setScanProgress(null)
    setError('')
    try {
      const selectedFiles = [...event.target.files]
      const relativePath = (selectedFiles[0] as File & { webkitRelativePath?: string }).webkitRelativePath
      const projectName = relativePath?.split('/')[0]
      const files = await readFileList(event.target.files, (completed, total) => setScanProgress({ completed, total }))
      const rootPrefix = projectName ? `${projectName}/` : ''
      const relativeFiles = rootPrefix
        ? files.map(file => file.path.startsWith(rootPrefix) ? { ...file, path: file.path.slice(rootPrefix.length) } : file)
        : files
      await importFiles(relativeFiles, projectName)
    } catch (reason) {
      setError(`The selected folder could not be parsed: ${reason instanceof Error ? reason.message : String(reason)}`)
    } finally {
      setLoading(false)
      setScanProgress(null)
      event.target.value = ''
    }
  }

  const selectedNode = project?.nodes.find(node => node.id === selected) || null
  const openSourceFile = project?.files.find(file => file.path === openFile) || null
  const aiFixSource = aiFixIssue?.path ? project?.files.find(file => file.path === aiFixIssue.path) : null
  const searchMatches = useMemo(() => {
    if (!project) return []
    const normalized = query.trim().toLowerCase()
    if (!normalized) return project.nodes
    return project.nodes.filter(node => `${node.label} ${node.path} ${node.group}`.toLowerCase().includes(normalized))
  }, [project, query])
  const issues = useMemo<HealthIssue[]>(() => {
    if (!project) return []
    const output: HealthIssue[] = []
    const sourceLikeLanguages = new Set(['typescript', 'javascript', 'python', 'html', 'shell', 'yaml'])
    project.nodes.filter(node => node.kind === 'file' && project.files.find(file => file.path === node.path)?.readable).forEach(node => {
      const source = project.files.find(file => file.path === node.path)
      const locations = source ? findFindingLocations(source.content, source.path) : undefined
      if (node.errors) output.push({ type: 'error', category: 'errors', severity: 'medium', label: `${node.errors} suspicious code pattern${node.errors > 1 ? 's' : ''}`, detail: node.path, path: node.path, ...locations?.error })
      node.security.forEach(name => {
        const guidance = getSecurityGuidance(name)
        const location = locations?.securityFindings.find(finding => finding.name === name)
        output.push({
          type: 'security',
          category: 'security',
          severity: guidance.severity,
          label: guidance.label,
          detail: `${node.path} · ${name}`,
          explanation: guidance.explanation,
          recommendation: guidance.recommendation,
          path: node.path,
          ...(location?.line ? { line: location.line, snippet: location.snippet } : locations?.security),
        })
      })
      if (node.todos) output.push({ type: 'todo', category: 'maintenance', severity: 'low', label: `${node.todos} TODO marker${node.todos > 1 ? 's' : ''}`, detail: node.path, path: node.path, ...locations?.todo })
      if (node.lines > 500) output.push({ type: 'large', category: 'maintenance', severity: 'medium', label: 'Large module', detail: `${node.lines} lines`, path: node.path })
      if (!node.test && sourceLikeLanguages.has(node.language) && !/\.(?:test|spec)\.[^.]+$/i.test(node.path)) {
        output.push({ type: 'test', category: 'maintenance', severity: 'low', label: 'No test naming match', detail: node.path, path: node.path })
      }
    })
    project.nodes.filter(node => node.kind === 'file'
      && sourceLikeLanguages.has(node.language)
      && !node.test
      && project.files.find(file => file.path === node.path)?.readable).forEach(node => {
      const connected = project.edges.some(edge => edge.kind === 'dependency' && (edge.source === node.id || edge.target === node.id))
      if (!connected) output.push({ type: 'orphan', category: 'maintenance', severity: 'low', label: 'Orphan module', detail: node.path, path: node.path })
    })
    return output
  }, [project])

  const visibleIssues = issues.filter(issue => healthFilter === 'all' || issue.category === healthFilter)
  const fixAllFindingsWithAi = () => {
    if (!issues.length) return
    const findings: string[] = []
    let findingsLength = 0
    for (const issue of issues) {
      const finding = `- [${issue.category}, ${issue.severity}] ${issue.label} | ${issue.path || 'unknown file'}${issue.line ? `:${issue.line}` : ''} | ${issue.detail}${issue.snippet ? ` | ${issue.snippet}` : ''}${issue.recommendation ? ` | Recommendation: ${issue.recommendation}` : ''}`
      if (findingsLength + finding.length + 1 > 14_000) break
      findings.push(finding)
      findingsLength += finding.length + 1
    }
    const omitted = issues.length - findings.length
    const prompt = [
      `Propose minimal fixes for every actionable item in all health and security findings. Inspect the complete source in context and group related fixes by file. Do not change code merely to silence heuristic warnings: explain false positives and findings that do not have a safe code fix. Preserve unresolved TODO intent, and do not claim changes were applied. Changes will be reviewed before they are applied to the saved CodeAtlas copy.`,
      omitted ? `${omitted} additional findings were not listed; prioritize the findings below and mention any remaining work.` : '',
      '',
      ...findings,
    ].filter(Boolean).join('\n')
    setAiStudioAutoRequest({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, prompt })
    if (!aiConfig) {
      setPendingAiStudio(true)
      setAiSettingsOpen(true)
      setMobileNav(false)
      return
    }
    setOpenFile(null)
    setOpenLine(null)
    setView('ai')
    setMobileNav(false)
  }

  const applyAiFix = (path: string, content: string) => {
    if (!project || !project.files.some(file => file.path === path)) return
    const updatedFiles = project.files.map(file => file.path === path
      ? parseFile(file.path, content)
      : file)
    const rebuilt = buildProject(project.name, updatedFiles, project.folders)
    const previousNodes = new Map(project.nodes.map(node => [node.id, node]))
    setProject({
      ...rebuilt,
      nodes: rebuilt.nodes.map(node => {
        const previous = previousNodes.get(node.id)
        return previous ? { ...node, x: previous.x, y: previous.y } : node
      }),
      notes: project.notes,
      todoWorkflow: project.todoWorkflow,
      createdAt: project.createdAt,
    })
    setSelected(path)
    setOpenFile(path)
    setOpenLine(null)
  }

  const applyAiChanges = (changes: AiFileChange[]) => {
    if (!project || !changes.length) return
    const updatedFiles = new Map(project.files.map(file => [file.path, file]))
    const changedPaths = new Set<string>()
    for (const change of changes) {
      const normalizedPath = change.path.replace(/\\/g, '/')
      if (!normalizedPath || normalizedPath.startsWith('/') || /^[a-z]:/i.test(normalizedPath)
        || normalizedPath.split('/').some(part => !part || part === '.' || part === '..')) {
        setError(`A proposed file has an unsafe path and was not applied: ${change.path}`)
        return
      }
      if (changedPaths.has(normalizedPath)) {
        setError(`A proposed file was included more than once and no changes were applied: ${normalizedPath}`)
        return
      }
      changedPaths.add(normalizedPath)
      const existing = updatedFiles.get(normalizedPath)
      if (change.operation === 'create' && existing) {
        setError(`The proposed new file already exists: ${normalizedPath}`)
        return
      }
      if (change.operation !== 'create' && !existing) {
        setError(`The proposed ${change.operation} file does not exist: ${normalizedPath}`)
        return
      }
      if (change.operation === 'update' && existing && !existing.readable) {
        setError(`The proposed change cannot replace unreadable file: ${normalizedPath}`)
        return
      }
      if (change.operation === 'delete') {
        updatedFiles.delete(normalizedPath)
      } else if (change.content !== undefined) {
        updatedFiles.set(normalizedPath, parseFile(normalizedPath, change.content))
      } else {
        setError(`The proposed ${change.operation} is missing complete file contents: ${normalizedPath}`)
        return
      }
    }
    const updatedFileList = [...updatedFiles.values()]
    const updatedFolders = project.folders.filter(folder => updatedFileList.some(file => file.path.startsWith(`${folder}/`)))
    const rebuilt = buildProject(project.name, updatedFileList, updatedFolders)
    const previousNodes = new Map(project.nodes.map(node => [node.id, node]))
    const newNodeIds = new Set(rebuilt.nodes.filter(node => !previousNodes.has(node.id)).map(node => node.id))
    const existingRightEdge = Math.max(0, ...project.nodes.map(node => node.x))
    let newNodeIndex = 0
    const validTodoIds = new Set(collectTodoItems(updatedFileList).map(item => item.id))
    setProject({
      ...rebuilt,
      nodes: rebuilt.nodes.map(node => {
        const previous = previousNodes.get(node.id)
        if (previous) return { ...node, x: previous.x, y: previous.y }
        if (!newNodeIds.has(node.id)) return node
        newNodeIndex += 1
        return { ...node, x: existingRightEdge + 300, y: 120 + newNodeIndex * 100 }
      }),
      notes: Object.fromEntries(Object.entries(project.notes).filter(([path]) => (
        path === '' || updatedFileList.some(file => file.path === path) || updatedFolders.includes(path)
      ))),
      todoWorkflow: Object.fromEntries(Object.entries(project.todoWorkflow || {}).filter(([id]) => validTodoIds.has(id))),
      createdAt: project.createdAt,
    })
    setSelected(null)
    setOpenFile(null)
    setOpenLine(null)
    setError('')
  }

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
    const files = project.nodes.filter(node => node.kind === 'file')
    const dependencies = project.edges.filter(edge => edge.kind === 'dependency')
    const lines = [`# ${project.name} — Architecture Report`, '', `Generated ${new Date().toLocaleString()}`, '', `- ${files.length} files`, `- ${dependencies.length} dependencies`, `- ${issues.length} health findings`, '', '## Files']
    files.forEach(node => lines.push(`- \`${node.path}\` — ${node.lines} lines, ${node.language}`))
    lines.push('', '## Architecture Notes')
    Object.entries(project.notes).forEach(([path, note]) => lines.push(`### ${path}`, '', note || '_No note_', ''))
    download(`${project.name}-architecture.md`, lines.join('\n'), 'text/markdown')
  }

  const exportHtml = () => {
    if (!project) {
      setError('Open a project before exporting.')
      return
    }
    const rows = project.nodes.filter(node => node.kind === 'file').map(node => `<tr><td>${escapeHtml(node.path)}</td><td>${escapeHtml(node.language)}</td><td>${node.lines}</td><td>${node.todos}</td></tr>`).join('')
    const name = escapeHtml(project.name)
    const fileCount = project.nodes.filter(node => node.kind === 'file').length
    const dependencyCount = project.edges.filter(edge => edge.kind === 'dependency').length
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${name} — CodeAtlas Report</title><style>body{font:14px/1.6 system-ui;max-width:900px;margin:48px auto;padding:0 24px;color:#18181b}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:10px;text-align:left}code{background:#eee;padding:2px 5px}</style></head><body><h1>${name}</h1><p>Architecture report generated by CodeAtlas.</p><h2>Summary</h2><p>${fileCount} files · ${dependencyCount} dependencies · ${issues.length} findings</p><table><thead><tr><th>File</th><th>Language</th><th>Lines</th><th>TODOs</th></tr></thead><tbody>${rows}</tbody></table></body></html>`
    download(`${project.name}-architecture.html`, html, 'text/html')
  }

  const updateNote = (path: string, value: string) => {
    if (!project) return
    setProject({ ...project, notes: { ...project.notes, [path]: value } })
  }

  const updateTodoWorkflow = (id: string, state: TodoWorkflowState) => {
    setProject(current => current ? {
      ...current,
      todoWorkflow: { ...(current.todoWorkflow || {}), [id]: state },
    } : current)
  }

  const deleteNote = (path: string) => {
    setProject(current => {
      if (!current) return current
      const notes = { ...current.notes }
      delete notes[path]
      return { ...current, notes }
    })
  }

  const moveGraphNode = (id: string, x: number, y: number) => {
    setProject(current => current ? {
      ...current,
      nodes: current.nodes.map(node => node.id === id ? { ...node, x, y } : node),
    } : current)
  }

  const focusGraphNode = (id: string) => {
    setSelected(id)
    setFocusRequest({ id, revision: ++focusRevision.current })
  }

  const changeGraphFolder = (id: string | null) => {
    setFolderScope(id === 'folder:' ? null : id)
    setSelected(id || 'folder:')
    setFocusRequest(null)
    setQuery('')
    setOpenFile(null)
    setOpenLine(null)
  }

  const openGraphFolder = (id: string) => changeGraphFolder(id)

  const openGraphFile = (path: string) => {
    focusGraphNode(path)
    setOpenFile(path)
    setOpenLine(null)
  }

  const openInspectorSource = (path: string, finding?: 'error' | 'security' | 'todo') => {
    const source = project?.files.find(file => file.path === path)
    const scopedPath = project?.nodes.find(node => node.id === folderScope)?.path
    if (scopedPath && !path.startsWith(`${scopedPath}/`)) setFolderScope(null)
    const location = finding && source ? findFindingLocations(source.content, source.path)[finding] : undefined
    focusGraphNode(path)
    setOpenFile(path)
    setOpenLine(location?.line || null)
  }

  const navigateView = (nextView: WorkspaceView) => {
    if (!project) {
      setError('Open a project to use this view.')
      return
    }
    if (nextView === 'ai' && !aiConfig) {
      setPendingAiStudio(true)
      setAiSettingsOpen(true)
      setMobileNav(false)
      return
    }
    setOpenFile(null)
    setOpenLine(null)
    setView(nextView)
    setMobileNav(false)
  }

  const closeAiSettings = () => {
    setAiSettingsOpen(false)
    if (pendingAiStudio && !aiSettingsSavePending.current) setAiStudioAutoRequest(null)
    aiSettingsSavePending.current = false
    setPendingAiStudio(false)
  }

  const saveAiConfig = (config: AiProviderConfig) => {
    setAiConfig(config)
    if (pendingAiStudio) {
      aiSettingsSavePending.current = true
      setOpenFile(null)
      setOpenLine(null)
      setView('ai')
      setPendingAiStudio(false)
    }
  }

  const toggleNavLabels = () => {
    const next = !navLabelsPinned
    localStorage.setItem(NAV_LABELS_PINNED_KEY, String(next))
    window.dispatchEvent(new Event(NAV_LABELS_PINNED_EVENT))
  }

  const openDeveloperSource = (path: string, line?: number) => {
    const scopedPath = project?.nodes.find(node => node.id === folderScope)?.path
    if (scopedPath && !path.startsWith(`${scopedPath}/`)) setFolderScope(null)
    focusGraphNode(path)
    setOpenFile(path)
    setOpenLine(line || null)
    setView('graph')
    setMobileNav(false)
  }

  const openGuide = () => {
    if (project) {
      setView('graph')
      setOpenFile(null)
      setOpenLine(null)
      if (window.innerWidth <= 820) setMobileNav(true)
    }
    setGuideOpen(true)
  }

  const closeGuide = () => {
    setGuideOpen(false)
    setMobileNav(false)
    if (project) localStorage.setItem(ONBOARDING_SEEN_KEY, 'true')
  }

  return <div className={`codeatlas ${navLabelsPinned ? 'nav-labels-pinned' : ''}`}>
    <header className="topbar">
      <button className="mobile-menu" onClick={() => setMobileNav(!mobileNav)}><Menu size={18}/></button>
      <div className="wordmark"><span><Network size={18}/></span><strong>CodeAtlas</strong><small>LOCAL ARCHITECTURE</small></div>
      <div className="top-actions">
        <button onClick={openDirectory} disabled={loading} aria-label={loading ? 'Reading project folder' : project ? 'Open another folder' : 'Open folder'} title={loading ? 'Reading project folder' : project ? 'Open another folder' : 'Open folder'}><FolderOpen size={15}/>{loading
          ? scanProgress ? `Reading ${scanProgress.completed}/${scanProgress.total}` : 'Reading…'
          : project ? 'Open another folder' : 'Open folder'}</button>
        <button type="button" aria-label="Open onboarding guide" onClick={openGuide}><CircleHelp size={15}/>Guide</button>
        <button onClick={exportJson} aria-label="Export JSON backup"><FileJson size={15}/>JSON</button>
        <button onClick={exportMarkdown}><Download size={15}/>Markdown</button>
        <button onClick={exportHtml}><Archive size={15}/>Export</button>
      </div>
    </header>
    <input ref={fileInput} hidden type="file" multiple onChange={fileFallback}/>
    <nav className={`navrail ${navLabelsPinned ? 'pinned' : ''} ${mobileNav ? 'open' : ''}`} aria-label="CodeAtlas workspace">
      <button title="Graph" aria-label="Graph" className={view === 'graph' ? 'active' : ''} onClick={() => navigateView('graph')}><Network size={18}/><span>Graph</span></button>
      <button title="Dependencies & Impact" aria-label="Dependencies & Impact" className={view === 'dependencies' ? 'active' : ''} onClick={() => navigateView('dependencies')}><GitBranch size={18}/><span>Dependencies &amp; Impact</span></button>
      <button title="Code Search" aria-label="Code Search" className={view === 'search' ? 'active' : ''} onClick={() => navigateView('search')}><FileSearch size={18}/><span>Code Search</span></button>
      <button title="TODOs & Work" aria-label="TODOs & Work" className={view === 'todos' ? 'active' : ''} onClick={() => navigateView('todos')}><ListTodo size={18}/><span>TODOs &amp; Work</span></button>
      <button title="Test Explorer" aria-label="Test Explorer" className={view === 'tests' ? 'active' : ''} onClick={() => navigateView('tests')}><FlaskConical size={18}/><span>Test Explorer</span></button>
      <button title="Project Overview" aria-label="Project Overview" className={view === 'overview' ? 'active' : ''} onClick={() => navigateView('overview')}><BarChart3 size={18}/><span>Project Overview</span></button>
      <button title="Health & Security" aria-label="Health & Security" className={view === 'health' ? 'active' : ''} onClick={() => navigateView('health')}><ShieldCheck size={18}/><span>Health &amp; Security</span></button>
      <button title="AI Studio" aria-label="AI Studio" className={view === 'ai' ? 'active' : ''} onClick={() => navigateView('ai')}><Sparkles size={18}/><span>AI Studio</span></button>
      <button title="Notes" aria-label="Notes" className={view === 'notes' ? 'active' : ''} onClick={() => navigateView('notes')}><StickyNote size={18}/><span>Notes</span></button>
      <div className="navrail-spacer" aria-hidden="true"/>
      <button type="button" className="nav-pin-toggle" aria-pressed={navLabelsPinned} title={navLabelsPinned ? 'Unpin navigation names' : 'Pin navigation names'} aria-label={navLabelsPinned ? 'Unpin navigation names' : 'Pin navigation names'} onClick={toggleNavLabels}>{navLabelsPinned ? <Pin size={18}/> : <PinOff size={18}/>}<span>{navLabelsPinned ? 'Unpin names' : 'Pin names'}</span></button>
      <button type="button" title="Import project" aria-label="Import project" onClick={openDirectory} disabled={loading}><FolderOpen size={18}/><span>Import</span></button>
    </nav>
    <main>
      {error && <div className="error-banner"><AlertTriangle size={15}/><span>{error}</span><button onClick={() => setError('')}><X size={14}/></button></div>}
      {!project ? <section className="welcome">
        <div className="welcome-content">
          <span className="eyebrow">LOCAL-FIRST · OPTIONAL AI · OFFLINE</span>
          <h1>See your codebase<br/>as an <em>architecture.</em></h1>
          <p>Open a project folder. CodeAtlas maps modules, dependencies, tests, TODOs, and architecture decisions locally. Optional AI Studio can use readable project context only when you explicitly send a request.</p>
          <div className="welcome-actions">
            <button className="primary" onClick={openDirectory} disabled={loading}><FolderOpen size={17}/>Open local project</button>
            <button className="secondary" type="button" onClick={openSampleProject} disabled={loading}>Try sample project</button>
          </div>
          <div className="trust-row"><span><ShieldCheck size={14}/>Local by default</span><span><Code2 size={14}/>No account required</span></div>
        </div>
      </section> : <section className={`workspace ${view === 'graph' ? 'workspace-graph' : 'workspace-content'}`}>
        <div className="workspace-head">
          <div><small>PROJECT</small><h1>{project.name}</h1></div>
          <div className="project-stats"><span><strong>{project.nodes.filter(node => node.kind === 'file').length}</strong>files</span><span><strong>{Math.max(0, project.nodes.filter(node => node.kind === 'folder').length - 1)}</strong>folders</span><span><strong>{project.edges.filter(edge => edge.kind === 'dependency').length}</strong>dependencies</span><span><strong>{issues.length}</strong>findings</span></div>
          {view === 'graph' && <label className="search"><Search size={14}/><input aria-label="Search modules and file paths" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find index.html or a file…"/>{query && <span className="search-count">{searchMatches.length} match{searchMatches.length === 1 ? '' : 'es'}</span>}<button className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}><X size={13}/></button></label>}
        </div>
        {view === 'graph' && <div className="workspace-body"><GraphCanvas project={project} selected={selected} onSelect={setSelected} onOpen={openGraphFile} onOpenFolder={openGraphFolder} onScopeChange={changeGraphFolder} onMoveNode={moveGraphNode} focusRequest={focusRequest} folderScope={folderScope} query={query}/><Inspector project={project} node={selectedNode} onNote={updateNote} onDeleteNote={deleteNote} onOpen={openInspectorSource} onOpenFolder={openGraphFolder} onFocus={focusGraphNode}/></div>}
        {view === 'health' && <div className="health-view">
          <div className="health-summary"><ShieldCheck size={28}/><h2>Health & Security</h2><p>{issues.length === 0 ? 'No automated findings.' : `${issues.length} findings worth reviewing.`}</p><button type="button" className={`ai-settings-trigger${aiConfig ? ' is-configured' : ''}`} onClick={() => setAiSettingsOpen(true)}><Sparkles size={14}/>{aiConfig ? 'AI ready · key settings' : 'Set up AI fixes'}</button></div>
          <div className="health-ai-fix">
            <button type="button" className="ai-primary-button" disabled={!issues.length} onClick={fixAllFindingsWithAi} title="Send all health and security findings and relevant project context to your configured AI provider. Proposed changes require review before applying.">
              <Sparkles size={14}/>{aiConfig ? `Propose fixes for all findings (${issues.length})` : `Set up AI to review all findings (${issues.length})`}
            </button>
            <p>Clicking sends all listed findings and relevant readable project context to your selected AI provider; recognized sensitive patterns are redacted, but this is not guaranteed. AI proposes changes only where appropriate. Review false positives and approve every proposal; changes update CodeAtlas&apos;s saved browser copy, not the original folder.</p>
          </div>
          <div className="health-tabs">
            <button className={healthFilter === 'all' ? 'active' : ''} onClick={() => setHealthFilter('all')}><Wrench size={13}/>All findings</button>
            <button className={healthFilter === 'errors' ? 'active' : ''} onClick={() => setHealthFilter('errors')}><Bug size={13}/>Bugs & Errors</button>
            <button className={healthFilter === 'security' ? 'active' : ''} onClick={() => setHealthFilter('security')}><LockKeyhole size={13}/>Security</button>
            <button className={healthFilter === 'maintenance' ? 'active' : ''} onClick={() => setHealthFilter('maintenance')}><Wrench size={13}/>Maintenance</button>
          </div>
          {healthFilter === 'security' && <div className="security-guidance"><LockKeyhole size={17}/><div><strong>How to review security matches</strong><p>These are local pattern matches, not proof of a breach. Confirm the surrounding code; if a live credential is exposed, revoke or rotate it and review its access. Credential-like values and likely personal data are redacted in source snippets. False positives are possible.</p></div></div>}
          <div className="issue-grid">{visibleIssues.map((issue,index) => {
            return <article key={`${issue.path}-${issue.type}-${issue.label}-${index}`} className={`issue-card severity-${issue.severity}`}>
              <button type="button" className="issue-card-main" title={issue.snippet || issue.detail} onClick={() => { setSelected(issue.path || null); setOpenFile(issue.path || null); setOpenLine(issue.line || null) }}>
                <AlertTriangle size={15}/><div className="issue-copy"><strong>{issue.label}</strong><span>{issue.detail}</span>{issue.explanation && <p>{issue.explanation}</p>}{issue.recommendation && <p className="issue-recommendation"><b>Recommended:</b> {issue.recommendation}</p>}{issue.line && <code>Line {issue.line}: {issue.snippet}</code>}</div>
              </button>
            </article>
          })}</div>
          {visibleIssues.length === 0 && <div className="empty-notes"><ShieldCheck size={24}/><span>No findings in this category.</span></div>}
        </div>}
        {view === 'notes' && <div className="notes-view"><h2>Architecture notes</h2><p>Decision records and implementation context attached to modules.</p>{Object.entries(project.notes).filter(([,note]) => note).map(([path,note]) => <article className="note-card" key={path}><button type="button" className="note-card-open" onClick={() => { const target = project.nodes.find(node => node.path === path); const targetId = target?.id || (path === '' ? 'folder:' : null); setFolderScope(null); if (targetId) focusGraphNode(targetId); setQuery(''); setOpenFile(null); setOpenLine(null); setView('graph') }}><code>{path || project.name}</code><span>{note}</span></button><button type="button" className="note-card-delete" onClick={() => deleteNote(path)} aria-label={`Delete note for ${path || project.name}`} title="Delete note"><Trash2 size={14}/></button></article>)}{Object.values(project.notes).every(note => !note) && <div className="empty-notes"><StickyNote size={24}/><span>Select a module in the graph and add its first architecture note.</span></div>}</div>}
        {view === 'ai' && (aiChatsLoaded
          ? <AiStudio key={activeAiChatId || 'new-chat'} aiConfig={aiConfig} project={project} issues={issues} turns={aiChatTurns} conversations={aiChats} activeConversationId={activeAiChatId} onTurnsChange={updateAiChatTurns} onEnsureConversation={ensureActiveAiChat} onConversationTitleChange={updateAiChatTitle} onNewConversation={startNewAiChat} onSelectConversation={selectAiChat} onOpenSettings={() => setAiSettingsOpen(true)} onApplyChanges={applyAiChanges} autoSendRequest={aiStudioAutoRequest} onAutoSendConsumed={() => setAiStudioAutoRequest(null)}/>
          : <div className="ai-chat-loading" role="status">Loading saved AI chats…</div>)}
        {isDeveloperView(view) && <DeveloperView view={view} project={project} selectedPath={selectedNode?.kind === 'file' ? selectedNode.path : null} onOpenSource={openDeveloperSource} onUpdateTodo={updateTodoWorkflow}/>}
      </section>}
      {openSourceFile && <CodeViewer file={openSourceFile} line={openLine} onClose={() => { setOpenFile(null); setOpenLine(null) }}/>}
      {guideOpen && <OnboardingGuide projectReady={!!project} onClose={closeGuide}/>}
      {aiSettingsOpen && <AiSettingsDialog config={aiConfig} onSave={saveAiConfig} onClear={() => setAiConfig(null)} onClose={closeAiSettings}/>}
      {aiFixIssue && aiFixSource && project && aiConfig && <AiFixDialog aiConfig={aiConfig} issue={aiFixIssue} source={aiFixSource} project={project} onApply={content => applyAiFix(aiFixSource.path, content)} onClose={() => setAiFixIssue(null)}/>}
    </main>
    <section className="seo-guide" aria-labelledby="seo-guide-title">
      <div>
        <span className="eyebrow">CODEBASE VISUALIZATION</span>
        <h2 id="seo-guide-title">Map codebase architecture, dependencies, and project health</h2>
        <p>CodeAtlas is a free, local-first codebase architecture visualizer and dependency explorer. Map repository folders and files as an interactive graph, trace module dependencies, search source code and full paths, and inspect code health—all in your browser.</p>
        <h3>Visualize repository structure and module dependencies</h3>
        <p>Explore parent folders and their child files in a navigable project graph. Drag nodes to organize the map, zoom and pan across large codebases, or open a folder to focus on its subtree. Search by filename, folder, or path, then inspect a module or browse the Project files tree.</p>
        <h3>Review code health locally</h3>
        <p>Run a lightweight local code health review for common suspicious code patterns, security-sensitive patterns, TODO markers, large modules, and test naming gaps. Click available findings to inspect the source and jump to a relevant line. These pattern checks are informational—not a replacement for a full security audit, static-analysis suite, or project tests.</p>
        <h3>Search source code and trace dependencies</h3>
        <p>Use Code Search to find readable source by filename, folder path, language, case, or whole word. Explore direct imports and reverse dependencies to understand which modules may be affected by a change. The Project Overview summarizes languages, likely entry points, manifests, TODO markers, and file-size hotspots.</p>
        <h3>Local-first, with optional AI</h3>
        <p>Project scanning and storage run in your browser. Before entering AI Studio, choose a provider and add your API key. Only when you explicitly send a request does CodeAtlas share readable project source, graph structure, notes, findings, TODO workflow details, your prompt, and supported attachments directly with OpenAI, Anthropic, Google Gemini, DeepSeek, or a custom OpenAI-compatible endpoint. For a new chat, a separate background request sends a short, redacted excerpt of the first message to that provider to generate its title. Recognized sensitive text is redacted, but images and binary attachments are not; unreadable project files are excluded. Your API key stays in page memory only; chat history, attachments, and proposals are saved in this browser's IndexedDB database. AI additions, replacements, and deletions are reviewable proposals; applying them refreshes CodeAtlas's saved browser copy, graph, and derived views, not the original folder on disk. The AI does not run tests, so export/download changed files and run your own tests before using them.</p>
        <h3>Who is CodeAtlas for?</h3>
        <p>Use it as a codebase explorer, source-code dependency visualizer, repository structure map, or private code review companion when joining an unfamiliar project, planning a refactor, tracing file relationships, or documenting architecture. It works best with readable source files supported by the browser-based scanner.</p>
        <section className="seo-faq" aria-labelledby="seo-faq-title">
          <h3 id="seo-faq-title">CodeAtlas frequently asked questions</h3>
          <article>
            <h4>Can I map a repository without uploading it to a server?</h4>
            <p>Yes. CodeAtlas scans and stores the project in your browser. It sends project context to an AI provider only when you explicitly submit a request.</p>
          </article>
          <article>
            <h4>What does the code dependency graph show?</h4>
            <p>The graph maps folders, source files, containment, and recognized local imports. Dependency and Impact views help trace direct dependencies and reverse dependents.</p>
          </article>
          <article>
            <h4>Can AI Studio edit my original project folder?</h4>
            <p>No. AI Studio proposes file additions, replacements, and deletions for review. Applying them updates CodeAtlas's saved browser copy and derived graph; export the updated project to use the changes outside CodeAtlas.</p>
          </article>
          <article>
            <h4>Does the Test Explorer run tests?</h4>
            <p>No. It can detect package test scripts and copy their commands, but the browser cannot launch local processes. Run the command in your project terminal; test-file pairings are suggestions based on names and paths.</p>
          </article>
        </section>
      </div>
    </section>
    <footer><span><ShieldCheck size={13}/>Project saved on this device</span><span className="footer-links"><a href="/CodeAtlas-App/privacy.html">Privacy</a><a href="https://anasjdev.github.io/MY_SKILLS/" target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>Built by Anas Interactive</a><a href="https://www.producthunt.com/products/codeatlas-3?utm_source=other&amp;utm_medium=social" target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>Product Hunt</a></span></footer>
  </div>
}

export default App
