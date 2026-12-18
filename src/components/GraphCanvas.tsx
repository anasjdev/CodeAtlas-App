import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Filter, GitBranch, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { getDependencyReachability } from '../developerAnalysis'
import type { ProjectData } from '../types'

type Props = {
  project: ProjectData
  selected: string | null
  onSelect: (id: string | null) => void
  onOpen: (id: string) => void
  onOpenFolder: (id: string) => void
  onScopeChange: (id: string | null) => void
  onMoveNode: (id: string, x: number, y: number) => void
  focusRequest: { id: string; revision: number } | null
  folderScope: string | null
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

export function GraphCanvas({ project, selected, onSelect, onOpen, onOpenFolder, onScopeChange, onMoveNode, focusRequest, folderScope, query }: Props) {
  const [zoom, setZoom] = useState(0.72)
  const [pan, setPan] = useState({ x: 30, y: 25 })
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [movingNode, setMovingNode] = useState<{ id: string; x: number; y: number } | null>(null)
  const [showDependencies, setShowDependencies] = useState(true)
  const [findingsOnly, setFindingsOnly] = useState(false)
  const [traceTarget, setTraceTarget] = useState<string | null>(null)
  const nodeDrag = useRef<NodeDrag | null>(null)
  const lastFolderPress = useRef<{ id: string; time: number } | null>(null)
  const autoFitVersion = useRef<string | null>(null)
  const handledFocusRevision = useRef<number>(-1)
  const previousViewport = useRef({ width: 0, height: 0 })
  const root = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const shell = root.current?.parentElement
    if (!shell) return
    const resizeObserver = new ResizeObserver(() => setViewport({ width: shell.clientWidth, height: shell.clientHeight }))
    resizeObserver.observe(shell)
    setViewport({ width: shell.clientWidth, height: shell.clientHeight })
    const zoomWithWheel = (event: WheelEvent) => {
      event.preventDefault()
      setZoom(value => Math.max(0.08, Math.min(2.2, value - event.deltaY * 0.001)))
    }
    shell.addEventListener('wheel', zoomWithWheel, { passive: false })
    return () => {
      resizeObserver.disconnect()
      shell.removeEventListener('wheel', zoomWithWheel)
    }
  }, [])
  const scopedIds = useMemo(() => {
    if (!folderScope) return null
    const children = new Map<string, string[]>()
    project.edges.filter(edge => edge.kind === 'contains').forEach(edge => {
      const siblings = children.get(edge.source) || []
      siblings.push(edge.target)
      children.set(edge.source, siblings)
    })
    const ids = new Set<string>()
    const pending = [folderScope]
    while (pending.length) {
      const id = pending.pop()
      if (!id || ids.has(id)) continue
      ids.add(id)
      pending.push(...(children.get(id) || []))
    }
    return ids
  }, [folderScope, project.edges])
  const scopedNodes = useMemo(
    () => scopedIds ? project.nodes.filter(node => scopedIds.has(node.id)) : project.nodes,
    [project.nodes, scopedIds],
  )
  const dependencyGraph = useMemo(() => {
    const filePaths = project.nodes.filter(node => node.kind === 'file').map(node => node.id)
    const uses = new Map(filePaths.map(path => [path, new Set<string>()]))
    const usedBy = new Map(filePaths.map(path => [path, new Set<string>()]))
    const inferredEdges = new Set<string>()
    project.edges.filter(edge => edge.kind === 'dependency').forEach(edge => {
      uses.get(edge.source)?.add(edge.target)
      usedBy.get(edge.target)?.add(edge.source)
      if (edge.confidence === 'inferred') inferredEdges.add(`${edge.source}\0${edge.target}`)
    })
    return { uses, usedBy, inferredEdges }
  }, [project.edges, project.nodes])
  const selectedRelationships = useMemo(() => {
    if (!selected || !project.nodes.some(node => node.id === selected && node.kind === 'file')) return null
    return {
      uses: getDependencyReachability(selected, dependencyGraph.uses, dependencyGraph.inferredEdges),
      affected: getDependencyReachability(selected, dependencyGraph.usedBy, dependencyGraph.inferredEdges, true),
    }
  }, [dependencyGraph, project.nodes, selected])
  const dependencyTrace = useMemo(() => {
    if (!selected || !selectedRelationships) return []
    const ids = new Set([selected, ...selectedRelationships.uses.paths, ...selectedRelationships.affected.paths])
    return scopedNodes.filter(node => ids.has(node.id))
  }, [scopedNodes, selected, selectedRelationships])
  const canTraceDependencies = dependencyTrace.some(node => node.id !== selected)
  const selectedTraceTarget = selected ? `${project.createdAt}:${selected}` : null
  const isTracingDependencies = traceTarget === selectedTraceTarget && canTraceDependencies
  const dependencyHighlights = useMemo(() => {
    const useNodes = new Set(selectedRelationships?.uses.paths || [])
    const affectedNodes = new Set(selectedRelationships?.affected.paths || [])
    const useEdges = new Set<string>()
    const affectedEdges = new Set<string>()
    const inferredEdges = new Set<string>()
    project.edges.filter(edge => edge.kind === 'dependency').forEach(edge => {
      const key = `${edge.source}\0${edge.target}`
      const isUse = edge.source === selected || (useNodes.has(edge.source) && useNodes.has(edge.target))
      const isAffected = affectedNodes.has(edge.source) && (edge.target === selected || affectedNodes.has(edge.target))
      if (isUse) {
        useEdges.add(key)
        if (edge.confidence === 'inferred'
          || selectedRelationships?.uses.inferredOnly.has(edge.source)
          || selectedRelationships?.uses.inferredOnly.has(edge.target)) inferredEdges.add(key)
      }
      if (isAffected) {
        affectedEdges.add(key)
        if (edge.confidence === 'inferred' || selectedRelationships?.affected.inferredOnly.has(edge.source)) inferredEdges.add(key)
      }
    })
    return { useNodes, affectedNodes, useEdges, affectedEdges, inferredEdges }
  }, [project.edges, selected, selectedRelationships])
  const largeProject = project.nodes.length > 120
  const findingNodes = useMemo(() => {
    const ids = new Set<string>()
    const hasRoot = scopedNodes.some(node => node.id === 'folder:')
    scopedNodes.forEach(node => {
      if (node.kind !== 'file' || (!node.errors && !node.todos && !node.security.length)) return
      ids.add(node.id)
      let path = node.path.split('/').slice(0, -1).join('/')
      while (path) {
        ids.add(`folder:${path}`)
        path = path.split('/').slice(0, -1).join('/')
      }
      if (hasRoot) ids.add('folder:')
    })
    return scopedNodes.filter(node => ids.has(node.id))
  }, [scopedNodes])
  const visible = useMemo(() => {
    const filterNodes = findingsOnly ? findingNodes : scopedNodes
    const matches = filterNodes.filter(node => `${node.label} ${node.path}`.toLowerCase().includes(query.toLowerCase()))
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
    return filterNodes.filter(node => visibleIds.has(node.id))
  }, [scopedNodes, findingNodes, findingsOnly, query])
  const graphCandidates = isTracingDependencies ? dependencyTrace : visible
  const visibleNodes = useMemo(() => {
    if (!viewport.width || !viewport.height) return largeProject ? [] : graphCandidates
    const margin = 220
    const minX = -pan.x / zoom - margin
    const maxX = (viewport.width - pan.x) / zoom + margin
    const minY = -pan.y / zoom - margin
    const maxY = (viewport.height - pan.y) / zoom + margin
    return graphCandidates.filter(node => {
      const x = movingNode?.id === node.id ? movingNode.x : node.x
      const y = movingNode?.id === node.id ? movingNode.y : node.y
      return x + 72 >= minX && x - 72 <= maxX && y + 26 >= minY && y - 26 <= maxY
    })
  }, [graphCandidates, viewport, pan, zoom, largeProject, movingNode])
  const candidateIds = useMemo(() => new Set(graphCandidates.map(node => node.id)), [graphCandidates])
  const nodeById = useMemo(() => new Map(project.nodes.map(node => [
    node.id,
    movingNode?.id === node.id ? { ...node, x: movingNode.x, y: movingNode.y } : node,
  ])), [project.nodes, movingNode])
  const visibleEdges = useMemo(() => {
    if (!viewport.width || !viewport.height) return []
    const margin = 220
    const minX = -pan.x / zoom - margin
    const maxX = (viewport.width - pan.x) / zoom + margin
    const minY = -pan.y / zoom - margin
    const maxY = (viewport.height - pan.y) / zoom + margin
    return project.edges.filter(edge => {
      if (!candidateIds.has(edge.source) || !candidateIds.has(edge.target) || (edge.kind === 'dependency' && !showDependencies)) return false
      const source = nodeById.get(edge.source)
      const target = nodeById.get(edge.target)
      if (!source || !target) return false
      const controlX = (source.x + target.x) / 2
      const edgeMinX = Math.min(source.x + 72, target.x - 72, controlX)
      const edgeMaxX = Math.max(source.x + 72, target.x - 72, controlX)
      return edgeMaxX >= minX && edgeMinX <= maxX
        && Math.max(source.y, target.y) >= minY
        && Math.min(source.y, target.y) <= maxY
    })
  }, [project.edges, candidateIds, showDependencies, nodeById, viewport, pan, zoom])
  useEffect(() => {
    if (isTracingDependencies || !query.trim() || visible.length === 0) return
    const target = visible.find(node => `${node.label} ${node.path}`.toLowerCase().includes(query.toLowerCase())) || visible[0]
    const width = root.current?.parentElement?.clientWidth || 800
    const height = root.current?.parentElement?.clientHeight || 600
    const topInset = width <= 820 ? Math.min(folderScope ? 134 : 92, height * .38) : 0
    setPan({ x: width / 2 - target.x * zoom, y: topInset + (height - topInset) / 2 - target.y * zoom })
  }, [query, visible, zoom, isTracingDependencies, folderScope])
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
    const deltaX = event.clientX - drag.x
    const deltaY = event.clientY - drag.y
    setPan(current => ({ x: current.x + deltaX, y: current.y + deltaY }))
    setDrag({ x: event.clientX, y: event.clientY })
  }
  const startNodeDrag = (event: React.PointerEvent<SVGGElement>, node: ProjectData['nodes'][number]) => {
    event.stopPropagation()
    if (event.button !== 0) return
    const now = Date.now()
    if (node.kind === 'folder' && lastFolderPress.current?.id === node.id && now - lastFolderPress.current.time < 500) {
      lastFolderPress.current = null
      onOpenFolder(node.id)
      return
    }
    lastFolderPress.current = node.kind === 'folder' ? { id: node.id, time: now } : null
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
      if (activeNodeDrag.moved) {
        lastFolderPress.current = null
        onMoveNode(activeNodeDrag.id, activeNodeDrag.x, activeNodeDrag.y)
      }
      nodeDrag.current = null
      setMovingNode(null)
    }
    setDrag(null)
  }
  const cancelPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    if (nodeDrag.current?.pointerId === event.pointerId) {
      lastFolderPress.current = null
      nodeDrag.current = null
      setMovingNode(null)
    }
    setDrag(null)
  }
  const fitGraph = useCallback((focusId?: string, nodesToFit = scopedNodes) => {
    const container = root.current?.parentElement
    if (!container || nodesToFit.length === 0) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return
    const topInset = width <= 820 ? Math.min(folderScope ? 134 : 92, height * .38) : 0
    const availableHeight = Math.max(80, height - topInset)
    const bounds = nodesToFit.reduce((result, node) => ({
      minX: Math.min(result.minX, node.x - 72),
      maxX: Math.max(result.maxX, node.x + 72),
      minY: Math.min(result.minY, node.y - 26),
      maxY: Math.max(result.maxY, node.y + 26),
    }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity })
    const graphWidth = bounds.maxX - bounds.minX + 80
    const graphHeight = bounds.maxY - bounds.minY + 80
    const fitZoom = Math.min(.9, (width - 32) / graphWidth, (availableHeight - 32) / graphHeight)
    const keepReadable = largeProject && fitZoom < .72
    const nextZoom = keepReadable ? .72 : Math.max(.08, fitZoom)
    const readableAnchor = nodesToFit.find(node => node.id === folderScope) || nodesToFit.find(node => node.id === 'folder:')
    const focusTarget = (focusId && nodesToFit.find(node => node.id === focusId)) || (keepReadable ? readableAnchor : undefined)
    setZoom(nextZoom)
    setPan(focusTarget
      ? { x: width / 2 - focusTarget.x * nextZoom, y: topInset + availableHeight / 2 - focusTarget.y * nextZoom }
      : { x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * nextZoom, y: topInset + availableHeight / 2 - ((bounds.minY + bounds.maxY) / 2) * nextZoom })
  }, [scopedNodes, folderScope, largeProject])
  const { width: viewportWidth, height: viewportHeight } = viewport
  useEffect(() => {
    if (!viewportWidth || !viewportHeight) return
    const previous = previousViewport.current
    previousViewport.current = { width: viewportWidth, height: viewportHeight }
    if (!previous.width || !previous.height) return
    if (previous.width !== viewportWidth || previous.height !== viewportHeight) {
      fitGraph(selected || undefined, isTracingDependencies ? dependencyTrace : scopedNodes)
    }
  }, [viewportWidth, viewportHeight, fitGraph, selected, isTracingDependencies, dependencyTrace, scopedNodes])
  useEffect(() => {
    if (!isTracingDependencies) return
    fitGraph(selected || undefined, dependencyTrace)
  }, [dependencyTrace, fitGraph, isTracingDependencies, selected])
  useEffect(() => {
    if (!focusRequest || handledFocusRevision.current === focusRequest.revision) return
    handledFocusRevision.current = focusRequest.revision
    const target = project.nodes.find(node => node.id === focusRequest.id)
    if (!target) return
    const width = root.current?.parentElement?.clientWidth || 800
    const height = root.current?.parentElement?.clientHeight || 600
    const topInset = width <= 820 ? Math.min(folderScope ? 134 : 92, height * .38) : 0
    setPan({ x: width / 2 - target.x * zoom, y: topInset + (height - topInset) / 2 - target.y * zoom })
  }, [focusRequest, project.nodes, zoom, folderScope])
  useEffect(() => {
    const version = `${project.name}:${project.createdAt}:${folderScope || 'root'}`
    if (autoFitVersion.current === version) return
    autoFitVersion.current = version
    fitGraph(focusRequest?.id)
  }, [fitGraph, project.createdAt, project.name, folderScope, focusRequest])
  const scopedFolder = folderScope ? project.nodes.find(node => node.id === folderScope && node.kind === 'folder') : null
  const breadcrumbs = scopedFolder
    ? [
      { id: null, label: project.name },
      ...scopedFolder.path.split('/').filter(Boolean).map((_segment, index, segments) => ({
        id: `folder:${segments.slice(0, index + 1).join('/')}`,
        label: segments[index],
      })),
    ]
    : []
  return <div className="graph-shell">
    <svg ref={root} className="graph" onPointerDown={event => {
      if (event.target === event.currentTarget) {
        setDrag({ x: event.clientX, y: event.clientY })
        event.currentTarget.setPointerCapture(event.pointerId)
      }
    }} onPointerMove={move} onPointerUp={finishPointer} onPointerCancel={cancelPointer}>
      <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
        {visibleEdges.map(edge => {
          const source = nodeById.get(edge.source), target = nodeById.get(edge.target)
          if (!source || !target) return null
          const key = `${edge.source}\0${edge.target}`
          const usesSelected = edge.kind === 'dependency' && dependencyHighlights.useEdges.has(key)
          const affectedBySelected = edge.kind === 'dependency' && dependencyHighlights.affectedEdges.has(key)
          const unrelatedToSelected = Boolean(selectedRelationships) && !usesSelected && !affectedBySelected
          const uncertain = edge.kind === 'dependency' && (edge.confidence === 'inferred' || dependencyHighlights.inferredEdges.has(key))
          const marker = edge.kind === 'contains'
            ? 'contains'
            : affectedBySelected ? 'dependency-impact'
              : usesSelected ? 'dependency-uses'
                : uncertain ? 'dependency-inferred' : 'dependency'
          const title = affectedBySelected
            ? 'This file may be affected by changing or removing the selected file.'
            : usesSelected ? 'The selected file uses this module.'
              : uncertain ? 'Possible local import match inferred from project configuration or module naming.'
                : edge.kind === 'contains' ? 'This folder contains this item.' : 'Static local import.'
          return <path key={`${edge.kind}-${edge.source}-${edge.target}`} className={`edge edge-${edge.kind}${usesSelected ? ' edge-uses' : ''}${affectedBySelected ? ' edge-impact' : ''}${uncertain ? ' edge-inferred' : ''}${unrelatedToSelected ? ' edge-context-muted' : ''}`} markerEnd={`url(#codeatlas-arrow-${marker})`} d={`M ${source.x + 72} ${source.y} C ${(source.x + target.x) / 2} ${source.y}, ${(source.x + target.x) / 2} ${target.y}, ${target.x - 72} ${target.y}`}>
            <title>{title}</title>
          </path>
        })}
        <defs>
          <marker id="codeatlas-arrow-contains" viewBox="0 0 10 10" refX="8" refY="5" markerWidth={5 / zoom} markerHeight={5 / zoom} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-contains" />
          </marker>
          <marker id="codeatlas-arrow-dependency" viewBox="0 0 10 10" refX="8" refY="5" markerWidth={5 / zoom} markerHeight={5 / zoom} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-dependency" />
          </marker>
          <marker id="codeatlas-arrow-dependency-uses" viewBox="0 0 10 10" refX="8" refY="5" markerWidth={5 / zoom} markerHeight={5 / zoom} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-dependency-uses" />
          </marker>
          <marker id="codeatlas-arrow-dependency-impact" viewBox="0 0 10 10" refX="8" refY="5" markerWidth={5 / zoom} markerHeight={5 / zoom} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-dependency-impact" />
          </marker>
          <marker id="codeatlas-arrow-dependency-inferred" viewBox="0 0 10 10" refX="8" refY="5" markerWidth={5 / zoom} markerHeight={5 / zoom} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-dependency-inferred" />
          </marker>
        </defs>
        {visibleNodes.map(originalNode => {
          const node = nodeById.get(originalNode.id) || originalNode
          const label = node.label.length > 18 ? `…${node.label.slice(-17)}` : node.label
          const meta = node.kind === 'folder' ? `folder · ${node.group || 'project root'}` : `${node.lines} lines · ${node.group}`
          const shortMeta = meta.length > 19 ? `…${meta.slice(-18)}` : meta
          const relationshipClass = dependencyHighlights.useNodes.has(node.id)
            ? 'uses-node'
            : dependencyHighlights.affectedNodes.has(node.id) ? 'affected-node' : ''
          return <g key={node.id} className={`graph-node ${node.kind === 'folder' ? 'folder-node' : 'file-node'} ${relationshipClass} ${selected === node.id ? 'selected' : ''} ${movingNode?.id === node.id ? 'moving-node' : ''}`} transform={`translate(${node.x} ${node.y})`} onPointerDown={event => startNodeDrag(event, node)} onClick={() => onSelect(node.id)} onDoubleClick={() => { if (node.kind === 'folder') onOpenFolder(node.id); else onOpen(node.id) }}>
            <rect x="-72" y="-26" width="144" height="52" rx="8" />
            <circle cx="-52" cy="-8" r="4" className={node.kind === 'folder' ? 'folder-dot' : `lang-${node.language}`} />
            <text x="-40" y="-4" className="node-name" textLength={node.label.length > 18 ? 98 : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
            <text x="-40" y="13" className="node-meta" textLength={meta.length > 19 ? 98 : undefined} lengthAdjust="spacingAndGlyphs">{shortMeta}</text>
            <title>{node.kind === 'folder' ? `${node.path || project.name} — folder · double-click to open` : `${node.path} — double-click to open source`}</title>
          </g>
        })}
      </g>
    </svg>
    <div className={`graph-legend${breadcrumbs.length ? ' with-breadcrumb' : ''}`} role="note" aria-label="Graph line colors">
      <strong>LINE COLORS</strong>
      <span><i className="legend-folder"/>Folder contains</span>
      <span><i className="legend-import"/>Other local import</span>
      <span><i className="legend-uses"/>Selected file uses</span>
      <span><i className="legend-impact"/>May be affected if changed or removed</span>
      <span><i className="legend-inferred"/>Dotted means possible match</span>
      <span>Other lines hide when a file is selected</span>
    </div>
    {breadcrumbs.length > 0 && <nav className="graph-breadcrumb" aria-label="Graph folder path">
      {breadcrumbs.map((crumb, index) => index === breadcrumbs.length - 1
        ? <span key={crumb.id || project.name} aria-current="page">{crumb.label}</span>
        : <button type="button" key={crumb.id || project.name} onClick={() => onScopeChange(crumb.id)}>{crumb.label}</button>)}
    </nav>}
    <div className={`graph-tools ${breadcrumbs.length ? 'with-breadcrumb' : ''}`} role="toolbar" aria-label="Graph tools">
      <button type="button" className={showDependencies ? 'active' : ''} aria-pressed={showDependencies} title={showDependencies ? 'Hide dependency arrows' : 'Show dependency arrows'} onClick={() => setShowDependencies(value => !value)}><GitBranch size={13}/>Dependencies</button>
      <button type="button" className={findingsOnly ? 'active' : ''} aria-pressed={findingsOnly} disabled={!findingNodes.length} title={findingNodes.length ? 'Show only files with security, code-pattern, or TODO findings' : 'No code health findings in this project or folder'} onClick={() => { const next = !findingsOnly; setFindingsOnly(next); if (next) { setTraceTarget(null); const focus = findingNodes.find(node => node.id === selected)?.id || findingNodes.find(node => node.kind === 'file')?.id; fitGraph(focus, findingNodes) } }}><Filter size={13}/>Findings</button>
      {selectedRelationships && <button type="button" title="Clear selection and show all lines" aria-label="Clear selection and show all lines" onClick={() => { onSelect(null); setTraceTarget(null) }}><X size={13}/>Clear selection</button>}
      <button type="button" className={isTracingDependencies ? 'active' : ''} aria-pressed={isTracingDependencies} disabled={!canTraceDependencies || findingsOnly} title={findingsOnly ? 'Clear the Findings filter before tracing dependencies' : canTraceDependencies ? 'Show this file, everything it uses, and all files that may depend on it' : 'Select a file that has dependency connections'} onClick={() => { const next = !isTracingDependencies; setTraceTarget(next ? selectedTraceTarget : null); if (next) { setShowDependencies(true); fitGraph(selected || undefined, dependencyTrace) } }}><Maximize2 size={13}/>{isTracingDependencies ? 'Show all' : 'Trace selected'}</button>
    </div>
    {largeProject && <div className="graph-scale-hint">Large graph · search to jump to a file, then pan to explore</div>}
    <div className="zoom-controls"><button aria-label="Zoom out" title="Zoom out" onClick={() => setZoom(z => Math.max(.08, z - .1))}><Minus size={14}/></button><span>{Math.round(zoom * 100)}%</span><button aria-label="Zoom in" title="Zoom in" onClick={() => setZoom(z => Math.min(2.2, z + .1))}><Plus size={14}/></button><button aria-label={largeProject ? 'Show readable graph overview' : folderScope ? 'Fit visible files and folders' : 'Fit all files and folders'} title={largeProject ? 'Show readable graph overview' : folderScope ? 'Fit visible files and folders' : 'Fit all files and folders'} onClick={() => fitGraph()}><Maximize2 size={14}/></button><button aria-label="Reset graph view" title="Reset graph view" onClick={() => { setZoom(.72); setPan({ x: 30, y: 25 }) }}><RotateCcw size={14}/></button></div>
  </div>
}
