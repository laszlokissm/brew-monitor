import dgram from 'dgram'
import os from 'os'
import { DatabaseService } from './DatabaseService'
import { AlertSettings, DEFAULT_ALERT_SETTINGS, SystemInfo } from './types'

const ALERT_SETTINGS_KEY = 'alert_settings'
const VIRTUAL_ADAPTER_PATTERN =
  /vmware|vmnet|vethernet|virtualbox|vbox|wsl|hyper-v|docker|loopback|tailscale|wireguard|zerotier/i

export class SettingsService {
  private readonly dbService: DatabaseService

  constructor(dbService: DatabaseService) {
    this.dbService = dbService
  }

  public getAlertSettings(): AlertSettings {
    const row = this.dbService
      .getDb()
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(ALERT_SETTINGS_KEY) as { value: string } | undefined

    if (!row) {
      return { ...DEFAULT_ALERT_SETTINGS }
    }

    try {
      const parsed = JSON.parse(row.value) as Partial<AlertSettings> & {
        warnDeviationC?: number
        alertDeviationC?: number
      }
      return {
        warnBelowC: parsed.warnBelowC ?? parsed.warnDeviationC ?? DEFAULT_ALERT_SETTINGS.warnBelowC,
        warnBelowEnabled: parsed.warnBelowEnabled ?? DEFAULT_ALERT_SETTINGS.warnBelowEnabled,
        warnAboveC: parsed.warnAboveC ?? parsed.warnDeviationC ?? DEFAULT_ALERT_SETTINGS.warnAboveC,
        warnAboveEnabled: parsed.warnAboveEnabled ?? DEFAULT_ALERT_SETTINGS.warnAboveEnabled,
        alertBelowC:
          parsed.alertBelowC ?? parsed.alertDeviationC ?? DEFAULT_ALERT_SETTINGS.alertBelowC,
        alertBelowEnabled: parsed.alertBelowEnabled ?? DEFAULT_ALERT_SETTINGS.alertBelowEnabled,
        alertAboveC:
          parsed.alertAboveC ?? parsed.alertDeviationC ?? DEFAULT_ALERT_SETTINGS.alertAboveC,
        alertAboveEnabled: parsed.alertAboveEnabled ?? DEFAULT_ALERT_SETTINGS.alertAboveEnabled,
        criticalTempC: parsed.criticalTempC ?? DEFAULT_ALERT_SETTINGS.criticalTempC,
        criticalTempEnabled:
          parsed.criticalTempEnabled ?? DEFAULT_ALERT_SETTINGS.criticalTempEnabled,
        sensorTimeoutSeconds:
          parsed.sensorTimeoutSeconds ?? DEFAULT_ALERT_SETTINGS.sensorTimeoutSeconds,
        targetDebounceSeconds:
          parsed.targetDebounceSeconds ?? DEFAULT_ALERT_SETTINGS.targetDebounceSeconds
      }
    } catch {
      return { ...DEFAULT_ALERT_SETTINGS }
    }
  }

  public updateAlertSettings(input: Partial<AlertSettings>): AlertSettings {
    const current = this.getAlertSettings()
    const merged: AlertSettings = {
      warnBelowC: input.warnBelowC ?? current.warnBelowC,
      warnBelowEnabled: input.warnBelowEnabled ?? current.warnBelowEnabled,
      warnAboveC: input.warnAboveC ?? current.warnAboveC,
      warnAboveEnabled: input.warnAboveEnabled ?? current.warnAboveEnabled,
      alertBelowC: input.alertBelowC ?? current.alertBelowC,
      alertBelowEnabled: input.alertBelowEnabled ?? current.alertBelowEnabled,
      alertAboveC: input.alertAboveC ?? current.alertAboveC,
      alertAboveEnabled: input.alertAboveEnabled ?? current.alertAboveEnabled,
      criticalTempC: input.criticalTempC ?? current.criticalTempC,
      criticalTempEnabled: input.criticalTempEnabled ?? current.criticalTempEnabled,
      sensorTimeoutSeconds: input.sensorTimeoutSeconds ?? current.sensorTimeoutSeconds,
      targetDebounceSeconds: input.targetDebounceSeconds ?? current.targetDebounceSeconds
    }

    const deviationFields: Array<keyof AlertSettings> = [
      'warnBelowC',
      'warnAboveC',
      'alertBelowC',
      'alertAboveC'
    ]
    for (const field of deviationFields) {
      const value = merged[field]
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 50) {
        throw new Error(`${field} must be a number between 0 (exclusive) and 50`)
      }
    }
    if (
      typeof merged.criticalTempC !== 'number' ||
      !Number.isFinite(merged.criticalTempC) ||
      merged.criticalTempC <= 0 ||
      merged.criticalTempC > 150
    ) {
      throw new Error('criticalTempC must be a number between 0 (exclusive) and 150')
    }
    if (
      typeof merged.sensorTimeoutSeconds !== 'number' ||
      !Number.isInteger(merged.sensorTimeoutSeconds) ||
      merged.sensorTimeoutSeconds < 1 ||
      merged.sensorTimeoutSeconds > 60
    ) {
      throw new Error('sensorTimeoutSeconds must be an integer between 1 and 60')
    }
    if (
      typeof merged.targetDebounceSeconds !== 'number' ||
      !Number.isInteger(merged.targetDebounceSeconds) ||
      merged.targetDebounceSeconds < 1 ||
      merged.targetDebounceSeconds > 30
    ) {
      throw new Error('targetDebounceSeconds must be an integer between 1 and 30')
    }

    const booleanFields: Array<keyof AlertSettings> = [
      'warnBelowEnabled',
      'warnAboveEnabled',
      'alertBelowEnabled',
      'alertAboveEnabled',
      'criticalTempEnabled'
    ]
    for (const field of booleanFields) {
      if (typeof merged[field] !== 'boolean') {
        throw new Error(`${field} must be a boolean`)
      }
    }

    this.saveAlertSettings(merged)
    return { ...merged }
  }

  public resetAlertSettings(): AlertSettings {
    const defaults = { ...DEFAULT_ALERT_SETTINGS }
    this.saveAlertSettings(defaults)
    return defaults
  }

  private saveAlertSettings(settings: AlertSettings): void {
    this.dbService
      .getDb()
      .prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(ALERT_SETTINGS_KEY, JSON.stringify(settings))
  }

  private getDefaultRouteIp(): Promise<string | null> {
    return new Promise((resolve) => {
      let settled = false
      const socket = dgram.createSocket('udp4')

      const finish = (ip: string | null): void => {
        if (settled) return
        settled = true
        try {
          socket.close()
        } catch {
          // Ignore close errors
        }
        resolve(ip)
      }

      socket.once('error', () => finish(null))

      try {
        socket.connect(80, '1.1.1.1', () => {
          try {
            const addr = socket.address().address
            if (addr && addr !== '0.0.0.0' && !addr.startsWith('127.')) {
              finish(addr)
            } else {
              finish(null)
            }
          } catch {
            finish(null)
          }
        })
      } catch {
        finish(null)
      }
    })
  }

  private getFilteredLanIps(): string[] {
    const interfaces = os.networkInterfaces()
    const lanIps: string[] = []

    for (const [name, group] of Object.entries(interfaces)) {
      if (!group || VIRTUAL_ADAPTER_PATTERN.test(name)) continue
      for (const iface of group) {
        if (!iface.internal && iface.family === 'IPv4') {
          lanIps.push(iface.address)
        }
      }
    }

    return lanIps
  }

  public async getSystemInfo(mqttPort = 1883, httpPort = 3001): Promise<SystemInfo> {
    const defaultIp = await this.getDefaultRouteIp()
    const lanIps = defaultIp ? [defaultIp] : this.getFilteredLanIps()

    return {
      lanIps,
      mqttPort,
      httpPort,
      mqttTopics: {
        bottom: 'temp/1',
        top: 'temp/2'
      },
      dbPath: this.dbService.getDbPath()
    }
  }
}
