export type TimerState = 'idle' | 'running' | 'paused' | 'completed'

export class Timer {
  public state: TimerState = 'idle'
  public totalSeconds = 0

  private targetEndTime: number | null = null
  private pausedRemainingMs = 0

  public get remainingSeconds(): number {
    return Math.ceil(this.getRemainingMs() / 1000)
  }

  public getRemainingMs(now = Date.now()): number {
    if (this.state === 'completed' || this.state === 'idle') {
      return 0
    }
    if (this.state === 'paused') {
      return this.pausedRemainingMs
    }
    if (this.targetEndTime === null) {
      return 0
    }
    return Math.max(0, this.targetEndTime - now)
  }

  public start(durationSeconds: number, now = Date.now()): void {
    this.totalSeconds = Math.max(0, durationSeconds)
    if (this.totalSeconds === 0) {
      this.state = 'completed'
      this.targetEndTime = null
      this.pausedRemainingMs = 0
      return
    }
    this.pausedRemainingMs = 0
    this.targetEndTime = now + this.totalSeconds * 1000
    this.state = 'running'
  }

  public pause(now = Date.now()): void {
    if (this.state !== 'running') return
    this.pausedRemainingMs = this.getRemainingMs(now)
    this.targetEndTime = null
    this.state = 'paused'
  }

  public resume(now = Date.now()): void {
    if (this.state !== 'paused') return
    this.targetEndTime = now + this.pausedRemainingMs
    this.state = 'running'
  }

  public reset(): void {
    this.state = 'idle'
    this.totalSeconds = 0
    this.targetEndTime = null
    this.pausedRemainingMs = 0
  }

  public tick(now = Date.now()): boolean {
    if (this.state !== 'running') return false

    if (this.getRemainingMs(now) <= 0) {
      this.state = 'completed'
      this.targetEndTime = null
      this.pausedRemainingMs = 0
      return true
    }
    return false
  }
}
