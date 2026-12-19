import { useEffect } from 'react'

const SITE_URL = 'https://anasjdev.github.io/CodeAtlas-App/'
const SOCIAL_IMAGE = `${SITE_URL}social-card.png`
const PAGE_TITLE = 'CodeAtlas | Codebase Architecture Map & Dependency Graph'
const PAGE_DESCRIPTION = 'Visualize repository structure, explore code dependencies, search source files, and review code health privately in your browser. Try CodeAtlas free today.'

const setMeta = (attribute: 'name' | 'property', key: string, content: string) => {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

export function usePageSeo() {
  useEffect(() => {
    document.title = PAGE_TITLE
    document.documentElement.lang = 'en'

    setMeta('name', 'description', PAGE_DESCRIPTION)
    setMeta('name', 'robots', 'index,follow,max-image-preview:large')
    setMeta('property', 'og:title', PAGE_TITLE)
    setMeta('property', 'og:description', PAGE_DESCRIPTION)
    setMeta('property', 'og:image', SOCIAL_IMAGE)
    setMeta('property', 'og:url', SITE_URL)
    setMeta('property', 'og:type', 'website')
    setMeta('property', 'og:site_name', 'CodeAtlas')
    setMeta('name', 'twitter:card', 'summary_large_image')
    setMeta('name', 'twitter:title', PAGE_TITLE)
    setMeta('name', 'twitter:description', PAGE_DESCRIPTION)
    setMeta('name', 'twitter:image', SOCIAL_IMAGE)

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = SITE_URL
  }, [])
}
