import { openDB } from 'idb'
import type { ProjectData } from './types'

const dbPromise = openDB('codeatlas', 1, {
  upgrade(db) {
    db.createObjectStore('projects')
  },
})

export async function loadProject(): Promise<ProjectData | undefined> {
  const project = await (await dbPromise).get('projects', 'current') as ProjectData | undefined
  if (!project) return undefined
  return {
    ...project,
    files: project.files.map(file => ({
      ...file,
      security: file.security || [],
      errors: file.errors || 0,
    })),
    nodes: project.nodes.map(node => ({
      ...node,
      security: node.security || [],
      errors: node.errors || 0,
    })),
    notes: project.notes || {},
  }
}

export async function saveProject(project: ProjectData) {
  await (await dbPromise).put('projects', project, 'current')
}
