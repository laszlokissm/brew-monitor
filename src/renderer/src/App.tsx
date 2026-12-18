import React, { useState } from 'react'
import { Settings } from 'lucide-react'
import { BrewWebSocketProvider } from './context/BrewWebSocketContext'
import { useBrewWebSocket } from './hooks/useBrewWebSocket'
import { SettingsView } from './components/settings/SettingsView'
import { RecipesView } from './components/recipes/RecipesView'
import { NewSessionForm } from './components/monitor/NewSessionForm'
import { ActiveSessionView } from './components/monitor/ActiveSessionView'
import { HistoryView } from './components/history/HistoryView'

type AppTab = 'monitor' | 'recipes' | 'history' | 'settings'

function AppShell(): React.JSX.Element {
  const { activeSessions, latestWarningBySession } = useBrewWebSocket()

  const [activeTab, setActiveTab] = useState<AppTab>('monitor')
  const [selectedVesselId, setSelectedVesselId] = useState<string | null>(null)
  const [showNewSession, setShowNewSession] = useState<boolean>(false)

  const sessionList = Object.values(activeSessions)
  const effectiveSelectedVessel =
    selectedVesselId && activeSessions[selectedVesselId]
      ? selectedVesselId
      : (sessionList[0]?.vesselId ?? null)

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <span className="app-title">Brew Monitor</span>
          <nav className="topbar-nav" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'monitor' ? 'active' : ''}`}
              onClick={() => setActiveTab('monitor')}
            >
              Monitor
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'recipes' ? 'active' : ''}`}
              onClick={() => setActiveTab('recipes')}
            >
              Recipes
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              History
            </button>
          </nav>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className={`btn btn-icon ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
            title="Settings"
            aria-label="Settings"
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      {activeTab === 'monitor' && (
        <div className="subbar">
          <div className="subbar-tabs">
            {sessionList.length === 0 ? (
              <span className="session-tab-empty">No active sessions</span>
            ) : (
              sessionList.map((session) => {
                const warnLevel = latestWarningBySession[session.sessionId]
                const isCompleted = session.status === 'completed'
                const isSelected = !showNewSession && effectiveSelectedVessel === session.vesselId
                return (
                  <button
                    key={session.vesselId}
                    type="button"
                    className={`session-tab ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      setShowNewSession(false)
                      setSelectedVesselId(session.vesselId)
                    }}
                  >
                    {isCompleted ? (
                      <span className="done-dot" />
                    ) : (
                      warnLevel && <span className={`warning-dot ${warnLevel}`} />
                    )}
                    <span>
                      {session.name} ({session.vesselId}){isCompleted ? ' · Done' : ''}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowNewSession(true)}
          >
            + New Session
          </button>
        </div>
      )}

      <main className="main-content">
        {activeTab === 'monitor' &&
          (showNewSession ? (
            <NewSessionForm
              onStarted={(created) => {
                setShowNewSession(false)
                setSelectedVesselId(created.vesselId)
              }}
              onCancel={() => setShowNewSession(false)}
            />
          ) : effectiveSelectedVessel ? (
            <ActiveSessionView
              key={activeSessions[effectiveSelectedVessel].sessionId}
              session={activeSessions[effectiveSelectedVessel]}
            />
          ) : null)}

        {activeTab === 'recipes' && <RecipesView />}

        {activeTab === 'history' && <HistoryView />}

        {activeTab === 'settings' && <SettingsView />}
      </main>
    </div>
  )
}

function App(): React.JSX.Element {
  return (
    <BrewWebSocketProvider>
      <AppShell />
    </BrewWebSocketProvider>
  )
}

export default App
