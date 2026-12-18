import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './folder-scope.css'
import './onboarding.css'
import './seo-guide.css'
import './large-project-health.css'
import './developer-views.css'
import './ai-assistant.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
}
