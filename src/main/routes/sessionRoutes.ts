import express, { Router, Request, Response } from 'express'
import { SessionManager } from '../SessionManager'
import { RecipeService } from '../RecipeService'
import { SessionService } from '../SessionService'

export interface StartSessionInput {
  name: string
  vesselId: string
  recipeId: number
}

function parseParam(param: string | string[] | undefined): string {
  if (!param) return ''
  return Array.isArray(param) ? param[0] : param
}

function parseId(param: string | string[] | undefined): number {
  const raw = parseParam(param)
  return parseInt(raw, 10)
}

function sanitizeFilenamePart(raw: string, fallback: string): string {
  const withoutControls = Array.from(raw, (ch) => (ch.charCodeAt(0) < 32 ? '-' : ch)).join('')
  const cleaned = withoutControls
    .replace(/[<>:"/\\|?*\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
  return cleaned || fallback
}

export function createSessionRouter(
  sessionManager: SessionManager,
  recipeService: RecipeService,
  sessionService: SessionService
): Router {
  const router = Router()

  router.get('/active', (_req: Request, res: Response) => {
    try {
      const sessions = sessionManager.getActiveSessions()
      res.json(sessions)
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch active sessions', details: String(error) })
    }
  })

  router.get('/active/:vesselId', (req: Request, res: Response) => {
    try {
      const vesselId = parseParam(req.params.vesselId)
      const session = sessionManager.getSession(vesselId)
      if (!session) {
        res.status(404).json({ error: `No active session for vessel "${vesselId}"` })
        return
      }
      res.json(session.getState())
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch session', details: String(error) })
    }
  })

  router.get('/vessels', (_req: Request, res: Response) => {
    try {
      const vessels = sessionManager.getOnlineVessels()
      res.json(vessels)
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch online vessels', details: String(error) })
    }
  })

  router.post('/start', (req: Request, res: Response) => {
    try {
      const { name, vesselId, recipeId } = req.body as StartSessionInput

      if (!name || typeof name !== 'string') {
        res.status(400).json({ error: 'Session name is required' })
        return
      }
      if (!vesselId || typeof vesselId !== 'string') {
        res.status(400).json({ error: 'Vessel ID is required' })
        return
      }
      if (typeof recipeId !== 'number') {
        res.status(400).json({ error: 'Valid recipeId is required' })
        return
      }

      const recipe = recipeService.getRecipeById(recipeId)
      if (!recipe) {
        res.status(404).json({ error: `Recipe with ID ${recipeId} not found` })
        return
      }

      sessionManager.validateStart(vesselId, recipe)
      const sessionId = sessionService.createSession(name, vesselId, recipe)
      const session = sessionManager.startSession(name, vesselId, recipe, sessionId)
      res.status(201).json(session.getState())
    } catch (error) {
      res.status(400).json({ error: (error as Error).message })
    }
  })

  router.post('/:vesselId/pause', (req: Request, res: Response) => {
    try {
      const vesselId = parseParam(req.params.vesselId)
      const session = sessionManager.getSession(vesselId)
      if (!session) {
        res.status(404).json({ error: `No active session for vessel "${vesselId}"` })
        return
      }
      session.pauseTimer()
      res.json(session.getState())
    } catch (error) {
      res.status(500).json({ error: 'Failed to pause timer', details: String(error) })
    }
  })

  router.post('/:vesselId/resume', (req: Request, res: Response) => {
    try {
      const vesselId = parseParam(req.params.vesselId)
      const session = sessionManager.getSession(vesselId)
      if (!session) {
        res.status(404).json({ error: `No active session for vessel "${vesselId}"` })
        return
      }
      session.resumeTimer()
      res.json(session.getState())
    } catch (error) {
      res.status(500).json({ error: 'Failed to resume timer', details: String(error) })
    }
  })

  router.post('/:vesselId/confirm', (req: Request, res: Response) => {
    try {
      const vesselId = parseParam(req.params.vesselId)
      const session = sessionManager.getSession(vesselId)
      if (!session) {
        res.status(404).json({ error: `No active session for vessel "${vesselId}"` })
        return
      }
      if (session.stepState !== 'WAITING_CONFIRMATION') {
        res.status(400).json({ error: 'Session is not waiting for confirmation' })
        return
      }
      session.confirmNextStep()
      res.json(session.getState())
    } catch (error) {
      res.status(500).json({ error: 'Failed to confirm next step', details: String(error) })
    }
  })

  router.post('/:vesselId/stop', (req: Request, res: Response) => {
    try {
      const vesselId = parseParam(req.params.vesselId)
      const session = sessionManager.getSession(vesselId)
      if (!session) {
        res.status(404).json({ error: `No active session for vessel "${vesselId}"` })
        return
      }
      const status = req.body?.status === 'aborted' ? 'aborted' : 'completed'
      sessionManager.stopSession(vesselId, status)
      res.json({ message: `Session for vessel "${vesselId}" stopped`, status })
    } catch (error) {
      res.status(500).json({ error: 'Failed to stop session', details: String(error) })
    }
  })

  router.get('/', (_req: Request, res: Response) => {
    try {
      const sessions = sessionService.getAllSessions()
      res.json(sessions)
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch sessions', details: String(error) })
    }
  })

  router.get('/:id', (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }
      const session = sessionService.getSessionById(id)
      if (!session) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }
      res.json(session)
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch session', details: String(error) })
    }
  })

  router.get('/:id/telemetry', (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }
      const session = sessionService.getSessionById(id)
      if (!session) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }
      const telemetry = sessionService.getSessionTelemetry(id)
      res.json(telemetry)
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch telemetry', details: String(error) })
    }
  })

  router.get('/:id/notifications', (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }
      const session = sessionService.getSessionById(id)
      if (!session) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }
      const notifications = sessionService.getSessionNotifications(id)
      res.json(notifications)
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch notifications', details: String(error) })
    }
  })

  router.get('/:id/export', async (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }

      const session = sessionService.getSessionById(id)
      if (!session) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }

      const buffer = await sessionService.exportSession(id)
      if (!buffer) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }

      const safeName = sanitizeFilenamePart(session.name, String(id))
      const asciiName =
        safeName
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^\x20-\x7e]/g, '')
          .trim() || String(id)

      res.setHeader('Content-Type', 'application/octet-stream')
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="session-${asciiName}.brewsession"; filename*=UTF-8''${encodeURIComponent(`session-${safeName}.brewsession`)}`
      )
      res.send(buffer)
    } catch (error) {
      res.status(500).json({ error: 'Failed to export session', details: String(error) })
    }
  })

  router.post(
    '/import',
    express.raw({
      type: ['application/octet-stream', 'application/zip', 'application/x-zip-compressed'],
      limit: '50mb'
    }),
    async (req: Request, res: Response) => {
      try {
        const buffer = req.body as Buffer
        if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
          res.status(400).json({ error: 'No valid file buffer received' })
          return
        }

        const newSessionId = await sessionService.importSession(buffer)
        res.status(201).json({ sessionId: newSessionId })
      } catch (error) {
        res.status(400).json({ error: 'Failed to import session', details: String(error) })
      }
    }
  )

  router.put('/:id/notes', (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }
      const { notes } = req.body as { notes?: string }
      if (typeof notes !== 'string') {
        res.status(400).json({ error: 'Notes must be a string' })
        return
      }
      const updated = sessionService.updateNotes(id, notes)
      if (!updated) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }
      res.json({ id, notes })
    } catch (error) {
      res.status(500).json({ error: 'Failed to update notes', details: String(error) })
    }
  })

  router.put('/:id/name', (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }
      const { name } = req.body as { name?: string }
      if (typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Session name is required' })
        return
      }
      const trimmed = name.trim()
      const updated = sessionService.updateName(id, trimmed)
      if (!updated) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }
      const active = sessionManager.getActiveSessions().find((s) => s.sessionId === id)
      if (active) {
        sessionManager.getSession(active.vesselId)?.setName(trimmed)
      }
      res.json({ id, name: trimmed })
    } catch (error) {
      res.status(500).json({ error: 'Failed to update session name', details: String(error) })
    }
  })

  router.delete('/', (_req: Request, res: Response) => {
    try {
      sessionManager.stopAllSessions('aborted')
      sessionService.clearAllSessions()
      res.status(204).send()
    } catch (error) {
      res.status(500).json({ error: 'Failed to clear sessions', details: String(error) })
    }
  })

  router.delete('/:id', (req: Request, res: Response) => {
    try {
      const id = parseId(req.params.id)
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid session ID' })
        return
      }
      const isActive = sessionManager.getActiveSessions().some((s) => s.sessionId === id)
      if (isActive) {
        res.status(409).json({ error: 'Cannot delete an active session. Stop it first.' })
        return
      }
      const deleted = sessionService.deleteSession(id)
      if (!deleted) {
        res.status(404).json({ error: `Session with ID ${id} not found` })
        return
      }
      res.status(204).send()
    } catch (error) {
      res.status(500).json({ error: 'Failed to delete session', details: String(error) })
    }
  })

  return router
}
