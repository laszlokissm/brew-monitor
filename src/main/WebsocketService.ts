import { Server } from 'http'
import { WebSocket, WebSocketServer } from 'ws'
import { SessionManager } from './SessionManager'

export type WsMessageType =
  'INIT_STATE' | 'SESSION_STATE_UPDATE' | 'SESSION_NOTIFICATION' | 'SESSION_STOPPED'

export interface WsMessage<T = unknown> {
  type: WsMessageType
  payload: T
}

export class WebsocketService {
  private wss: WebSocketServer | null = null
  private httpServer: Server
  private sessionManager: SessionManager

  private onStateUpdate = (state: unknown): void => {
    this.broadcast('SESSION_STATE_UPDATE', state)
  }

  private onNotification = (notification: unknown): void => {
    this.broadcast('SESSION_NOTIFICATION', notification)
  }

  private onStopped = (data: unknown): void => {
    this.broadcast('SESSION_STOPPED', data)
  }

  constructor(httpServer: Server, sessionManager: SessionManager) {
    this.httpServer = httpServer
    this.sessionManager = sessionManager
  }

  public start(): void {
    if (this.wss) return

    this.wss = new WebSocketServer({ server: this.httpServer })

    this.wss.on('connection', (ws: WebSocket) => {
      const activeSessions = this.sessionManager.getActiveSessions()
      this.send(ws, 'INIT_STATE', { activeSessions })
    })

    this.sessionManager.on('sessionStateUpdate', this.onStateUpdate)
    this.sessionManager.on('sessionNotification', this.onNotification)
    this.sessionManager.on('sessionStopped', this.onStopped)
  }

  public stop(): Promise<void> {
    this.sessionManager.off('sessionStateUpdate', this.onStateUpdate)
    this.sessionManager.off('sessionNotification', this.onNotification)
    this.sessionManager.off('sessionStopped', this.onStopped)

    return new Promise((resolve) => {
      if (!this.wss) {
        resolve()
        return
      }
      for (const client of this.wss.clients) {
        client.terminate()
      }
      this.wss.close(() => {
        this.wss = null
        resolve()
      })
    })
  }

  public broadcast<T>(type: WsMessageType, payload: T): void {
    if (!this.wss) return
    const serialized = JSON.stringify({ type, payload })
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized)
      }
    }
  }

  private send<T>(ws: WebSocket, type: WsMessageType, payload: T): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }))
    }
  }
}
