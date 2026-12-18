import { Database as DatabaseType } from 'better-sqlite3'
import { DatabaseService } from './DatabaseService'
import {
  BrewSessionState,
  BrewStage,
  NotificationLevel,
  Recipe,
  RecipeStep,
  SessionNotification,
  SessionRecord,
  SessionStatus,
  TelemetryReading
} from './types'
import JSZip from 'jszip'

interface DbSessionRow {
  id: number
  name: string
  recipe_id: number | null
  vessel_id: string
  status: SessionStatus
  start_time: number
  end_time: number | null
  notes: string | null
  recipe_snapshot: string | null
}

interface DbTelemetryRow {
  id: number
  session_id: number
  timestamp: number
  temp_bottom: number | null
  temp_top: number | null
  target_temperature: number | null
}

interface DbNotificationRow {
  id: number
  session_id: number
  timestamp: number
  level: NotificationLevel
  message: string
}

const TELEMETRY_INTERVAL_MS = 5000

const VALID_SESSION_STATUSES: ReadonlySet<string> = new Set<SessionStatus>([
  'active',
  'completed',
  'aborted'
])

const VALID_NOTIFICATION_LEVELS: ReadonlySet<string> = new Set<NotificationLevel>([
  'info',
  'warning',
  'orange',
  'red',
  'error'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseOptionalNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeStage(stage: unknown): BrewStage {
  if (stage === 'boil' || stage === 'chill') return stage
  return 'mash'
}

function validateRecipeSnapshot(raw: unknown): Recipe {
  if (!isRecord(raw)) {
    throw new Error('Invalid session export: recipeSnapshot must be an object')
  }
  if (!isFiniteNumber(raw.id)) {
    throw new Error('Invalid session export: recipeSnapshot.id must be a finite number')
  }
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    throw new Error('Invalid session export: recipeSnapshot.name must be a non-empty string')
  }
  if (!Array.isArray(raw.steps)) {
    throw new Error('Invalid session export: recipeSnapshot.steps must be an array')
  }

  const steps: RecipeStep[] = raw.steps.map((step, index) => {
    if (!isRecord(step)) {
      throw new Error(`Invalid session export: recipeSnapshot.steps[${index}] must be an object`)
    }
    if (!isFiniteNumber(step.stepOrder)) {
      throw new Error(
        `Invalid session export: recipeSnapshot.steps[${index}].stepOrder must be a finite number`
      )
    }
    if (typeof step.name !== 'string') {
      throw new Error(
        `Invalid session export: recipeSnapshot.steps[${index}].name must be a string`
      )
    }
    if (!isFiniteNumber(step.targetTemperature)) {
      throw new Error(
        `Invalid session export: recipeSnapshot.steps[${index}].targetTemperature must be a finite number`
      )
    }
    if (!isFiniteNumber(step.durationMinutes)) {
      throw new Error(
        `Invalid session export: recipeSnapshot.steps[${index}].durationMinutes must be a finite number`
      )
    }
    return {
      ...(isFiniteNumber(step.id) ? { id: step.id } : {}),
      ...(isFiniteNumber(step.recipeId) ? { recipeId: step.recipeId } : {}),
      stepOrder: step.stepOrder,
      name: step.name,
      stage: normalizeStage(step.stage),
      targetTemperature: step.targetTemperature,
      durationMinutes: step.durationMinutes
    }
  })

  return {
    id: raw.id,
    name: raw.name.trim(),
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    steps
  }
}

export class SessionService {
  private db: DatabaseType
  private lastSavedTelemetry = new Map<number, number>()

  constructor(databaseService: DatabaseService) {
    this.db = databaseService.getDb()
  }

  public createSession(name: string, vesselId: string, recipe: Recipe): number {
    const info = this.db
      .prepare(
        `INSERT INTO sessions (name, recipe_id, vessel_id, status, start_time, recipe_snapshot)
         VALUES (?, ?, ?, 'active', ?, ?)`
      )
      .run(name, recipe.id, vesselId, Date.now(), JSON.stringify(recipe))

    return Number(info.lastInsertRowid)
  }

  public endSession(sessionId: number, status: SessionStatus): void {
    this.lastSavedTelemetry.delete(sessionId)
    this.db
      .prepare('UPDATE sessions SET status = ?, end_time = ? WHERE id = ?')
      .run(status, Date.now(), sessionId)
  }

  public abortOrphanedSessions(): void {
    this.db
      .prepare("UPDATE sessions SET status = 'aborted', end_time = ? WHERE status = 'active'")
      .run(Date.now())
  }

  public recordTelemetry(state: BrewSessionState): void {
    if (state.status !== 'active') return

    const lastSaved = this.lastSavedTelemetry.get(state.sessionId) ?? 0
    if (state.timestamp - lastSaved < TELEMETRY_INTERVAL_MS) return

    const targetTemperature =
      state.stepState === 'RESTING' ? (state.currentTargetTemperature ?? null) : null

    this.lastSavedTelemetry.set(state.sessionId, state.timestamp)
    this.db
      .prepare(
        `INSERT INTO telemetry_readings (session_id, timestamp, temp_bottom, temp_top, target_temperature)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(state.sessionId, state.timestamp, state.tempBottom, state.tempTop, targetTemperature)
  }

  public recordNotification(
    sessionId: number,
    level: NotificationLevel,
    message: string,
    timestamp = Date.now()
  ): void {
    this.db
      .prepare(
        `INSERT INTO notifications (session_id, timestamp, level, message)
         VALUES (?, ?, ?, ?)`
      )
      .run(sessionId, timestamp, level, message)
  }

  public getAllSessions(): SessionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, recipe_id, vessel_id, status, start_time, end_time, notes, recipe_snapshot
         FROM sessions
         ORDER BY start_time DESC, id DESC`
      )
      .all() as DbSessionRow[]

    return rows.map((row) => this.mapSession(row))
  }

  public getSessionById(id: number): SessionRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT id, name, recipe_id, vessel_id, status, start_time, end_time, notes, recipe_snapshot
         FROM sessions
         WHERE id = ?`
      )
      .get(id) as DbSessionRow | undefined

    if (!row) return undefined
    return this.mapSession(row)
  }

  public getSessionTelemetry(sessionId: number): TelemetryReading[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, timestamp, temp_bottom, temp_top, target_temperature
         FROM telemetry_readings
         WHERE session_id = ?
         ORDER BY timestamp ASC`
      )
      .all(sessionId) as DbTelemetryRow[]

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      timestamp: row.timestamp,
      tempBottom: row.temp_bottom ?? undefined,
      tempTop: row.temp_top ?? undefined,
      targetTemperature: row.target_temperature ?? undefined
    }))
  }

  public getSessionNotifications(sessionId: number): SessionNotification[] {
    const rows = this.db
      .prepare(
        `SELECT id, session_id, timestamp, level, message
         FROM notifications
         WHERE session_id = ?
         ORDER BY timestamp ASC`
      )
      .all(sessionId) as DbNotificationRow[]

    return rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      timestamp: row.timestamp,
      level: row.level,
      message: row.message
    }))
  }

  public updateNotes(sessionId: number, notes: string): boolean {
    const result = this.db
      .prepare('UPDATE sessions SET notes = ? WHERE id = ?')
      .run(notes, sessionId)
    return result.changes > 0
  }

  public updateName(sessionId: number, name: string): boolean {
    const result = this.db.prepare('UPDATE sessions SET name = ? WHERE id = ?').run(name, sessionId)
    return result.changes > 0
  }

  public deleteSession(sessionId: number): boolean {
    this.lastSavedTelemetry.delete(sessionId)
    const result = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId)
    return result.changes > 0
  }

  public clearAllSessions(): void {
    this.lastSavedTelemetry.clear()
    this.db.prepare('DELETE FROM sessions').run()
  }

  private mapSession(row: DbSessionRow): SessionRecord {
    return {
      id: row.id,
      name: row.name,
      recipeId: row.recipe_id ?? undefined,
      vesselId: row.vessel_id,
      status: row.status,
      startTime: row.start_time,
      endTime: row.end_time,
      notes: row.notes ?? undefined,
      recipeSnapshot: row.recipe_snapshot
        ? (JSON.parse(row.recipe_snapshot) as Recipe)
        : { id: 0, name: 'Unknown', steps: [] }
    }
  }

  public async exportSession(sessionId: number): Promise<Buffer | null> {
    const session = this.getSessionById(sessionId)
    const telemetry = this.getSessionTelemetry(sessionId)
    const notifications = this.getSessionNotifications(sessionId)
    if (!session) return null

    const zip = new JSZip()
    zip.file('manifest.json', JSON.stringify({ version: 1, exportedAt: Date.now() }, null, 2))
    zip.file('session.json', JSON.stringify(session, null, 2))

    const header = 'timestamp,temp_bottom,temp_top,target_temperature\n'
    const rows = telemetry
      .map(
        (t) =>
          `${t.timestamp},${t.tempBottom ?? ''},${t.tempTop ?? ''},${t.targetTemperature ?? ''}`
      )
      .join('\n')
    zip.file('telemetry.csv', header + rows)

    zip.file('notifications.json', JSON.stringify(notifications, null, 2))

    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    })
    return buffer
  }

  public async importSession(zipBuffer: Buffer): Promise<number | null> {
    const zip = await JSZip.loadAsync(zipBuffer)
    const manifestFile = zip.file('manifest.json')
    const sessionFile = zip.file('session.json')
    const telemetryFile = zip.file('telemetry.csv')
    const notificationsFile = zip.file('notifications.json')

    if (!sessionFile || !telemetryFile) {
      throw new Error('Invalid session export: missing required files')
    }

    if (manifestFile) {
      let manifestData: unknown
      try {
        manifestData = JSON.parse(await manifestFile.async('string'))
      } catch {
        throw new Error('Invalid session export: manifest.json is not valid JSON')
      }
      if (
        isRecord(manifestData) &&
        manifestData.version !== undefined &&
        manifestData.version !== 1
      ) {
        throw new Error(`Unsupported session export version: ${String(manifestData.version)}`)
      }
    }

    let rawSession: unknown
    try {
      rawSession = JSON.parse(await sessionFile.async('string'))
    } catch {
      throw new Error('Invalid session export: session.json is not valid JSON')
    }

    if (!isRecord(rawSession)) {
      throw new Error('Invalid session export: session.json must be an object')
    }
    if (typeof rawSession.name !== 'string' || rawSession.name.trim().length === 0) {
      throw new Error('Invalid session export: session name is required')
    }
    if (typeof rawSession.vesselId !== 'string' || rawSession.vesselId.trim().length === 0) {
      throw new Error('Invalid session export: vesselId is required')
    }
    if (typeof rawSession.status !== 'string' || !VALID_SESSION_STATUSES.has(rawSession.status)) {
      throw new Error('Invalid session export: status must be active, completed, or aborted')
    }
    if (!isFiniteNumber(rawSession.startTime)) {
      throw new Error('Invalid session export: startTime must be a finite number')
    }
    if (
      rawSession.endTime !== undefined &&
      rawSession.endTime !== null &&
      !isFiniteNumber(rawSession.endTime)
    ) {
      throw new Error('Invalid session export: endTime must be a finite number or null')
    }
    if (
      rawSession.notes !== undefined &&
      rawSession.notes !== null &&
      typeof rawSession.notes !== 'string'
    ) {
      throw new Error('Invalid session export: notes must be a string or null')
    }

    const recipeSnapshot = validateRecipeSnapshot(rawSession.recipeSnapshot)
    const rawStatus = rawSession.status as SessionStatus
    const name = rawSession.name.trim()
    const vesselId = rawSession.vesselId.trim()
    const startTime = rawSession.startTime
    const notes = rawSession.notes ?? null

    const csvText = await telemetryFile.async('string')
    const lines = csvText
      .split(/\r?\n/)
      .slice(1)
      .filter((line) => line.trim().length > 0)
    const telemetryRows: Array<{
      timestamp: number
      tempBottom: number | null
      tempTop: number | null
      targetTemperature: number | null
    }> = []
    for (const line of lines) {
      const [rawTimestamp, tempBottom, tempTop, targetTemperature] = line.split(',')
      const timestamp = Number(rawTimestamp?.trim())
      if (!Number.isFinite(timestamp)) continue
      telemetryRows.push({
        timestamp,
        tempBottom: parseOptionalNumber(tempBottom),
        tempTop: parseOptionalNumber(tempTop),
        targetTemperature: parseOptionalNumber(targetTemperature)
      })
    }

    const lastTelemetryTs =
      telemetryRows.length > 0 ? telemetryRows[telemetryRows.length - 1].timestamp : null
    const status: SessionStatus = rawStatus === 'active' ? 'aborted' : rawStatus
    const endTime =
      rawSession.endTime ?? (rawStatus === 'active' ? (lastTelemetryTs ?? startTime) : null)

    const notificationsData: Array<{
      timestamp: number
      level: NotificationLevel
      message: string
    }> = []
    if (notificationsFile) {
      let rawNotifications: unknown
      try {
        rawNotifications = JSON.parse(await notificationsFile.async('string'))
      } catch {
        throw new Error('Invalid session export: notifications.json is not valid JSON')
      }
      if (!Array.isArray(rawNotifications)) {
        throw new Error('Invalid session export: notifications.json must be an array')
      }
      for (const item of rawNotifications) {
        if (
          isRecord(item) &&
          isFiniteNumber(item.timestamp) &&
          typeof item.level === 'string' &&
          VALID_NOTIFICATION_LEVELS.has(item.level) &&
          typeof item.message === 'string'
        ) {
          notificationsData.push({
            timestamp: item.timestamp,
            level: item.level as NotificationLevel,
            message: item.message
          })
        }
      }
    }

    const importTx = this.db.transaction(() => {
      const sessionInfo = this.db
        .prepare(
          `
        INSERT INTO sessions (name, recipe_id, vessel_id, status, start_time, end_time, notes, recipe_snapshot)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `
        )
        .run(
          name,
          null,
          vesselId,
          status,
          startTime,
          endTime,
          notes,
          JSON.stringify(recipeSnapshot)
        )

      const newSessionId = Number(sessionInfo.lastInsertRowid)

      const insertTelemetry = this.db.prepare(`
        INSERT INTO telemetry_readings (session_id, timestamp, temp_bottom, temp_top, target_temperature)
        VALUES (?, ?, ?, ?, ?)
      `)

      for (const row of telemetryRows) {
        insertTelemetry.run(
          newSessionId,
          row.timestamp,
          row.tempBottom,
          row.tempTop,
          row.targetTemperature
        )
      }

      const insertNotification = this.db.prepare(`
        INSERT INTO notifications (session_id, timestamp, level, message)
        VALUES (?, ?, ?, ?)
      `)

      for (const notification of notificationsData) {
        insertNotification.run(
          newSessionId,
          notification.timestamp,
          notification.level,
          notification.message
        )
      }

      return newSessionId
    })

    const newSessionId = importTx()
    return this.getSessionById(newSessionId)?.id ?? null
  }
}
