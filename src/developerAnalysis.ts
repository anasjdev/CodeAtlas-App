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
  confidence?: 'likely' | 'possible'
}

export type TestCommand = {
  path: string
  script: string
  command: string
}

export type DependencyAnalysis = {
  uses: Map<string, Set<string>>
  usedBy: Map<string, Set<string>>
  inferredEdges: Set<string>
  cycles: string[][]
}

export type DependencyReachability = {
  paths: string[]
  inferredOnly: Set<string>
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
  const inferredEdges = new Set<string>()
  edges.filter(edge => edge.kind === 'dependency').forEach(edge => {
    if (!uses.has(edge.source) || !usedBy.has(edge.target)) return
    uses.get(edge.source)!.add(edge.target)
    usedBy.get(edge.target)!.add(edge.source)
    if (edge.confidence === 'inferred') inferredEdges.add(`${edge.source}\0${edge.target}`)
  })
  return { uses, usedBy, inferredEdges, cycles: findCycles(uses, usedBy) }
}

export function getDependencyReachability(
  start: string,
  links: Map<string, Set<string>>,
  inferredEdges: Set<string>,
  reverse = false,
): DependencyReachability {
  const states = new Map<string, Set<boolean>>([[start, new Set([false])]])
  const queue = [{ path: start, inferred: false }]
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]
    ;(links.get(current.path) || []).forEach(next => {
      const edgeKey = reverse ? `${next}\0${current.path}` : `${current.path}\0${next}`
      const inferred = current.inferred || inferredEdges.has(edgeKey)
      const nextStates = states.get(next) || new Set<boolean>()
      if (nextStates.has(inferred)) return
      nextStates.add(inferred)
      states.set(next, nextStates)
      queue.push({ path: next, inferred })
    })
  }
  const paths = [...states.keys()].filter(path => path !== start).sort((a, b) => a.localeCompare(b))
  const inferredOnly = new Set(paths.filter(path => {
    const pathStates = states.get(path)
    return pathStates?.has(true) && !pathStates.has(false)
  }))
  return { paths, inferredOnly }
}

export function getReachable(start: string, links: Map<string, Set<string>>): string[] {
  return getDependencyReachability(start, links, new Set()).paths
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
    if (exact) return { test, source: exact, ambiguous: [], confidence: 'likely' }

    const candidateName = basenameWithoutExtension(candidatePath)
    const candidates = sources.filter(source => basenameWithoutExtension(source.path) === candidateName)
    if (!candidates.length) return { test, ambiguous: [] }
    const bestDepth = Math.max(...candidates.map(source => commonDirectoryDepth(candidatePath, source.path)))
    const bestCandidates = candidates.filter(source => commonDirectoryDepth(candidatePath, source.path) === bestDepth)
    if (bestCandidates.length === 1) return { test, source: bestCandidates[0], ambiguous: [], confidence: 'possible' }
    return { test, ambiguous: bestCandidates }
  })
}

export function discoverTestCommands(files: SourceFile[]): TestCommand[] {
  const packageFiles = files.filter(file => file.readable && file.name.toLowerCase() === 'package.json')
  const lockfiles = new Set(files.filter(file => file.readable).map(file => file.name.toLowerCase()))
  const packageManager = packageFiles
    .map(file => {
      try {
        const manifest: unknown = JSON.parse(file.content)
        if (typeof manifest === 'object' && manifest !== null && 'packageManager' in manifest
          && typeof manifest.packageManager === 'string') {
          return manifest.packageManager.split('@')[0]
        }
      } catch {
        return ''
      }
      return ''
    })
    .find(manager => ['npm', 'pnpm', 'yarn', 'bun'].includes(manager))
    || (lockfiles.has('pnpm-lock.yaml') ? 'pnpm'
      : lockfiles.has('yarn.lock') ? 'yarn'
        : lockfiles.has('bun.lock') || lockfiles.has('bun.lockb') ? 'bun'
          : 'npm')

  return packageFiles.flatMap(file => {
    try {
      const manifest: unknown = JSON.parse(file.content)
      if (typeof manifest !== 'object' || manifest === null || !('scripts' in manifest)
        || typeof manifest.scripts !== 'object' || manifest.scripts === null) return []
      const scripts = manifest.scripts as Record<string, unknown>
      return Object.entries(scripts)
        .filter(([name, value]) => /^test(?::[\w-]+)?$/i.test(name) && typeof value === 'string' && value.trim())
        .map(([script]) => ({
          path: file.path,
          script,
          command: script.toLowerCase() === 'test' ? `${packageManager} test` : `${packageManager} run ${script}`,
        }))
    } catch {
      return []
    }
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
