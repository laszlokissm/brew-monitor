import React, { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { getOnlineVessels, getRecipes, startSession } from '../../api/client'
import { BrewSessionState, OnlineVessel, Recipe } from '../../types'
import { formatTemp } from '../../utils/format'

interface NewSessionFormProps {
  onStarted: (session: BrewSessionState) => void
  onCancel?: () => void
}

const MANUAL_OPTION = '__manual__'

export const NewSessionForm: React.FC<NewSessionFormProps> = ({ onStarted, onCancel }) => {
  const [vessels, setVessels] = useState<OnlineVessel[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [vesselSelection, setVesselSelection] = useState<string>('')
  const [manualVesselId, setManualVesselId] = useState<string>('kettle-1')
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>('')
  const [sessionName, setSessionName] = useState<string>('')

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const applyVesselDefault = useCallback((vesselList: OnlineVessel[]): void => {
    setVesselSelection((prev) => {
      if (prev) return prev
      const firstReady = vesselList.find((v) => v.ready && !v.hasActiveSession)
      if (firstReady) return firstReady.vesselId
      if (vesselList.length > 0) return vesselList[0].vesselId
      return MANUAL_OPTION
    })
  }, [])

  const refreshVessels = useCallback(async (): Promise<void> => {
    setRefreshing(true)
    try {
      const list = await getOnlineVessels()
      setVessels(list)
      applyVesselDefault(list)
    } catch {
      // Keep existing list on transient poll error
    } finally {
      setRefreshing(false)
    }
  }, [applyVesselDefault])

  useEffect(() => {
    let active = true
    const loadInitial = async (): Promise<void> => {
      setLoading(true)
      try {
        const [vesselList, recipeList] = await Promise.all([getOnlineVessels(), getRecipes()])
        if (!active) return
        setVessels(vesselList)
        setRecipes(recipeList)
        applyVesselDefault(vesselList)
        if (recipeList.length > 0) {
          setSelectedRecipeId(String(recipeList[0].id))
        }
      } catch (err) {
        if (!active) return
        setError((err as Error).message)
      } finally {
        if (active) setLoading(false)
      }
    }

    loadInitial()
    const interval = setInterval(() => {
      getOnlineVessels()
        .then((list) => {
          if (!active) return
          setVessels(list)
          applyVesselDefault(list)
        })
        .catch(() => {})
    }, 3000)

    return () => {
      active = false
      clearInterval(interval)
    }
  }, [applyVesselDefault])

  const effectiveVesselId = vesselSelection === MANUAL_OPTION ? manualVesselId : vesselSelection

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)

    if (!sessionName.trim()) {
      setError('Session name is required.')
      return
    }
    if (!effectiveVesselId.trim()) {
      setError('Vessel ID is required.')
      return
    }
    if (!selectedRecipeId) {
      setError('Please select a recipe.')
      return
    }

    setSubmitting(true)
    try {
      const created = await startSession({
        name: sessionName.trim(),
        vesselId: effectiveVesselId.trim(),
        recipeId: Number(selectedRecipeId)
      })
      onStarted(created)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="panel new-session-panel" onSubmit={handleSubmit}>
      <h2 className="panel-title">Start New Brew Session</h2>

      {loading ? (
        <p className="muted-text">Loading recipes and online vessels...</p>
      ) : (
        <div className="form-grid">
          <div className="form-group">
            <label className="form-label" htmlFor="session-name">
              Session Name
            </label>
            <input
              id="session-name"
              className="form-input"
              type="text"
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="session-vessel">
              Vessel
            </label>
            <div className="vessel-row">
              <select
                id="session-vessel"
                className="form-select"
                value={vesselSelection}
                onChange={(e) => setVesselSelection(e.target.value)}
              >
                {vessels.map((v) => {
                  const statusLabel = v.hasActiveSession
                    ? 'In use (active session)'
                    : v.ready
                      ? `Ready (${formatTemp(v.tempBottom)} / ${formatTemp(v.tempTop)})`
                      : 'Sensors incomplete'
                  return (
                    <option key={v.vesselId} value={v.vesselId} disabled={v.hasActiveSession}>
                      {v.vesselId} — {statusLabel}
                    </option>
                  )
                })}
                <option value={MANUAL_OPTION}>Manual vessel ID...</option>
              </select>
              <button
                type="button"
                className="btn"
                disabled={refreshing}
                title="Refresh online vessels"
                onClick={refreshVessels}
              >
                <RefreshCw size={14} />
                <span>Refresh</span>
              </button>
            </div>
            {vesselSelection === MANUAL_OPTION && (
              <input
                className="form-input"
                type="text"
                value={manualVesselId}
                onChange={(e) => setManualVesselId(e.target.value)}
                style={{ marginTop: 6 }}
              />
            )}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="session-recipe">
              Recipe
            </label>
            {recipes.length === 0 ? (
              <p className="form-error">
                No recipes found. Create a recipe in the Recipes tab before starting a session.
              </p>
            ) : (
              <select
                id="session-recipe"
                className="form-select"
                value={selectedRecipeId}
                onChange={(e) => setSelectedRecipeId(e.target.value)}
              >
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.steps.length} {r.steps.length === 1 ? 'step' : 'steps'})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      <div className="form-actions">
        <div>{error && <span className="form-error">{error}</span>}</div>
        <div className="form-actions-buttons">
          {onCancel && (
            <button type="button" className="btn" disabled={submitting} onClick={onCancel}>
              Cancel
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || submitting || recipes.length === 0}
          >
            {submitting ? 'Starting...' : 'Start Session'}
          </button>
        </div>
      </div>
    </form>
  )
}
