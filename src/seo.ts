import { useEffect } from 'react'

const SITE_URL = 'https://anasjdev.github.io/CodeAtlas-App/'
const SOCIAL_IMAGE = `${SITE_URL}social-card.png`

const VIEW_METADATA: Record<string, { title: string; description: string }> = {
  graph: {
    title: 'CodeAtlas | Visualize Codebase Architecture & Dependencies',
    description: 'Explore repository folders, source files, and module dependencies in an interactive local codebase architecture graph.',
  },
  dependencies: {
    title: 'CodeAtlas | Module Dependencies & Impact Analysis',
    description: 'Trace local imports and reverse dependencies to understand module relationships and estimate the impact of code changes.',
  },
  search: {
    title: 'CodeAtlas | Search Source Code & Repository Files',
    description: 'Search readable source files by text, filename, folder, or full path and jump directly to matching lines in your project.',
  },
  todos: {
    title: 'CodeAtlas | TODO Markers & Implementation Work',
    description: 'Find TODO, FIXME, and XXX markers across source files and organize reviewable implementation work locally.',
  },
  tests: {
    title: 'CodeAtlas | Test File & Source Coverage Explorer',
    description: 'Discover test-named files and likely source pairings to plan testing coverage across a browser-analyzed project.',
  },
  overview: {
    title: 'CodeAtlas | Project Architecture & Structure Overview',
    description: 'Review project languages, entry points, manifests, large files, folder hotspots, and repository structure at a glance.',
  },
  health: {
    title: 'CodeAtlas | Code Health & Security Pattern Review',
    description: 'Review local code patterns, security-sensitive matches, TODO markers, large modules, and test gaps with source locations.',
  },
  ai: {
    title: 'CodeAtlas | Optional AI Studio for Project Analysis',
    description: 'Use optional AI assistance to discuss project context and review proposed source changes without modifying the original folder.',
  },
  notes: {
    title: 'CodeAtlas | Project Architecture Notes & Decisions',
    description: 'Read and manage architecture decisions and implementation notes attached to folders and modules in your project.',
  },
}

const setMeta = (attribute: 'name' | 'property', key: string, content: string) => {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

export function usePageSeo(view: string) {
  useEffect(() => {
    const metadata = VIEW_METADATA[view] || VIEW_METADATA.graph
    const title = metadata.title

    document.title = title
    document.documentElement.lang = 'en'

    setMeta('name', 'description', metadata.description)
    setMeta('name', 'robots', 'index,follow,max-image-preview:large')
    setMeta('property', 'og:title', title)
    setMeta('property', 'og:description', metadata.description)
    setMeta('property', 'og:image', SOCIAL_IMAGE)
    setMeta('property', 'og:url', SITE_URL)
    setMeta('property', 'og:type', 'website')
    setMeta('property', 'og:site_name', 'CodeAtlas')
    setMeta('name', 'twitter:card', 'summary_large_image')
    setMeta('name', 'twitter:title', title)
    setMeta('name', 'twitter:description', metadata.description)
    setMeta('name', 'twitter:image', SOCIAL_IMAGE)

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = SITE_URL
  }, [view])
}
