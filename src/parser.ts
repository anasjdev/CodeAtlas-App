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

type ErrorPattern = { name: string; regex: RegExp }

const errorPatterns: ErrorPattern[] = [
  { name: 'Empty catch block', regex: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g },
  { name: 'Empty promise rejection handler', regex: /\.catch\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{\s*\}\s*\)/g },
  { name: 'Debugger statement', regex: /\bdebugger\s*;?/g },
]

type ErrorMatch = { name: string; start: number; end: number }

function maskJavaScriptCommentsAndStrings(content: string) {
  const output = content.split('')
  let state: 'code' | 'single' | 'double' | 'template' | 'line-comment' | 'block-comment' = 'code'
  let canStartRegex = true
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]
    const next = content[index + 1]
    if (state === 'line-comment') {
      if (character === '\n') state = 'code'
      else output[index] = ' '
      continue
    }
    if (state === 'block-comment') {
      if (character !== '\n') output[index] = ' '
      if (character === '*' && next === '/') {
        output[index + 1] = ' '
        index += 1
        state = 'code'
      }
      continue
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (character !== '\n') output[index] = ' '
      if (character === '\\') {
        if (index + 1 < content.length && content[index + 1] !== '\n') output[index + 1] = ' '
        index += 1
      } else if ((state === 'single' && character === "'") || (state === 'double' && character === '"') || (state === 'template' && character === '`')) {
        state = 'code'
        canStartRegex = false
      }
      continue
    }
    if (character === '/' && next === '/') {
      output[index] = ' '
      output[index + 1] = ' '
      index += 1
      state = 'line-comment'
    } else if (character === '/' && next === '*') {
      output[index] = ' '
      output[index + 1] = ' '
      index += 1
      state = 'block-comment'
    } else if (character === '/' && canStartRegex) {
      let end = index + 1
      let inCharacterClass = false
      let escaped = false
      while (end < content.length && content[end] !== '\n') {
        const current = content[end]
        if (escaped) escaped = false
        else if (current === '\\') escaped = true
        else if (current === '[') inCharacterClass = true
        else if (current === ']') inCharacterClass = false
        else if (current === '/' && !inCharacterClass) {
          end += 1
          while (/[a-z]/i.test(content[end] || '')) end += 1
          break
        }
        end += 1
      }
      for (let cursor = index; cursor < end; cursor += 1) output[cursor] = ' '
      index = end - 1
      canStartRegex = false
    } else if (character === "'") {
      output[index] = ' '
      state = 'single'
    } else if (character === '"') {
      output[index] = ' '
      state = 'double'
    } else if (character === '`') {
      output[index] = ' '
      state = 'template'
    } else if (/[A-Za-z_$]/.test(character)) {
      let end = index + 1
      while (/[A-Za-z0-9_$]/.test(content[end] || '')) end += 1
      const word = content.slice(index, end)
      canStartRegex = /^(?:return|throw|case|delete|void|typeof|new|in|of|yield|await|else|do|instanceof)$/.test(word)
      index = end - 1
    } else if (/\d/.test(character)) {
      while (/\w/.test(content[index + 1] || '')) index += 1
      canStartRegex = false
    } else if (/\s/.test(character)) {
      continue
    } else if (character === ')' || character === ']' || character === '}' || character === '.') {
      canStartRegex = false
    } else if ((character === '+' || character === '-') && next === character) {
      index += 1
      canStartRegex = false
    } else {
      canStartRegex = true
    }
  }
  return output.join('')
}

function errorScanSource(content: string, path: string) {
  if (/\.(?:html?|vue|svelte)$/i.test(path)) {
    const output: string[] = content.split('').map(character => character === '\n' ? '\n' : ' ')
    const script = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi
    let match: RegExpExecArray | null
    while ((match = script.exec(content))) {
      const start = match.index + match[0].indexOf(match[1])
      for (let index = 0; index < match[1].length; index += 1) output[start + index] = match[1][index]
    }
    return maskJavaScriptCommentsAndStrings(output.join(''))
  }
  if (!/\.(?:[cm]?jsx?|tsx?|java|kt|kts|cs|php|c|h|cc|cpp|cxx|hpp)$/i.test(path)) return ''
  return maskJavaScriptCommentsAndStrings(content)
}

function findErrorMatches(content: string, path: string): ErrorMatch[] {
  const scanSource = errorScanSource(content, path)
  const matches: ErrorMatch[] = []
  for (const { name, regex } of errorPatterns) {
    regex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(scanSource))) {
      matches.push({ name, start: match.index, end: match.index + match[0].length })
      if (match[0].length === 0) regex.lastIndex += 1
    }
  }
  return matches.sort((left, right) => left.start - right.start)
}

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

export function findFindingLocations(content: string, path = 'source.js') {
  const lines = content.split(/\r?\n/)
  const securityMatches = findSecurityMatches(content)
  const errorMatches = findErrorMatches(content, path)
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
  const todoIndex = lines.findIndex(line => /TODO|FIXME/i.test(line))
  const firstSecurityOffset = securityMatches.reduce<number | undefined>(
    (first, match) => first === undefined || match.start < first ? match.start : first,
    undefined,
  )
  return {
    error: atOffset(errorMatches[0]?.start),
    security: atOffset(firstSecurityOffset),
    todo: atOffset(lineOffset(todoIndex)),
  }
}

export function findFindingLine(content: string, type: 'error' | 'security' | 'todo', path = 'source.js') {
  return findFindingLocations(content, path)[type]
}

const errorsFrom = (content: string, path: string) => findErrorMatches(content, path).length

const layoutNodes = (nodes: GraphNode[], edges: GraphEdge[]) => {
  const children = new Map<string, string[]>()
  const nodesById = new Map(nodes.map(node => [node.id, node]))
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
  const positions = new Map<string, number>()
  const visited = new Set<string>()
  let nextRow = 0
  const place = (id: string): number => {
    if (visited.has(id)) return positions.get(id) ?? 120 + nextRow * 112
    visited.add(id)
    const descendants = (children.get(id) || [])
      .map(childId => nodesById.get(childId))
      .filter((node): node is GraphNode => Boolean(node))
      .sort((left, right) => {
        if (left.kind !== right.kind) return left.kind === 'folder' ? -1 : 1
        return left.label.localeCompare(right.label)
      })
    const childRows = descendants.map(child => place(child.id))
    const row = childRows.length ? (childRows[0] + childRows[childRows.length - 1]) / 2 : 120 + nextRow++ * 112
    positions.set(id, row)
    return row
  }
  const roots = nodes.filter(node => incoming.get(node.id) === 0)
    .sort((left, right) => left.label.localeCompare(right.label))
  roots.forEach(node => place(node.id))
  nodes.forEach(node => {
    if (!visited.has(node.id)) place(node.id)
  })
  return nodes.map(node => {
    const level = levels.get(node.id) || 0
    return { ...node, x: 130 + level * 300, y: positions.get(node.id) ?? 120 }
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
  return { name, layoutVersion: 2, files, folders: [...folderPaths], nodes: layoutNodes(nodes, dedupedEdges), edges: dedupedEdges, notes: {}, createdAt: Date.now() }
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
    errors: readable ? errorsFrom(content, cleanPath) : 0,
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
