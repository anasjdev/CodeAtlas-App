import type { GraphEdge, GraphNode, ProjectData, SourceFile } from './types'

const ignored = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.vite', '.next'])
const sourceExtensions = /(?:\.(?:ts|tsx|js|jsx|mjs|cjs|py|css|scss|sass|less|html?|json|jsonc|vue|svelte|php|java|kt|kts|go|rs|c|h|cc|cpp|cxx|hpp|cs|rb|sh|bash|zsh|fish|yaml|yml|toml|ini|conf|config|xml|svg|md|mdx|graphql|gql|txt|env|npmrc)|(?:^|\/)(?:Dockerfile|Makefile|Jenkinsfile|Vagrantfile|\.gitignore|\.npmrc|\.env(?:\..*)?))$/i

const languageFor = (path: string): SourceFile['language'] => {
  if (/\.tsx?$/.test(path)) return 'typescript'
  if (/\.jsx?$|\.mjs$|\.cjs$/.test(path)) return 'javascript'
  if (/\.py$/.test(path)) return 'python'
  if (/\.s[ac]?ss$|\.css$/.test(path)) return 'css'
  if (/\.html?$/.test(path)) return 'html'
  if (/\.json$/.test(path)) return 'json'
  if (/\.mdx?$/.test(path)) return 'markdown'
  if (/\.ya?ml$/.test(path)) return 'yaml'
  if (/\.sh$|\.bash$|\.zsh$|\.fish$/.test(path)) return 'shell'
  if (/\.toml$|\.ini$|\.conf$|\.config$|\.env(?:\..*)?$|\.gitignore$|\.npmrc$|Dockerfile|Makefile|Jenkinsfile|Vagrantfile/.test(path)) return 'config'
  if (/\.xml$|\.svg$|\.graphql$|\.gql$/.test(path)) return 'data'
  return 'other'
}

const normalize = (path: string) => {
  const segments: string[] = []
  path.replace(/\\/g, '/').replace(/^\.?\//, '').split('/').forEach(segment => {
    if (!segment || segment === '.') return
    if (segment === '..') segments.pop()
    else segments.push(segment)
  })
  return segments.join('/')
}
const parent = (path: string) => path.split('/').slice(0, -1).join('/')
const resolveImport = (fromPath: string, specifier: string, paths: Set<string>) => {
  if (!specifier.startsWith('.')) return undefined
  const base = normalize(`${parent(fromPath)}/${specifier}`)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`, `${base}/index.jsx`]
  return candidates.find(candidate => paths.has(candidate))
}

const importsFrom = (content: string) => {
  const matches = new Set<string>()
  const pattern = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+|(?:src|href)\s*=|@import\s+)['"]([^'"]+)['"]/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(content))) matches.add(match[1])
  return [...matches]
}

const securityPatterns: [string, RegExp][] = [
  ['AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['OpenAI key', /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ['Anthropic key', /\bsk-ant-api\d{2}-[A-Za-z0-9_-]{93}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Stripe key', /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{24}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/],
  ['Database URI', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'<>]+/i],
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['Hardcoded secret', /\b(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{8,}["']/i],
  ['Unsafe eval', /\beval\s*\(/],
  ['Unsafe HTML injection', /\b(?:dangerouslySetInnerHTML|innerHTML)\b/],
  ['Insecure HTTP URL', /\bhttp:\/\/[^\s"'<>]+/i],
]

const securityFrom = (content: string) => securityPatterns.filter(([, pattern]) => pattern.test(content)).map(([name]) => name)

const errorsFrom = (content: string) => (
  (content.match(/\bconsole\.error\s*\(/g) || []).length +
  (content.match(/\bthrow\s+new\s+Error\s*\(/g) || []).length +
  (content.match(/\bcatch\s*\([^)]*\)\s*\{\s*\}/g) || []).length
)

const layoutNodes = (nodes: GraphNode[], edges: GraphEdge[]) => {
  const children = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  nodes.forEach(node => incoming.set(node.id, 0))
  edges.forEach(edge => {
    children.set(edge.source, [...(children.get(edge.source) || []), edge.target])
    incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1)
  })
  const levels = new Map<string, number>()
  const queue = nodes.filter(node => incoming.get(node.id) === 0).map(node => node.id)
  queue.forEach(id => levels.set(id, 0))
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const source = queue[cursor]
    const level = levels.get(source) || 0
    for (const target of children.get(source) || []) {
      const nextLevel = Math.max(level + 1, levels.get(target) || 0)
      if (!levels.has(target)) queue.push(target)
      levels.set(target, nextLevel)
    }
  }
  nodes.forEach(node => {
    if (!levels.has(node.id)) levels.set(node.id, 0)
  })
  const columns = new Map<number, GraphNode[]>()
  nodes.forEach(node => {
    const level = levels.get(node.id) || 0
    const column = columns.get(level) || []
    column.push(node)
    columns.set(level, column)
  })
  columns.forEach(column => column.sort((a, b) => `${a.group}/${a.label}`.localeCompare(`${b.group}/${b.label}`)))
  return nodes.map(node => {
    const level = levels.get(node.id) || 0
    const row = (columns.get(level) || []).indexOf(node)
    return { ...node, x: 130 + level * 300, y: 120 + row * 112 }
  })
}

export function buildProject(name: string, files: SourceFile[]): ProjectData {
  const paths = new Set(files.map(file => normalize(file.path)))
  const nodeByPath = new Map<string, GraphNode>()
  const nodes = files.map(file => {
    const path = normalize(file.path)
    const parts = path.split('/')
    const node: GraphNode = {
      id: path,
      label: path,
      path,
      group: parts.length > 1 ? parts[0] : 'root',
      language: file.language,
      lines: file.lines,
      todos: file.todos,
      test: file.test,
      security: file.security,
      errors: file.errors,
      x: 0,
      y: 0,
    }
    nodeByPath.set(path, node)
    return node
  })
  const edges: GraphEdge[] = []
  files.forEach(file => {
    const source = normalize(file.path)
    file.imports.forEach(specifier => {
      const target = resolveImport(source, specifier, paths)
      if (target && target !== source) edges.push({ source, target })
    })
  })
  const dedupedEdges = edges.filter((edge, index) => edges.findIndex(item => item.source === edge.source && item.target === edge.target) === index)
  return { name, files, nodes: layoutNodes(nodes, dedupedEdges), edges: dedupedEdges, notes: {}, createdAt: Date.now() }
}

export function parseFile(path: string, content: string): SourceFile {
  const cleanPath = normalize(path)
  const name = cleanPath.split('/').pop() || cleanPath
  return {
    path: cleanPath,
    name,
    language: languageFor(cleanPath),
    content,
    lines: content.split(/\r?\n/).length,
    imports: importsFrom(content),
    todos: (content.match(/TODO|FIXME/gi) || []).length,
    test: /(?:^|\/)(?:__tests__|tests?)(?:\/|$)|(?:\.test|\.spec)\.[^.]+$/i.test(cleanPath),
    security: securityFrom(content),
    errors: errorsFrom(content),
  }
}

export async function readDirectory(handle: FileSystemDirectoryHandle): Promise<SourceFile[]> {
  const files: SourceFile[] = []
  async function walk(directory: FileSystemDirectoryHandle, prefix = '') {
    for await (const entry of directory.values()) {
      if (entry.kind === 'directory') {
        if (!ignored.has(entry.name)) await walk(entry as FileSystemDirectoryHandle, `${prefix}${entry.name}/`)
      } else if (sourceExtensions.test(entry.name)) {
        const file = await (entry as FileSystemFileHandle).getFile()
        if (file.size <= 2_000_000) files.push(parseFile(`${prefix}${file.name}`, await file.text()))
      }
    }
  }
  await walk(handle)
  return files
}

export function readFileList(fileList: FileList): Promise<SourceFile[]> {
  return Promise.all([...fileList].filter(file => {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    return sourceExtensions.test(file.name) && !path.split('/').some(segment => ignored.has(segment))
  }).map(async file => {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    if (file.size > 2_000_000) return null
    return parseFile(path, await file.text())
  })).then(files => files.filter((file): file is SourceFile => file !== null))
}
