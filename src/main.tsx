import { createElement, StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import './folder-scope.css'
import './onboarding.css'
import './seo-guide.css'
import './large-project-health.css'
import './developer-views.css'
import './ai-assistant.css'
import App from './App.tsx'

const root = document.getElementById('root')!
const app = createElement(StrictMode, null, createElement(App))
if (root.hasChildNodes()) hydrateRoot(root, app)
else createRoot(root).render(app)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
}
