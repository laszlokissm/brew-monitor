// ==========================================
// Recipe Models
// ==========================================

export type BrewStage = 'mash' | 'boil' | 'chill'

export interface RecipeStep {
  id?: number
  recipeId?: number
  stepOrder: number
  name: string
  stage?: BrewStage
  targetTemperature: number // in °C
  durationMinutes: number
}

export interface Recipe {
  id: number
  name: string
  description?: string
  steps: RecipeStep[]
}

export interface RecipeStepInput {
  stepOrder: number
  name: string
  stage?: BrewStage
  targetTemperature: number
  durationMinutes: number
}

export interface CreateRecipeInput {
  name: string
  description?: string
  steps?: RecipeStepInput[]
}

export interface UpdateRecipeInput {
  name?: string
  description?: string
  steps?: RecipeStepInput[]
}

// ==========================================
// Session Models
// ==========================================

export type SessionStatus = 'active' | 'completed' | 'aborted'
export type StepState = 'RAMPING' | 'RESTING' | 'WAITING_CONFIRMATION' | 'COMPLETED'
export type TimerState = 'idle' | 'running' | 'paused' | 'completed'

export interface SessionRecord {
  id: number
  name: string
  recipeId?: number
  vesselId: string
  status: SessionStatus
  startTime: number
  endTime?: number | null
  notes?: string
  recipeSnapshot: Recipe
}

export interface BrewSessionState {
  sessionId: number
  name: string
  vesselId: string
  status: SessionStatus
  stepState: StepState
  currentStepIndex: number
  currentStepName?: string
  currentStepStage?: BrewStage
  currentTargetTemperature?: number
  recipe: Recipe
  stepRemainingSeconds: number
  timerState: TimerState
  elapsedSeconds: number
  tempBottom: number | null
  tempTop: number | null
  timestamp: number
}

// ==========================================
// Telemetry & Hardware Ingestion
// ==========================================

export interface SensorReading {
  vesselId: string
  sensorId: string
  temperature: number
  timestamp: number
}

export interface TelemetryReading {
  id?: number
  sessionId: number
  timestamp: number
  tempBottom?: number
  tempTop?: number
  targetTemperature?: number
}

export interface OnlineVessel {
  vesselId: string
  bottomReady: boolean
  topReady: boolean
  ready: boolean
  hasActiveSession: boolean
  tempBottom: number | null
  tempTop: number | null
}

// ==========================================
// Notifications & Events
// ==========================================

export type NotificationLevel = 'info' | 'warning' | 'orange' | 'red' | 'error'

export interface SessionNotification {
  id?: number
  sessionId: number
  timestamp: number
  level: NotificationLevel
  message: string
}

// ==========================================
// WebSocket Wire Protocol
// ==========================================

export type WsMessageType =
  'INIT_STATE' | 'SESSION_STATE_UPDATE' | 'SESSION_NOTIFICATION' | 'SESSION_STOPPED'

export interface WsMessage<T = unknown> {
  type: WsMessageType
  payload: T
}

// ==========================================
// Settings & System Info
// ==========================================

export interface AlertSettings {
  warnBelowC: number
  warnBelowEnabled: boolean
  warnAboveC: number
  warnAboveEnabled: boolean
  alertBelowC: number
  alertBelowEnabled: boolean
  alertAboveC: number
  alertAboveEnabled: boolean
  criticalTempC: number
  criticalTempEnabled: boolean
  sensorTimeoutSeconds: number
  targetDebounceSeconds: number
}

export interface SystemInfo {
  lanIps: string[]
  mqttPort: number
  httpPort: number
  mqttTopics: {
    bottom: string
    top: string
  }
  dbPath: string
}
