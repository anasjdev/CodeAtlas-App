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
      size: file.size || new Blob([file.content || '']).size,
      readable: file.readable ?? true,
      security: file.security || [],
      errors: file.errors || 0,
    })),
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
