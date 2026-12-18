import { openDB } from 'idb'
import { buildProject, parseFile } from './parser'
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
  return {
    ...buildProject(project.name, migratedFiles, folders),
    notes,
    createdAt: project.createdAt,
  }
}

export async function saveProject(project: ProjectData) {
  await (await dbPromise).put('projects', project, 'current')
}
