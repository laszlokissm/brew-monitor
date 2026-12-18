import React, { useEffect, useMemo, useState } from 'react'
import { Check, Pause, Play, Square } from 'lucide-react'
import {
  confirmSessionStep,
  getSession,
  getSessionNotifications,
  getSessionTelemetry,
  pauseSession,
  resumeSession,
  stopSession
} from '../../api/client'
import { useBrewWebSocket } from '../../hooks/useBrewWebSocket'
import { BrewSessionState, SessionNotification } from '../../types'
import { formatDurationSeconds, formatTemp } from '../../utils/format'
import { NotesEditor } from '../shared/NotesEditor'
import { NotificationList } from '../shared/NotificationList'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { TemperatureChart, TemperaturePoint } from '../shared/TemperatureChart'

interface ActiveSessionViewProps {
  session: BrewSessionState
}

export const ActiveSessionView: React.FC<ActiveSessionViewProps> = ({ session }) => {
  const { notificationsBySession, dismissSession } = useBrewWebSocket()

  const [historicalTelemetry, setHistoricalTelemetry] = useState<TemperaturePoint[]>([])
  const [historicalNotifications, setHistoricalNotifications] = useState<SessionNotification[]>([])
  const [initialNotes, setInitialNotes] = useState<string>('')
  const [hydratedStartTime, setHydratedStartTime] = useState<number | null>(null)
  const [fallbackStartTime] = useState<number>(
    () => session.timestamp - session.elapsedSeconds * 1000
  )

  const [lastTimestamp, setLastTimestamp] = useState<number>(0)
  const [livePoints, setLivePoints] = useState<TemperaturePoint[]>([])

  const [busyAction, setBusyAction] = useState<boolean>(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pendingStop, setPendingStop] = useState<'completed' | 'aborted' | null>(null)

  if (session.timestamp !== lastTimestamp) {
    setLastTimestamp(session.timestamp)
    setLivePoints((prev) => [
      ...prev,
      {
        timestamp: session.timestamp,
        tempBottom: session.tempBottom,
        tempTop: session.tempTop,
        targetTemperature:
          session.stepState === 'RESTING' ? (session.currentTargetTemperature ?? null) : null
      }
    ])
  }

  useEffect(() => {
    let active = true

    const hydrate = async (): Promise<void> => {
      try {
        const [telemetry, notifications, record] = await Promise.all([
          getSessionTelemetry(session.sessionId),
          getSessionNotifications(session.sessionId),
          getSession(session.sessionId)
        ])
        if (!active) return

        setHistoricalTelemetry(
          telemetry.map((t) => ({
            timestamp: t.timestamp,
            tempBottom: t.tempBottom ?? null,
            tempTop: t.tempTop ?? null,
            targetTemperature: t.targetTemperature ?? null
          }))
        )
        setHistoricalNotifications(notifications)
        setInitialNotes(record.notes ?? '')
        setHydratedStartTime(record.startTime)
      } catch {
        // Live stream continues even if hydration partially fails
      }
    }

    hydrate()
    return () => {
      active = false
    }
  }, [session.sessionId])

  const chartData = useMemo<TemperaturePoint[]>(() => {
    const lastHistoricalTs =
      historicalTelemetry.length > 0
        ? historicalTelemetry[historicalTelemetry.length - 1].timestamp
        : 0
    const newerLivePoints = livePoints.filter((p) => p.timestamp > lastHistoricalTs)
    return [...historicalTelemetry, ...newerLivePoints]
  }, [historicalTelemetry, livePoints])

  const mergedNotifications = useMemo<SessionNotification[]>(() => {
    const wsNotifications = notificationsBySession[session.sessionId] ?? []
    const combined = [...wsNotifications, ...historicalNotifications]
    const seen = new Set<string>()
    const unique: SessionNotification[] = []

    for (const n of combined) {
      const key = `${n.level}|${n.message}|${Math.floor(n.timestamp / 2000)}`
      if (!seen.has(key)) {
        seen.add(key)
        unique.push(n)
      }
    }

    return unique.sort((a, b) => b.timestamp - a.timestamp || (b.id ?? 0) - (a.id ?? 0))
  }, [notificationsBySession, session.sessionId, historicalNotifications])

  const sortedSteps = useMemo(
    () => [...session.recipe.steps].sort((a, b) => a.stepOrder - b.stepOrder),
    [session.recipe.steps]
  )

  const maxTargetTemperature = useMemo(
    () => sortedSteps.reduce((max, step) => Math.max(max, step.targetTemperature), 0),
    [sortedSteps]
  )

  const sessionStartTime = hydratedStartTime ?? fallbackStartTime

  const handlePause = async (): Promise<void> => {
    setBusyAction(true)
    setActionError(null)
    try {
      await pauseSession(session.vesselId)
    } catch (err) {
      setActionError((err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleResume = async (): Promise<void> => {
    setBusyAction(true)
    setActionError(null)
    try {
      await resumeSession(session.vesselId)
    } catch (err) {
      setActionError((err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleConfirmNextStep = async (): Promise<void> => {
    setBusyAction(true)
    setActionError(null)
    try {
      await confirmSessionStep(session.vesselId)
    } catch (err) {
      setActionError((err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleStop = async (status: 'completed' | 'aborted'): Promise<void> => {
    setPendingStop(null)
    setBusyAction(true)
    setActionError(null)
    try {
      await stopSession(session.vesselId, status)
    } catch (err) {
      setActionError((err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const isCompleted = session.status === 'completed'
  const isAllStepsCompleted = isCompleted && session.stepState === 'COMPLETED'
  const stepCardValue = isAllStepsCompleted
    ? 'All steps completed'
    : isCompleted
      ? 'Session completed'
      : (session.currentStepName ?? '--')

  return (
    <div className="monitor-stack">
      <div className="panel session-header">
        <div className="session-header-info">
          <div className="session-title-row">
            <h2 className="panel-title">{session.name}</h2>
          </div>
          <div className="session-meta">
            <span>
              Vessel: <strong className="mono">{session.vesselId}</strong>
            </span>
            <span>·</span>
            <span>
              Recipe: <strong>{session.recipe.name}</strong>
            </span>
          </div>
        </div>

        <div className="session-controls">
          {isCompleted ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => dismissSession(session.vesselId)}
            >
              <Check size={14} />
              <span>Close Session</span>
            </button>
          ) : (
            <>
              {session.stepState === 'WAITING_CONFIRMATION' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction}
                  onClick={handleConfirmNextStep}
                >
                  <Play size={14} />
                  <span>Start Boil</span>
                </button>
              )}
              {session.timerState === 'running' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busyAction}
                  onClick={handlePause}
                >
                  <Pause size={14} />
                  <span>Pause Timer</span>
                </button>
              )}
              {session.timerState === 'paused' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction}
                  onClick={handleResume}
                >
                  <Play size={14} />
                  <span>Resume Timer</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                disabled={busyAction}
                onClick={() => setPendingStop('completed')}
              >
                <Square size={14} />
                <span>Complete</span>
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busyAction}
                onClick={() => setPendingStop('aborted')}
              >
                <span>Abort</span>
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && <p className="form-error">{actionError}</p>}

      <div className="live-cards-grid">
        <div className="panel stat-card">
          <span className="metric-label">Bottom Temp</span>
          {session.tempBottom === null ? (
            <span className="stat-value stat-value-offline">Offline</span>
          ) : (
            <span className="stat-value mono">{formatTemp(session.tempBottom)}</span>
          )}
        </div>

        <div className="panel stat-card">
          <span className="metric-label">Top Temp</span>
          {session.tempTop === null ? (
            <span className="stat-value stat-value-offline">Offline</span>
          ) : (
            <span className="stat-value mono">{formatTemp(session.tempTop)}</span>
          )}
        </div>

        <div className="panel stat-card">
          <span className="metric-label">Target Temp</span>
          <span className="stat-value mono">{formatTemp(session.currentTargetTemperature)}</span>
        </div>

        <div className="panel stat-card">
          <span className="metric-label">
            {isCompleted
              ? 'Current Step'
              : `Step ${session.currentStepIndex + 1} of ${sortedSteps.length}`}
          </span>
          <span className="stat-value stat-value-step" title={stepCardValue}>
            {stepCardValue}
          </span>
        </div>

        <div className="panel stat-card">
          <span className="metric-label">Step Timer</span>
          <span className="stat-value mono">
            {isCompleted ||
            session.stepState === 'RAMPING' ||
            session.stepState === 'WAITING_CONFIRMATION'
              ? '--'
              : formatDurationSeconds(session.stepRemainingSeconds)}
          </span>
        </div>

        <div className="panel stat-card">
          <span className="metric-label">Elapsed</span>
          <span className="stat-value mono">{formatDurationSeconds(session.elapsedSeconds)}</span>
        </div>
      </div>

      <div className="monitor-chart-row">
        <div className="panel">
          <h3 className="panel-title">Live Temperature</h3>
          <TemperatureChart
            data={chartData}
            startTime={sessionStartTime}
            mode="live"
            isEnded={isCompleted}
            maxTargetTemperature={maxTargetTemperature}
            height={290}
          />
        </div>

        <div className="panel">
          <h3 className="panel-title">Notifications</h3>
          <NotificationList notifications={mergedNotifications} maxHeight={340} />
        </div>
      </div>

      <div className="monitor-bottom-grid">
        <div className="panel">
          <h3 className="panel-title">Recipe Steps</h3>
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 36 }}>#</th>
                <th>Step</th>
                <th style={{ width: 68 }}>Stage</th>
                <th style={{ width: 84 }}>Target</th>
                <th style={{ width: 88 }}>Duration</th>
              </tr>
            </thead>
            <tbody>
              {sortedSteps.map((step, index) => (
                <tr key={step.id ?? step.stepOrder}>
                  <td className="mono">{index + 1}</td>
                  <td>{step.name}</td>
                  <td className="step-stage">{step.stage ?? 'mash'}</td>
                  <td className="mono">{step.targetTemperature} °C</td>
                  <td className="mono">{step.durationMinutes} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <NotesEditor
          sessionId={session.sessionId}
          initialNotes={initialNotes}
          onSaved={setInitialNotes}
        />
      </div>

      <ConfirmDialog
        open={pendingStop !== null}
        title={pendingStop === 'aborted' ? 'Abort Session' : 'Complete Session'}
        message={
          pendingStop
            ? `Are you sure you want to ${pendingStop === 'aborted' ? 'abort' : 'complete'} "${session.name}"?`
            : ''
        }
        confirmLabel={pendingStop === 'aborted' ? 'Abort' : 'Complete'}
        danger={pendingStop === 'aborted'}
        onConfirm={() => {
          if (pendingStop) void handleStop(pendingStop)
        }}
        onCancel={() => setPendingStop(null)}
      />
    </div>
  )
}
