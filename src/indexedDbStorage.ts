import { openDB } from 'idb'
import { buildProject } from './parser'
import type { ProjectData } from './types'

const dbPromise = openDB('codeatlas', 1, {
  upgrade(db) {
    db.createObjectStore('projects')
  },
})

export async function loadProject(): Promise<ProjectData | undefined> {
  const project = await (await dbPromise).get('projects', 'current') as ProjectData | undefined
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
  if (!hasFolderGraph || pathsIncludeProjectRoot || hasDuplicateProjectFolder) {
    const migratedFiles = pathsIncludeProjectRoot
      ? files.map(file => ({ ...file, path: file.path.slice(rootPrefix.length) }))
      : files
    const folders = (project.folders || []).map(path => (
      pathsIncludeProjectRoot && path.startsWith(rootPrefix) ? path.slice(rootPrefix.length) : path
    )).filter(path => path !== project.name)
    const notes = Object.fromEntries(Object.entries(project.notes || {}).map(([path, note]) => {
      if (path === project.name) return ['', note]
      return [pathsIncludeProjectRoot && path.startsWith(rootPrefix) ? path.slice(rootPrefix.length) : path, note]
    }))
    return {
      ...buildProject(project.name, migratedFiles, folders),
      notes,
      createdAt: project.createdAt,
    }
  }
  return {
    ...project,
    files,
    folders: project.folders || [],
    nodes: project.nodes.map(node => ({
      ...node,
      kind: node.kind || 'file',
      security: node.security || [],
      errors: node.errors || 0,
    })),
    edges: project.edges.map(edge => ({
      ...edge,
      kind: edge.kind || 'dependency',
    })),
    notes: project.notes || {},
  }
}

export async function saveProject(project: ProjectData) {
  await (await dbPromise).put('projects', project, 'current')
}
