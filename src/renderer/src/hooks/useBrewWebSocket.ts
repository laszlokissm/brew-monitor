import { useContext } from 'react'
import { BrewWebSocketContext, BrewWebSocketContextValue } from '../context/BrewWebSocketContextDef'

export function useBrewWebSocket(): BrewWebSocketContextValue {
  const context = useContext(BrewWebSocketContext)
  if (!context) {
    throw new Error('useBrewWebSocket must be used within a BrewWebSocketProvider')
  }
  return context
}
