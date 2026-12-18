import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  BrewSessionState,
  NotificationLevel,
  SessionNotification,
  SessionStatus,
  WsMessage
} from '../types'
import {
  BrewWebSocketContext,
  BrewWebSocketContextValue,
  ConnectionStatus
} from './BrewWebSocketContextDef'

const WS_URL = 'ws://127.0.0.1:3001'
const RECONNECT_DELAY_MS = 2500

const WARNING_LEVELS: ReadonlySet<NotificationLevel> = new Set([
  'warning',
  'orange',
  'red',
  'error'
])

export const BrewWebSocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting')
  const [activeSessions, setActiveSessions] = useState<Record<string, BrewSessionState>>({})
  const [notificationsBySession, setNotificationsBySession] = useState<
    Record<number, SessionNotification[]>
  >({})
  const [latestWarningBySession, setLatestWarningBySession] = useState<
    Record<number, NotificationLevel | null>
  >({})

  const socketRef = useRef<WebSocket | null>(null)
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isUnmountedRef = useRef(false)
  const connectFnRef = useRef<() => void>(() => {})

  const handleWsMessage = useCallback((msg: WsMessage): void => {
    switch (msg.type) {
      case 'INIT_STATE': {
        const payload = msg.payload as { activeSessions?: BrewSessionState[] }
        setActiveSessions((prev) => {
          const map: Record<string, BrewSessionState> = {}
          for (const [vesselId, session] of Object.entries(prev)) {
            if (session.status === 'completed') {
              map[vesselId] = session
            }
          }
          for (const session of payload?.activeSessions ?? []) {
            map[session.vesselId] = session
          }
          return map
        })
        break
      }

      case 'SESSION_STATE_UPDATE': {
        const state = msg.payload as BrewSessionState
        setActiveSessions((prev) => ({
          ...prev,
          [state.vesselId]: state
        }))
        break
      }

      case 'SESSION_STOPPED': {
        const payload = msg.payload as {
          sessionId: number
          vesselId: string
          status: SessionStatus
        }
        if (payload.status === 'completed') {
          setActiveSessions((prev) => {
            const existing = prev[payload.vesselId]
            if (!existing) return prev
            return {
              ...prev,
              [payload.vesselId]: {
                ...existing,
                status: 'completed'
              }
            }
          })
        } else {
          setActiveSessions((prev) => {
            const next = { ...prev }
            delete next[payload.vesselId]
            return next
          })
        }
        setLatestWarningBySession((prev) => {
          const next = { ...prev }
          delete next[payload.sessionId]
          return next
        })
        break
      }

      case 'SESSION_NOTIFICATION': {
        const raw = msg.payload as SessionNotification
        const notification: SessionNotification = {
          ...raw,
          timestamp: raw.timestamp ?? Date.now()
        }

        setNotificationsBySession((prev) => {
          const existing = prev[notification.sessionId] ?? []
          return {
            ...prev,
            [notification.sessionId]: [notification, ...existing].slice(0, 50)
          }
        })

        if (WARNING_LEVELS.has(notification.level)) {
          setLatestWarningBySession((prev) => ({
            ...prev,
            [notification.sessionId]: notification.level
          }))
        } else if (
          notification.level === 'info' &&
          notification.message === 'Sensors reconnected'
        ) {
          setLatestWarningBySession((prev) =>
            prev[notification.sessionId] === 'error'
              ? { ...prev, [notification.sessionId]: null }
              : prev
          )
        }
        break
      }

      default:
        console.warn('[BrewWS] Unknown message type:', (msg as { type: string }).type)
    }
  }, [])

  const connect = useCallback(() => {
    if (isUnmountedRef.current) return

    if (socketRef.current) {
      socketRef.current.onopen = null
      socketRef.current.onclose = null
      socketRef.current.onerror = null
      socketRef.current.onmessage = null
      socketRef.current.close()
      socketRef.current = null
    }

    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current)
      reconnectTimeoutRef.current = null
    }

    try {
      const ws = new WebSocket(WS_URL)
      socketRef.current = ws

      ws.onopen = () => {
        if (isUnmountedRef.current) return
        setConnectionStatus('connected')
        console.log(`[BrewWS] Connected to ${WS_URL}`)
      }

      ws.onclose = () => {
        if (isUnmountedRef.current) return
        setConnectionStatus('disconnected')
        console.log(`[BrewWS] Disconnected, scheduling reconnect in ${RECONNECT_DELAY_MS}ms...`)
        reconnectTimeoutRef.current = setTimeout(() => {
          connectFnRef.current()
        }, RECONNECT_DELAY_MS)
      }

      ws.onerror = (err) => {
        if (isUnmountedRef.current) return
        console.error('[BrewWS] WebSocket error:', err)
        setConnectionStatus('error')
      }

      ws.onmessage = (event: MessageEvent<string>) => {
        if (isUnmountedRef.current) return
        try {
          const message = JSON.parse(event.data) as WsMessage
          handleWsMessage(message)
        } catch (parseError) {
          console.error('[BrewWS] Failed to parse message:', event.data, parseError)
        }
      }
    } catch (err) {
      console.error('[BrewWS] Connection attempt failed:', err)
      setTimeout(() => {
        if (!isUnmountedRef.current) {
          setConnectionStatus('error')
        }
      }, 0)
      reconnectTimeoutRef.current = setTimeout(() => {
        connectFnRef.current()
      }, RECONNECT_DELAY_MS)
    }
  }, [handleWsMessage])

  useEffect(() => {
    connectFnRef.current = connect
  }, [connect])

  const manualReconnect = useCallback(() => {
    setConnectionStatus('connecting')
    connect()
  }, [connect])

  const dismissSession = useCallback(
    (vesselId: string) => {
      const target = activeSessions[vesselId]
      setActiveSessions((prev) => {
        const next = { ...prev }
        delete next[vesselId]
        return next
      })
      if (target) {
        setLatestWarningBySession((prev) => {
          const next = { ...prev }
          delete next[target.sessionId]
          return next
        })
      }
    },
    [activeSessions]
  )

  useEffect(() => {
    isUnmountedRef.current = false
    connect()

    return () => {
      isUnmountedRef.current = true
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current)
      }
      if (socketRef.current) {
        socketRef.current.close()
      }
    }
  }, [connect])

  const value: BrewWebSocketContextValue = {
    connectionStatus,
    isConnected: connectionStatus === 'connected',
    activeSessions,
    notificationsBySession,
    latestWarningBySession,
    reconnect: manualReconnect,
    dismissSession
  }

  return <BrewWebSocketContext.Provider value={value}>{children}</BrewWebSocketContext.Provider>
}
