import React, { useState } from 'react'
import { updateSessionNotes } from '../../api/client'

interface NotesEditorProps {
  sessionId: number
  initialNotes?: string
  onSaved?: (notes: string) => void
}

export const NotesEditor: React.FC<NotesEditorProps> = ({ sessionId, initialNotes, onSaved }) => {
  const [prevSessionId, setPrevSessionId] = useState(sessionId)
  const [prevInitialNotes, setPrevInitialNotes] = useState(initialNotes)
  const [notes, setNotes] = useState(initialNotes ?? '')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (sessionId !== prevSessionId) {
    setPrevSessionId(sessionId)
    setPrevInitialNotes(initialNotes)
    setNotes(initialNotes ?? '')
    setSavedAt(null)
    setError(null)
  } else if (initialNotes !== prevInitialNotes) {
    setPrevInitialNotes(initialNotes)
    setNotes(initialNotes ?? '')
  }

  const isDirty = notes !== (initialNotes ?? '')

  const handleSave = async (): Promise<void> => {
    if (!isDirty || saving) return
    setSaving(true)
    setError(null)
    try {
      await updateSessionNotes(sessionId, notes)
      setSavedAt(Date.now())
      onSaved?.(notes)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="panel notes-editor">
      <h3 className="panel-title">Brewer&apos;s Notes</h3>
      <textarea
        className="form-textarea"
        rows={4}
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          setSavedAt(null)
        }}
      />
      <div className="notes-footer">
        <div>
          {error && <span className="form-error">{error}</span>}
          {!error && savedAt && <span className="form-success">Saved</span>}
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!isDirty || saving}
          onClick={handleSave}
        >
          {saving ? 'Saving...' : 'Save Notes'}
        </button>
      </div>
    </div>
  )
}
