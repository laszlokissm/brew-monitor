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

// ==========================================
// Session Models
// ==========================================

export type SessionStatus = 'active' | 'completed' | 'aborted'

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

export type StepState = 'RAMPING' | 'RESTING' | 'WAITING_CONFIRMATION' | 'COMPLETED'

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
  timerState: 'idle' | 'running' | 'paused' | 'completed'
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

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  warnBelowC: 3,
  warnBelowEnabled: true,
  warnAboveC: 3,
  warnAboveEnabled: true,
  alertBelowC: 5,
  alertBelowEnabled: true,
  alertAboveC: 5,
  alertAboveEnabled: false,
  criticalTempC: 80,
  criticalTempEnabled: true,
  sensorTimeoutSeconds: 5,
  targetDebounceSeconds: 3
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
