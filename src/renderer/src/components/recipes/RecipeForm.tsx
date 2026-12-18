import React, { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { createRecipe, deleteRecipe, updateRecipe } from '../../api/client'
import { BrewStage, Recipe, RecipeStepInput } from '../../types'
import { ConfirmDialog } from '../shared/ConfirmDialog'

interface StepDraft {
  key: string
  name: string
  stage: BrewStage
  targetTemperature: string
  durationMinutes: string
}

interface RecipeFormProps {
  recipe: Recipe | null
  onSaved: (saved: Recipe) => void
  onDeleted?: (id: number) => void
  onCancel?: () => void
}

let draftCounter = 0
function nextKey(): string {
  draftCounter += 1
  return `step-${draftCounter}`
}

function buildInitialSteps(recipe: Recipe | null): StepDraft[] {
  if (!recipe) {
    return [
      {
        key: nextKey(),
        name: '',
        stage: 'mash',
        targetTemperature: '65',
        durationMinutes: '30'
      }
    ]
  }

  const sorted = [...recipe.steps].sort((a, b) => a.stepOrder - b.stepOrder)
  return sorted.map((step) => ({
    key: nextKey(),
    name: step.name,
    stage: step.stage ?? 'mash',
    targetTemperature: String(step.targetTemperature),
    durationMinutes: String(step.durationMinutes)
  }))
}

export const RecipeForm: React.FC<RecipeFormProps> = ({ recipe, onSaved, onDeleted, onCancel }) => {
  const [name, setName] = useState(() => recipe?.name ?? '')
  const [description, setDescription] = useState(() => recipe?.description ?? '')
  const [steps, setSteps] = useState<StepDraft[]>(() => buildInitialSteps(recipe))
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  const handleAddStep = (): void => {
    setSteps((prev) => [
      ...prev,
      {
        key: nextKey(),
        name: '',
        stage: 'mash',
        targetTemperature: '65',
        durationMinutes: '15'
      }
    ])
    setSavedNotice(false)
  }

  const handleStepChange = (
    index: number,
    field: keyof Omit<StepDraft, 'key'>,
    val: string
  ): void => {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, [field]: val } : s)))
    setSavedNotice(false)
  }

  const handleMoveStep = (index: number, direction: -1 | 1): void => {
    const target = index + direction
    if (target < 0 || target >= steps.length) return
    setSteps((prev) => {
      const copy = [...prev]
      const [moved] = copy.splice(index, 1)
      copy.splice(target, 0, moved)
      return copy
    })
    setSavedNotice(false)
  }

  const handleRemoveStep = (index: number): void => {
    setSteps((prev) => prev.filter((_, i) => i !== index))
    setSavedNotice(false)
  }

  const validateAndBuildSteps = (): RecipeStepInput[] | null => {
    if (!name.trim()) {
      setError('Recipe name is required.')
      return null
    }
    if (steps.length === 0) {
      setError('At least one mash/brew step is required.')
      return null
    }

    const parsed: RecipeStepInput[] = []
    for (let i = 0; i < steps.length; i++) {
      const draft = steps[i]
      if (!draft.name.trim()) {
        setError(`Step #${i + 1} needs a name.`)
        return null
      }
      const targetTemp = Number(draft.targetTemperature)
      if (!Number.isFinite(targetTemp) || targetTemp < 0 || targetTemp > 100) {
        setError(`Step #${i + 1} target temperature must be between 0 and 100°C.`)
        return null
      }
      const durationMin = Number(draft.durationMinutes)
      if (!Number.isFinite(durationMin) || durationMin < 0) {
        setError(`Step #${i + 1} duration must be 0 or more minutes.`)
        return null
      }
      parsed.push({
        stepOrder: i + 1,
        name: draft.name.trim(),
        stage: draft.stage,
        targetTemperature: targetTemp,
        durationMinutes: Math.round(durationMin)
      })
    }

    return parsed
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    setSavedNotice(false)

    const parsedSteps = validateAndBuildSteps()
    if (!parsedSteps) return

    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        steps: parsedSteps
      }
      const saved = recipe ? await updateRecipe(recipe.id, payload) : await createRecipe(payload)
      setSavedNotice(true)
      onSaved(saved)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!recipe || deleting) return
    setConfirmDeleteOpen(false)
    setDeleting(true)
    setError(null)
    try {
      await deleteRecipe(recipe.id)
      onDeleted?.(recipe.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <form className="panel recipe-form" onSubmit={handleSubmit}>
        <div className="form-header">
          <h2 className="panel-title">{recipe ? `Edit Recipe: ${recipe.name}` : 'New Recipe'}</h2>
          {recipe && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={deleting || saving}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 size={14} />
              <span>{deleting ? 'Deleting...' : 'Delete Recipe'}</span>
            </button>
          )}
        </div>

        <div className="form-grid">
          <div className="form-group">
            <label className="form-label" htmlFor="recipe-name">
              Recipe Name
            </label>
            <input
              id="recipe-name"
              className="form-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setSavedNotice(false)
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="recipe-desc">
              Description (optional)
            </label>
            <textarea
              id="recipe-desc"
              className="form-textarea"
              rows={2}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                setSavedNotice(false)
              }}
            />
          </div>
        </div>

        <div className="steps-section">
          <div className="steps-header">
            <h3 className="section-subtitle">Brew Steps</h3>
            <button type="button" className="btn btn-sm" onClick={handleAddStep}>
              <Plus size={14} />
              <span>Add Step</span>
            </button>
          </div>

          <table className="data-table steps-table">
            <thead>
              <tr>
                <th style={{ width: 44 }}>#</th>
                <th>Step Name</th>
                <th style={{ width: 96 }}>Stage</th>
                <th style={{ width: 120 }}>Target (°C)</th>
                <th style={{ width: 120 }}>Duration (min)</th>
                <th style={{ width: 108 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((step, index) => (
                <tr key={step.key}>
                  <td className="mono">{index + 1}</td>
                  <td>
                    <input
                      className="form-input form-input-sm"
                      type="text"
                      value={step.name}
                      onChange={(e) => handleStepChange(index, 'name', e.target.value)}
                    />
                  </td>
                  <td>
                    <select
                      className="form-select form-input-sm"
                      aria-label={`Step ${index + 1} stage`}
                      value={step.stage}
                      onChange={(e) =>
                        handleStepChange(index, 'stage', e.target.value as BrewStage)
                      }
                    >
                      <option value="mash">Mash</option>
                      <option value="boil">Boil</option>
                      <option value="chill">Chill</option>
                    </select>
                  </td>
                  <td>
                    <input
                      className="form-input form-input-sm mono"
                      type="number"
                      step="0.5"
                      min="0"
                      max="100"
                      value={step.targetTemperature}
                      onChange={(e) => handleStepChange(index, 'targetTemperature', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className="form-input form-input-sm mono"
                      type="number"
                      step="1"
                      min="0"
                      value={step.durationMinutes}
                      onChange={(e) => handleStepChange(index, 'durationMinutes', e.target.value)}
                    />
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        disabled={index === 0}
                        title="Move up"
                        aria-label={`Move step ${index + 1} up`}
                        onClick={() => handleMoveStep(index, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        disabled={index === steps.length - 1}
                        title="Move down"
                        aria-label={`Move step ${index + 1} down`}
                        onClick={() => handleMoveStep(index, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-icon btn-sm"
                        title="Remove step"
                        aria-label={`Remove step ${index + 1}`}
                        onClick={() => handleRemoveStep(index)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="form-actions">
          <div>
            {error && <span className="form-error">{error}</span>}
            {!error && savedNotice && <span className="form-success">Saved</span>}
          </div>
          <div className="form-actions-buttons">
            {onCancel && (
              <button type="button" className="btn" disabled={saving} onClick={onCancel}>
                Cancel
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={saving || deleting}>
              {saving ? 'Saving...' : recipe ? 'Save Changes' : 'Create Recipe'}
            </button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete Recipe"
        message={recipe ? `Delete recipe "${recipe.name}"?` : ''}
        confirmLabel="Delete"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  )
}
