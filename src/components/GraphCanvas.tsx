import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Minus, Plus, RotateCcw } from 'lucide-react'
import type { ProjectData } from '../types'

type Props = {
  project: ProjectData
  selected: string | null
  onSelect: (id: string) => void
  onOpen: (id: string) => void
  onMoveNode: (id: string, x: number, y: number) => void
  focusRequest: { id: string; revision: number } | null
  query: string
}

type NodeDrag = {
  id: string
  pointerId: number
  offsetX: number
  offsetY: number
  startClientX: number
  startClientY: number
  x: number
  y: number
  moved: boolean
}

export function GraphCanvas({ project, selected, onSelect, onOpen, onMoveNode, focusRequest, query }: Props) {
  const [zoom, setZoom] = useState(0.72)
  const [pan, setPan] = useState({ x: 30, y: 25 })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [movingNode, setMovingNode] = useState<{ id: string; x: number; y: number } | null>(null)
  const nodeDrag = useRef<NodeDrag | null>(null)
  const autoFitVersion = useRef<number | null>(null)
  const handledFocusRevision = useRef<number>(-1)
  const root = useRef<SVGSVGElement>(null)
  const visible = useMemo(() => {
    const matches = project.nodes.filter(node => `${node.label} ${node.path}`.toLowerCase().includes(query.toLowerCase()))
    if (!query.trim()) return matches
    const visibleIds = new Set(matches.map(node => node.id))
    matches.forEach(node => {
      let path = node.kind === 'file' ? node.path.split('/').slice(0, -1).join('/') : node.path
      while (path) {
        visibleIds.add(`folder:${path}`)
        path = path.split('/').slice(0, -1).join('/')
      }
      visibleIds.add('folder:')
    })
    return project.nodes.filter(node => visibleIds.has(node.id))
  }, [project.nodes, query])
  const visibleIds = new Set(visible.map(node => node.id))
  const nodeById = new Map(project.nodes.map(node => [
    node.id,
    movingNode?.id === node.id ? { ...node, x: movingNode.x, y: movingNode.y } : node,
  ]))
  useEffect(() => {
    if (!query.trim() || visible.length === 0) return
    const target = visible.find(node => `${node.label} ${node.path}`.toLowerCase().includes(query.toLowerCase())) || visible[0]
    const width = root.current?.parentElement?.clientWidth || 800
    const height = root.current?.parentElement?.clientHeight || 600
    setPan({ x: width / 2 - target.x * zoom, y: height / 2 - target.y * zoom })
  }, [query, visible, zoom])
  const move = (event: React.PointerEvent) => {
    const activeNodeDrag = nodeDrag.current
    if (activeNodeDrag?.pointerId === event.pointerId) {
      if (!activeNodeDrag.moved && Math.hypot(event.clientX - activeNodeDrag.startClientX, event.clientY - activeNodeDrag.startClientY) < 3) return
      const bounds = root.current?.getBoundingClientRect()
      if (!bounds) return
      activeNodeDrag.x = (event.clientX - bounds.left - pan.x) / zoom + activeNodeDrag.offsetX
      activeNodeDrag.y = (event.clientY - bounds.top - pan.y) / zoom + activeNodeDrag.offsetY
      activeNodeDrag.moved = true
      setMovingNode({ id: activeNodeDrag.id, x: activeNodeDrag.x, y: activeNodeDrag.y })
      return
    }
    if (!drag) return
    setPan({ x: pan.x + event.clientX - drag.x, y: pan.y + event.clientY - drag.y })
    setDrag({ x: event.clientX, y: event.clientY })
  }
  const startNodeDrag = (event: React.PointerEvent<SVGGElement>, node: ProjectData['nodes'][number]) => {
    event.stopPropagation()
    if (event.button !== 0) return
    const svg = root.current
    const bounds = svg?.getBoundingClientRect()
    if (!svg || !bounds) return
    const pointerX = (event.clientX - bounds.left - pan.x) / zoom
    const pointerY = (event.clientY - bounds.top - pan.y) / zoom
    nodeDrag.current = {
      id: node.id,
      pointerId: event.pointerId,
      offsetX: node.x - pointerX,
      offsetY: node.y - pointerY,
      startClientX: event.clientX,
      startClientY: event.clientY,
      x: node.x,
      y: node.y,
      moved: false,
    }
    onSelect(node.id)
    svg.setPointerCapture(event.pointerId)
  }
  const finishPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    const activeNodeDrag = nodeDrag.current
    if (activeNodeDrag?.pointerId === event.pointerId) {
      if (activeNodeDrag.moved) onMoveNode(activeNodeDrag.id, activeNodeDrag.x, activeNodeDrag.y)
      nodeDrag.current = null
      setMovingNode(null)
    }
    setDrag(null)
  }
  const cancelPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    if (nodeDrag.current?.pointerId === event.pointerId) {
      nodeDrag.current = null
      setMovingNode(null)
    }
    setDrag(null)
  }
  const fitGraph = useCallback((focusId?: string) => {
    const container = root.current?.parentElement
    if (!container || project.nodes.length === 0) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return
    const bounds = project.nodes.reduce((result, node) => ({
      minX: Math.min(result.minX, node.x - 72),
      maxX: Math.max(result.maxX, node.x + 72),
      minY: Math.min(result.minY, node.y - 26),
      maxY: Math.max(result.maxY, node.y + 26),
    }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity })
    const graphWidth = bounds.maxX - bounds.minX + 80
    const graphHeight = bounds.maxY - bounds.minY + 80
    const nextZoom = Math.max(.08, Math.min(.9, (width - 32) / graphWidth, (height - 32) / graphHeight))
    const focusTarget = focusId ? project.nodes.find(node => node.id === focusId) : undefined
    setZoom(nextZoom)
    setPan(focusTarget
      ? { x: width / 2 - focusTarget.x * nextZoom, y: height / 2 - focusTarget.y * nextZoom }
      : { x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * nextZoom, y: height / 2 - ((bounds.minY + bounds.maxY) / 2) * nextZoom })
  }, [project.nodes])
  useEffect(() => {
    if (!focusRequest || handledFocusRevision.current === focusRequest.revision) return
    handledFocusRevision.current = focusRequest.revision
    const target = project.nodes.find(node => node.id === focusRequest.id)
    if (!target) return
    const width = root.current?.parentElement?.clientWidth || 800
    const height = root.current?.parentElement?.clientHeight || 600
    setPan({ x: width / 2 - target.x * zoom, y: height / 2 - target.y * zoom })
  }, [focusRequest, project.nodes, zoom])
  useEffect(() => {
    if (autoFitVersion.current === project.createdAt) return
    autoFitVersion.current = project.createdAt
    fitGraph(focusRequest?.id)
  }, [fitGraph, project.createdAt, focusRequest])
  const wheel = (event: React.WheelEvent) => {
    event.preventDefault()
    setZoom(value => Math.max(0.08, Math.min(2.2, value - event.deltaY * 0.001)))
  }
  return <div className="graph-shell">
    <svg ref={root} className="graph" onPointerDown={e => setDrag({ x: e.clientX, y: e.clientY })} onPointerMove={move} onPointerUp={finishPointer} onPointerCancel={cancelPointer} onWheel={wheel}>
      <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
        {project.edges.map(edge => {
          if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) return null
          const source = nodeById.get(edge.source), target = nodeById.get(edge.target)
          if (!source || !target) return null
          return <path key={`${edge.kind}-${edge.source}-${edge.target}`} className={`edge edge-${edge.kind}`} markerEnd={`url(#codeatlas-arrow-${edge.kind})`} d={`M ${source.x + 72} ${source.y} C ${(source.x + target.x) / 2} ${source.y}, ${(source.x + target.x) / 2} ${target.y}, ${target.x - 72} ${target.y}`} />
        })}
        <defs>
          <marker id="codeatlas-arrow-contains" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-contains" />
          </marker>
          <marker id="codeatlas-arrow-dependency" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" />
          </marker>
        </defs>
        {visible.map(originalNode => {
          const node = nodeById.get(originalNode.id) || originalNode
          const label = node.label.length > 18 ? `…${node.label.slice(-17)}` : node.label
          const meta = node.kind === 'folder' ? `folder · ${node.group || 'project root'}` : `${node.lines} lines · ${node.group}`
          const shortMeta = meta.length > 19 ? `…${meta.slice(-18)}` : meta
          return <g key={node.id} className={`graph-node ${node.kind === 'folder' ? 'folder-node' : 'file-node'} ${selected === node.id ? 'selected' : ''} ${movingNode?.id === node.id ? 'moving-node' : ''}`} transform={`translate(${node.x} ${node.y})`} onPointerDown={event => startNodeDrag(event, node)} onClick={() => onSelect(node.id)} onDoubleClick={() => { if (node.kind === 'file') onOpen(node.id) }}>
            <rect x="-72" y="-26" width="144" height="52" rx="8" />
            <circle cx="-52" cy="-8" r="4" className={node.kind === 'folder' ? 'folder-dot' : `lang-${node.language}`} />
            <text x="-40" y="-4" className="node-name" textLength={node.label.length > 18 ? 98 : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
            <text x="-40" y="13" className="node-meta" textLength={meta.length > 19 ? 98 : undefined} lengthAdjust="spacingAndGlyphs">{shortMeta}</text>
            <title>{node.kind === 'folder' ? `${node.path || project.name} — folder` : `${node.path} — double-click to open source`}</title>
          </g>
        })}
      </g>
    </svg>
    <div className="zoom-controls"><button aria-label="Zoom out" title="Zoom out" onClick={() => setZoom(z => Math.max(.08, z - .1))}><Minus size={14}/></button><span>{Math.round(zoom * 100)}%</span><button aria-label="Zoom in" title="Zoom in" onClick={() => setZoom(z => Math.min(2.2, z + .1))}><Plus size={14}/></button><button aria-label="Fit all files and folders" title="Fit all files and folders" onClick={() => fitGraph()}><Maximize2 size={14}/></button><button aria-label="Reset graph view" title="Reset graph view" onClick={() => { setZoom(.72); setPan({ x: 30, y: 25 }) }}><RotateCcw size={14}/></button></div>
  </div>
}
