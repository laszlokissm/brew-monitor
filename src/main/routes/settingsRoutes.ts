import { Router, Request, Response } from 'express'
import { SettingsService } from '../SettingsService'
import { AlertSettings } from '../types'

export function createSettingsRouter(settingsService: SettingsService): Router {
  const router = Router()

  router.get('/', async (_req: Request, res: Response) => {
    try {
      const system = await settingsService.getSystemInfo()
      res.json({
        alerts: settingsService.getAlertSettings(),
        system
      })
    } catch (error) {
      res.status(500).json({ error: 'Failed to load settings', details: String(error) })
    }
  })

  router.put('/alerts', (req: Request, res: Response) => {
    try {
      const updated = settingsService.updateAlertSettings(req.body as Partial<AlertSettings>)
      res.json(updated)
    } catch (error) {
      res.status(400).json({ error: (error as Error).message })
    }
  })

  router.post('/alerts/reset', (_req: Request, res: Response) => {
    try {
      const defaults = settingsService.resetAlertSettings()
      res.json(defaults)
    } catch (error) {
      res.status(500).json({ error: 'Failed to reset settings', details: String(error) })
    }
  })

  return router
}
