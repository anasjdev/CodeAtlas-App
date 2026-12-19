import { openDB } from 'idb'
import type { AiConversation } from './aiChat'
import { buildProject, parseFile } from './parser'
import type { ProjectData } from './types'

let dbPromise: ReturnType<typeof openDB> | undefined

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB('codeatlas', 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1 && !db.objectStoreNames.contains('projects')) db.createObjectStore('projects')
        if (oldVersion < 2 && !db.objectStoreNames.contains('aiChats')) db.createObjectStore('aiChats')
      },
    })
  }
  return dbPromise
}

export async function loadProject(): Promise<ProjectData | undefined> {
  const project = await (await getDb()).get('projects', 'current') as ProjectData | undefined
  if (!project) return undefined
  const files = project.files.map(file => ({
      ...file,
      size: file.size || new Blob([file.content || '']).size,
      readable: file.readable ?? true,
      security: file.security || [],
      errors: file.errors || 0,
    }))
  const hasFolderGraph = project.nodes.some(node => node.kind === 'folder')
    && project.edges.some(edge => edge.kind === 'contains')
  const rootPrefix = `${project.name}/`
  const pathsIncludeProjectRoot = files.length > 0 && files.every(file => file.path.startsWith(rootPrefix))
  const hasDuplicateProjectFolder = project.folders?.includes(project.name)
    || project.nodes.some(node => node.kind === 'folder' && node.path === project.name)
  const stripProjectPrefix = !hasFolderGraph || pathsIncludeProjectRoot || hasDuplicateProjectFolder
  const migratedFiles = files.map(file => {
    const path = stripProjectPrefix && file.path.startsWith(rootPrefix) ? file.path.slice(rootPrefix.length) : file.path
    return parseFile(path, file.content, file.size, file.readable)
  })
  const folders = (project.folders || []).map(path => (
    stripProjectPrefix && path.startsWith(rootPrefix) ? path.slice(rootPrefix.length) : path
  )).filter(path => path !== project.name)
  const notes = Object.fromEntries(Object.entries(project.notes || {}).map(([path, note]) => {
    if (path === project.name) return ['', note]
    return [stripProjectPrefix && path.startsWith(rootPrefix) ? path.slice(rootPrefix.length) : path, note]
  }))
  const rebuilt = buildProject(project.name, migratedFiles, folders)
  const savedNodes = new Map(project.nodes.map(node => [node.id, node]))
  const nodes = rebuilt.layoutVersion === project.layoutVersion
    ? rebuilt.nodes.map(node => {
      const saved = savedNodes.get(node.id)
      return saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
        ? { ...node, x: saved.x, y: saved.y }
        : node
    })
    : rebuilt.nodes
  return {
    ...rebuilt,
    nodes,
    notes,
    todoWorkflow: project.todoWorkflow || {},
    createdAt: project.createdAt,
  }
}

export async function saveProject(project: ProjectData) {
  await (await getDb()).put('projects', project, 'current')
}

export async function loadAiChats(): Promise<AiConversation[]> {
  return (await (await getDb()).getAll('aiChats')) as AiConversation[]
}

export async function saveAiChat(conversation: AiConversation) {
  await (await getDb()).put('aiChats', conversation, conversation.id)
}
