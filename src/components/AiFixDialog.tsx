import { AlertTriangle, Check, Download, LoaderCircle, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { generateAiFix, type AiFixResult } from '../aiFix'
import type { AiProviderConfig } from '../aiProvider'
import type { HealthIssue, ProjectData, SourceFile } from '../types'
import { useDialogKeyboard } from '../accessibility'

type Props = {
  aiConfig: AiProviderConfig
  issue: HealthIssue
  source: SourceFile
  project: ProjectData
  onApply: (content: string) => void
  onClose: () => void
}

function downloadFile(file: SourceFile, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function AiFixDialog({ aiConfig, issue, source, project, onApply, onClose }: Props) {
  const dialogRef = useDialogKeyboard(onClose, true)
  const [result, setResult] = useState<AiFixResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const requestFix = async () => {
    setLoading(true)
    setError('')
    try {
      setResult(await generateAiFix(aiConfig, issue, source, project))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  return <div className="ai-dialog-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget && !loading) onClose()
  }}>
    <section ref={dialogRef} tabIndex={-1} className="ai-dialog ai-fix-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-fix-title">
      <header className="ai-dialog-header">
        <div><Sparkles size={17}/><h2 id="ai-fix-title">AI fix proposal</h2></div>
        <button type="button" aria-label="Close AI fix" disabled={loading} onClick={onClose}><X size={17}/></button>
      </header>
      <div className="ai-finding-summary">
        <strong>{issue.label}</strong>
        <span>{source.path}{issue.line ? ` · line ${issue.line}` : ''}</span>
      </div>
      {!result && <>
        <div className="ai-privacy-notice">
          <strong>Review before you send</strong>
          <p>Clicking below sends this finding, the current file, and project TODO/FIXME/XXX references (including their status, priority, due date, and note) to your selected AI provider using your key. Recognized credential and personal-data patterns are redacted first. The response is a suggestion, not a verified fix.</p>
        </div>
        {error && <p className="ai-error" role="alert"><AlertTriangle size={14}/>{error}</p>}
        <div className="ai-dialog-actions">
          <button type="button" className="ai-secondary-button" disabled={loading} onClick={onClose}>Cancel</button>
          <button type="button" className="ai-primary-button" disabled={loading} onClick={requestFix}>
            {loading ? <><LoaderCircle className="ai-spinner" size={14}/>Asking AI…</> : <><Sparkles size={14}/>Send finding and file</>}
          </button>
        </div>
      </>}
      {result && <>
        <p className="ai-fix-summary"><Check size={15}/>{result.summary}</p>
        {result.redactedValues > 0 && <p className="ai-redaction-count">{result.redactedValues} sensitive value{result.redactedValues === 1 ? '' : 's'} redacted before sending. Review any [REDACTED] placeholders before applying.</p>}
        <p className="ai-todo-count">{result.todoReferences ? `${result.todoReferences} project TODO reference${result.todoReferences === 1 ? '' : 's'} included` : 'No project TODO markers found'}{result.omittedTodoReferences ? ` · ${result.omittedTodoReferences} more omitted to keep the request small` : ''}</p>
        <details className="ai-source-preview">
          <summary>Review complete proposed file · {source.path}</summary>
          <pre>{result.updatedContent}</pre>
        </details>
        <p className="ai-apply-note">Applying updates CodeAtlas's saved browser copy only; it does not change the original folder. Download the file to replace it yourself, and run your tests before using the change.</p>
        <div className="ai-dialog-actions">
          <button type="button" className="ai-secondary-button" onClick={onClose}>Cancel</button>
          <button type="button" className="ai-secondary-button" onClick={() => downloadFile(source, result.updatedContent)}><Download size={14}/>Download file</button>
          <button type="button" className="ai-primary-button" onClick={() => { onApply(result.updatedContent); onClose() }}>Apply to CodeAtlas copy</button>
        </div>
      </>}
    </section>
  </div>
}
