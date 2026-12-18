import { createContext } from 'react'
import { BrewSessionState, NotificationLevel, SessionNotification } from '../types'

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

export interface BrewWebSocketContextValue {
  connectionStatus: ConnectionStatus
  isConnected: boolean
  activeSessions: Record<string, BrewSessionState>
  notificationsBySession: Record<number, SessionNotification[]>
  latestWarningBySession: Record<number, NotificationLevel | null>
  reconnect: () => void
  dismissSession: (vesselId: string) => void
}

export const BrewWebSocketContext = createContext<BrewWebSocketContextValue | null>(null)
