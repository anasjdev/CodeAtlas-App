export type AiProvider = 'openai' | 'anthropic' | 'gemini' | 'deepseek' | 'custom'

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  gemini: 'Google Gemini',
  deepseek: 'DeepSeek',
  custom: 'Custom OpenAI-compatible provider',
}

export type AiProviderConfig = {
  provider: AiProvider
  apiKey: string
  model: string
  endpoint?: string
}

export type AiImageAttachment = {
  id: string
  name: string
  mimeType: string
  dataUrl: string
  size: number
}

export type AiAttachment = {
  id: string
  name: string
  mimeType: string
  size: number
  textContent?: string
  dataUrl?: string
}

export type AiProviderMessage = {
  role: 'user' | 'assistant'
  text: string
  images?: AiImageAttachment[]
  attachments?: AiAttachment[]
}

function containsMultimodalData(messages: AiProviderMessage[]) {
  return messages.some(message => message.role === 'user'
    && ((message.images?.length || 0) > 0
      || (message.attachments || []).some(attachment => !!attachment.dataUrl)))
}

function withoutMultimodalData(messages: AiProviderMessage[]): AiProviderMessage[] {
  return messages.map(message => {
    if (message.role !== 'user') return message
    const hasAttachments = !!message.images?.length
      || (message.attachments || []).some(attachment => !!attachment.dataUrl)
    if (!hasAttachments) return message
    return {
      ...message,
      text: `${message.text}\n\n[The selected model rejected multimodal input. Image and binary attachments were not sent on this retry. Do not infer their contents. If the task depends on them, ask the user to choose a vision-capable model or describe the relevant details.]`,
      images: [],
      attachments: (message.attachments || []).filter(attachment => !attachment.dataUrl),
    }
  })
}

function isMultimodalUnsupportedError(message: string) {
  return /multimodal data provided.*model does not support multimodal requests|model.{0,80}does not support.{0,40}(?:multimodal|image|vision)|(?:image|vision).{0,80}(?:unsupported|not supported|does not support)/i.test(message)
}

export function isSafeAiEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint)
    const isLocalHttp = url.protocol === 'http:'
      && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
    return !url.username && !url.password && (url.protocol === 'https:' || isLocalHttp)
  } catch {
    return false
  }
}

type ProviderResponse = {
  output_text?: string
  incomplete_details?: { reason?: string }
  choices?: Array<{ finish_reason?: string; message?: { content?: string | null } }>
  content?: Array<{ type?: string; text?: string }>
  stop_reason?: string
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>
  error?: { message?: string } | string
  message?: string
}

function getOpenAiCompatibleMessages(system: string, messages: AiProviderMessage[]) {
  return [
    { role: 'system', content: system },
    ...messages.map(message => ({
      role: message.role,
      content: [
        { type: 'text', text: userContent(message) },
        ...(message.role === 'user' ? (message.images || []).map(image => ({
          type: 'image_url',
          image_url: { url: image.dataUrl, detail: 'auto' },
        })) : []),
        ...(message.role === 'user' ? (message.attachments || [])
          .filter(attachment => attachment.dataUrl && attachment.mimeType.startsWith('image/'))
          .map(attachment => ({
            type: 'image_url',
            image_url: { url: attachment.dataUrl, detail: 'auto' },
          })) : []),
      ],
    })),
  ]
}

function base64FromDataUrl(dataUrl: string) {
  return dataUrl.slice(dataUrl.indexOf(',') + 1)
}

function attachmentText(attachment: AiAttachment) {
  if (attachment.textContent !== undefined) {
    return `\n\n[Attached file: ${attachment.name} (${attachment.mimeType || 'unknown type'})]\n${attachment.textContent}`
  }
  return attachment.dataUrl
    ? `\n\n[Attached file: ${attachment.name} (${attachment.mimeType || 'unknown type'})]`
    : ''
}

function userContent(message: AiProviderMessage) {
  return `${message.text}${(message.attachments || []).map(attachmentText).join('')}`
}

function openAiInput(system: string, messages: AiProviderMessage[]) {
  return [
    { role: 'system', content: [{ type: 'input_text', text: system }] },
    ...messages.map(message => {
      const content = [
        { type: 'input_text', text: userContent(message) },
        ...(message.role === 'user' ? (message.images || []).map(image => ({
          type: 'input_image',
          image_url: image.dataUrl,
        })) : []),
        ...(message.role === 'user' ? (message.attachments || []).flatMap(attachment => {
          const dataUrl = attachment.dataUrl
          if (!dataUrl) return []
          return [attachment.mimeType.startsWith('image/')
            ? { type: 'input_image', image_url: dataUrl }
            : { type: 'input_file', filename: attachment.name, file_data: dataUrl }]
        }) : []),
      ]
      return {
        role: message.role,
        content,
      }
    }),
  ]
}

function anthropicMessages(messages: AiProviderMessage[]) {
  return messages.map(message => ({
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: [
      { type: 'text', text: userContent(message) },
      ...(message.role === 'user' ? (message.images || []).map(image => ({
        type: 'image',
        source: { type: 'base64', media_type: image.mimeType, data: base64FromDataUrl(image.dataUrl) },
      })) : []),
      ...(message.role === 'user' ? (message.attachments || []).flatMap(attachment => {
        if (!attachment.dataUrl) return []
        if (attachment.mimeType.startsWith('image/')) {
          return [{
            type: 'image',
            source: { type: 'base64', media_type: attachment.mimeType, data: base64FromDataUrl(attachment.dataUrl) },
          }]
        }
        if (attachment.mimeType === 'application/pdf') {
          return [{
            type: 'document',
            source: { type: 'base64', media_type: attachment.mimeType, data: base64FromDataUrl(attachment.dataUrl) },
          }]
        }
        return []
      }) : []),
    ],
  }))
}

function geminiContents(messages: AiProviderMessage[]) {
  return messages.map(message => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [
      { text: userContent(message) },
      ...(message.role === 'user' ? (message.images || []).map(image => ({
        inlineData: { mimeType: image.mimeType, data: base64FromDataUrl(image.dataUrl) },
      })) : []),
      ...(message.role === 'user' ? (message.attachments || []).flatMap(attachment => {
        const dataUrl = attachment.dataUrl
        return dataUrl ? [{
          inlineData: { mimeType: attachment.mimeType || 'application/octet-stream', data: base64FromDataUrl(dataUrl) },
        }] : []
      }) : []),
    ],
  }))
}

export async function requestAiJson(
  config: AiProviderConfig,
  system: string,
  messages: AiProviderMessage[],
  signal?: AbortSignal,
  onMultimodalFallback?: () => void,
) {
  const { provider, apiKey, model } = config
  const attachments = messages.flatMap(message => message.role === 'user' ? message.attachments || [] : [])
  const unsupportedAttachment = provider === 'anthropic'
    ? attachments.find(attachment => attachment.dataUrl
      && !attachment.mimeType.startsWith('image/')
      && attachment.mimeType !== 'application/pdf')
    : provider === 'deepseek' || provider === 'custom'
      ? attachments.find(attachment => attachment.dataUrl && !attachment.mimeType.startsWith('image/'))
      : undefined
  if (unsupportedAttachment) {
    throw new Error(`${AI_PROVIDER_LABELS[provider]} cannot accept ${unsupportedAttachment.name} in this API format. Try a readable text file, image, or a provider/model that supports this file type.`)
  }
  let url: string
  let headers: Record<string, string>
  let body: unknown

  if (provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages'
    headers = {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }
    body = {
      model,
      max_tokens: 8192,
      system,
      messages: anthropicMessages(messages),
    }
  } else if (provider === 'gemini') {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    headers = {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    }
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: geminiContents(messages),
      generationConfig: { responseMimeType: 'application/json' },
    }
  } else if (provider === 'openai') {
    url = 'https://api.openai.com/v1/responses'
    headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    }
    body = {
      model,
      text: { format: { type: 'json_object' } },
      input: openAiInput(system, messages),
    }
  } else {
    const compatibleEndpoints: Partial<Record<AiProvider, string>> = {
      deepseek: 'https://api.deepseek.com/chat/completions',
    }
    url = provider === 'custom' ? config.endpoint || '' : compatibleEndpoints[provider] || ''
    if (!url || (provider === 'custom' && !isSafeAiEndpoint(url))) {
      throw new Error('Enter a valid HTTPS OpenAI-compatible API endpoint in AI settings (HTTP is allowed for localhost).')
    }
    body = {
      model,
      ...(provider === 'deepseek' ? { response_format: { type: 'json_object' } } : {}),
      messages: getOpenAiCompatibleMessages(system, messages),
    }
    headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    }
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(body),
  })

  let rawResponse: string
  try {
    rawResponse = await response.text()
  } catch {
    throw new Error(`${provider} returned an unreadable response (HTTP ${response.status}).`)
  }
  if (rawResponse.length > 1_500_000) throw new Error(`${provider} returned a response that is too large to review safely.`)
  let payload: ProviderResponse
  try {
    payload = JSON.parse(rawResponse) as ProviderResponse
  } catch {
    throw new Error(`${provider} returned an unreadable response (HTTP ${response.status}).`)
  }
  if (!response.ok) {
    const message = typeof payload.error === 'string' ? payload.error : payload.error?.message || payload.message
    if (message && containsMultimodalData(messages) && isMultimodalUnsupportedError(message)) {
      onMultimodalFallback?.()
      return requestAiJson(config, system, withoutMultimodalData(messages), signal)
    }
    throw new Error(message || `${provider} request failed (HTTP ${response.status}).`)
  }

  if (provider === 'anthropic') {
    if (payload.stop_reason === 'max_tokens') throw new Error(`${provider} stopped before finishing its response. Try a smaller request.`)
    const text = payload.content?.filter(block => block.type === 'text').map(block => block.text || '').join('')
    if (!text) throw new Error(`${provider} returned no response.`)
    return text
  }
  if (provider === 'gemini') {
    if (payload.candidates?.[0]?.finishReason === 'MAX_TOKENS') throw new Error(`${provider} stopped before finishing its response. Try a smaller request.`)
    const text = payload.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('')
    if (!text) throw new Error(`${provider} returned no response.`)
    return text
  }
  if (provider === 'openai' && payload.incomplete_details?.reason === 'max_output_tokens') throw new Error(`${provider} stopped before finishing its response. Try a smaller request.`)
  const text = provider === 'openai' ? payload.output_text : payload.choices?.[0]?.message?.content
  if (provider !== 'openai' && payload.choices?.[0]?.finish_reason === 'length') throw new Error(`${provider} stopped before finishing its response. Try a smaller request.`)
  if (!text) throw new Error(`${provider} returned no response.`)
  return text
}
