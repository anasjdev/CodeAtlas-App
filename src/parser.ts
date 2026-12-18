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
type ImportAlias = { pattern: string; target: string; base: string }
type ImportResolution = { path: string; confidence: 'resolved' | 'inferred' }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function stripJsonComments(source: string): string {
  let output = ''
  let inString = false
  let escaped = false
  let lineComment = false
  let blockComment = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    const next = source[index + 1]
    if (lineComment) {
      if (character === '\n') {
        lineComment = false
        output += character
      } else output += ' '
      continue
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        output += '  '
        index += 1
        blockComment = false
      } else output += character === '\n' ? '\n' : ' '
      continue
    }
    if (inString) {
      output += character
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') {
      inString = true
      output += character
    } else if (character === '/' && next === '/') {
      lineComment = true
      output += '  '
      index += 1
    } else if (character === '/' && next === '*') {
      blockComment = true
      output += '  '
      index += 1
    } else output += character
  }
  return output
}

function removeJsonTrailingCommas(source: string): string {
  let output = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (inString) {
      output += character
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') {
      inString = true
      output += character
      continue
    }
    if (character === ',') {
      let next = index + 1
      while (/\s/.test(source[next] || '')) next += 1
      if (source[next] === '}' || source[next] === ']') continue
    }
    output += character
  }
  return output
}

function parseJsonConfig(content: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(removeJsonTrailingCommas(stripJsonComments(content)))
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function targetStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(targetStrings)
  if (isRecord(value)) return Object.values(value).flatMap(targetStrings)
  return []
}

function importAliasesFrom(files: SourceFile[]): ImportAlias[] {
  const aliases: ImportAlias[] = []
  files.filter(file => file.readable && /^(?:tsconfig|jsconfig)(?:\.[\w.-]+)?\.jsonc?$/i.test(file.name))
    .forEach(file => {
      const config = parseJsonConfig(file.content)
      const compilerOptions = config?.compilerOptions
      if (!isRecord(compilerOptions) || !isRecord(compilerOptions.paths)) return
      const configDirectory = parent(file.path)
      const baseUrl = typeof compilerOptions.baseUrl === 'string'
        ? normalize(`${configDirectory}/${compilerOptions.baseUrl}`)
        : normalize(`${configDirectory}/.`)
      Object.entries(compilerOptions.paths).forEach(([pattern, targets]) => {
        targetStrings(targets).forEach(target => aliases.push({ pattern, target, base: baseUrl }))
      })
    })

  files.filter(file => file.readable && file.name.toLowerCase() === 'package.json')
    .forEach(file => {
      const imports = parseJsonConfig(file.content)?.imports
      if (!isRecord(imports)) return
      Object.entries(imports).forEach(([pattern, targets]) => {
        targetStrings(targets).filter(target => target.startsWith('./')).forEach(target => {
          aliases.push({ pattern, target, base: parent(file.path) })
        })
      })
    })
  return aliases.sort((left, right) => right.pattern.length - left.pattern.length)
}

function resolveFilePath(base: string, paths: Set<string>): string | undefined {
  const normalized = normalize(base)
  const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.vue', '.svelte', '.css', '.scss', '.html', '.json']
  const candidates = [
    normalized,
    ...extensions.map(extension => `${normalized}${extension}`),
    ...['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs', 'index.cjs', '__init__.py'].map(name => `${normalized}/${name}`),
  ]
  return candidates.find(candidate => paths.has(candidate))
}

function resolvePythonImport(fromPath: string, specifier: string, paths: Set<string>): ImportResolution | undefined {
  const moduleName = specifier.slice(3)
  const relativeDots = moduleName.match(/^\.+/)?.[0].length || 0
  const moduleParts = moduleName.slice(relativeDots).split('.').filter(Boolean)
  const directoryParts = parent(fromPath).split('/').filter(Boolean)
  const baseParts = relativeDots
    ? directoryParts.slice(0, Math.max(0, directoryParts.length - relativeDots + 1))
    : []
  const base = [...baseParts, ...moduleParts].join('/')
  const localMatch = resolveFilePath(base, paths)
  if (localMatch) return { path: localMatch, confidence: 'inferred' }
  if (relativeDots) return undefined

  const suffixes = [`/${base}.py`, `/${base}/__init__.py`]
  const suffixMatches = [...paths].filter(path => suffixes.some(suffix => path.endsWith(suffix)))
  return suffixMatches.length === 1 ? { path: suffixMatches[0], confidence: 'inferred' } : undefined
}

function resolveImport(fromPath: string, specifier: string, paths: Set<string>, aliases: ImportAlias[]): ImportResolution | undefined {
  if (specifier.startsWith('py:')) return resolvePythonImport(fromPath, specifier, paths)
  if (/^(?:[a-z]+:|\/\/)/i.test(specifier)) return undefined
  if (specifier.startsWith('.')) {
    const path = resolveFilePath(`${parent(fromPath)}/${specifier}`, paths)
    return path ? { path, confidence: 'resolved' } : undefined
  }

  for (const alias of aliases) {
    const wildcard = alias.pattern.indexOf('*')
    let captured = ''
    if (wildcard < 0) {
      if (specifier !== alias.pattern) continue
    } else {
      const prefix = alias.pattern.slice(0, wildcard)
      const suffix = alias.pattern.slice(wildcard + 1)
      if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue
      captured = specifier.slice(prefix.length, specifier.length - suffix.length)
    }
    const base = normalize(`${alias.base}/${alias.target.replace(/\*/g, captured)}`)
    const path = resolveFilePath(base, paths)
    if (path) return { path, confidence: 'inferred' }
  }

  const path = resolveFilePath(specifier, paths)
  return path ? { path, confidence: 'inferred' } : undefined
}

const importsFrom = (content: string, path: string) => {
  const matches = new Set<string>()
  if (/\.py$/i.test(path)) {
    const fromPattern = /^\s*from\s+([.]*[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|[.]+)\s+import\s+([^#\r\n]+)/gm
    let fromMatch: RegExpExecArray | null
    while ((fromMatch = fromPattern.exec(content))) {
      const moduleName = fromMatch[1]
      if (/^\.+$/.test(moduleName)) {
        fromMatch[2].split(',').map(name => name.trim().split(/\s+as\s+/i)[0]).filter(name => name && name !== '*')
          .forEach(name => matches.add(`py:${moduleName}${name}`))
        if (fromMatch[2].trim() === '*') matches.add(`py:${moduleName}`)
      } else matches.add(`py:${moduleName}`)
    }
    const importPattern = /^\s*import\s+([^#\r\n]+)/gm
    let importMatch: RegExpExecArray | null
    while ((importMatch = importPattern.exec(content))) {
      importMatch[1].split(',').map(name => name.trim().split(/\s+as\s+/i)[0])
        .filter(name => /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(name))
        .forEach(name => matches.add(`py:${name}`))
    }
    return [...matches]
  }

  const pattern = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+|(?:src|href)\s*=|@import\s+(?:url\(\s*)?)['"]([^'"]+)['"]/g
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
  { name: 'Email address', regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { name: 'IPv4 address', regex: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  { name: 'IPv6 address', regex: /(?<![A-F0-9:])(?:(?:[A-F0-9]{1,4}:){7}[A-F0-9]{1,4}|(?:[A-F0-9]{1,4}:){1,7}:|(?:[A-F0-9]{1,4}:){1,6}:[A-F0-9]{1,4}|(?:[A-F0-9]{1,4}:){1,5}(?::[A-F0-9]{1,4}){1,2}|(?:[A-F0-9]{1,4}:){1,4}(?::[A-F0-9]{1,4}){1,3}|(?:[A-F0-9]{1,4}:){1,3}(?::[A-F0-9]{1,4}){1,4}|(?:[A-F0-9]{1,4}:){1,2}(?::[A-F0-9]{1,4}){1,5}|[A-F0-9]{1,4}:(?::[A-F0-9]{1,4}){1,6}|:(?::[A-F0-9]{1,4}){1,7}|::)(?![A-F0-9:])/gi },
  { name: 'UUID', regex: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi },
  { name: 'Possible payment-card number', regex: /\b(?:\d[ -]*?){13,19}\b/g },
]

type SecurityMatch = { name: string; start: number; end: number; redact: boolean }

type SecurityGuidance = { label: string; severity: 'high' | 'medium' | 'low'; explanation: string; recommendation: string }

const securityGuidance: Record<string, SecurityGuidance> = {
  'AWS access key': { label: 'AWS access key', severity: 'high', explanation: 'A cloud access key can authenticate to an AWS account or service.', recommendation: 'If this is real, disable or rotate the key, check its permissions and usage, then move credentials to a secret manager or environment configuration.' },
  'AWS secret key': { label: 'AWS secret key', severity: 'high', explanation: 'An AWS secret access key may grant access when paired with its access key ID.', recommendation: 'If this is real, deactivate and rotate it, review account activity, and store replacement credentials outside source code.' },
  'OpenAI key': { label: 'OpenAI API key', severity: 'high', explanation: 'An API key may allow access to an account or paid service.', recommendation: 'Revoke or rotate the key with its provider, review usage, and load the replacement from a secret manager or environment variable.' },
  'Anthropic key': { label: 'Anthropic API key', severity: 'high', explanation: 'An API key may allow access to an account or paid service.', recommendation: 'Revoke or rotate the key with its provider, review usage, and load the replacement from a secret manager or environment variable.' },
  'GitHub token': { label: 'GitHub token', severity: 'high', explanation: 'A personal or application token may grant repository or organization permissions.', recommendation: 'Revoke the token, review its scopes and recent activity, and issue a least-privilege replacement outside source code.' },
  'Google API key': { label: 'Google API key', severity: 'high', explanation: 'An API key may be usable against Google APIs, depending on its restrictions.', recommendation: 'Rotate the key, restrict it to required APIs and origins, and keep it out of committed source.' },
  'Stripe key': { label: 'Stripe API key', severity: 'high', explanation: 'A Stripe key may permit access to payment-related operations; test keys still expose account resources.', recommendation: 'Rotate the key in Stripe, review its mode and permissions, and move it to protected configuration.' },
  JWT: { label: 'JSON Web Token (JWT)', severity: 'high', explanation: 'A JWT may contain a still-valid authentication or authorization token.', recommendation: 'Invalidate or rotate the session/signing credential if applicable, and avoid committing live tokens.' },
  'Bearer token': { label: 'Bearer token', severity: 'high', explanation: 'Bearer tokens can authenticate whoever possesses them until they expire or are revoked.', recommendation: 'Revoke or expire the token, inspect access logs, and obtain a fresh token through a secure runtime flow.' },
  'Database URI': { label: 'Database connection string', severity: 'high', explanation: 'A database URI can include a hostname, username, password, or other connection credentials.', recommendation: 'Rotate any embedded credentials, review database access, and use a secret manager or environment configuration.' },
  'Private key': { label: 'Private key', severity: 'high', explanation: 'A private key may enable impersonation, decryption, or signing, depending on its use.', recommendation: 'Revoke or replace the associated key/certificate and review where the key was used or exposed.' },
  'Hardcoded secret': { label: 'Hardcoded secret', severity: 'high', explanation: 'A value assigned to a secret-like field may be a password, token, or API credential.', recommendation: 'Verify whether the value is active; rotate it if real, then load secrets from protected runtime configuration.' },
  'Unsafe eval': { label: 'Dynamic code execution (eval)', severity: 'medium', explanation: 'Evaluating strings as code can create code-injection risk when input is not fully trusted.', recommendation: 'Avoid eval where possible. Use explicit parsing or safer APIs, and never evaluate user-controlled data.' },
  'Unsafe HTML injection': { label: 'HTML injection sink', severity: 'medium', explanation: 'Writing HTML directly can enable cross-site scripting if the content is attacker-controlled or insufficiently sanitized.', recommendation: 'Prefer text rendering or framework-safe templates; sanitize untrusted HTML with a vetted sanitizer.' },
  'Insecure HTTP URL': { label: 'Unencrypted HTTP URL', severity: 'low', explanation: 'HTTP does not encrypt traffic in transit and can expose or allow modification of exchanged data.', recommendation: 'Use HTTPS for production endpoints; confirm whether the URL is intentionally limited to local development.' },
  'Email address': { label: 'Possible email address', severity: 'low', explanation: 'An email address may identify a person or account; examples and public contact addresses can also match.', recommendation: 'Check the context. Remove personal addresses from public files when they are not needed, or replace them with a synthetic example.' },
  'IPv4 address': { label: 'Possible IPv4 address', severity: 'low', explanation: 'An IP address may expose an internal host or identify a network endpoint; public and example addresses can also match.', recommendation: 'Check whether it is an internal or sensitive endpoint. Replace private infrastructure details with placeholders where appropriate.' },
  'IPv6 address': { label: 'Possible IPv6 address', severity: 'low', explanation: 'An IPv6 address may expose an internal host or identify a network endpoint; public and example addresses can also match.', recommendation: 'Check whether it is an internal or sensitive endpoint. Replace private infrastructure details with placeholders where appropriate.' },
  UUID: { label: 'Possible UUID identifier', severity: 'low', explanation: 'A UUID can be a harmless fixture or a persistent identifier that links records or users.', recommendation: 'Check whether it identifies a real person, account, or internal resource; use a synthetic fixture if it is not intended to be public.' },
  'Possible payment-card number': { label: 'Possible payment-card number', severity: 'high', explanation: 'A number that passes a basic card checksum may be payment data; this check does not prove that it is an active card.', recommendation: 'Do not store or commit real payment-card data. Remove it and use provider-approved test numbers; follow applicable payment-data handling requirements.' },
}

export function getSecurityGuidance(name: string): SecurityGuidance {
  return securityGuidance[name] || {
    label: name,
    severity: 'medium',
    explanation: 'A local security pattern matched this source file. Review the surrounding code to confirm whether it is a real issue.',
    recommendation: 'Verify the match and remove or mitigate sensitive values or unsafe behavior if it is genuine.',
  }
}

function passesLuhn(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.length < 13 || digits.length > 19) return false
  let sum = 0
  let doubleDigit = false
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index])
    if (doubleDigit) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
    doubleDigit = !doubleDigit
  }
  return sum % 10 === 0
}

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
      if (name === 'Possible payment-card number' && !passesLuhn(value)) continue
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
  const todoIndex = lines.findIndex(line => /\b(?:TODO|FIXME|XXX)\b/i.test(line))
  const firstSecurityOffset = securityMatches.reduce<number | undefined>(
    (first, match) => first === undefined || match.start < first ? match.start : first,
    undefined,
  )
  return {
    error: atOffset(errorMatches[0]?.start),
    security: atOffset(firstSecurityOffset),
    securityFindings: securityMatches.map(match => ({ name: match.name, ...atOffset(match.start) })),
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
  const aliases = importAliasesFrom(files)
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
      const resolution = resolveImport(source, specifier, paths, aliases)
      if (resolution && resolution.path !== source) {
        edges.push({ source, target: resolution.path, kind: 'dependency', confidence: resolution.confidence })
      }
    })
  })
  const uniqueEdges = new Map<string, GraphEdge>()
  edges.forEach(edge => {
    const key = `${edge.kind}\0${edge.source}\0${edge.target}`
    const existing = uniqueEdges.get(key)
    if (!existing || (existing.confidence === 'inferred' && edge.confidence === 'resolved')) uniqueEdges.set(key, edge)
  })
  const dedupedEdges = [...uniqueEdges.values()]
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
    imports: readable && sourceExtensions.test(name) ? importsFrom(content, cleanPath) : [],
    todos: (content.match(/\b(?:TODO|FIXME|XXX)\b/gi) || []).length,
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
