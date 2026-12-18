import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Download, Trash2 } from 'lucide-react'
import {
  deleteSession,
  getExportSessionUrl,
  getSessionNotifications,
  getSessionTelemetry,
  updateSessionName
} from '../../api/client'
import { SessionNotification, SessionRecord } from '../../types'
import { formatDateTime, formatDurationSeconds } from '../../utils/format'
import { NotesEditor } from '../shared/NotesEditor'
import { NotificationList } from '../shared/NotificationList'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { TemperatureChart, TemperaturePoint } from '../shared/TemperatureChart'

interface SessionDetailViewProps {
  session: SessionRecord
  onBack: () => void
  onDeleted: (id: number) => void
  onNotesUpdated: (id: number, notes: string) => void
  onNameUpdated: (id: number, name: string) => void
}

export const SessionDetailView: React.FC<SessionDetailViewProps> = ({
  session,
  onBack,
  onDeleted,
  onNotesUpdated,
  onNameUpdated
}) => {
  const [telemetry, setTelemetry] = useState<TemperaturePoint[]>([])
  const [notifications, setNotifications] = useState<SessionNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(session.name)
  const [savingName, setSavingName] = useState(false)
  const cancelRenameRef = useRef(false)

  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      setLoading(true)
      setError(null)
      try {
        const [telemetryRows, notificationRows] = await Promise.all([
          getSessionTelemetry(session.id),
          getSessionNotifications(session.id)
        ])
        if (!active) return
        setTelemetry(
          telemetryRows.map((t) => ({
            timestamp: t.timestamp,
            tempBottom: t.tempBottom ?? null,
            tempTop: t.tempTop ?? null,
            targetTemperature: t.targetTemperature ?? null
          }))
        )
        setNotifications(
          notificationRows.sort((a, b) => b.timestamp - a.timestamp || (b.id ?? 0) - (a.id ?? 0))
        )
      } catch (err) {
        if (!active) return
        setError((err as Error).message)
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [session.id])

  const sortedSteps = useMemo(
    () => [...session.recipeSnapshot.steps].sort((a, b) => a.stepOrder - b.stepOrder),
    [session.recipeSnapshot.steps]
  )

  const maxTargetTemperature = useMemo(
    () => sortedSteps.reduce((max, s) => Math.max(max, s.targetTemperature), 0),
    [sortedSteps]
  )

  const durationSeconds = useMemo(() => {
    if (session.endTime != null) {
      return Math.max(0, Math.floor((session.endTime - session.startTime) / 1000))
    }
    if (telemetry.length > 0) {
      return Math.max(
        0,
        Math.floor((telemetry[telemetry.length - 1].timestamp - session.startTime) / 1000)
      )
    }
    return null
  }, [session.endTime, session.startTime, telemetry])

  const handleExport = (): void => {
    window.location.assign(getExportSessionUrl(session.id))
  }

  const handleDelete = async (): Promise<void> => {
    if (deleting) return
    setConfirmDeleteOpen(false)
    setDeleting(true)
    setError(null)
    try {
      await deleteSession(session.id)
      onDeleted(session.id)
    } catch (err) {
      setError((err as Error).message)
      setDeleting(false)
    }
  }

  const startEditingName = (): void => {
    cancelRenameRef.current = false
    setNameDraft(session.name)
    setEditingName(true)
  }

  const commitRename = async (): Promise<void> => {
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false
      setEditingName(false)
      return
    }
    const trimmed = nameDraft.trim()
    setEditingName(false)
    if (!trimmed || trimmed === session.name) {
      return
    }
    setSavingName(true)
    setError(null)
    try {
      await updateSessionName(session.id, trimmed)
      onNameUpdated(session.id, trimmed)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSavingName(false)
    }
  }

  return (
    <div className="monitor-stack">
      <div className="panel session-header">
        <div className="back-title-group">
          <button type="button" className="btn btn-sm" onClick={onBack}>
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
          <div className="session-title-row">
            {editingName ? (
              <input
                type="text"
                className="form-input session-title-input"
                value={nameDraft}
                autoFocus
                aria-label="Session name"
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={() => void commitRename()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur()
                  } else if (e.key === 'Escape') {
                    cancelRenameRef.current = true
                    setEditingName(false)
                  }
                }}
              />
            ) : (
              <h2
                className="panel-title session-title-editable"
                title="Click to rename"
                onClick={() => {
                  if (!savingName) startEditingName()
                }}
              >
                {session.name}
              </h2>
            )}
            <span className={`session-status ${session.status}`}>{session.status}</span>
          </div>
        </div>

        <div className="session-controls">
          <button type="button" className="btn btn-sm" onClick={handleExport}>
            <Download size={14} />
            <span>Export .brewsession</span>
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={deleting}
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <Trash2 size={14} />
            <span>{deleting ? 'Deleting...' : 'Delete'}</span>
          </button>
        </div>
      </div>

      {error && <p className="form-error">{error}</p>}

      <div className="history-cards-grid">
        <div className="panel stat-card">
          <span className="metric-label">Duration</span>
          <span className="stat-value mono">
            {durationSeconds !== null ? formatDurationSeconds(durationSeconds) : '--'}
          </span>
        </div>

        <div className="panel stat-card stat-card-pairs">
          <div className="stat-pair">
            <span className="metric-label">Started</span>
            <span className="stat-pair-value mono">{formatDateTime(session.startTime)}</span>
          </div>
          <div className="stat-pair">
            <span className="metric-label">Ended</span>
            <span className="stat-pair-value mono">{formatDateTime(session.endTime)}</span>
          </div>
        </div>

        <div className="panel stat-card stat-card-pairs">
          <div className="stat-pair">
            <span className="metric-label">Recipe</span>
            <span className="stat-pair-value" title={session.recipeSnapshot.name}>
              {session.recipeSnapshot.name}
            </span>
          </div>
          <div className="stat-pair">
            <span className="metric-label">Vessel</span>
            <span className="stat-pair-value mono">{session.vesselId}</span>
          </div>
        </div>
      </div>

      <div className="monitor-chart-row">
        <div className="panel">
          <h3 className="panel-title">Temperature History</h3>
          <TemperatureChart
            data={telemetry}
            startTime={session.startTime}
            mode="history"
            maxTargetTemperature={maxTargetTemperature}
            height={290}
            emptyMessage={loading ? 'Loading telemetry...' : 'No telemetry recorded.'}
          />
        </div>

        <div className="panel">
          <h3 className="panel-title">Notifications</h3>
          <NotificationList
            notifications={notifications}
            maxHeight={340}
            emptyMessage={loading ? 'Loading notifications...' : 'No notifications recorded.'}
          />
        </div>
      </div>

      <div className="monitor-bottom-grid">
        <div className="panel">
          <h3 className="panel-title">Recipe Snapshot</h3>
          {sortedSteps.length === 0 ? (
            <p className="muted-text">No recipe steps recorded.</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>#</th>
                  <th>Step</th>
                  <th style={{ width: 72 }}>Stage</th>
                  <th style={{ width: 96 }}>Target</th>
                  <th style={{ width: 100 }}>Duration</th>
                </tr>
              </thead>
              <tbody>
                {sortedSteps.map((step, index) => (
                  <tr key={step.id ?? `${step.stepOrder}-${index}`}>
                    <td className="mono">{index + 1}</td>
                    <td>{step.name}</td>
                    <td className="step-stage">{step.stage ?? 'mash'}</td>
                    <td className="mono">{step.targetTemperature} °C</td>
                    <td className="mono">{step.durationMinutes} min</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <NotesEditor
          sessionId={session.id}
          initialNotes={session.notes}
          onSaved={(notes) => onNotesUpdated(session.id, notes)}
        />
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete Session"
        message={`Delete session "${session.name}"? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </div>
  )
}
