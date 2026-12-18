import {
  AlertSettings,
  BrewSessionState,
  CreateRecipeInput,
  OnlineVessel,
  Recipe,
  SessionNotification,
  SessionRecord,
  SessionStatus,
  SystemInfo,
  TelemetryReading,
  UpdateRecipeInput
} from '../types'

const API_BASE = 'http://127.0.0.1:3001/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init)

  if (!res.ok) {
    let message = res.statusText || `Request failed (${res.status})`
    try {
      const data = (await res.json()) as { error?: string }
      if (data?.error) {
        message = data.error
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(message)
  }

  if (res.status === 204) {
    return undefined as T
  }

  return (await res.json()) as T
}

function jsonRequest<T>(path: string, method: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}

// ==========================================
// Recipes API
// ==========================================

export function getRecipes(): Promise<Recipe[]> {
  return request<Recipe[]>('/recipes')
}

export function getRecipe(id: number): Promise<Recipe> {
  return request<Recipe>(`/recipes/${id}`)
}

export function createRecipe(input: CreateRecipeInput): Promise<Recipe> {
  return jsonRequest<Recipe>('/recipes', 'POST', input)
}

export function updateRecipe(id: number, input: UpdateRecipeInput): Promise<Recipe> {
  return jsonRequest<Recipe>(`/recipes/${id}`, 'PUT', input)
}

export function deleteRecipe(id: number): Promise<void> {
  return request<void>(`/recipes/${id}`, { method: 'DELETE' })
}

// ==========================================
// Sessions & Vessels API
// ==========================================

export function getOnlineVessels(): Promise<OnlineVessel[]> {
  return request<OnlineVessel[]>('/sessions/vessels')
}

export function getActiveSessions(): Promise<BrewSessionState[]> {
  return request<BrewSessionState[]>('/sessions/active')
}

export function getSessions(): Promise<SessionRecord[]> {
  return request<SessionRecord[]>('/sessions')
}

export function getSession(id: number): Promise<SessionRecord> {
  return request<SessionRecord>(`/sessions/${id}`)
}

export function startSession(input: {
  name: string
  vesselId: string
  recipeId: number
}): Promise<BrewSessionState> {
  return jsonRequest<BrewSessionState>('/sessions/start', 'POST', input)
}

export function pauseSession(vesselId: string): Promise<BrewSessionState> {
  return request<BrewSessionState>(`/sessions/${encodeURIComponent(vesselId)}/pause`, {
    method: 'POST'
  })
}

export function resumeSession(vesselId: string): Promise<BrewSessionState> {
  return request<BrewSessionState>(`/sessions/${encodeURIComponent(vesselId)}/resume`, {
    method: 'POST'
  })
}

export function confirmSessionStep(vesselId: string): Promise<BrewSessionState> {
  return request<BrewSessionState>(`/sessions/${encodeURIComponent(vesselId)}/confirm`, {
    method: 'POST'
  })
}

export function stopSession(
  vesselId: string,
  status: Extract<SessionStatus, 'completed' | 'aborted'> = 'completed'
): Promise<{ message: string; status: SessionStatus }> {
  return jsonRequest<{ message: string; status: SessionStatus }>(
    `/sessions/${encodeURIComponent(vesselId)}/stop`,
    'POST',
    { status }
  )
}

export function getSessionTelemetry(id: number): Promise<TelemetryReading[]> {
  return request<TelemetryReading[]>(`/sessions/${id}/telemetry`)
}

export function getSessionNotifications(id: number): Promise<SessionNotification[]> {
  return request<SessionNotification[]>(`/sessions/${id}/notifications`)
}

export function updateSessionNotes(
  id: number,
  notes: string
): Promise<{ id: number; notes: string }> {
  return jsonRequest<{ id: number; notes: string }>(`/sessions/${id}/notes`, 'PUT', { notes })
}

export function updateSessionName(id: number, name: string): Promise<{ id: number; name: string }> {
  return jsonRequest<{ id: number; name: string }>(`/sessions/${id}/name`, 'PUT', { name })
}

export function deleteSession(id: number): Promise<void> {
  return request<void>(`/sessions/${id}`, { method: 'DELETE' })
}

export function clearAllSessions(): Promise<void> {
  return request<void>('/sessions', { method: 'DELETE' })
}

export function getExportSessionUrl(id: number): string {
  return `${API_BASE}/sessions/${id}/export`
}

export async function importSession(file: File): Promise<{ sessionId: number }> {
  const buffer = await file.arrayBuffer()
  return request<{ sessionId: number }>('/sessions/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: buffer
  })
}

export function getSettings(): Promise<{ alerts: AlertSettings; system: SystemInfo }> {
  return request<{ alerts: AlertSettings; system: SystemInfo }>('/settings')
}

export function updateAlertSettings(input: AlertSettings): Promise<AlertSettings> {
  return jsonRequest<AlertSettings>('/settings/alerts', 'PUT', input)
}

export function resetAlertSettings(): Promise<AlertSettings> {
  return request<AlertSettings>('/settings/alerts/reset', { method: 'POST' })
}
