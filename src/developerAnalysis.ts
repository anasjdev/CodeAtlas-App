import type { GraphEdge, SourceFile } from './types'

export type TodoItem = {
  id: string
  path: string
  line: number
  marker: 'TODO' | 'FIXME' | 'XXX'
  text: string
}

export type TestDiscovery = {
  test: SourceFile
  source?: SourceFile
  ambiguous: SourceFile[]
}

export type DependencyAnalysis = {
  uses: Map<string, Set<string>>
  usedBy: Map<string, Set<string>>
  cycles: string[][]
}

export function collectTodoItems(files: SourceFile[]): TodoItem[] {
  const items: TodoItem[] = []
  files.filter(file => file.readable).forEach(file => {
    file.content.split(/\r?\n/).forEach((text, index) => {
      const markers = text.matchAll(/\b(TODO|FIXME|XXX)\b/gi)
      for (const match of markers) {
        const marker = match[1].toUpperCase() as TodoItem['marker']
        items.push({
          id: `${file.path}:${index + 1}:${marker}:${match.index ?? 0}`,
          path: file.path,
          line: index + 1,
          marker,
          text: text.trim(),
        })
      }
    })
  })
  return items
}

function findCycles(uses: Map<string, Set<string>>, usedBy: Map<string, Set<string>>): string[][] {
  const visited = new Set<string>()
  const order: string[] = []

  uses.forEach((_, start) => {
    if (visited.has(start)) return
    const stack: { path: string; exit: boolean }[] = [{ path: start, exit: false }]
    while (stack.length) {
      const current = stack.pop()!
      if (current.exit) {
        order.push(current.path)
        continue
      }
      if (visited.has(current.path)) continue
      visited.add(current.path)
      stack.push({ path: current.path, exit: true })
      ;[...(uses.get(current.path) || [])].forEach(target => {
        if (!visited.has(target)) stack.push({ path: target, exit: false })
      })
    }
  })

  const assigned = new Set<string>()
  const cycles: string[][] = []
  order.reverse().forEach(start => {
    if (assigned.has(start)) return
    const component: string[] = []
    const stack = [start]
    assigned.add(start)
    while (stack.length) {
      const path = stack.pop()!
      component.push(path)
      ;(usedBy.get(path) || []).forEach(parent => {
        if (!assigned.has(parent)) {
          assigned.add(parent)
          stack.push(parent)
        }
      })
    }
    if (component.length > 1 || (uses.get(start)?.has(start) ?? false)) cycles.push(component.sort())
  })
  return cycles.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]))
}

export function analyzeDependencies(files: SourceFile[], edges: GraphEdge[]): DependencyAnalysis {
  const uses = new Map(files.map(file => [file.path, new Set<string>()]))
  const usedBy = new Map(files.map(file => [file.path, new Set<string>()]))
  edges.filter(edge => edge.kind === 'dependency').forEach(edge => {
    if (!uses.has(edge.source) || !usedBy.has(edge.target)) return
    uses.get(edge.source)!.add(edge.target)
    usedBy.get(edge.target)!.add(edge.source)
  })
  return { uses, usedBy, cycles: findCycles(uses, usedBy) }
}

export function getReachable(start: string, links: Map<string, Set<string>>): string[] {
  const visited = new Set([start])
  const queue = [start]
  for (let index = 0; index < queue.length; index += 1) {
    ;(links.get(queue[index]) || []).forEach(next => {
      if (!visited.has(next)) {
        visited.add(next)
        queue.push(next)
      }
    })
  }
  return queue.slice(1).sort((a, b) => a.localeCompare(b))
}

function removeTestMarkers(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/(^|\/)(?:__tests__|tests?)(?=\/)/gi, '$1')
    .replace(/\.(?:test|spec)(?=\.[^.]+$)/i, '')
    .replace(/\/{2,}/g, '/')
}

function basenameWithoutExtension(path: string): string {
  const basename = path.split('/').pop() || path
  return basename.replace(/\.[^.]+$/, '').toLowerCase()
}

function commonDirectoryDepth(left: string, right: string): number {
  const leftParts = left.toLowerCase().split('/').slice(0, -1)
  const rightParts = right.toLowerCase().split('/').slice(0, -1)
  let depth = 0
  while (leftParts[depth] && leftParts[depth] === rightParts[depth]) depth += 1
  return depth
}

export function discoverTests(files: SourceFile[]): TestDiscovery[] {
  const sources = files.filter(file => file.readable && !file.test)
  const byPath = new Map(sources.map(file => [file.path.toLowerCase(), file]))
  return files.filter(file => file.test).map(test => {
    const candidatePath = removeTestMarkers(test.path).toLowerCase()
    const exact = byPath.get(candidatePath)
    if (exact) return { test, source: exact, ambiguous: [] }

    const candidateName = basenameWithoutExtension(candidatePath)
    const candidates = sources.filter(source => basenameWithoutExtension(source.path) === candidateName)
    if (!candidates.length) return { test, ambiguous: [] }
    const bestDepth = Math.max(...candidates.map(source => commonDirectoryDepth(candidatePath, source.path)))
    const bestCandidates = candidates.filter(source => commonDirectoryDepth(candidatePath, source.path) === bestDepth)
    if (bestCandidates.length === 1) return { test, source: bestCandidates[0], ambiguous: [] }
    return { test, ambiguous: bestCandidates }
  })
}

const manifestNames = new Set([
  'package.json', 'pnpm-workspace.yaml', 'pyproject.toml', 'requirements.txt',
  'cargo.toml', 'go.mod', 'composer.json', 'pom.xml', 'build.gradle',
  'build.gradle.kts', 'dockerfile', 'makefile', 'gemfile', 'pubspec.yaml',
  'package.swift', 'cmakelists.txt',
])

export function isProjectManifest(file: SourceFile): boolean {
  const name = file.name.toLowerCase()
  return manifestNames.has(name) || /\.(?:csproj|sln|xcodeproj)$/i.test(name)
}
