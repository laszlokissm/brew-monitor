import React, { useEffect, useState } from 'react'
import {
  clearAllSessions,
  getSettings,
  resetAlertSettings,
  updateAlertSettings
} from '../../api/client'
import { AlertSettings, SystemInfo } from '../../types'
import { ConfirmDialog } from '../shared/ConfirmDialog'

interface AlertDraft {
  warnBelowC: string
  warnBelowEnabled: boolean
  warnAboveC: string
  warnAboveEnabled: boolean
  alertBelowC: string
  alertBelowEnabled: boolean
  alertAboveC: string
  alertAboveEnabled: boolean
  criticalTempC: string
  criticalTempEnabled: boolean
  sensorTimeoutSeconds: string
  targetDebounceSeconds: string
}

function toDraft(settings: AlertSettings): AlertDraft {
  return {
    warnBelowC: String(settings.warnBelowC),
    warnBelowEnabled: settings.warnBelowEnabled,
    warnAboveC: String(settings.warnAboveC),
    warnAboveEnabled: settings.warnAboveEnabled,
    alertBelowC: String(settings.alertBelowC),
    alertBelowEnabled: settings.alertBelowEnabled,
    alertAboveC: String(settings.alertAboveC),
    alertAboveEnabled: settings.alertAboveEnabled,
    criticalTempC: String(settings.criticalTempC),
    criticalTempEnabled: settings.criticalTempEnabled,
    sensorTimeoutSeconds: String(settings.sensorTimeoutSeconds),
    targetDebounceSeconds: String(settings.targetDebounceSeconds)
  }
}

function draftsEqual(a: AlertDraft, b: AlertDraft): boolean {
  return (
    a.warnBelowC === b.warnBelowC &&
    a.warnBelowEnabled === b.warnBelowEnabled &&
    a.warnAboveC === b.warnAboveC &&
    a.warnAboveEnabled === b.warnAboveEnabled &&
    a.alertBelowC === b.alertBelowC &&
    a.alertBelowEnabled === b.alertBelowEnabled &&
    a.alertAboveC === b.alertAboveC &&
    a.alertAboveEnabled === b.alertAboveEnabled &&
    a.criticalTempC === b.criticalTempC &&
    a.criticalTempEnabled === b.criticalTempEnabled &&
    a.sensorTimeoutSeconds === b.sensorTimeoutSeconds &&
    a.targetDebounceSeconds === b.targetDebounceSeconds
  )
}

function parseDeviation(raw: string, enabled: boolean, fallback: number, label: string): number {
  if (!enabled && raw.trim() === '') {
    return fallback
  }
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0 || value > 50) {
    throw new Error(`${label} must be between 0.1 and 50 °C.`)
  }
  return value
}

function parseDraft(draft: AlertDraft, fallback: AlertSettings): AlertSettings {
  const warnBelowC = parseDeviation(
    draft.warnBelowC,
    draft.warnBelowEnabled,
    fallback.warnBelowC,
    'Warn below threshold'
  )
  const warnAboveC = parseDeviation(
    draft.warnAboveC,
    draft.warnAboveEnabled,
    fallback.warnAboveC,
    'Warn above threshold'
  )
  const alertBelowC = parseDeviation(
    draft.alertBelowC,
    draft.alertBelowEnabled,
    fallback.alertBelowC,
    'Alert below threshold'
  )
  const alertAboveC = parseDeviation(
    draft.alertAboveC,
    draft.alertAboveEnabled,
    fallback.alertAboveC,
    'Alert above threshold'
  )

  let criticalTempC = fallback.criticalTempC
  if (draft.criticalTempEnabled || draft.criticalTempC.trim() !== '') {
    criticalTempC = Number(draft.criticalTempC)
    if (!Number.isFinite(criticalTempC) || criticalTempC <= 0 || criticalTempC > 150) {
      throw new Error('Critical max temperature must be between 1 and 150 °C.')
    }
  }

  const sensorTimeoutSeconds = Number(draft.sensorTimeoutSeconds)
  if (
    !Number.isInteger(sensorTimeoutSeconds) ||
    sensorTimeoutSeconds < 1 ||
    sensorTimeoutSeconds > 60
  ) {
    throw new Error('Sensor timeout must be a whole number between 1 and 60 seconds.')
  }

  const targetDebounceSeconds = Number(draft.targetDebounceSeconds)
  if (
    !Number.isInteger(targetDebounceSeconds) ||
    targetDebounceSeconds < 1 ||
    targetDebounceSeconds > 30
  ) {
    throw new Error('Target debounce must be a whole number between 1 and 30 seconds.')
  }

  return {
    warnBelowC,
    warnBelowEnabled: draft.warnBelowEnabled,
    warnAboveC,
    warnAboveEnabled: draft.warnAboveEnabled,
    alertBelowC,
    alertBelowEnabled: draft.alertBelowEnabled,
    alertAboveC,
    alertAboveEnabled: draft.alertAboveEnabled,
    criticalTempC,
    criticalTempEnabled: draft.criticalTempEnabled,
    sensorTimeoutSeconds,
    targetDebounceSeconds
  }
}

export const SettingsView: React.FC = () => {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [savedAlerts, setSavedAlerts] = useState<AlertSettings | null>(null)
  const [draft, setDraft] = useState<AlertDraft | null>(null)
  const [system, setSystem] = useState<SystemInfo | null>(null)

  const [saving, setSaving] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [alertNotice, setAlertNotice] = useState<string | null>(null)
  const [alertError, setAlertError] = useState<string | null>(null)

  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [clearingHistory, setClearingHistory] = useState(false)
  const [historyNotice, setHistoryNotice] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getSettings()
      .then((data) => {
        if (!active) return
        setSavedAlerts(data.alerts)
        setDraft(toDraft(data.alerts))
        setSystem(data.system)
      })
      .catch((err) => {
        if (!active) return
        setLoadError((err as Error).message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  const isDirty =
    savedAlerts !== null && draft !== null && !draftsEqual(draft, toDraft(savedAlerts))

  const updateDraft = (patch: Partial<AlertDraft>): void => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
    setAlertNotice(null)
    setAlertError(null)
  }

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!draft || !savedAlerts || saving || resetting) return

    setAlertError(null)
    setAlertNotice(null)

    let parsed: AlertSettings
    try {
      parsed = parseDraft(draft, savedAlerts)
    } catch (err) {
      setAlertError((err as Error).message)
      return
    }

    setSaving(true)
    try {
      const updated = await updateAlertSettings(parsed)
      setSavedAlerts(updated)
      setDraft(toDraft(updated))
      setAlertNotice('Saved')
    } catch (err) {
      setAlertError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleResetDefaults = async (): Promise<void> => {
    if (saving || resetting) return
    setResetting(true)
    setAlertError(null)
    setAlertNotice(null)
    try {
      const defaults = await resetAlertSettings()
      setSavedAlerts(defaults)
      setDraft(toDraft(defaults))
      setAlertNotice('Reset to defaults')
    } catch (err) {
      setAlertError((err as Error).message)
    } finally {
      setResetting(false)
    }
  }

  const handleClearHistory = async (): Promise<void> => {
    if (clearingHistory) return
    setConfirmClearOpen(false)
    setClearingHistory(true)
    setHistoryError(null)
    setHistoryNotice(null)
    try {
      await clearAllSessions()
      setHistoryNotice('All session history cleared.')
    } catch (err) {
      setHistoryError((err as Error).message)
    } finally {
      setClearingHistory(false)
    }
  }

  if (loading) {
    return (
      <div className="panel">
        <h2 className="panel-title">Settings</h2>
        <p className="muted-text">Loading settings...</p>
      </div>
    )
  }

  if (loadError || !draft || !system) {
    return (
      <div className="panel">
        <h2 className="panel-title">Settings</h2>
        <p className="form-error">{loadError ?? 'Failed to load settings.'}</p>
      </div>
    )
  }

  return (
    <div className="settings-stack">
      <form className="panel" onSubmit={handleSave}>
        <h2 className="panel-title">Temperature &amp; Alert Thresholds</h2>

        <div className="settings-rule-list">
          <div className="settings-rule-row">
            <div className="settings-rule-label">
              <span className="level-badge warning">WARN</span>
              <span>Warning</span>
            </div>
            <div className="settings-rule-control">
              <label className="settings-checkbox">
                <input
                  type="checkbox"
                  checked={draft.warnBelowEnabled}
                  onChange={(e) => updateDraft({ warnBelowEnabled: e.target.checked })}
                />
                <span>Below (-)</span>
              </label>
              <input
                className="form-input form-input-sm mono settings-num-input"
                type="number"
                step="0.5"
                min="0.5"
                max="50"
                aria-label="Warn below target degrees Celsius"
                value={draft.warnBelowC}
                onChange={(e) => updateDraft({ warnBelowC: e.target.value })}
              />
              <span className="muted-text">°C</span>
            </div>
            <div className="settings-rule-control">
              <label className="settings-checkbox">
                <input
                  type="checkbox"
                  checked={draft.warnAboveEnabled}
                  onChange={(e) => updateDraft({ warnAboveEnabled: e.target.checked })}
                />
                <span>Above (+)</span>
              </label>
              <input
                className="form-input form-input-sm mono settings-num-input"
                type="number"
                step="0.5"
                min="0.5"
                max="50"
                aria-label="Warn above target degrees Celsius"
                value={draft.warnAboveC}
                onChange={(e) => updateDraft({ warnAboveC: e.target.value })}
              />
              <span className="muted-text">°C</span>
            </div>
          </div>

          <div className="settings-rule-row">
            <div className="settings-rule-label">
              <span className="level-badge orange">ALERT</span>
              <span>Alert</span>
            </div>
            <div className="settings-rule-control">
              <label className="settings-checkbox">
                <input
                  type="checkbox"
                  checked={draft.alertBelowEnabled}
                  onChange={(e) => updateDraft({ alertBelowEnabled: e.target.checked })}
                />
                <span>Below (-)</span>
              </label>
              <input
                className="form-input form-input-sm mono settings-num-input"
                type="number"
                step="0.5"
                min="0.5"
                max="50"
                aria-label="Alert below target degrees Celsius"
                value={draft.alertBelowC}
                onChange={(e) => updateDraft({ alertBelowC: e.target.value })}
              />
              <span className="muted-text">°C</span>
            </div>
            <div className="settings-rule-control">
              <label className="settings-checkbox">
                <input
                  type="checkbox"
                  checked={draft.alertAboveEnabled}
                  onChange={(e) => updateDraft({ alertAboveEnabled: e.target.checked })}
                />
                <span>Above (+)</span>
              </label>
              <input
                className="form-input form-input-sm mono settings-num-input"
                type="number"
                step="0.5"
                min="0.5"
                max="50"
                aria-label="Alert above target degrees Celsius"
                value={draft.alertAboveC}
                onChange={(e) => updateDraft({ alertAboveC: e.target.value })}
              />
              <span className="muted-text">°C</span>
            </div>
          </div>

          <div className="settings-rule-row">
            <div className="settings-rule-label">
              <span className="level-badge red">CRITICAL</span>
              <span>Max Temp</span>
            </div>
            <div className="settings-rule-control">
              <label className="settings-checkbox">
                <input
                  type="checkbox"
                  checked={draft.criticalTempEnabled}
                  onChange={(e) => updateDraft({ criticalTempEnabled: e.target.checked })}
                />
                <span>Enabled</span>
              </label>
              <input
                className="form-input form-input-sm mono settings-num-input"
                type="number"
                step="1"
                min="1"
                max="150"
                aria-label="Critical max temperature degrees Celsius"
                value={draft.criticalTempC}
                onChange={(e) => updateDraft({ criticalTempC: e.target.value })}
              />
              <span className="muted-text">°C</span>
            </div>
          </div>
        </div>

        <div className="settings-timing-grid">
          <div className="form-group">
            <label className="form-label" htmlFor="sensor-timeout-sec">
              Sensor Timeout (seconds)
            </label>
            <input
              id="sensor-timeout-sec"
              className="form-input form-input-sm mono"
              type="number"
              step="1"
              min="1"
              max="60"
              value={draft.sensorTimeoutSeconds}
              onChange={(e) => updateDraft({ sensorTimeoutSeconds: e.target.value })}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="target-debounce-sec">
              Target Debounce (seconds)
            </label>
            <input
              id="target-debounce-sec"
              className="form-input form-input-sm mono"
              type="number"
              step="1"
              min="1"
              max="30"
              value={draft.targetDebounceSeconds}
              onChange={(e) => updateDraft({ targetDebounceSeconds: e.target.value })}
            />
          </div>
        </div>

        <div className="form-actions">
          <div>
            {alertError && <span className="form-error">{alertError}</span>}
            {!alertError && alertNotice && <span className="form-success">{alertNotice}</span>}
          </div>
          <div className="form-actions-buttons">
            <button
              type="button"
              className="btn btn-sm"
              disabled={saving || resetting}
              onClick={() => void handleResetDefaults()}
            >
              {resetting ? 'Resetting...' : 'Reset to Defaults'}
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={!isDirty || saving || resetting}
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </form>

      <div className="panel">
        <h2 className="panel-title">Hardware &amp; Connection Info</h2>
        <div className="settings-info-grid">
          <span className="settings-info-key">Local LAN IP</span>
          <span className="settings-info-val mono">
            {system.lanIps.length > 0 ? system.lanIps.join(', ') : '127.0.0.1'}
          </span>

          <span className="settings-info-key">MQTT Broker</span>
          <span className="settings-info-val mono">Port {system.mqttPort}</span>

          <span className="settings-info-key">MQTT Topics</span>
          <span className="settings-info-val mono">
            {system.mqttTopics.bottom} (Bottom), {system.mqttTopics.top} (Top)
          </span>
        </div>
      </div>

      <div className="panel">
        <h2 className="panel-title">Data Management</h2>
        <div className="settings-danger-row">
          <div>
            <p className="muted-text" style={{ fontSize: 13 }}>
              Delete all recorded brew sessions, telemetry readings, and notifications. Recipes and
              settings are preserved.
            </p>
            {historyError && (
              <p className="form-error" style={{ marginTop: 6 }}>
                {historyError}
              </p>
            )}
            {!historyError && historyNotice && (
              <p className="form-success" style={{ marginTop: 6, marginBottom: 0 }}>
                {historyNotice}
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={clearingHistory}
            onClick={() => setConfirmClearOpen(true)}
          >
            {clearingHistory ? 'Clearing...' : 'Clear All Session History'}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear All Session History"
        message="Delete all recorded brew sessions, telemetry readings, and notifications? This cannot be undone."
        confirmLabel="Clear History"
        danger
        onConfirm={() => void handleClearHistory()}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  )
}
