import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, Trash2, Upload } from 'lucide-react'
import { deleteSession, getExportSessionUrl, getSessions, importSession } from '../../api/client'
import { SessionRecord } from '../../types'
import { formatDateTime, formatDurationSeconds } from '../../utils/format'
import { SessionDetailView } from './SessionDetailView'
import { ConfirmDialog } from '../shared/ConfirmDialog'

export const HistoryView: React.FC = () => {
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null)
  const [importing, setImporting] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<SessionRecord | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const refreshSessions = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const list = await getSessions()
      setSessions(list)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    getSessions()
      .then((list) => {
        if (!active) return
        setSessions(list)
      })
      .catch((err) => {
        if (!active) return
        setError((err as Error).message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setImporting(true)
    setError(null)
    setNotice(null)
    try {
      const result = await importSession(file)
      await refreshSessions()
      setNotice(`Imported session #${result.sessionId}`)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setImporting(false)
    }
  }

  const handleExport = (e: React.MouseEvent, id: number): void => {
    e.stopPropagation()
    window.location.assign(getExportSessionUrl(id))
  }

  const handleDeleteRow = (e: React.MouseEvent, session: SessionRecord): void => {
    e.stopPropagation()
    setPendingDelete(session)
  }

  const confirmDeleteRow = async (): Promise<void> => {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    setError(null)
    setNotice(null)
    try {
      await deleteSession(target.id)
      setSessions((prev) => prev.filter((s) => s.id !== target.id))
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleDeletedFromDetail = (id: number): void => {
    setSessions((prev) => prev.filter((s) => s.id !== id))
    setSelectedSessionId(null)
    setNotice('Session deleted.')
  }

  const handleNotesUpdated = (id: number, notes: string): void => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, notes } : s)))
  }

  const handleNameUpdated = (id: number, name: string): void => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)))
  }

  const selectedSession =
    selectedSessionId !== null ? (sessions.find((s) => s.id === selectedSessionId) ?? null) : null

  if (selectedSession) {
    return (
      <SessionDetailView
        session={selectedSession}
        onBack={() => setSelectedSessionId(null)}
        onDeleted={handleDeletedFromDetail}
        onNotesUpdated={handleNotesUpdated}
        onNameUpdated={handleNameUpdated}
      />
    )
  }

  return (
    <div className="panel">
      <div className="history-header">
        <h2 className="panel-title">Session History ({sessions.length})</h2>
        <div className="history-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => {
              setNotice(null)
              refreshSessions()
            }}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".brewsession"
            onChange={handleImportFile}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>{importing ? 'Importing...' : 'Import .brewsession'}</span>
          </button>
        </div>
      </div>

      {error && (
        <p className="form-error" style={{ marginBottom: 10 }}>
          {error}
        </p>
      )}
      {!error && notice && (
        <p className="form-success" style={{ marginBottom: 10 }}>
          {notice}
        </p>
      )}

      {loading ? (
        <p className="muted-text">Loading sessions...</p>
      ) : sessions.length === 0 ? (
        <p className="muted-text">
          No recorded brew sessions yet. Start a session in Monitor or import a .brewsession file.
        </p>
      ) : (
        <table className="data-table history-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Recipe</th>
              <th style={{ width: 110 }}>Vessel</th>
              <th style={{ width: 150 }}>Started</th>
              <th style={{ width: 96 }}>Duration</th>
              <th style={{ width: 104 }}>Status</th>
              <th style={{ width: 88 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((session) => {
              const durationSeconds =
                session.endTime != null
                  ? Math.max(0, Math.floor((session.endTime - session.startTime) / 1000))
                  : null
              return (
                <tr key={session.id} onClick={() => setSelectedSessionId(session.id)}>
                  <td>
                    <strong>{session.name}</strong>
                  </td>
                  <td>{session.recipeSnapshot.name}</td>
                  <td className="mono">{session.vesselId}</td>
                  <td className="mono">{formatDateTime(session.startTime)}</td>
                  <td className="mono">
                    {durationSeconds !== null ? formatDurationSeconds(durationSeconds) : '--'}
                  </td>
                  <td>
                    <span className={`session-status ${session.status}`}>{session.status}</span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        title="Export .brewsession"
                        aria-label={`Export ${session.name}`}
                        onClick={(e) => handleExport(e, session.id)}
                      >
                        <Download size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        title="Delete session"
                        aria-label={`Delete ${session.name}`}
                        onClick={(e) => handleDeleteRow(e, session)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete Session"
        message={
          pendingDelete ? `Delete session "${pendingDelete.name}"? This cannot be undone.` : ''
        }
        confirmLabel="Delete"
        danger
        onConfirm={() => void confirmDeleteRow()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}
