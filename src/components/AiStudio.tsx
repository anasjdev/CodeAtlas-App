import { AlertTriangle, Check, FileText, LoaderCircle, Paperclip, Plus, Send, Sparkles, Square, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { generateAiChatResponse, generateAiConversationTitle, type AiChatTurn, type AiConversation, type AiFileChange } from '../aiChat'
import { AI_PROVIDER_LABELS, type AiAttachment, type AiProviderConfig } from '../aiProvider'
import { isSourceTextPath } from '../parser'
import type { HealthIssue, ProjectData } from '../types'
import { MarkdownMessage } from './MarkdownMessage'

type Props = {
  aiConfig: AiProviderConfig | null
  project: ProjectData
  issues: HealthIssue[]
  turns: AiChatTurn[]
  conversations: AiConversation[]
  activeConversationId: string | null
  onTurnsChange: (turns: AiChatTurn[]) => void
  onEnsureConversation: () => string
  onConversationTitleChange: (id: string, title: string) => void
  onNewConversation: () => void
  onSelectConversation: (id: string) => void
  onOpenSettings: () => void
  onApplyChanges: (changes: AiFileChange[]) => void
  autoSendRequest?: { id: string; prompt: string } | null
  onAutoSendConsumed?: () => void
}

const MAX_FILE_SIZE = 5 * 1024 * 1024
const MAX_TOTAL_FILE_SIZE = 20 * 1024 * 1024
const MAX_TOTAL_TEXT_SIZE = 100_000
const PHASES = ['Thinking', 'Planning', 'Reading project files', 'Drafting changes', 'Editing and refining', 'Almost done', 'Adding final touches']

function createId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`Could not read ${file.name}.`))
        return
      }
      resolve(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

function isTextFile(file: File) {
  return file.type.startsWith('text/')
    || /^(application\/(json|xml|javascript|typescript|yaml|x-yaml))$/.test(file.type)
    || isSourceTextPath(file.name)
}

function containsBinaryData(bytes: Uint8Array) {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192))
  if (sample.includes(0)) return true
  let controls = 0
  sample.forEach(byte => {
    if (byte < 7 || (byte > 13 && byte < 32)) controls += 1
  })
  return sample.length > 0 && controls / sample.length > 0.1
}

async function readAttachment(file: File): Promise<AiAttachment> {
  const attachment: AiAttachment = {
    id: createId(),
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
  }
  const mimeType = attachment.mimeType.toLowerCase()
  const isImage = mimeType.startsWith('image/') && mimeType !== 'image/svg+xml'
  const isKnownBinary = isImage || mimeType.startsWith('audio/') || mimeType.startsWith('video/')
    || mimeType.startsWith('font/') || mimeType === 'application/pdf' || /\.pdf$/i.test(file.name)
  const binaryContent = !isKnownBinary && !isTextFile(file)
    ? containsBinaryData(new Uint8Array(await file.slice(0, 8192).arrayBuffer()))
    : isKnownBinary
  if (binaryContent) {
    attachment.dataUrl = await readDataUrl(file)
  } else {
    attachment.textContent = await file.text()
  }
  return attachment
}

function downloadProposal(change: AiFileChange & { content: string }) {
  const url = URL.createObjectURL(new Blob([change.content], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = change.path.split('/').pop() || 'proposed-file.txt'
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function AiStudio({ aiConfig, project, issues, turns, conversations, activeConversationId, onTurnsChange, onEnsureConversation, onConversationTitleChange, onNewConversation, onSelectConversation, onOpenSettings, onApplyChanges, autoSendRequest, onAutoSendConsumed }: Props) {
  const [prompt, setPrompt] = useState('')
  const [attachments, setAttachments] = useState<AiAttachment[]>([])
  const [loading, setLoading] = useState(false)
  const [phaseIndex, setPhaseIndex] = useState(0)
  const [error, setError] = useState('')
  const [reviewingTurnId, setReviewingTurnId] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const attachmentInput = useRef<HTMLInputElement>(null)
  const activeRef = useRef(true)
  const requestController = useRef<AbortController | null>(null)
  const submittedRequestId = useRef<string | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
      requestController.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!loading) return
    const timers = PHASES.map((_, index) => window.setTimeout(() => setPhaseIndex(index), index * 2200))
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [loading])

  useEffect(() => {
    if (!turns.length && !loading) return
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [loading, turns.length])

  const addFiles = async (files: FileList | File[]) => {
    const selectedFiles = Array.from(files)
    if (!selectedFiles.length) return
    const tooLarge = selectedFiles.find(file => file.size > MAX_FILE_SIZE)
    if (tooLarge) {
      setError(`${tooLarge.name} is larger than the 5 MB per-file limit.`)
      return
    }
    const combinedSize = attachments.reduce((total, attachment) => total + attachment.size, 0)
      + selectedFiles.reduce((total, file) => total + file.size, 0)
    if (combinedSize > MAX_TOTAL_FILE_SIZE) {
      setError('Files in one message must total 20 MB or less.')
      return
    }
    setError('')
    try {
      const readFiles = await Promise.all(selectedFiles.map(readAttachment))
      const textSize = attachments.reduce((total, attachment) => total + (attachment.textContent?.length || 0), 0)
        + readFiles.reduce((total, attachment) => total + (attachment.textContent?.length || 0), 0)
      if (textSize > MAX_TOTAL_TEXT_SIZE) {
        setError(`Text attachments in one message must total ${MAX_TOTAL_TEXT_SIZE.toLocaleString()} characters or less.`)
        return
      }
      setAttachments(current => [...current, ...readFiles])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const send = useCallback(async (promptOverride?: string) => {
    if (loading) return
    if (!aiConfig) {
      onOpenSettings()
      return
    }
    const text = promptOverride?.trim() || prompt.trim() || (attachments.length ? 'Please analyze the attached files in the context of this project.' : '')
    if (!text && !attachments.length) {
      setError('Write a prompt or attach a file before sending.')
      return
    }
    const conversationId = onEnsureConversation()
    const userTurn: AiChatTurn = { id: createId(), role: 'user', text, attachments }
    setError('')
    setPhaseIndex(0)
    setLoading(true)
    const controller = new AbortController()
    requestController.current = controller
    try {
      const result = await generateAiChatResponse(aiConfig, project, issues, [...turns, userTurn], controller.signal)
      if (!activeRef.current) return
      if (controller.signal.aborted) {
        onTurnsChange([...turns, userTurn, {
          id: createId(),
          role: 'assistant',
          text: 'Response stopped. No changes were applied.',
        }])
        setPrompt('')
        setAttachments([])
        setError('')
        return
      }
      setError('')
      const disclosure = [
        `Project context: ${result.includedFiles} readable file entries and ${result.todoReferences} TODO references were included.`,
        result.omittedContextFiles ? `${result.omittedContextFiles} readable files were not fully included to fit the request; mention a path or attach a file to focus on it.` : '',
        result.truncatedFiles ? `${result.truncatedFiles} large files were included as excerpts and cannot be safely edited until their full source is in context.` : '',
        result.omittedFiles ? `${result.omittedFiles} unreadable files were not included.` : '',
        result.omittedMultimodalAttachments ? 'This model cannot process the image or binary attachment, so its contents were omitted. Choose a vision-capable model or describe the relevant details for image-dependent requests.' : '',
        result.omittedFindings ? `${result.omittedFindings} related health findings were omitted; ask for a specific file or issue to narrow the request.` : '',
        result.omittedTodos ? `${result.omittedTodos} TODO references were omitted.` : '',
        result.redactedValues ? `${result.redactedValues} sensitive text values were redacted.` : '',
        result.omittedChatTurns ? `${result.omittedChatTurns} earlier chat turns were omitted to keep the request small.` : '',
        result.fileAccessNote,
        result.changes.length
          ? `${result.changes.length} proposed file change${result.changes.length === 1 ? '' : 's'} are ready for review.`
          : result.implementationRequested
            ? 'The AI did not return file changes for this implementation request. Name a target file or clarify the requested behavior so it can produce a proposal.'
            : 'No file changes were proposed. Ask for an implementation if you expected a code edit.',
        'The response has not been run or verified.',
      ].filter(Boolean).join(' ')
      const attachmentWarning = result.omittedMultimodalAttachments
        ? `I could not see the attached image or binary file because the selected model "${aiConfig.model}" is text-only for this request. Switch to a vision-capable model in Key settings and resend; I have not based any changes on the omitted attachment.`
        : ''
      onTurnsChange([...turns, userTurn, {
        id: createId(),
        role: 'assistant',
        text: `${attachmentWarning ? `${attachmentWarning}\n\n` : ''}${result.reply}\n\n${disclosure}`,
        changes: result.changes,
      }])
      if (result.omittedMultimodalAttachments && !result.changes.length) {
        setError(`The selected model "${aiConfig.model}" is text-only and could not read the uploaded image or binary file. Choose a vision-capable model in Key settings; the prompt and attachments are still ready to resend.`)
      } else {
        setPrompt('')
        setAttachments([])
      }
      if (!turns.length) {
        const titleSeed = text || attachments.map(attachment => attachment.name).join(', ') || 'New coding conversation'
        void generateAiConversationTitle(aiConfig, titleSeed)
          .then(title => onConversationTitleChange(conversationId, title))
          .catch(() => onConversationTitleChange(conversationId, 'Chat title unavailable'))
      }
    } catch (reason) {
      if (!activeRef.current) return
      if (controller.signal.aborted) {
        onTurnsChange([...turns, userTurn, {
          id: createId(),
          role: 'assistant',
          text: 'Response stopped. No changes were applied.',
        }])
        setPrompt('')
        setAttachments([])
        setError('')
        return
      }
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (requestController.current === controller) requestController.current = null
      if (activeRef.current) setLoading(false)
    }
  }, [aiConfig, attachments, issues, loading, onEnsureConversation, onConversationTitleChange, onOpenSettings, onTurnsChange, project, prompt, turns])

  useEffect(() => {
    if (!autoSendRequest || submittedRequestId.current === autoSendRequest.id) return
    submittedRequestId.current = autoSendRequest.id
    setPrompt(autoSendRequest.prompt)
    onAutoSendConsumed?.()
    void send(autoSendRequest.prompt)
  }, [autoSendRequest, onAutoSendConsumed, send])

  const openReview = (turn: AiChatTurn) => {
    setReviewingTurnId(turn.id)
    setSelectedPaths((turn.changes || []).filter(change => change.operation !== 'delete').map(change => change.path))
  }

  const reviewingTurn = turns.find(turn => turn.id === reviewingTurnId)
  const reviewingChanges = reviewingTurn?.changes || []

  return <section className="ai-studio">
    <header className="ai-studio-header">
      <div>
        <span className="ai-studio-eyebrow"><Sparkles size={13}/>PRIVATE AI WORKSPACE{loading && <span className="ai-thinking-status" aria-live="polite">{PHASES[phaseIndex]}</span>}</span>
        <h2>AI Studio</h2>
        <p>Ask about your code, findings, and TODOs—or propose a change across files.</p>
      </div>
      <div className="ai-studio-header-actions">
        <label className="ai-chat-selector">
          <span>Saved chats</span>
          <select aria-label="Saved AI chats" value={activeConversationId || ''} disabled={loading} onChange={event => {
            if (event.target.value) onSelectConversation(event.target.value)
          }}>
            {!activeConversationId && <option value="">New chat</option>}
            {conversations.map(conversation => <option key={conversation.id} value={conversation.id}>{conversation.title}</option>)}
          </select>
        </label>
        <button type="button" className="ai-secondary-button" onClick={() => {
          if (loading) {
            setError('Please finish this chat before creating a new one, or press Stop to cancel the current response.')
            return
          }
          onNewConversation()
        }}><Plus size={14}/>New chat</button>
        <button type="button" className="ai-secondary-button" onClick={onOpenSettings}>{aiConfig ? 'Key settings' : 'Add API key'}</button>
      </div>
    </header>
    <div className="ai-studio-context">
      <strong>Project context on send</strong>
      <span>{project.files.filter(file => file.readable).length} readable project files · {issues.length} findings · TODOs with workflow details</span>
      <span>Unreadable files are excluded. On send, prompt-relevant source, a file inventory, related dependencies, matching notes/findings/TODOs, and your attachments go directly to {aiConfig ? AI_PROVIDER_LABELS[aiConfig.provider] : 'your selected provider'}. All readable project files can be requested on demand; the initial inventory is not an access boundary.</span>
    </div>
    <div className="ai-chat-history" aria-live="polite">
      {turns.length === 0 && <div className="ai-chat-empty"><Sparkles size={23}/><strong>What are you working on?</strong><span>Ask questions, request a code change, or attach a screenshot for context.</span></div>}
      {turns.map(turn => <article key={turn.id} className={`ai-chat-turn ai-chat-${turn.role}`}>
        <div className="ai-chat-role">{turn.role === 'user' ? 'You' : 'CodeAtlas AI'}</div>
        {(turn.images?.length || turn.attachments?.length) ? <div className="ai-chat-images">{[
          ...(turn.images || []).map(image => ({ id: image.id, name: image.name, dataUrl: image.dataUrl, mimeType: image.mimeType })),
          ...(turn.attachments || []).map(attachment => ({ id: attachment.id, name: attachment.name, dataUrl: attachment.dataUrl, mimeType: attachment.mimeType })),
        ].map(file => file.mimeType.startsWith('image/') && file.dataUrl
          ? <img key={file.id} src={file.dataUrl} alt={file.name} width="320" height="180" loading="lazy"/>
          : <span className="ai-chat-file" key={file.id}><FileText size={14}/>{file.name}</span>)}</div> : null}
        {turn.role === 'assistant' ? <MarkdownMessage text={turn.text}/> : <p className="ai-chat-message-text">{turn.text}</p>}
        {turn.role === 'assistant' && !!turn.changes?.length && <button type="button" className="ai-primary-button ai-review-proposal" onClick={() => openReview(turn)}>
          <Check size={14}/>Review {turn.changes.length} proposed change{turn.changes.length === 1 ? '' : 's'}
        </button>}
      </article>)}
      {loading && <div className="ai-chat-loading"><LoaderCircle className="ai-spinner" size={16}/>{PHASES[phaseIndex]}…</div>}
      <div ref={chatEndRef}/>
    </div>
    {error && <p className="ai-error" role="alert"><AlertTriangle size={14}/>{error}</p>}
    <div className="ai-composer">
      {attachments.length > 0 && <div className="ai-image-attachments">{attachments.map(attachment => <div key={attachment.id}>
        {attachment.mimeType.startsWith('image/') && attachment.dataUrl
          ? <img src={attachment.dataUrl} alt={attachment.name} width="320" height="180" loading="lazy"/>
          : <FileText size={14}/>}
        <span>{attachment.name}</span>
        <button type="button" aria-label={`Remove ${attachment.name}`} onClick={() => setAttachments(current => current.filter(item => item.id !== attachment.id))}><X size={12}/></button>
      </div>)}</div>}
      <textarea
        aria-label="Message AI Studio"
        placeholder="Ask about this project or describe a change…"
        value={prompt}
        onChange={event => setPrompt(event.target.value)}
        onPaste={event => {
          const pastedImages = Array.from(event.clipboardData.items)
            .filter(item => item.kind === 'file')
            .map(item => item.getAsFile())
            .filter((file): file is File => file !== null)
          if (pastedImages.length) {
            event.preventDefault()
            void addFiles(pastedImages)
          }
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            void send()
          }
        }}
        disabled={loading}
      />
      <div className="ai-composer-footer">
        <div>
          <input ref={attachmentInput} hidden type="file" multiple onChange={event => {
            if (event.target.files) void addFiles(event.target.files)
            event.target.value = ''
          }}/>
          <button type="button" className="ai-secondary-button" disabled={loading} onClick={() => attachmentInput.current?.click()}><Paperclip size={14}/>Attach files</button>
          <span><Paperclip size={12}/>Any file type · 5 MB each · 20 MB total</span>
        </div>
        {loading
          ? <button type="button" className="ai-secondary-button ai-stop-button" onClick={() => requestController.current?.abort()}><Square size={13} fill="currentColor"/>Stop</button>
          : <button type="button" className="ai-primary-button" disabled={!aiConfig && !prompt.trim() && !attachments.length} onClick={() => void send()}><Send size={14}/>Send</button>}
      </div>
      <p className="ai-composer-note">Any file type can be selected; file support depends on the selected provider and model. Text attachments are redacted; images and binary files are not. Changes are not executed or tested and update this browser’s saved project only after you review and apply them.</p>
    </div>
    {reviewingTurn && <div className="ai-dialog-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) setReviewingTurnId(null)
    }}>
      <section className="ai-dialog ai-proposal-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-proposal-title">
        <header className="ai-dialog-header">
          <div><Check size={17}/><h2 id="ai-proposal-title">Review proposed changes</h2></div>
          <button type="button" aria-label="Close proposal review" onClick={() => setReviewingTurnId(null)}><X size={17}/></button>
        </header>
        <p className="ai-dialog-description">Review each proposed addition, replacement, or deletion. Applying changes updates CodeAtlas’s saved browser project and refreshes the graph and analysis views; the original folder on disk is not changed.</p>
        <div className="ai-proposal-list">{reviewingChanges.map(change => {
          const current = project.files.find(file => file.path === change.path)
          const checked = selectedPaths.includes(change.path)
          return <article className="ai-proposal-file" key={change.path}>
            <label><input type="checkbox" checked={checked} onChange={event => setSelectedPaths(paths => event.target.checked
              ? [...paths, change.path]
              : paths.filter(path => path !== change.path))}/><code>{change.path}</code></label>
            <p><strong>{change.operation.toUpperCase()}</strong> · {change.summary}{change.operation === 'create' ? ' · New file' : ''}</p>
            {current?.readable && change.operation !== 'create' && <details><summary>Compare current file ({current.lines} lines)</summary><pre>{current.content}</pre></details>}
            {current && !current.readable && change.operation !== 'create' && <p>The existing file is binary or too large to preview.</p>}
            {change.operation === 'delete'
              ? <p>This file will be removed from CodeAtlas’s saved project copy.</p>
              : <details><summary>Review complete proposed file ({(change.content || '').split(/\r?\n/).length} lines)</summary><pre>{change.content}</pre></details>}
            {change.content !== undefined && <button type="button" className="ai-secondary-button" onClick={() => downloadProposal({ ...change, content: change.content || '' })}>Download this file</button>}
          </article>
        })}</div>
        <p className="ai-apply-note">The AI has not run or verified these changes. Review every selected item, then export/download the updated project and run your tests before using it.</p>
        <div className="ai-dialog-actions">
          <button type="button" className="ai-secondary-button" onClick={() => setReviewingTurnId(null)}>Keep as proposal</button>
          <button type="button" className="ai-primary-button" disabled={!selectedPaths.length} onClick={() => {
            onApplyChanges(reviewingChanges.filter(change => selectedPaths.includes(change.path)))
            setReviewingTurnId(null)
          }}>Apply {selectedPaths.length} change{selectedPaths.length === 1 ? '' : 's'} to CodeAtlas copy</button>
        </div>
      </section>
    </div>}
  </section>
}
