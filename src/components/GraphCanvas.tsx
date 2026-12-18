import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import type { ProjectData } from '../types'

type Props = { project: ProjectData; selected: string | null; onSelect: (id: string) => void; onOpen: (id: string) => void; query: string }

export function GraphCanvas({ project, selected, onSelect, onOpen, query }: Props) {
  const [zoom, setZoom] = useState(0.72)
  const [pan, setPan] = useState({ x: 30, y: 25 })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const root = useRef<SVGSVGElement>(null)
  const visible = useMemo(() => project.nodes.filter(node => `${node.label} ${node.path}`.toLowerCase().includes(query.toLowerCase())), [project.nodes, query])
  const visibleIds = new Set(visible.map(node => node.id))
  const nodeById = new Map(project.nodes.map(node => [node.id, node]))
  useEffect(() => {
    if (!query.trim() || visible.length === 0) return
    const target = visible[0]
    const width = root.current?.parentElement?.clientWidth || 800
    const height = root.current?.parentElement?.clientHeight || 600
    setPan({ x: width / 2 - target.x * zoom, y: height / 2 - target.y * zoom })
  }, [query, visible, zoom])
  const move = (event: React.PointerEvent) => {
    if (!drag) return
    setPan({ x: pan.x + event.clientX - drag.x, y: pan.y + event.clientY - drag.y })
    setDrag({ x: event.clientX, y: event.clientY })
  }
  const wheel = (event: React.WheelEvent) => {
    event.preventDefault()
    setZoom(value => Math.max(0.25, Math.min(2.2, value - event.deltaY * 0.001)))
  }
  return <div className="graph-shell">
    <svg ref={root} className="graph" onPointerDown={e => setDrag({ x: e.clientX, y: e.clientY })} onPointerMove={move} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)} onWheel={wheel}>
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
        {visible.map(node => <g key={node.id} className={`graph-node ${node.kind === 'folder' ? 'folder-node' : 'file-node'} ${selected === node.id ? 'selected' : ''}`} transform={`translate(${node.x} ${node.y})`} onClick={() => onSelect(node.id)} onDoubleClick={() => { if (node.kind === 'file') onOpen(node.id) }}>
          <rect x="-72" y="-26" width="144" height="52" rx="8" />
          <circle cx="-52" cy="-8" r="4" className={node.kind === 'folder' ? 'folder-dot' : `lang-${node.language}`} />
          <text x="-40" y="-4" className="node-name">{node.kind === 'folder' ? node.label : node.label.length > 22 ? `…${node.label.slice(-21)}` : node.label}</text>
          <text x="-40" y="13" className="node-meta">{node.kind === 'folder' ? `folder · ${node.group || 'project root'}` : `${node.lines} lines · ${node.group}`}</text>
          <title>{node.kind === 'folder' ? `${node.path || project.name} — folder` : `${node.path} — double-click to open source`}</title>
        </g>)}
      </g>
    </svg>
    <div className="zoom-controls"><button onClick={() => setZoom(z => Math.max(.25, z - .1))}><Minus size={14}/></button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom(z => Math.min(2.2, z + .1))}><Plus size={14}/></button><button onClick={() => { setZoom(.72); setPan({ x: 30, y: 25 }) }}><RotateCcw size={14}/></button></div>
  </div>
}
