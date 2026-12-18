import { KeyRound, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'

type Props = {
  hasKey: boolean
  onSave: (apiKey: string) => void
  onClear: () => void
  onClose: () => void
}

export function AiSettingsDialog({ hasKey, onSave, onClear, onClose }: Props) {
  const [apiKey, setApiKey] = useState('')

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!apiKey.trim()) return
    onSave(apiKey.trim())
    onClose()
  }

  return <div className="ai-dialog-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <section className="ai-dialog ai-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
      <header className="ai-dialog-header">
        <div><KeyRound size={17}/><h2 id="ai-settings-title">Your OpenAI API key</h2></div>
        <button type="button" aria-label="Close AI settings" onClick={onClose}><X size={17}/></button>
      </header>
      <p className="ai-dialog-description">Add your own key for AI fixes and the separate AI Studio. Requests connect directly to OpenAI using the gpt-4o-mini model.</p>
      <div className="ai-privacy-notice">
        <strong>Know what leaves your device</strong>
        <p>Only when you send a request, CodeAtlas sends its context directly from your browser to OpenAI—not through CodeAtlas servers. AI Studio can send the readable source of the currently opened project, health findings, TODO/FIXME/XXX text and workflow notes, your prompt, and attached images; individual fixes send the selected finding and source file. Recognized sensitive text is redacted, but images are not. Unreadable files are excluded, and projects over the context limit are rejected. The AI cannot read CodeAtlas's own source unless you open that source project. Your key and chat stay in page memory and are forgotten when you close or refresh this tab. OpenAI may charge your account.</p>
      </div>
      <form onSubmit={submit}>
        <label className="ai-key-label" htmlFor="openai-api-key">API key</label>
        <input
          id="openai-api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          onChange={event => setApiKey(event.target.value)}
          placeholder={hasKey ? 'Key is set for this tab — enter a replacement' : 'Paste your OpenAI API key'}
        />
        <div className="ai-dialog-actions">
          {hasKey && <button type="button" className="ai-secondary-button" onClick={() => { onClear(); setApiKey('') }}>Forget key</button>}
          <button type="button" className="ai-secondary-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="ai-primary-button" disabled={!apiKey.trim()}>{hasKey ? 'Replace key' : 'Use key in this tab'}</button>
        </div>
      </form>
    </section>
  </div>
}
