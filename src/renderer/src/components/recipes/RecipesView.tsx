import React, { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { getRecipes } from '../../api/client'
import { Recipe } from '../../types'
import { RecipeForm } from './RecipeForm'

type Selection = number | 'new' | null

export const RecipesView: React.FC = () => {
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection>(null)

  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      setLoading(true)
      setError(null)
      try {
        const list = await getRecipes()
        if (!active) return
        setRecipes(list)
        if (list.length > 0) {
          setSelection((prev) => (prev === null ? list[0].id : prev))
        }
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
  }, [])

  const selectedRecipe =
    typeof selection === 'number' ? (recipes.find((r) => r.id === selection) ?? null) : null

  const handleSaved = (saved: Recipe): void => {
    setRecipes((prev) => {
      const exists = prev.some((r) => r.id === saved.id)
      return exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev]
    })
    setSelection(saved.id)
  }

  const handleDeleted = (deletedId: number): void => {
    const remaining = recipes.filter((r) => r.id !== deletedId)
    setRecipes(remaining)
    setSelection(remaining[0]?.id ?? null)
  }

  return (
    <div className="split-layout">
      <aside className="panel master-pane">
        <div className="master-header">
          <h2 className="panel-title">Recipes</h2>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setSelection('new')}
          >
            <Plus size={14} />
            <span>New</span>
          </button>
        </div>

        <div className="master-list">
          {loading && <p className="muted-text">Loading recipes...</p>}
          {!loading && error && <p className="form-error">{error}</p>}
          {!loading && !error && recipes.length === 0 && (
            <p className="muted-text">No recipes yet. Create one to start brewing.</p>
          )}
          {!loading &&
            !error &&
            recipes.map((recipe) => {
              const totalMinutes = recipe.steps.reduce((sum, s) => sum + s.durationMinutes, 0)
              const isSelected = selection === recipe.id
              return (
                <button
                  key={recipe.id}
                  type="button"
                  className={`master-item ${isSelected ? 'active' : ''}`}
                  onClick={() => setSelection(recipe.id)}
                >
                  <span className="master-item-name">{recipe.name}</span>
                  <span className="master-item-meta">
                    {recipe.steps.length} {recipe.steps.length === 1 ? 'step' : 'steps'} ·{' '}
                    {totalMinutes} min
                  </span>
                </button>
              )
            })}
        </div>
      </aside>

      <section className="detail-pane">
        {selection === 'new' ? (
          <RecipeForm
            key="new"
            recipe={null}
            onSaved={handleSaved}
            onCancel={() => setSelection(recipes[0]?.id ?? null)}
          />
        ) : selectedRecipe ? (
          <RecipeForm
            key={selectedRecipe.id}
            recipe={selectedRecipe}
            onSaved={handleSaved}
            onDeleted={handleDeleted}
          />
        ) : (
          <div className="panel">
            <h2 className="panel-title">No Recipe Selected</h2>
            <p className="muted-text">
              Select a recipe from the list or click &quot;+ New&quot; to create one.
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
