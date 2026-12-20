import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateAiChatResponse } from './aiChat'
import { requestAiJson } from './aiProvider'
import { buildProject, parseFile } from './parser'
import type { HealthIssue } from './types'

vi.mock('./aiProvider', () => ({ requestAiJson: vi.fn() }))

const mockedRequestAiJson = vi.mocked(requestAiJson)

describe('AI health finding context', () => {
  beforeEach(() => {
    mockedRequestAiJson.mockReset()
    mockedRequestAiJson.mockResolvedValue(JSON.stringify({ reply: 'Reviewed.', changes: [], readFiles: [] }))
  })

  it('includes all error, security, and maintenance findings for an all-findings request', async () => {
    const files = Array.from({ length: 21 }, (_, index) => parseFile(
      `src/module-${index}.ts`,
      `export const module${index} = ${index}`,
    ))
    const project = buildProject('fixture', files)
    const categories: HealthIssue['category'][] = ['errors', 'security', 'maintenance']
    const issues: HealthIssue[] = Array.from({ length: 21 }, (_, index) => {
      const category = categories[index % categories.length]
      return {
        type: category === 'errors' ? 'error' : category === 'security' ? 'security' : 'todo',
        category,
        severity: 'low',
        label: `finding-${index}`,
        detail: `detail-${index}`,
        path: files[index].path,
      }
    })

    await generateAiChatResponse(
      { provider: 'openai', apiKey: 'test-key', model: 'test-model' },
      project,
      issues,
      [{
        id: 'health-review',
        role: 'user',
        text: 'Propose fixes for all health and security findings. Preserve unresolved TODO intent.',
      }],
    )

    const firstRequest = mockedRequestAiJson.mock.calls[0]
    const userMessage = firstRequest?.[2].find(message => message.role === 'user')
    expect(userMessage?.text).toContain('"findingCount":21')
    expect(userMessage?.text).toContain('"omittedFindingCount":0')
    issues.forEach(issue => expect(userMessage?.text).toContain(issue.label))
  })
})
