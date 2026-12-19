import { createElement, StrictMode } from 'react'
import { readFile, writeFile } from 'node:fs/promises'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'

const outputPath = 'dist/index.html'
const rootPlaceholder = '<div id="root"></div>'
const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
})

try {
  const { default: App } = await server.ssrLoadModule('/src/App.tsx')
  const html = await readFile(outputPath, 'utf8')
  if (!html.includes(rootPlaceholder)) {
    throw new Error('The production HTML does not contain the expected empty app root.')
  }
  const renderedApp = renderToString(createElement(StrictMode, null, createElement(App)))
  await writeFile(outputPath, html.replace(rootPlaceholder, `<div id="root">${renderedApp}</div>`), 'utf8')
} finally {
  await server.close()
}
