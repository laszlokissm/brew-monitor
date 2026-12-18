import { EventEmitter } from 'events'
import { Timer } from './Timer'
import {
  BrewStage,
  Recipe,
  RecipeStep,
  SessionStatus,
  SensorReading,
  BrewSessionState,
  StepState,
  SessionNotification,
  AlertSettings,
  DEFAULT_ALERT_SETTINGS
} from './types'

export type BrewNotification = Pick<SessionNotification, 'level' | 'message'>

type DeviationLevel = 'none' | 'warning' | 'orange'
type DeviationDirection = 'none' | 'below' | 'above'

const DEVIATION_RANK: Record<DeviationLevel, number> = {
  none: 0,
  warning: 1,
  orange: 2
}

export class BrewSession extends EventEmitter {
  public readonly id: number
  public name: string
  public readonly vesselId: string
  public readonly recipe: Recipe

  public status: SessionStatus = 'active'
  public stepState: StepState = 'RAMPING'
  public currentStepIndex = 0
  public tempBottom: number | null = null
  public tempTop: number | null = null

  private steps: RecipeStep[]
  private startTime: number | null = null
  private lastSeenBottom = 0
  private lastSeenTop = 0
  private sensorsLost = false
  private criticalActive = false
  private deviationLevel: DeviationLevel = 'none'
  private deviationDirection: DeviationDirection = 'none'
  private reachedSeconds = 0
  private interval: NodeJS.Timeout | null = null
  private timer = new Timer()
  private readonly settings: AlertSettings
  private readonly sensorTimeoutMs: number

  constructor(
    id: number,
    name: string,
    vesselId: string,
    recipe: Recipe,
    settings: AlertSettings = DEFAULT_ALERT_SETTINGS
  ) {
    super()
    this.id = id
    this.name = name
    this.vesselId = vesselId
    this.recipe = recipe
    this.settings = { ...settings }
    this.sensorTimeoutMs = this.settings.sensorTimeoutSeconds * 1000
    this.steps = [...recipe.steps].sort((a, b) => a.stepOrder - b.stepOrder)
  }

  public start(): void {
    if (this.interval !== null || this.status !== 'active') return
    if (!this.sensorsAvailable()) {
      throw new Error(
        `Both sensors must have published within the last ${this.settings.sensorTimeoutSeconds} seconds`
      )
    }
    if (this.steps.length === 0) {
      throw new Error('Recipe has no steps')
    }

    this.startTime = Date.now()
    this.interval = setInterval(() => this.tick(), 1000)
    this.emit('stateUpdate', this.getState())
  }

  public feedReading(reading: SensorReading, receivedAt = Date.now()): void {
    if (reading.sensorId === '1') {
      this.tempBottom = reading.temperature
      this.lastSeenBottom = receivedAt
    } else if (reading.sensorId === '2') {
      this.tempTop = reading.temperature
      this.lastSeenTop = receivedAt
    }
  }

  public pauseTimer(): void {
    this.timer.pause()
    this.emit('stateUpdate', this.getState())
  }

  public resumeTimer(): void {
    this.timer.resume()
    this.emit('stateUpdate', this.getState())
  }

  public setName(name: string): void {
    this.name = name
    this.emit('stateUpdate', this.getState())
  }

  public confirmNextStep(): void {
    if (this.status !== 'active' || this.stepState !== 'WAITING_CONFIRMATION') {
      return
    }
    this.stepState = 'RAMPING'
    this.reachedSeconds = 0
    this.notify('info', `${this.currentStep.name} started`)
    this.emit('stateUpdate', this.getState())
  }

  public stop(status: SessionStatus = 'completed'): void {
    if (this.status !== 'active') return
    this.status = status
    if (this.interval) {
      clearInterval(this.interval)
      this.interval = null
    }
    this.timer.reset()
    this.emit('stateUpdate', this.getState())
    this.emit('stopped', status)
  }

  public getState(): BrewSessionState {
    const now = Date.now()
    return {
      sessionId: this.id,
      name: this.name,
      vesselId: this.vesselId,
      status: this.status,
      stepState: this.stepState,
      currentStepIndex: this.currentStepIndex,
      currentStepName: this.currentStep?.name,
      currentStepStage: this.currentStep?.stage ?? 'mash',
      currentTargetTemperature: this.currentStep?.targetTemperature,
      recipe: {
        ...this.recipe,
        steps: this.steps
      },
      stepRemainingSeconds: this.timer.remainingSeconds,
      timerState: this.timer.state,
      elapsedSeconds: this.startTime ? Math.floor((now - this.startTime) / 1000) : 0,
      tempBottom: this.getFreshTemp('1', now),
      tempTop: this.getFreshTemp('2', now),
      timestamp: now
    }
  }

  public get currentTargetTemperature(): number | undefined {
    return this.steps[this.currentStepIndex]?.targetTemperature
  }

  private get currentStep(): RecipeStep {
    return this.steps[this.currentStepIndex]
  }

  private get currentStage(): BrewStage {
    return this.currentStep?.stage ?? 'mash'
  }

  private sensorsAvailable(now = Date.now()): boolean {
    return (
      now - this.lastSeenBottom <= this.sensorTimeoutMs &&
      now - this.lastSeenTop <= this.sensorTimeoutMs
    )
  }

  private getFreshTemp(sensorId: '1' | '2', now = Date.now()): number | null {
    const lastSeen = sensorId === '1' ? this.lastSeenBottom : this.lastSeenTop
    if (now - lastSeen > this.sensorTimeoutMs) {
      return null
    }
    return sensorId === '1' ? this.tempBottom : this.tempTop
  }

  private notify(level: BrewNotification['level'], message: string): void {
    this.emit('notification', { level, message } as BrewNotification)
  }

  private tick(): void {
    const now = Date.now()
    this.checkSensors(now)

    if (this.stepState !== 'WAITING_CONFIRMATION') {
      const overLimit = this.checkOverLimit(now)

      if (this.stepState === 'RAMPING') {
        this.checkTargetReached(now)
      } else if (this.stepState === 'RESTING') {
        if (this.timer.tick(now)) {
          this.onStepCompleted()
        } else if (!overLimit) {
          this.checkDeviation(now)
        }
      }
    }

    if (this.status === 'active') {
      this.emit('stateUpdate', this.getState())
    }
  }

  private checkSensors(now = Date.now()): void {
    const available = this.sensorsAvailable(now)
    if (!available && !this.sensorsLost) {
      this.notify('error', 'Sensor disconnected')
    } else if (available && this.sensorsLost) {
      this.notify('info', 'Sensors reconnected')
    }
    this.sensorsLost = !available
  }

  private checkTargetReached(now: number): void {
    const target = this.currentStep.targetTemperature
    const freshBottom = this.getFreshTemp('1', now)
    const freshTop = this.getFreshTemp('2', now)

    const reached =
      this.currentStage === 'chill'
        ? (freshBottom !== null && freshBottom <= target) ||
          (freshTop !== null && freshTop <= target)
        : (freshBottom !== null && freshBottom >= target) ||
          (freshTop !== null && freshTop >= target)

    this.reachedSeconds = reached ? this.reachedSeconds + 1 : 0

    if (this.reachedSeconds >= this.settings.targetDebounceSeconds) {
      this.reachedSeconds = 0
      this.stepState = 'RESTING'
      this.timer.start(this.currentStep.durationMinutes * 60, now)
      if (this.currentStep.durationMinutes === 0) {
        this.notify('info', `${this.currentStep.name}: target ${target}°C reached`)
      } else {
        this.notify('info', `${this.currentStep.name}: target ${target}°C reached, timer started`)
      }

      if (this.timer.state === 'completed') {
        this.onStepCompleted()
      }
    }
  }

  private checkOverLimit(now: number): boolean {
    if (!this.settings.criticalTempEnabled || this.currentStage !== 'mash') {
      this.criticalActive = false
      return false
    }

    const temps = [this.getFreshTemp('1', now), this.getFreshTemp('2', now)].filter(
      (t): t is number => t !== null
    )
    if (temps.some((t) => t > this.settings.criticalTempC)) {
      if (!this.criticalActive) {
        this.criticalActive = true
        this.notify(
          'red',
          `${this.currentStep.name}: temperature exceeded ${this.settings.criticalTempC}°C limit`
        )
      }
      return true
    }

    this.criticalActive = false
    return false
  }

  private checkDeviation(now: number): void {
    const target = this.currentStep.targetTemperature
    const freshBottom = this.getFreshTemp('1', now)
    const freshTop = this.getFreshTemp('2', now)
    const temps = [freshBottom, freshTop].filter((t): t is number => t !== null)
    if (temps.length === 0) return

    const {
      warnBelowC,
      warnBelowEnabled,
      warnAboveC,
      warnAboveEnabled,
      alertBelowC,
      alertBelowEnabled,
      alertAboveC,
      alertAboveEnabled
    } = this.settings

    const allowAbove = this.currentStage !== 'boil'

    let nextLevel: 'none' | 'warning' | 'orange' = 'none'
    let nextDirection: DeviationDirection = 'none'
    let message = ''

    if (alertBelowEnabled && temps.some((t) => t <= target - alertBelowC)) {
      nextLevel = 'orange'
      nextDirection = 'below'
      message = `${this.currentStep.name}: temperature dropped ${alertBelowC}°C+ below target ${target}°C`
    } else if (allowAbove && alertAboveEnabled && temps.some((t) => t >= target + alertAboveC)) {
      nextLevel = 'orange'
      nextDirection = 'above'
      message = `${this.currentStep.name}: temperature exceeded target ${target}°C by ${alertAboveC}°C+`
    } else if (warnBelowEnabled && temps.some((t) => t <= target - warnBelowC)) {
      nextLevel = 'warning'
      nextDirection = 'below'
      message = `${this.currentStep.name}: temperature dropped ${warnBelowC}°C+ below target ${target}°C`
    } else if (allowAbove && warnAboveEnabled && temps.some((t) => t >= target + warnAboveC)) {
      nextLevel = 'warning'
      nextDirection = 'above'
      message = `${this.currentStep.name}: temperature exceeded target ${target}°C by ${warnAboveC}°C+`
    }

    if (nextLevel === 'none') {
      this.deviationLevel = 'none'
      this.deviationDirection = 'none'
      return
    }

    const directionChanged = nextDirection !== this.deviationDirection
    const escalated = DEVIATION_RANK[nextLevel] > DEVIATION_RANK[this.deviationLevel]

    if (directionChanged || escalated) {
      this.notify(nextLevel, message)
      this.deviationLevel = nextLevel
      this.deviationDirection = nextDirection
    }
  }

  private onStepCompleted(): void {
    this.notify('info', `${this.currentStep.name} completed`)
    this.criticalActive = false
    this.deviationLevel = 'none'
    this.deviationDirection = 'none'

    if (this.currentStepIndex < this.steps.length - 1) {
      const prevStage = this.currentStage
      this.currentStepIndex++
      const nextStage = this.currentStage
      this.timer.reset()

      if (prevStage === 'mash' && nextStage === 'boil') {
        this.stepState = 'WAITING_CONFIRMATION'
        this.notify('info', `Ready for ${this.currentStep.name} — confirm to start boil`)
      } else {
        this.stepState = 'RAMPING'
      }
    } else {
      this.stepState = 'COMPLETED'
      this.notify('info', 'Brew session completed')
      this.stop('completed')
    }
  }
}
