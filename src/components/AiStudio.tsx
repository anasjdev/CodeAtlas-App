import { AlertTriangle, Check, ImagePlus, LoaderCircle, Paperclip, Send, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { generateAiChatResponse, type AiChatTurn, type AiFileChange, type AiImageAttachment } from '../aiChat'
import type { HealthIssue, ProjectData } from '../types'

type Props = {
  apiKey: string
  project: ProjectData
  issues: HealthIssue[]
  turns: AiChatTurn[]
  onTurnsChange: (turns: AiChatTurn[]) => void
  onOpenSettings: () => void
  onApplyChanges: (changes: AiFileChange[]) => void
}

const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const MAX_TOTAL_IMAGE_SIZE = 20 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

function readImage(file: File): Promise<AiImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`Could not read ${file.name} as an image.`))
        return
      }
      resolve({
        id: createId(),
        name: file.name,
        mimeType: file.type,
        dataUrl: reader.result,
        size: file.size,
      })
    }
    reader.readAsDataURL(file)
  })
}

function downloadProposal(change: AiFileChange) {
  const url = URL.createObjectURL(new Blob([change.content], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = change.path.split('/').pop() || 'proposed-file.txt'
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function createId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function AiStudio({ apiKey, project, issues, turns, onTurnsChange, onOpenSettings, onApplyChanges }: Props) {
  const [prompt, setPrompt] = useState('')
  const [images, setImages] = useState<AiImageAttachment[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reviewingTurnId, setReviewingTurnId] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const imageInput = useRef<HTMLInputElement>(null)
  const activeRef = useRef(true)
  const requestController = useRef<AbortController | null>(null)

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
      requestController.current?.abort()
    }
  }, [])

  const addImages = async (files: FileList | File[]) => {
    const selectedFiles = Array.from(files)
    if (!selectedFiles.length) return
    const invalid = selectedFiles.find(file => !ALLOWED_IMAGE_TYPES.has(file.type))
    if (invalid) {
      setError(`${invalid.name} is not a supported image. Use PNG, JPEG, GIF, or WebP.`)
      return
    }
    const tooLarge = selectedFiles.find(file => file.size > MAX_IMAGE_SIZE)
    if (tooLarge) {
      setError(`${tooLarge.name} is larger than the 5 MB per-image limit.`)
      return
    }
    const combinedSize = images.reduce((total, image) => total + image.size, 0)
      + selectedFiles.reduce((total, file) => total + file.size, 0)
    if (combinedSize > MAX_TOTAL_IMAGE_SIZE) {
      setError('Images in one message must total 20 MB or less.')
      return
    }
    setError('')
    try {
      const readImages = await Promise.all(selectedFiles.map(readImage))
      setImages(current => [...current, ...readImages])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const send = async () => {
    if (loading) return
    if (!apiKey) {
      onOpenSettings()
      return
    }
    const text = prompt.trim() || (images.length ? 'Please analyze the attached image in the context of this project.' : '')
    if (!text && !images.length) {
      setError('Write a prompt or attach an image before sending.')
      return
    }
    const userTurn: AiChatTurn = { id: createId(), role: 'user', text, images }
    setError('')
    setLoading(true)
    const controller = new AbortController()
    requestController.current = controller
    try {
      const result = await generateAiChatResponse(apiKey, project, issues, [...turns, userTurn], controller.signal)
      if (!activeRef.current) return
      const disclosure = [
        `Project context: ${result.includedFiles} readable files and ${result.todoReferences} TODO references.`,
        result.omittedFiles ? `${result.omittedFiles} unreadable files were not included.` : '',
        result.redactedValues ? `${result.redactedValues} sensitive text values were redacted.` : '',
        result.omittedChatTurns ? `${result.omittedChatTurns} earlier chat turns were omitted to keep the request small.` : '',
        'The response has not been run or verified.',
      ].filter(Boolean).join(' ')
      onTurnsChange([...turns, userTurn, {
        id: createId(),
        role: 'assistant',
        text: `${result.reply}\n\n${disclosure}`,
        changes: result.changes,
      }])
      setPrompt('')
      setImages([])
    } catch (reason) {
      if (!activeRef.current) return
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (requestController.current === controller) requestController.current = null
      if (activeRef.current) setLoading(false)
    }
  }

  const openReview = (turn: AiChatTurn) => {
    setReviewingTurnId(turn.id)
    setSelectedPaths((turn.changes || []).map(change => change.path))
  }

  const reviewingTurn = turns.find(turn => turn.id === reviewingTurnId)
  const reviewingChanges = reviewingTurn?.changes || []

  return <section className="ai-studio">
    <header className="ai-studio-header">
      <div>
        <span className="ai-studio-eyebrow"><Sparkles size={13}/>PRIVATE AI WORKSPACE</span>
        <h2>AI Studio</h2>
        <p>Ask about your code, findings, and TODOs—or propose a change across files.</p>
      </div>
      <button type="button" className="ai-secondary-button" onClick={onOpenSettings}>{apiKey ? 'Key settings' : 'Add API key'}</button>
    </header>
    <div className="ai-studio-context">
      <strong>Project context on send</strong>
      <span>{project.files.filter(file => file.readable).length} readable files · {issues.length} findings · TODOs with workflow details</span>
      <span>Unreadable files cannot be included. Your prompt, readable source, findings, TODO status/priority/dates/notes, and attached images go directly to OpenAI only when you send.</span>
    </div>
    <div className="ai-chat-history" aria-live="polite">
      {turns.length === 0 && <div className="ai-chat-empty"><Sparkles size={23}/><strong>What are you working on?</strong><span>Ask questions, request a code change, or attach a screenshot for context.</span></div>}
      {turns.map(turn => <article key={turn.id} className={`ai-chat-turn ai-chat-${turn.role}`}>
        <div className="ai-chat-role">{turn.role === 'user' ? 'You' : 'CodeAtlas AI'}</div>
        {turn.images?.length ? <div className="ai-chat-images">{turn.images.map(image => <img key={image.id} src={image.dataUrl} alt={image.name}/>)}</div> : null}
        <p>{turn.text}</p>
        {turn.role === 'assistant' && !!turn.changes?.length && <button type="button" className="ai-primary-button ai-review-proposal" onClick={() => openReview(turn)}>
          <Check size={14}/>Review {turn.changes.length} proposed file{turn.changes.length === 1 ? '' : 's'}
        </button>}
      </article>)}
      {loading && <div className="ai-chat-loading"><LoaderCircle className="ai-spinner" size={16}/>Reading project and asking OpenAI…</div>}
    </div>
    {error && <p className="ai-error" role="alert"><AlertTriangle size={14}/>{error}</p>}
    <div className="ai-composer">
      {images.length > 0 && <div className="ai-image-attachments">{images.map(image => <div key={image.id}>
        <img src={image.dataUrl} alt={image.name}/><span>{image.name}</span>
        <button type="button" aria-label={`Remove ${image.name}`} onClick={() => setImages(current => current.filter(item => item.id !== image.id))}><X size={12}/></button>
      </div>)}</div>}
      <textarea
        aria-label="Message AI Studio"
        placeholder="Ask about this project or describe a change…"
        value={prompt}
        onChange={event => setPrompt(event.target.value)}
        onPaste={event => {
          const pastedImages = Array.from(event.clipboardData.items)
            .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
            .map(item => item.getAsFile())
            .filter((file): file is File => file !== null)
          if (pastedImages.length) {
            event.preventDefault()
            void addImages(pastedImages)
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
          <input ref={imageInput} hidden type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple onChange={event => {
            if (event.target.files) void addImages(event.target.files)
            event.target.value = ''
          }}/>
          <button type="button" className="ai-secondary-button" disabled={loading} onClick={() => imageInput.current?.click()}><ImagePlus size={14}/>Attach image</button>
          <span><Paperclip size={12}/>PNG, JPEG, GIF, WebP · 5 MB each · paste supported</span>
        </div>
        <button type="button" className="ai-primary-button" disabled={loading || (!apiKey && !prompt.trim() && !images.length)} onClick={() => void send()}>
          {loading ? <LoaderCircle className="ai-spinner" size={14}/> : <Send size={14}/>}Send to OpenAI
        </button>
      </div>
      <p className="ai-composer-note">Sending shares project text and images with OpenAI. Recognized sensitive text is redacted; images are not. Proposed changes never run tests and only update this browser's saved copy after you review and apply them.</p>
    </div>
    {reviewingTurn && <div className="ai-dialog-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) setReviewingTurnId(null)
    }}>
      <section className="ai-dialog ai-proposal-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-proposal-title">
        <header className="ai-dialog-header">
          <div><Check size={17}/><h2 id="ai-proposal-title">Review proposed changes</h2></div>
          <button type="button" aria-label="Close proposal review" onClick={() => setReviewingTurnId(null)}><X size={17}/></button>
        </header>
        <p className="ai-dialog-description">Select the complete file replacements you want to apply to CodeAtlas’s saved browser copy. The original project folder is never changed.</p>
        <div className="ai-proposal-list">{reviewingChanges.map(change => {
          const current = project.files.find(file => file.path === change.path)
          const checked = selectedPaths.includes(change.path)
          return <article className="ai-proposal-file" key={change.path}>
            <label><input type="checkbox" checked={checked} onChange={event => setSelectedPaths(paths => event.target.checked
              ? [...paths, change.path]
              : paths.filter(path => path !== change.path))}/><code>{change.path}</code></label>
            <p>{change.summary}{current ? '' : ' · New file'}</p>
            {current && <details><summary>Compare current file ({current.lines} lines)</summary><pre>{current.content}</pre></details>}
            <details><summary>Review complete proposed file ({change.content.split(/\r?\n/).length} lines)</summary><pre>{change.content}</pre></details>
            <button type="button" className="ai-secondary-button" onClick={() => downloadProposal(change)}>Download this file</button>
          </article>
        })}</div>
        <p className="ai-apply-note">The AI has not run or verified this code. Review every selected file, then run your tests before using the changes.</p>
        <div className="ai-dialog-actions">
          <button type="button" className="ai-secondary-button" onClick={() => setReviewingTurnId(null)}>Keep as proposal</button>
          <button type="button" className="ai-primary-button" disabled={!selectedPaths.length} onClick={() => {
            onApplyChanges(reviewingChanges.filter(change => selectedPaths.includes(change.path)))
            setReviewingTurnId(null)
          }}>Apply {selectedPaths.length} file{selectedPaths.length === 1 ? '' : 's'} to CodeAtlas copy</button>
        </div>
      </section>
    </div>}
  </section>
}
