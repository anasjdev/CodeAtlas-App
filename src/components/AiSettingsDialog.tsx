import { KeyRound, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { AI_PROVIDER_LABELS, isSafeAiEndpoint, type AiProvider, type AiProviderConfig } from '../aiProvider'
import { useDialogKeyboard } from '../accessibility'

type Props = {
  config: AiProviderConfig | null
  onSave: (config: AiProviderConfig) => void
  onClear: () => void
  onClose: () => void
}

const defaults: Record<AiProvider, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  gemini: 'gemini-2.5-flash',
  deepseek: 'deepseek-chat',
  custom: '',
}

const compatibleEndpoints: Partial<Record<AiProvider, string>> = {
  deepseek: 'https://api.deepseek.com/chat/completions',
}

export function AiSettingsDialog({ config, onSave, onClear, onClose }: Props) {
  const dialogRef = useDialogKeyboard(onClose)
  const [provider, setProvider] = useState<AiProvider>(config?.provider || 'openai')
  const [model, setModel] = useState(config?.model || defaults.openai)
  const [endpoint, setEndpoint] = useState(config?.endpoint || '')
  const [apiKey, setApiKey] = useState('')

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const key = apiKey.trim() || (config?.provider === provider ? config.apiKey : '')
    if (!key || !model.trim() || (provider === 'custom' && !isSafeAiEndpoint(endpoint.trim()))) return
    onSave({
      provider,
      model: model.trim(),
      apiKey: key,
      ...(provider === 'custom' ? { endpoint: endpoint.trim() } : {}),
    })
    onClose()
  }

  const changeProvider = (nextProvider: AiProvider) => {
    setProvider(nextProvider)
    setModel(defaults[nextProvider])
    setEndpoint(compatibleEndpoints[nextProvider] || '')
  }

  const changeProviderValue = (value: string) => {
    if (value === 'openai' || value === 'anthropic' || value === 'gemini'
      || value === 'deepseek' || value === 'custom') {
      changeProvider(value)
    }
  }

  return <div className="ai-dialog-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <section ref={dialogRef} tabIndex={-1} className="ai-dialog ai-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-settings-title">
      <header className="ai-dialog-header">
        <div><KeyRound size={17}/><h2 id="ai-settings-title">Your AI provider key</h2></div>
        <button type="button" aria-label="Close AI settings" onClick={onClose}><X size={17}/></button>
      </header>
      <p className="ai-dialog-description">Choose a provider and enter its API key. DeepSeek and other OpenAI-compatible services are supported alongside OpenAI, Anthropic, and Gemini.</p>
      <div className="ai-privacy-notice">
        <strong>Know what leaves your device</strong>
        <p>Only when you send a request, CodeAtlas sends prompt-relevant readable source, a bounded project file inventory, related dependencies and findings, matching TODOs, your prompt, and any attachments directly to {AI_PROVIDER_LABELS[provider]}. The AI can request additional readable files from anywhere in the uploaded project during that request; those files are sent to the same provider. For a new chat, a separate background request sends a short excerpt of your first message, with recognized sensitive text redacted, to that provider to generate its title. Images and binary attachments are not redacted. Some models are text-only; if one rejects an image or binary attachment, its contents are omitted, CodeAtlas reports that it was not seen, and keeps the prompt and attachments ready for resending after you choose a vision-capable model. The provider may charge your account. Your API key stays in page memory and is forgotten when you close or refresh this tab. Chat history, attachments, and proposals are saved in this browser's IndexedDB database and remain available when you return to CodeAtlas on this device.</p>
      </div>
      <form onSubmit={submit}>
        <label className="ai-key-label" htmlFor="ai-provider">Provider</label>
        <select id="ai-provider" value={provider} onChange={event => changeProviderValue(event.target.value)}>
          <option value="openai">OpenAI</option>
          <option value="anthropic">Anthropic Claude</option>
          <option value="gemini">Google Gemini</option>
          <option value="deepseek">DeepSeek</option>
          <option value="custom">Other OpenAI-compatible API</option>
        </select>
        {provider === 'custom' && <>
          <label className="ai-key-label" htmlFor="ai-endpoint">Chat Completions endpoint</label>
          <input
            id="ai-endpoint"
            type="url"
            autoComplete="url"
            value={endpoint}
            onChange={event => setEndpoint(event.target.value)}
            placeholder="https://api.example.com/v1/chat/completions"
          />
          <p className="ai-dialog-description">Use an OpenAI Chat Completions-compatible endpoint. HTTPS is required; HTTP is allowed for localhost.</p>
        </>}
        <label className="ai-key-label" htmlFor="ai-model">Model</label>
        <input
          id="ai-model"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={model}
          onChange={event => setModel(event.target.value)}
          placeholder={defaults[provider] || 'Enter the provider model ID'}
        />
        <label className="ai-key-label" htmlFor="ai-api-key">API key</label>
        <input
          id="ai-api-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          onChange={event => setApiKey(event.target.value)}
          placeholder={config?.provider === provider ? 'Key is set for this tab — leave blank to keep it' : `Paste your ${AI_PROVIDER_LABELS[provider]} API key`}
        />
        <div className="ai-dialog-actions">
          {config && <button type="button" className="ai-secondary-button" onClick={() => { onClear(); setApiKey('') }}>Forget key</button>}
          <button type="button" className="ai-secondary-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="ai-primary-button" disabled={(!apiKey.trim() && config?.provider !== provider) || !model.trim() || (provider === 'custom' && !isSafeAiEndpoint(endpoint.trim()))}>{config ? 'Save AI settings' : 'Use key in this tab'}</button>
        </div>
      </form>
    </section>
  </div>
}
