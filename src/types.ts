export type SourceFile = {
  path: string
  name: string
  language: 'typescript' | 'javascript' | 'python' | 'css' | 'html' | 'json' | 'markdown' | 'yaml' | 'shell' | 'config' | 'data' | 'other'
  content: string
  size: number
  readable: boolean
  lines: number
  imports: string[]
  todos: number
  test: boolean
  security: string[]
  errors: number
}

export type GraphNode = {
  id: string
  kind: 'file' | 'folder'
  label: string
  path: string
  group: string
  language: SourceFile['language']
  lines: number
  todos: number
  test: boolean
  security: string[]
  errors: number
  x: number
  y: number
}

export type DependencyConfidence = 'resolved' | 'inferred'
export type GraphEdge = {
  source: string
  target: string
  kind: 'dependency' | 'contains'
  confidence?: DependencyConfidence
}

export type TodoWorkflowState = {
  status: 'open' | 'in-progress' | 'done'
  priority: 'low' | 'normal' | 'high'
  dueDate?: string
  note?: string
}

export type ProjectData = {
  name: string
  layoutVersion?: number
  files: SourceFile[]
  folders: string[]
  nodes: GraphNode[]
  edges: GraphEdge[]
  notes: Record<string, string>
  todoWorkflow?: Record<string, TodoWorkflowState>
  createdAt: number
}

export type HealthIssue = {
  type: 'todo' | 'test' | 'large' | 'orphan' | 'security' | 'error'
  category: 'errors' | 'security' | 'maintenance'
  severity: 'high' | 'medium' | 'low'
  label: string
  detail: string
  explanation?: string
  recommendation?: string
  path?: string
  line?: number
  snippet?: string
}
