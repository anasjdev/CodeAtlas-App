# CodeAtlas Product Audit

## Inspection scope

The live SPA and repository were inspected for the workspace, developer views, health view, AI Studio, exports, IndexedDB persistence, SEO metadata, and build/deploy configuration.

## Feature inventory

| Area | Confirmed behavior |
|---|---|
| Project loading | Browser folder input reads readable text files and includes binary or oversized files as graph nodes |
| Graph | Folder containment, file nodes, dependency lines, zoom, pan, focus, selection, and saved node positions |
| Dependencies & Impact | Direct, indirect, reverse dependencies, impact reachability, inferred edges, and cycle detection |
| Code Search | Source text search with path, language, case, and whole-word filters |
| TODOs & Work | TODO/FIXME/XXX discovery, status, priority, due date, and note workflow |
| Test Explorer | Heuristic test-name discovery, likely filename pairings, and copyable package test-script commands; execution remains in the user's terminal |
| Project Overview | File/language totals, manifests, entry-point hints, and size hotspots |
| Health & Security | Local pattern checks for code errors, credentials, personal-data patterns, TODOs, large modules, test gaps, and orphan modules |
| AI Studio | Configurable providers, prompt/file context, reviewable file proposals, chat persistence, and title generation |
| Notes | Module architecture notes and delete/open actions |
| Exports | JSON, Markdown, and HTML reports |
| Onboarding | Six-step guide and an interactive sample project |
| Preferences | Navigation label pin state and saved browser project |

## Confirmed bugs fixed

1. Health findings included markdown, JSON, package manifests, and test-named files in source-only heuristic groups. The orphan and test-gap heuristics now exclude non-source formats and test-named files.
2. Gemini API keys were included in the URL. Gemini requests now use the `x-goog-api-key` header.
3. Export download anchors were not explicitly attached or cleaned up. The download helper now appends, removes, and revokes blob URLs safely.
4. Repository validation lacked automated tests and CI test/lint gates. Vitest and deployment gates were added.

## Confirmed live behavior

- The production page renders the workspace and crawlable guide.
- A small fixture loads, derives a local dependency, refreshes from IndexedDB, and appears across developer views.
- Reloaded projects persist.
- Mobile navigation opens and closes.
- The sitemap is served with the 2026-12-20 update.
- Production build, lint, unit tests, and production dependency audit pass.

## Remaining evidence gaps

- Real native folder picker behavior across Chrome, Edge, Firefox, and Safari could not be verified in every environment.
- AI providers could not be called without owner credentials.
- Large-project and memory tests require a realistic private or public test corpus.
- Cross-device export behavior should be manually accepted on desktop browsers and mobile Safari/Chrome.

## Code quality and technical debt

### Ranked technical debt

1. Split monolithic `App.tsx` state and actions into feature-focused hooks/components.
2. Add integration/E2E tests for folder import, persistence, navigation, exports, and AI proposal review.
3. Workerize large project scanning and graph layout if benchmarked projects demonstrate UI blocking.
4. Add explicit parser telemetry for unsupported files, skipped folders, unreadable files, and malformed configs.
5. Add test fixtures for duplicate paths, symlinks where represented, unreadable files, malformed JSON, and alias resolution.

## Security and privacy

The security review found no confirmed vulnerabilities in the reviewed changes. Project source is not sent by normal scanning or storage. It is sent only after explicit AI actions to the selected provider. The API key remains in page memory. The browser stores project/chat data in IndexedDB. Heuristic secret detection is not a security guarantee.

## User experience priorities

1. Preserve a visible sample-project and onboarding path for first-time users.
2. Keep health findings clearly labeled as heuristics.
3. Improve keyboard focus management and dialog focus return.
4. Add explicit import progress and large-project limits.
5. Add a dedicated privacy link.
6. Add route-specific empty states and actionable recovery messages.

## Performance priorities

1. Benchmark 1k, 10k, and 50k-file projects.
2. Render only visible graph nodes and links.
3. Workerize parsing for large source sets.
4. Cache derived dependency/search data between views.
5. Report file-size and context-budget limits before AI requests.

## Product opportunities

| Idea | User problem | Value | Complexity | Priority |
|---|---|---|---|---|
| Interactive sample project | First-time users need a risk-free demo | High | Low | P0 |
| Privacy and data panel | Users need a clear outbound-data boundary | High | Low | P0 |
| Saved project settings | Repeated sessions lose view preferences | Medium | Medium | P1 |
| Project comparison | Teams need to understand change shape | High | High | P2 |
| Shareable privacy-preserving reports | Useful for reviews and education | High | Medium | P2 |
| Graph server-side? No | Would undermine local-first positioning | None | High | P3 |

## Market and competitor research

Sourcegraph is positioned for enterprise code search, multi-repository context, agents, and deep search. Its public pricing starts at a $16K annual enterprise minimum.

SciTools Understand runs locally and emphasizes dependency graphs, metrics, standards, and offline AI. Public pricing begins at $100/month billed annually for Understand and $3,000/year for OnBoard.

CodeSee's current public site and pricing could not be verified in this session, so no unsupported feature or pricing claim is included.

CodeAtlas's strongest audience is independent developers, students, open-source contributors, and small teams that want an immediately usable, browser-based local-first map.

## Brand and positioning

**Headline:** See your codebase as an architecture.

**Subtitle:** Open a project folder and explore modules, dependencies, TODOs, tests, and architecture decisions privately in your browser.

**Positioning:** A visual local-first codebase exploration workspace.

**Differentiators:** Free browser use, no account requirement, local graph generation, reviewable AI proposals, and explicit data transmission controls.

## SEO audit

The title, description, canonical, robots, sitemap, robots.txt, Open Graph metadata, social image, structured data, FAQ, heading hierarchy, and below-the-fold crawlable guide exist.

Candidate search themes:

- Free codebase visualizer
- Code architecture visualization
- Code dependency graph generator
- Local codebase analyzer
- Code impact analysis
- Source code dependency explorer

These require Search Console/SERP validation before classification as low-competition opportunities. Genuinely distinct future pages should cover different intents: interactive product use, dependency graph methodology, change impact analysis, local health scanning, and privacy.

## Organic content plan

The 30-day plan is in [GROWTH_PLAN.md](./GROWTH_PLAN.md).

## Organic distribution

Repository: https://github.com/anasjdev/CodeAtlas-App

Official submission and discovery resources:

- GitHub repository topics: https://github.com/anasjdev/CodeAtlas-App/settings/topics
- Awesome inclusion guidelines: https://github.com/sindresorhus/awesome/blob/main/awesome.md
- GitHub Explore topics: https://github.com/topics/developer-tools
- Dev Community publish page: https://dev.to/new
- Hacker News submission: https://news.hacker-news.com/submit
- GitHub Discussions: enable under repository Settings > Features

No list should receive mass or repetitive submissions. Verify requirements, maintainers, and relevance before submitting.

## Monetization

Keep the core product free. A sponsorship/donation link is the least disruptive option at this stage. Premium subscriptions should wait until saved collaboration, team reports, or large-project workflows show repeated demand.

## Privacy-compatible analytics

Use Google Search Console for search data and privacy-friendly aggregate application events. Do not send source paths, source contents, prompts, notes, API keys, TODO text, attachments, or project names.

Suggested metrics:

- Home visits
- Project-folder-open conversion
- Sample-project usage
- Project scan completion
- Developer view usage
- Export usage
- Returning browser sessions
- Search impressions/clicks/CTR

## Prioritized implementation roadmap

| Priority | Task | Impact | Difficulty | Estimated time | Dependencies | Test |
|---|---|---|---|---|---|---|
| P0 | Add native folder import diagnostics | High | Medium | 1-2 days | Browser APIs | Test empty, canceled, unreadable, mixed-file folders |
| P0 | Workerize project scanning | High | High | 3-5 days | Benchmark corpus | 1k/10k/50k project timing and memory |
| P0 | Add E2E tests | High | Medium | 2-3 days | Playwright | Import, navigation, reload, export, mobile |
| P1 | Add graph virtualization | High | High | 3-5 days | Benchmarks | 10k nodes at 60fps target |
| P1 | Improve dialog and keyboard focus | High | Medium | 1-2 days | No | Keyboard-only acceptance |
| P1 | Create distinct SEO landing pages | Medium | Medium | 3-5 days | Content review | Indexability and internal links |
| P1 | Add project settings persistence | Medium | Medium | 1-2 days | IndexedDB | Reload and reset preferences |
| P2 | Add project comparison | High | High | 1-2 weeks | Stable scanner | Diff and unchanged-file tests |
| P2 | Add privacy-preserving shareable reports | High | High | 1-2 weeks | Report format | Sensitive-content redaction tests |

## Top ten tasks

1. Browser-native import diagnostics.
2. E2E regression coverage.
3. Large-project worker scanning.
4. Graph virtualization.
5. Keyboard/accessibility acceptance.
6. Live AI-provider acceptance tests with owner credentials.
7. Privacy page and outbound-data disclosure.
8. Distinct SEO landing pages.
9. Search Console and privacy-friendly analytics.
10. Saved project settings and preferences.
