# CodeAtlas

CodeAtlas is a private, local-first codebase architecture explorer. It reads a project folder in the browser, maps module dependencies, and highlights bugs, security patterns, TODOs, test gaps, large modules, and orphan files.

**Live demo:** https://anasjdev.github.io/CodeAtlas-App/

Additional project documents:

- [Product audit and roadmap](./PRODUCT_AUDIT.md)
- [Organic growth plan](./GROWTH_PLAN.md)
- [Contributing guide](./CONTRIBUTING.md)

## What you can do

- Visualize repository structure and module dependencies.
- Search readable source across the scanned project.
- Trace direct and indirect local dependencies and likely impact.
- Turn TODO, FIXME, and XXX markers into a local work queue.
- Review local pattern findings and heuristic test discovery.
- Save architecture notes and export JSON, Markdown, or HTML reports.

## Privacy

Scanning, graph generation, IndexedDB project storage, health checks, search, TODO workflows, and notes run locally in the browser. Project source is sent only to an explicitly selected AI provider after a user sends an AI request or asks for an AI fix. API keys remain in page memory and are not written to IndexedDB or localStorage.

CodeAtlas does not include analytics or project-source telemetry. The website host may receive ordinary browser connection information.

## Run locally

```powershell
npm install
npm run dev
```

## Production build

```powershell
npm run build
```

## Importing a project

Choose a project folder. CodeAtlas maps files under their parent folders and draws separate containment and dependency arrows. Every file outside the excluded generated/dependency directories appears in the graph, including binary or oversized files; binary files and files larger than 2 MB are listed without a source preview.

The first time a project opens, an arrow-led basics guide points out the graph, search, Inspector, health checks, and exports. Reopen it with **Guide** in the top bar. The graph begins with a parent-grouped hierarchy. Drag nodes to arrange the map to your liking; their positions are saved locally and restored on reload. Double-click a folder in the graph or Project files tree to show only that folder and its descendants; use the breadcrumb trail to return to a parent or the full graph. Use **Dependencies** to hide or show relationship arrows, **Findings** to isolate files with security, code-pattern, or TODO matches, then select a connected file and choose **Trace selected** to focus on its direct dependencies and dependents. The Inspector lists each module's **Uses** and **Used by** files as shortcuts that focus the graph. Use the Inspector tabs to switch between module details and a collapsible Project files tree. Select a file to open its source preview. Finding rows are clickable only when they have a finding to open; clean status and test-name rows are informational. Saved notes can be removed from either the module Inspector or the Architecture notes view.

CodeAtlas skips `node_modules`, `.git`, `dist`, `build`, `coverage`, `.vite`, and `.next`. It analyzes readable text files locally, including code, markup, configuration, and documentation.

Health and security checks use local pattern matching for empty `catch` blocks, empty promise rejection handlers, debugger statements, common provider keys, AWS secret keys, bearer/JWT credentials, database URLs, private keys, risky `eval`/HTML injection patterns, insecure HTTP URLs, and Gitleaks-inspired email, IP, UUID, and payment-card patterns. Payment-card candidates must pass a Luhn checksum. Security findings include severity, context, and suggested next steps; possible personal-data matches are lower severity and can be ordinary examples. Ordinary `console.error` calls and thrown errors are not flagged by themselves. Script-pattern checks ignore comments and strings and scan only script blocks in HTML, Vue, and Svelte files. Detected sensitive values are redacted in finding snippets, but remain visible in the local source viewer. These heuristics can produce false positives or miss unsupported formats, so review findings manually.

For large projects, the graph keeps its initial overview at a readable zoom around the project root instead of shrinking every node to fit. Use search to jump to a file, drag the canvas to pan, and zoom to inspect nearby folders. Off-screen nodes and links are omitted from rendering to keep the canvas responsive.

## Developer workbench

The left navigation includes five local analysis views:

- **Dependencies & Impact** explores direct and indirect local imports, reverse dependents, likely change impact, and circular import groups. It recognizes common JavaScript/TypeScript imports, literal dynamic imports, CommonJS, configured `tsconfig.json`/`jsconfig.json` path aliases, package import maps, and Python imports. Certain local matches are distinguished from possible matches inferred from aliases or module names.
- **Code Search** searches readable file contents with path, language, case, and whole-word filters, then opens the selected source line.
- **TODOs & Work** lists `TODO`, `FIXME`, and `XXX` markers with editable notes, due dates, status, and priority. The unfinished-only filter and metadata are stored with the project in browser storage and survive reloads.
- **Test Explorer** groups test-named files with likely source files based on paths and filenames, and shows test files that may match each source file. It also detects package test scripts and provides copyable commands; because CodeAtlas is a static browser app, run those commands in your project terminal.
- **Project Overview** summarizes scanned files, languages, local imports, work markers, likely entry points, project manifests, and file/folder size hotspots.

All five views analyze the currently opened project in the browser. Search results and file references open the local source preview.

### Optional AI Studio and fixes

Open **AI Studio** to ask questions about the currently opened project, attach files, or request additions, replacements, and deletions across project files. Access prompts for an API key before the studio opens. The AI context includes readable source, graph nodes and dependencies, folders, architecture notes, health findings, and TODO workflow data. Unreadable files are excluded, requests that exceed the project-context limit are rejected, and recognized sensitive text is redacted before sending. Images and binary attachments are not redacted. File-type support depends on the selected provider and model. In **Health & Security**, you can ask AI to propose fixes for all findings; heuristic or informational findings may not have a safe code change, and every proposal requires review.

OpenAI, Anthropic, Gemini, and DeepSeek are supported directly; other services can be configured with an OpenAI Chat Completions-compatible endpoint. Supply that provider's API key and model ID. The key and AI chat stay in page memory and are not saved. Only after you send a request is project context sent directly from your browser to the selected provider, which may charge your account. Review each proposed file addition, replacement, or deletion before applying it. Applying changes rebuilds the graph and derived analysis views in CodeAtlas's saved browser copy, not the original project folder on disk. Export/download the updated project and run your tests before using it. AI responses are not executed or verified, and the AI can only read the project currently opened in CodeAtlas—not CodeAtlas's own source unless you open that source project.

The left navigation shows tool names by default. Use its pin button to keep the labels visible or unpin them for an icon-only rail. In the graph, selecting a file highlights modules it uses in blue and files that may be affected by changing or removing it in red; unrelated lines hide while panning leaves the selection in place. Use **Clear selection** to restore the full graph. Purple shows folder containment; gray shows other local imports; dotted lines indicate a possible, inferred match. The line-color legend stays visible at the top of the graph.

The public app includes a crawlable CodeAtlas guide, focused search keywords, canonical and social metadata, SoftwareApplication structured data, a sitemap, and a robots policy. The interactive project workspace remains separate from the below-the-fold guide.

The app has no backend. Normal scanning and project storage run in the browser. Project source, graph data, notes, findings, TODO references, prompts, and supported attachments are sent directly to the chosen provider only when a user explicitly sends an AI Studio request or requests an AI review/fix; the Health & Security bulk action sends all listed findings and relevant readable project context. Recognized sensitive values are redacted, but detection is heuristic and cannot guarantee that all sensitive data is removed. Requests use the user's API key. Core workflows are tested, but testing cannot guarantee the software is error-free or secure for every use. The website host may process ordinary connection information when a visitor loads the app.

## License

Copyright (c) 2026 Anas Interactive. All rights reserved.

No one may use, copy, modify, distribute, sublicense, sell, host, deploy, or create derivative works from CodeAtlas without prior written permission from Anas Interactive.
