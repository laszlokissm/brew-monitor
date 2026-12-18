import { EventEmitter } from 'events'
import { MqttSubscriberService } from './MqttSubscriberService'
import { BrewSession } from './BrewSession'
import {
  Recipe,
  SensorReading,
  BrewSessionState,
  SessionStatus,
  OnlineVessel,
  AlertSettings,
  DEFAULT_ALERT_SETTINGS
} from './types'

interface CachedReading {
  reading: SensorReading
  receivedAt: number
}

interface VesselSensorCache {
  bottom?: CachedReading
  top?: CachedReading
}

export class SessionManager extends EventEmitter {
  private activeSessions = new Map<string, BrewSession>()
  private latestReadings = new Map<string, VesselSensorCache>()
  private readonly getSettings: () => AlertSettings

  constructor(
    mqttSubscriber: MqttSubscriberService,
    getSettings: () => AlertSettings = () => DEFAULT_ALERT_SETTINGS
  ) {
    super()
    this.getSettings = getSettings

    mqttSubscriber.on('reading', (reading: SensorReading) => {
      this.cacheReading(reading)
      this.routeReading(reading)
    })
  }

  private cacheReading(reading: SensorReading): void {
    const vessel = this.latestReadings.get(reading.vesselId) || {}
    const cached: CachedReading = { reading, receivedAt: Date.now() }
    if (reading.sensorId === '1') {
      vessel.bottom = cached
    } else if (reading.sensorId === '2') {
      vessel.top = cached
    }
    this.latestReadings.set(reading.vesselId, vessel)
  }

  public validateStart(vesselId: string, recipe: Recipe): void {
    if (this.activeSessions.has(vesselId)) {
      throw new Error(`Vessel "${vesselId}" already has an active brew session`)
    }
    if (recipe.steps.length === 0) {
      throw new Error('Recipe has no steps')
    }
    const timeoutSec = this.getSettings().sensorTimeoutSeconds
    const timeoutMs = timeoutSec * 1000
    const cache = this.latestReadings.get(vesselId)
    const now = Date.now()
    const bottomOk = cache?.bottom && now - cache.bottom.receivedAt <= timeoutMs
    const topOk = cache?.top && now - cache.top.receivedAt <= timeoutMs
    if (!bottomOk || !topOk) {
      throw new Error(`Both sensors must have published within the last ${timeoutSec} seconds`)
    }
  }

  public startSession(name: string, vesselId: string, recipe: Recipe, id: number): BrewSession {
    this.validateStart(vesselId, recipe)

    const session = new BrewSession(id, name, vesselId, recipe, this.getSettings())

    const vesselCache = this.latestReadings.get(vesselId)
    if (vesselCache?.bottom) {
      session.feedReading(vesselCache.bottom.reading, vesselCache.bottom.receivedAt)
    }
    if (vesselCache?.top) {
      session.feedReading(vesselCache.top.reading, vesselCache.top.receivedAt)
    }

    session.on('stateUpdate', (state: BrewSessionState) => {
      this.emit('sessionStateUpdate', state)
    })

    session.on('notification', (notification) => {
      this.emit('sessionNotification', {
        sessionId: session.id,
        vesselId,
        timestamp: Date.now(),
        ...notification
      })
    })

    session.on('stopped', (status: SessionStatus) => {
      this.activeSessions.delete(vesselId)
      this.emit('sessionStopped', { sessionId: session.id, vesselId, status })
    })

    this.activeSessions.set(vesselId, session)
    session.start()

    return session
  }

  public stopSession(vesselId: string, status: SessionStatus = 'completed'): void {
    const session = this.activeSessions.get(vesselId)
    if (!session) {
      return
    }

    session.stop(status)
  }

  public stopAllSessions(status: SessionStatus = 'aborted'): void {
    for (const session of Array.from(this.activeSessions.values())) {
      session.stop(status)
    }
  }

  public getSession(vesselId: string): BrewSession | undefined {
    return this.activeSessions.get(vesselId)
  }

  public getActiveSessions(): BrewSessionState[] {
    return Array.from(this.activeSessions.values()).map((s) => s.getState())
  }

  public getOnlineVessels(): OnlineVessel[] {
    const now = Date.now()
    const timeoutMs = this.getSettings().sensorTimeoutSeconds * 1000
    const vessels: OnlineVessel[] = []

    for (const [vesselId, cache] of this.latestReadings.entries()) {
      const bottomReady = Boolean(cache.bottom && now - cache.bottom.receivedAt <= timeoutMs)
      const topReady = Boolean(cache.top && now - cache.top.receivedAt <= timeoutMs)

      vessels.push({
        vesselId,
        bottomReady,
        topReady,
        ready: bottomReady && topReady,
        hasActiveSession: this.activeSessions.has(vesselId),
        tempBottom: bottomReady ? cache.bottom!.reading.temperature : null,
        tempTop: topReady ? cache.top!.reading.temperature : null
      })
    }

    return vessels.sort((a, b) => a.vesselId.localeCompare(b.vesselId))
  }

  public routeReading(reading: SensorReading): void {
    const session = this.activeSessions.get(reading.vesselId)
    if (session && session.status === 'active') {
      session.feedReading(reading)
    }
  }
}
