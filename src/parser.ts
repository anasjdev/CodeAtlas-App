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

type SecurityPattern = { name: string; regex: RegExp; captureGroup?: number; redact?: boolean }

const securityPatterns: SecurityPattern[] = [
  { name: 'AWS access key', regex: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { name: 'AWS secret key', regex: /\b(?:aws_secret_access_key|aws_secret_key)\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])["']?/gi, captureGroup: 1 },
  { name: 'OpenAI key', regex: /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: 'Anthropic key', regex: /\bsk-ant-api\d{2}-[A-Za-z0-9_-]{93}\b/g },
  { name: 'GitHub token', regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/g },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'Stripe key', regex: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{24}\b/g },
  { name: 'JWT', regex: /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g },
  { name: 'Bearer token', regex: /\bBearer\s+([A-Za-z0-9._~+/-]+=*)/gi, captureGroup: 1 },
  { name: 'Database URI', regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'<>]+/gi },
  { name: 'Private key', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { name: 'Hardcoded secret', regex: /\b(?:api[_-]?key|secret|token|password)\s*[:=]\s*["']([^"']{8,})["']/gi, captureGroup: 1 },
  { name: 'Unsafe eval', regex: /\beval\s*\(/g, redact: false },
  { name: 'Unsafe HTML injection', regex: /\b(?:dangerouslySetInnerHTML|innerHTML)\b/g, redact: false },
  { name: 'Insecure HTTP URL', regex: /\bhttp:\/\/[^\s"'<>]+/gi },
]

type SecurityMatch = { name: string; start: number; end: number; redact: boolean }

function findSecurityMatches(content: string): SecurityMatch[] {
  const found: SecurityMatch[] = []
  for (const { name, regex, captureGroup, redact = true } of securityPatterns) {
    regex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(content))) {
      const value = captureGroup ? match[captureGroup] : match[0]
      const valueOffset = captureGroup ? match[0].indexOf(value) : 0
      found.push({ name, start: match.index + valueOffset, end: match.index + valueOffset + value.length, redact })
      if (match[0].length === 0) regex.lastIndex += 1
    }
  }
  return found
}

function maskSensitiveSnippet(content: string, start: number, end: number, securityMatches: SecurityMatch[]) {
  const spans = securityMatches
    .filter(match => match.redact && match.start < end && match.end > start)
    .map(match => [Math.max(start, match.start), Math.min(end, match.end)] as const)
    .sort((left, right) => left[0] - right[0])
  let output = ''
  let cursor = start
  for (const [spanStart, spanEnd] of spans) {
    if (spanStart < cursor) {
      if (spanEnd > cursor) cursor = spanEnd
      continue
    }
    output += content.slice(cursor, spanStart) + '[REDACTED]'
    cursor = spanEnd
  }
  return output + content.slice(cursor, end)
}

export function findFindingLocations(content: string) {
  const lines = content.split(/\r?\n/)
  const securityMatches = findSecurityMatches(content)
  const lineStarts = [0]
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] === '\n') lineStarts.push(index + 1)
  }
  const atOffset = (offset: number | undefined) => {
    if (offset === undefined) return undefined
    const nextLine = lineStarts.findIndex(start => start > offset)
    const index = nextLine < 0 ? lineStarts.length - 1 : nextLine - 1
    const start = lineStarts[index]
    const newline = content.indexOf('\n', start)
    const end = newline < 0 ? content.length : newline
    return { line: index + 1, snippet: maskSensitiveSnippet(content, start, end, securityMatches).trim() }
  }
  const lineOffset = (index: number) => index < 0 ? undefined : lineStarts[index]
  const errorIndex = lines.findIndex(line => /console\.error\s*\(|throw\s+new\s+Error\s*\(|catch\s*\([^)]*\)\s*\{\s*\}/.test(line))
  const todoIndex = lines.findIndex(line => /TODO|FIXME/i.test(line))
  const firstSecurityOffset = securityMatches.reduce<number | undefined>(
    (first, match) => first === undefined || match.start < first ? match.start : first,
    undefined,
  )
  return {
    error: atOffset(lineOffset(errorIndex)),
    security: atOffset(firstSecurityOffset),
    todo: atOffset(lineOffset(todoIndex)),
  }
}

export function findFindingLine(content: string, type: 'error' | 'security' | 'todo') {
  return findFindingLocations(content)[type]
}

const errorsFrom = (content: string) => (
  (content.match(/\bconsole\.error\s*\(/g) || []).length +
  (content.match(/\bthrow\s+new\s+Error\s*\(/g) || []).length +
  (content.match(/\bcatch\s*\([^)]*\)\s*\{\s*\}/g) || []).length
)

const layoutNodes = (nodes: GraphNode[], edges: GraphEdge[]) => {
  const children = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  nodes.forEach(node => incoming.set(node.id, 0))
  edges.filter(edge => edge.kind === 'contains').forEach(edge => {
    const siblings = children.get(edge.source)
    if (siblings) siblings.push(edge.target)
    else children.set(edge.source, [edge.target])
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
  const rows = new Map<string, number>()
  columns.forEach(column => column.forEach((node, row) => rows.set(node.id, row)))
  return nodes.map(node => {
    const level = levels.get(node.id) || 0
    const row = rows.get(node.id) || 0
    return { ...node, x: 130 + level * 300, y: 120 + row * 112 }
  })
}

export function buildProject(name: string, files: SourceFile[], folders: string[] = []): ProjectData {
  const paths = new Set(files.map(file => normalize(file.path)))
  const nodes: GraphNode[] = []
  const folderPaths = new Set(folders.map(normalize).filter(Boolean))
  files.forEach(file => {
    const path = normalize(file.path)
    const parts = path.split('/').slice(0, -1)
    parts.forEach((_part, index) => folderPaths.add(parts.slice(0, index + 1).join('/')))
  })
  const rootId = 'folder:'
  nodes.push({
    id: rootId,
    kind: 'folder',
    label: name,
    path: '',
    group: '',
    language: 'other',
    lines: 0,
    todos: 0,
    test: false,
    security: [],
    errors: 0,
    x: 0,
    y: 0,
  })
  folderPaths.forEach(path => nodes.push({
    id: `folder:${path}`,
    kind: 'folder',
    label: path.split('/').pop() || path,
    path,
    group: parent(path),
    language: 'other',
    lines: 0,
    todos: 0,
    test: false,
    security: [],
    errors: 0,
    x: 0,
    y: 0,
  }))
  files.forEach(file => {
    const path = normalize(file.path)
    nodes.push({
      id: path,
      kind: 'file',
      label: path,
      path,
      group: parent(path) || 'root',
      language: file.language,
      lines: file.lines,
      todos: file.todos,
      test: file.test,
      security: file.security,
      errors: file.errors,
      x: 0,
      y: 0,
    })
  })
  const edges: GraphEdge[] = []
  folderPaths.forEach(path => {
    const parentPath = parent(path)
    edges.push({ source: parentPath ? `folder:${parentPath}` : rootId, target: `folder:${path}`, kind: 'contains' })
  })
  files.forEach(file => {
    const path = normalize(file.path)
    const parentPath = parent(path)
    edges.push({ source: parentPath ? `folder:${parentPath}` : rootId, target: path, kind: 'contains' })
  })
  files.forEach(file => {
    const source = normalize(file.path)
    file.imports.forEach(specifier => {
      const target = resolveImport(source, specifier, paths)
      if (target && target !== source) edges.push({ source, target, kind: 'dependency' })
    })
  })
  const seenEdges = new Set<string>()
  const dedupedEdges = edges.filter(edge => {
    const key = `${edge.kind}\0${edge.source}\0${edge.target}`
    if (seenEdges.has(key)) return false
    seenEdges.add(key)
    return true
  })
  return { name, files, folders: [...folderPaths], nodes: layoutNodes(nodes, dedupedEdges), edges: dedupedEdges, notes: {}, createdAt: Date.now() }
}

export function parseFile(path: string, content: string, size = new Blob([content]).size, readable = true): SourceFile {
  const cleanPath = normalize(path)
  const name = cleanPath.split('/').pop() || cleanPath
  const securityMatches = readable ? findSecurityMatches(content) : []
  return {
    path: cleanPath,
    name,
    language: languageFor(cleanPath),
    content,
    size,
    readable,
    lines: readable ? content.split(/\r?\n/).length : 0,
    imports: readable && sourceExtensions.test(name) ? importsFrom(content) : [],
    todos: (content.match(/TODO|FIXME/gi) || []).length,
    test: /(?:^|\/)(?:__tests__|tests?)(?:\/|$)|(?:\.test|\.spec)\.[^.]+$/i.test(cleanPath),
    security: [...new Set(securityMatches.map(match => match.name))],
    errors: readable ? errorsFrom(content) : 0,
  }
}

const isBinary = (bytes: Uint8Array, mimeType: string) => {
  if (/^(?:audio|video|font)\//i.test(mimeType) || (/^image\//i.test(mimeType) && mimeType.toLowerCase() !== 'image/svg+xml')) return true
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192))
  if (sample.includes(0)) return true
  let controls = 0
  sample.forEach(byte => {
    if (byte < 7 || (byte > 13 && byte < 32)) controls += 1
  })
  return sample.length > 0 && controls / sample.length > 0.1
}

async function sourceFileFromHandle(path: string, handle: FileSystemFileHandle): Promise<SourceFile> {
  const file = await handle.getFile()
  if (file.size > 2_000_000) return parseFile(path, '', file.size, false)
  const bytes = new Uint8Array(await file.slice(0, 8192).arrayBuffer())
  if (isBinary(bytes, file.type)) return parseFile(path, '', file.size, false)
  return parseFile(path, await file.text(), file.size)
}

export async function readDirectory(handle: FileSystemDirectoryHandle): Promise<{ files: SourceFile[]; folders: string[] }> {
  const files: SourceFile[] = []
  const folders: string[] = []
  async function walk(directory: FileSystemDirectoryHandle, prefix = '') {
    for await (const entry of directory.values()) {
      if (entry.kind === 'directory') {
        if (!ignored.has(entry.name)) {
          const path = `${prefix}${entry.name}`
          folders.push(path)
          await walk(entry as FileSystemDirectoryHandle, `${path}/`)
        }
      } else {
        files.push(await sourceFileFromHandle(`${prefix}${entry.name}`, entry as FileSystemFileHandle))
      }
    }
  }
  await walk(handle)
  return { files, folders }
}

export function readFileList(fileList: FileList): Promise<SourceFile[]> {
  return Promise.all([...fileList].filter(file => {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    return !path.split('/').some(segment => ignored.has(segment))
  }).map(async file => {
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    if (file.size > 2_000_000) return parseFile(path, '', file.size, false)
    const bytes = new Uint8Array(await file.slice(0, 8192).arrayBuffer())
    if (isBinary(bytes, file.type)) return parseFile(path, '', file.size, false)
    return parseFile(path, await file.text(), file.size)
  }))
}
