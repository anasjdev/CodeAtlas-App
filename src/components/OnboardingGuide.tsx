import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CircleHelp, X } from 'lucide-react'

type Props = {
  projectReady: boolean
  onClose: () => void
}

type TourStep = {
  title: string
  description: string
  selector: string
  placement: 'top' | 'right' | 'bottom' | 'left'
}

type GuidePosition = {
  target: DOMRect | null
  left: number
  top: number
  width: number
  height: number
}

const workspaceSteps: TourStep[] = [
  {
    title: 'Explore the project map',
    description: 'Each box is a folder or file. Drag a box to rearrange it, drag empty canvas to pan, and scroll to zoom. Double-click a folder to focus on its contents; use the breadcrumb to go back.',
    selector: '.graph-node.folder-node',
    placement: 'right',
  },
  {
    title: 'Find files fast',
    description: 'Search by filename, folder, or full path. This is especially useful when many files share names like index.html.',
    selector: '.search input',
    placement: 'bottom',
  },
  {
    title: 'Inspect a module',
    description: 'Select a graph node to see its details and save an architecture note. Switch to Project files to browse folders; single-click to expand and double-click to focus the graph.',
    selector: '.inspector-tabs',
    placement: 'left',
  },
  {
    title: 'Review health findings',
    description: 'Open Health & Security for code-pattern, security, and TODO findings. Select a finding to open its file at the relevant line.',
    selector: '[aria-label="Health & Security"]',
    placement: 'right',
  },
  {
    title: 'Ask about your project',
    description: 'AI Studio can review readable project files, findings, and TODO workflow notes, or propose file changes. It sends nothing until you choose to send; review every proposed change before applying it.',
    selector: '[aria-label="AI Studio"]',
    placement: 'right',
  },
  {
    title: 'Keep a portable backup',
    description: 'Export your local project as JSON, Markdown, or a report. Project data is saved in this browser by default. AI sharing is optional and happens only after you explicitly send a request.',
    selector: '[aria-label="Export JSON backup"]',
    placement: 'bottom',
  },
]

const welcomeSteps: TourStep[] = [
  {
    title: 'Start with a local project',
    description: 'Choose a project folder to build its file map. Scanning stays in your browser. AI Studio asks for a provider API key before opening and sends project context only when you explicitly send a request.',
    selector: '.welcome .primary',
    placement: 'right',
  },
]

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

export function OnboardingGuide({ projectReady, onClose }: Props) {
  const steps = projectReady ? workspaceSteps : welcomeSteps
  const [stepIndex, setStepIndex] = useState(0)
  const [position, setPosition] = useState<GuidePosition | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const nextButtonRef = useRef<HTMLButtonElement>(null)
  const step = steps[stepIndex] || steps[0]

  useLayoutEffect(() => {
    const updatePosition = () => {
      const target = document.querySelector<HTMLElement | SVGElement>(step.selector)
      const card = cardRef.current
      if (!card) {
        setPosition(null)
        return
      }

      const cardRect = card.getBoundingClientRect()
      const margin = 16
      const gap = 18
      if (!target) {
        setPosition({
          target: null,
          left: Math.max(margin, (window.innerWidth - cardRect.width) / 2),
          top: Math.max(margin, (window.innerHeight - cardRect.height) / 2),
          width: cardRect.width,
          height: cardRect.height,
        })
        return
      }

      const targetRect = target.getBoundingClientRect()
      const centeredLeft = targetRect.left + targetRect.width / 2 - cardRect.width / 2
      let left = centeredLeft
      let top = targetRect.bottom + gap
      if (step.placement === 'top') {
        top = targetRect.top - cardRect.height - gap
        if (top < margin) top = targetRect.bottom + gap
      } else if (step.placement === 'right') {
        const rightLeft = targetRect.right + gap
        const leftLeft = targetRect.left - cardRect.width - gap
        top = targetRect.top + targetRect.height / 2 - cardRect.height / 2
        if (rightLeft + cardRect.width <= window.innerWidth - margin) left = rightLeft
        else if (leftLeft >= margin) left = leftLeft
        else {
          left = centeredLeft
          top = targetRect.bottom + gap
          if (top + cardRect.height > window.innerHeight - margin) top = targetRect.top - cardRect.height - gap
        }
      } else if (step.placement === 'left') {
        const leftLeft = targetRect.left - cardRect.width - gap
        const rightLeft = targetRect.right + gap
        top = targetRect.top + targetRect.height / 2 - cardRect.height / 2
        if (leftLeft >= margin) left = leftLeft
        else if (rightLeft + cardRect.width <= window.innerWidth - margin) left = rightLeft
        else {
          left = centeredLeft
          top = targetRect.bottom + gap
          if (top + cardRect.height > window.innerHeight - margin) top = targetRect.top - cardRect.height - gap
        }
      } else if (top + cardRect.height > window.innerHeight - margin) {
        top = targetRect.top - cardRect.height - gap
      }

      if (top < margin) top = targetRect.bottom + gap
      left = clamp(left, margin, Math.max(margin, window.innerWidth - cardRect.width - margin))
      top = clamp(top, margin, Math.max(margin, window.innerHeight - cardRect.height - margin))
      setPosition({ target: targetRect, left, top, width: cardRect.width, height: cardRect.height })
    }

    updatePosition()
    const target = document.querySelector<HTMLElement | SVGElement>(step.selector)
    const observeTarget = target?.closest('svg') || target
    const mutations = observeTarget ? new MutationObserver(updatePosition) : null
    if (observeTarget) mutations?.observe(observeTarget, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'transform'] })
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition)
    if (target) resizeObserver?.observe(target)
    if (cardRef.current) resizeObserver?.observe(cardRef.current)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      mutations?.disconnect()
      resizeObserver?.disconnect()
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [step])

  useEffect(() => {
    nextButtonRef.current?.focus()
  }, [stepIndex])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight' && stepIndex < steps.length - 1) setStepIndex(index => index + 1)
      if (event.key === 'ArrowLeft' && stepIndex > 0) setStepIndex(index => index - 1)
      if (event.key === 'Tab') {
        const buttons = cardRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        const first = buttons?.[0]
        const last = buttons?.[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, stepIndex, steps.length])

  const advance = () => {
    if (stepIndex === steps.length - 1) onClose()
    else setStepIndex(index => index + 1)
  }

  let arrowPath = ''
  if (position?.target) {
    const target = position.target
    const cardCenterX = position.left + position.width / 2
    const cardCenterY = position.top + position.height / 2
    const targetCenterX = target.left + target.width / 2
    const targetCenterY = target.top + target.height / 2
    if (Math.abs(targetCenterX - cardCenterX) > Math.abs(targetCenterY - cardCenterY)) {
      const towardRight = targetCenterX > cardCenterX
      const startX = towardRight ? position.left + position.width : position.left
      const endX = towardRight ? target.left - 5 : target.right + 5
      arrowPath = `M ${startX} ${cardCenterY} C ${(startX + endX) / 2} ${cardCenterY}, ${(startX + endX) / 2} ${targetCenterY}, ${endX} ${targetCenterY}`
    } else {
      const towardBottom = targetCenterY > cardCenterY
      const startY = towardBottom ? position.top + position.height : position.top
      const endY = towardBottom ? target.top - 5 : target.bottom + 5
      arrowPath = `M ${cardCenterX} ${startY} C ${cardCenterX} ${(startY + endY) / 2}, ${targetCenterX} ${(startY + endY) / 2}, ${targetCenterX} ${endY}`
    }
  }

  const closeButton = <button type="button" className="onboarding-close" aria-label="Close guide" onClick={onClose}><X size={15}/></button>

  return <div className="onboarding-layer">
    <div className="onboarding-scrim"/>
    {position?.target && <>
      <div className="onboarding-highlight" style={{
        left: position.target.left - 7,
        top: position.target.top - 7,
        width: position.target.width + 14,
        height: position.target.height + 14,
      }}/>
      <svg className="onboarding-arrow" aria-hidden="true">
        <defs>
          <marker id="onboarding-arrowhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z"/>
          </marker>
        </defs>
        <path d={arrowPath} markerEnd="url(#onboarding-arrowhead)"/>
      </svg>
    </>}
    <section
      ref={cardRef}
      className="onboarding-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      style={{ left: position?.left ?? 16, top: position?.top ?? 16, visibility: position ? 'visible' : 'hidden' }}
    >
      <header>
        <span><CircleHelp size={13}/> CODEATLAS QUICK START</span>
        {closeButton}
      </header>
      <div className="onboarding-step-count">STEP {stepIndex + 1} OF {steps.length}</div>
      <h2 id="onboarding-title">{step.title}</h2>
      <p>{step.description}</p>
      <footer>
        <button type="button" className="onboarding-skip" onClick={onClose}>Skip guide</button>
        <div>
          <button type="button" className="onboarding-back" onClick={() => setStepIndex(index => index - 1)} disabled={stepIndex === 0} aria-label="Previous guide step"><ArrowLeft size={14}/></button>
          <button ref={nextButtonRef} type="button" className="onboarding-next" onClick={advance}>{stepIndex === steps.length - 1 ? 'Done' : 'Next'}{stepIndex < steps.length - 1 && <ArrowRight size={14}/>}</button>
        </div>
      </footer>
    </section>
  </div>
}
