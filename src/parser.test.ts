import { describe, expect, it } from 'vitest'
import { buildProject, parseFile, redactSensitiveContent } from './parser'

describe('CodeAtlas parser', () => {
  it('creates a containment graph and resolves relative imports', () => {
    const app = parseFile('src/app.ts', 'import { format } from "./utils/format.ts"\nexport const value = format("ok")')
    const format = parseFile('src/utils/format.ts', 'export const format = (value: string) => value.trim()')

    const project = buildProject('fixture', [app, format])

    expect(project.files).toHaveLength(2)
    expect(project.nodes.some(node => node.kind === 'folder' && node.path === 'src')).toBe(true)
    expect(project.edges.some(edge => edge.kind === 'dependency'
      && edge.source === 'src/app.ts'
      && edge.target === 'src/utils/format.ts'
      && edge.confidence === 'resolved')).toBe(true)
  })

  it('redacts recognized sensitive values but preserves surrounding text', () => {
    const source = 'const token = "sk-proj-abcdefghijklmnopqrstuvwx"; // safe'
    const result = redactSensitiveContent(source)

    expect(result.count).toBeGreaterThanOrEqual(1)
    expect(result.content).toContain('[REDACTED]')
    expect(result.content).not.toContain('sk-proj-abcdefghijklmnopqrstuvwx')
  })

  it('counts TODO markers and test-named files heuristically', () => {
    const source = parseFile('src/app.test.ts', '// TODO: add coverage\nexport default true')

    expect(source.todos).toBe(1)
    expect(source.test).toBe(true)
  })
})
