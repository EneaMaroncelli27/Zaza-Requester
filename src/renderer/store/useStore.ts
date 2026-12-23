import { create } from 'zustand'
import type {
  RequestData,
  ResponseData,
  Header,
  BodyType,
  HttpMethod,
  HistoryEntry,
  Project,
  SavedRequest,
  Variable,
  AppStore
} from '@shared/types'
import { applyVariables } from '@shared/variables'
import { addFolder, removeFolder } from '@shared/folders'
import { debounce } from '../lib/debounce'

const MAX_HISTORY = 5

const DEFAULT_REQUEST: RequestData = {
  method: 'GET',
  url: '',
  headers: [],
  body: '',
  bodyType: 'none'
}

// Which page the single window is showing. 'intercept' shows the embedded
// browser + capture UI; 'builder' is the curl request builder.
export type AppView = 'builder' | 'intercept'

interface StoreState {
  view: AppView
  currentRequest: RequestData
  response: ResponseData | null
  // Snapshot of the request that produced the current response. Held separately
  // from currentRequest so the Raw tab keeps showing the request as actually
  // sent, even after the user edits the builder fields afterward.
  responseRequest: RequestData | null
  // URL that actually produced the current response. The preview navigates to
  // this, NOT the live currentRequest.url, so editing the URL bar after a send
  // doesn't re-fetch on every keystroke.
  responseUrl: string | null
  responseError: string | null
  isLoading: boolean
  history: HistoryEntry[]
  projects: Project[]
  // Global {{name}} variables, resolved into the request at send / copy time only.
  variables: Variable[]
  // Names referenced by the last sent request that had no enabled variable.
  missingVariables: string[]
  showSaveModal: boolean
  initialized: boolean
  // Bumped only when the body is replaced by an external load (import / history /
  // saved) — never on typing. The body editor uses it as a remount key, because
  // a mounted, editable CodeMirror won't reflect external value changes on its own.
  bodyVersion: number

  // Actions
  setView: (view: AppView) => void
  setMethod: (method: HttpMethod) => void
  setUrl: (url: string) => void
  setHeaders: (headers: Header[]) => void
  setBody: (body: string) => void
  setBodyType: (bodyType: BodyType) => void
  importRequest: (req: RequestData) => void
  reset: () => void
  loadFromHistory: (entry: HistoryEntry) => void
  loadSaved: (req: SavedRequest) => void
  send: () => Promise<void>
  saveToProject: (projectId: string | '__new__', name: string, newProjectName?: string, folderId?: string) => void
  createProject: (name: string) => void
  deleteProject: (id: string) => void
  createFolder: (projectId: string, name: string, parentId?: string) => void
  deleteFolder: (projectId: string, folderId: string) => void
  deleteHistoryEntry: (id: string) => void
  deleteSaved: (projectId: string, requestId: string) => void
  setVariables: (variables: Variable[]) => void
  dismissMissingVariables: () => void
  setShowSaveModal: (show: boolean) => void
  initStore: () => Promise<void>
}

function persist(history: HistoryEntry[], projects: Project[], variables: Variable[]): void {
  const store: AppStore = { history, projects, variables }
  window.api.writeStore(store).catch(console.error)
}

// Variables are edited per keystroke; coalesce disk writes. The write reads the
// latest state when it fires, so it can never persist a stale snapshot.
const persistVariablesLater = debounce(() => {
  const s = useStore.getState()
  persist(s.history, s.projects, s.variables)
}, 300)
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => persistVariablesLater.flush())
}

export const useStore = create<StoreState>((set, get) => ({
  view: 'builder',
  currentRequest: { ...DEFAULT_REQUEST },
  response: null,
  responseRequest: null,
  responseUrl: null,
  responseError: null,
  isLoading: false,
  history: [],
  projects: [],
  variables: [],
  missingVariables: [],
  showSaveModal: false,
  initialized: false,
  bodyVersion: 0,

  setView: (view) => set({ view }),

  setMethod: (method) =>
    set((s) => ({ currentRequest: { ...s.currentRequest, method } })),

  setUrl: (url) =>
    set((s) => ({ currentRequest: { ...s.currentRequest, url } })),

  setHeaders: (headers) =>
    set((s) => ({ currentRequest: { ...s.currentRequest, headers } })),

  setBody: (body) =>
    set((s) => ({ currentRequest: { ...s.currentRequest, body } })),

  setBodyType: (bodyType) =>
    set((s) => ({ currentRequest: { ...s.currentRequest, bodyType } })),

  importRequest: (req) => set((s) => ({ currentRequest: req, bodyVersion: s.bodyVersion + 1 })),

  // Clear everything in the request panel back to a blank GET. Bumps bodyVersion
  // so the CodeMirror body editor remounts and reflects the emptied body.
  reset: () =>
    set((s) => ({
      currentRequest: { ...DEFAULT_REQUEST },
      response: null,
      responseRequest: null,
      responseUrl: null,
      responseError: null,
      bodyVersion: s.bodyVersion + 1
    })),

  loadFromHistory: (entry) =>
    set((s) => ({
      currentRequest: { ...entry.request },
      response: entry.response,
      responseRequest: { ...entry.request },
      responseUrl: entry.request.url,
      bodyVersion: s.bodyVersion + 1
    })),

  loadSaved: (saved) =>
    set((s) => ({
      currentRequest: { ...saved.request },
      response: null,
      responseRequest: null,
      responseUrl: null,
      bodyVersion: s.bodyVersion + 1
    })),

  send: async () => {
    const { currentRequest, variables } = get()
    if (!currentRequest.url.trim()) return

    // Resolve {{name}} for execution only; history / saved keep the literal text.
    const { request: resolved, missing } = applyVariables(currentRequest, variables)
    const sentUrl = resolved.url
    const sentRequest = resolved
    set({ isLoading: true, response: null, responseError: null, missingVariables: missing })

    try {
      const response = await window.api.execute(resolved)

      const entry: HistoryEntry = {
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        request: { ...currentRequest },
        response
      }

      set((s) => {
        const history = [entry, ...s.history].slice(0, MAX_HISTORY)
        persist(history, s.projects, s.variables)
        return {
          response,
          responseRequest: sentRequest,
          responseUrl: sentUrl,
          isLoading: false,
          history
        }
      })
    } catch (err) {
      set({
        isLoading: false,
        responseError: err instanceof Error ? err.message : String(err)
      })
    }
  },

  saveToProject: (projectId, name, newProjectName, folderId) => {
    const { currentRequest, projects } = get()
    const saved: SavedRequest = {
      id: crypto.randomUUID(),
      name,
      request: { ...currentRequest }
    }

    let updatedProjects: Project[]

    if (projectId === '__new__' && newProjectName) {
      const newProject: Project = {
        id: crypto.randomUUID(),
        name: newProjectName,
        requests: [saved]
      }
      updatedProjects = [...projects, newProject]
    } else {
      updatedProjects = projects.map((p) =>
        p.id === projectId
          ? { ...p, requests: [...p.requests, folderId ? { ...saved, folderId } : saved] }
          : p
      )
    }

    set((s) => {
      persist(s.history, updatedProjects, s.variables)
      return { projects: updatedProjects, showSaveModal: false }
    })
  },

  createProject: (name) => {
    const project: Project = { id: crypto.randomUUID(), name, requests: [] }
    set((s) => {
      const projects = [...s.projects, project]
      persist(s.history, projects, s.variables)
      return { projects }
    })
  },

  deleteProject: (id) => {
    set((s) => {
      const projects = s.projects.filter((p) => p.id !== id)
      persist(s.history, projects, s.variables)
      return { projects }
    })
  },

  createFolder: (projectId, name, parentId) => {
    set((s) => {
      const projects = s.projects.map((p) => (p.id === projectId ? addFolder(p, name, parentId).project : p))
      persist(s.history, projects, s.variables)
      return { projects }
    })
  },

  deleteFolder: (projectId, folderId) => {
    set((s) => {
      const projects = s.projects.map((p) => (p.id === projectId ? removeFolder(p, folderId) : p))
      persist(s.history, projects, s.variables)
      return { projects }
    })
  },

  deleteHistoryEntry: (id) => {
    set((s) => {
      const history = s.history.filter((e) => e.id !== id)
      persist(history, s.projects, s.variables)
      return { history }
    })
  },

  deleteSaved: (projectId, requestId) => {
    set((s) => {
      const projects = s.projects.map((p) =>
        p.id === projectId
          ? { ...p, requests: p.requests.filter((r) => r.id !== requestId) }
          : p
      )
      persist(s.history, projects, s.variables)
      return { projects }
    })
  },

  setVariables: (variables) => {
    set({ variables })
    persistVariablesLater()
  },

  dismissMissingVariables: () => set({ missingVariables: [] }),

  setShowSaveModal: (show) => set({ showSaveModal: show }),

  initStore: async () => {
    try {
      const stored = await window.api.readStore()
      set({
        history: stored.history ?? [],
        projects: stored.projects ?? [],
        // Reloads (MCP changed the store, possibly variables) take disk state, except
        // while a local variable edit is still waiting to be written: that edit is newer.
        variables: persistVariablesLater.pending() ? get().variables : (stored.variables ?? []),
        initialized: true
      })
    } catch {
      set({ initialized: true })
    }
  }
}))
