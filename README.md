# CodeAtlas

CodeAtlas is a private, local-first codebase architecture explorer. It reads a project folder in the browser, maps module dependencies, and highlights bugs, security patterns, TODOs, test gaps, large modules, and orphan files.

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

Choose the root folder of a source project. CodeAtlas reads supported source files locally and skips `node_modules`, `.git`, `dist`, `build`, `coverage`, `.vite`, and `.next`.

Supported source types:

- TypeScript and JavaScript
- Python
- CSS and SCSS
- HTML
- JSON

The app has no backend and does not upload project files.

## License

Copyright (c) 2026 Anas Interactive. All rights reserved.

No one may use, copy, modify, distribute, sublicense, sell, host, deploy, or create derivative works from CodeAtlas without prior written permission from Anas Interactive.
