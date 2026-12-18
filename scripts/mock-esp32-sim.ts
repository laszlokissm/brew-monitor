import mqtt from 'mqtt'
import WebSocket from 'ws'

// ==========================================
// Mock Hardware Configuration
// ==========================================
const BROKER_URL = 'mqtt://127.0.0.1:1883'
const WS_URL = 'ws://127.0.0.1:3001'
const PUBLISH_INTERVAL_MS = 1000
const WS_RECONNECT_MS = 2500
const AMBIENT_TEMP = 22

interface SessionState {
  vesselId: string
  status: string
  stepState: string
  currentStepName?: string
  currentStepStage?: 'mash' | 'boil' | 'chill'
  currentTargetTemperature?: number
  stepRemainingSeconds?: number
}

interface WsMessage {
  type: string
  payload?: unknown
}

function parseArgs(argv: string[]): {
  vesselId: string
  rampRate: number
  startTemp: number
} {
  let vesselId = 'kettle-1'
  let rampRate = 1.2
  let startTemp = 22

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = argv[i + 1]
    if (arg === '--vessel' && next) {
      vesselId = next
      i++
    } else if (arg === '--ramp-rate' && next) {
      const parsed = Number(next)
      if (Number.isFinite(parsed) && parsed > 0) {
        rampRate = parsed
      }
      i++
    } else if (arg === '--start-temp' && next) {
      const parsed = Number(next)
      if (Number.isFinite(parsed)) {
        startTemp = parsed
      }
      i++
    }
  }

  return { vesselId, rampRate, startTemp }
}

const config = parseArgs(process.argv.slice(2))

let tempBottom = config.startTemp
let tempTop = config.startTemp - 0.4
let activeSession: SessionState | null = null
let shuttingDown = false

let wsClient: WebSocket | null = null
let wsReconnectTimer: NodeJS.Timeout | null = null
let publishTimer: NodeJS.Timeout | null = null

function connectWs(): void {
  if (shuttingDown) return

  const ws = new WebSocket(WS_URL)
  wsClient = ws

  ws.on('open', () => {
    console.log(`[Sim ESP32] Connected to WebSocket at ${WS_URL} (watching "${config.vesselId}")`)
  })

  ws.on('message', (rawData) => {
    try {
      const msg = JSON.parse(rawData.toString()) as WsMessage
      handleWsMessage(msg)
    } catch {
      // Ignore malformed frames
    }
  })

  ws.on('error', (err) => {
    if (!shuttingDown) {
      console.error(`[Sim ESP32] WebSocket error: ${err.message}`)
    }
  })

  ws.on('close', () => {
    if (shuttingDown) return
    wsClient = null
    console.log(`[Sim ESP32] WebSocket disconnected, retrying in ${WS_RECONNECT_MS}ms...`)
    wsReconnectTimer = setTimeout(connectWs, WS_RECONNECT_MS)
  })
}

function handleWsMessage(msg: WsMessage): void {
  if (msg.type === 'INIT_STATE') {
    const payload = msg.payload as { activeSessions?: SessionState[] } | undefined
    const found = payload?.activeSessions?.find(
      (s) => s.vesselId === config.vesselId && s.status === 'active'
    )
    activeSession = found ?? null
    if (activeSession) {
      console.log(
        `[Sim ESP32] Attached to active session on "${config.vesselId}" (${activeSession.stepState})`
      )
    }
    return
  }

  if (msg.type === 'SESSION_STATE_UPDATE') {
    const state = msg.payload as SessionState | undefined
    if (!state || state.vesselId !== config.vesselId) return
    activeSession = state.status === 'active' ? state : null
    return
  }

  if (msg.type === 'SESSION_STOPPED') {
    const payload = msg.payload as { vesselId?: string; status?: string } | undefined
    if (payload?.vesselId === config.vesselId) {
      activeSession = null
      console.log(`[Sim ESP32] Session stopped (${payload.status ?? 'stopped'}), returning to IDLE`)
    }
  }
}

function simulateGoodStep(): void {
  const target = activeSession?.currentTargetTemperature

  if (!activeSession || target === undefined) {
    // Drift gently toward ambient temperature while idle
    if (tempBottom > AMBIENT_TEMP + 0.1) {
      tempBottom = Math.max(AMBIENT_TEMP, tempBottom - 0.1)
    } else if (tempBottom < AMBIENT_TEMP - 0.1) {
      tempBottom = Math.min(AMBIENT_TEMP, tempBottom + 0.1)
    }
    tempBottom += (Math.random() - 0.5) * 0.1
    tempTop = tempBottom - 0.4 + (Math.random() - 0.5) * 0.08
    return
  }

  if (activeSession.stepState === 'WAITING_CONFIRMATION') {
    if (tempBottom > AMBIENT_TEMP + 0.1) {
      tempBottom = Math.max(AMBIENT_TEMP, tempBottom - 0.05)
    }
    tempBottom += (Math.random() - 0.5) * 0.08
    tempTop = tempBottom - 0.4 + (Math.random() - 0.5) * 0.08
    return
  }

  if (activeSession.stepState === 'RAMPING') {
    if (activeSession.currentStepStage === 'chill') {
      if (tempBottom > target) {
        const stepDelta = config.rampRate * (0.9 + Math.random() * 0.2)
        tempBottom = Math.max(target - 0.2, tempBottom - stepDelta)
        const desiredTop = tempBottom + 0.4
        if (tempTop > desiredTop) {
          tempTop = Math.max(desiredTop, tempTop - config.rampRate * 0.85)
        } else {
          tempTop = desiredTop
        }
        return
      }

      // Hold slightly below target during the 3-second debounce before RESTING/completion
      tempBottom = target - 0.1 - Math.random() * 0.2
      tempTop = target + 0.25 + (Math.random() - 0.5) * 0.15
      return
    }

    if (tempBottom < target) {
      const stepDelta = config.rampRate * (0.9 + Math.random() * 0.2)
      tempBottom = Math.min(target + 0.2, tempBottom + stepDelta)
      const desiredTop = tempBottom - 0.5
      if (tempTop < desiredTop) {
        tempTop = Math.min(desiredTop, tempTop + config.rampRate * 0.85)
      } else {
        tempTop = desiredTop
      }
      return
    }

    if (tempBottom > target + 0.4) {
      tempBottom = Math.max(target, tempBottom - config.rampRate * 0.7)
      tempTop = Math.max(target - 0.4, tempTop - config.rampRate * 0.65)
      return
    }

    // Hold slightly above target during the 3-second debounce before RESTING starts
    tempBottom = target + 0.1 + Math.random() * 0.2
    tempTop = target - 0.3 + (Math.random() - 0.5) * 0.2
    return
  }

  // RESTING: hold steady within ±0.5°C of target
  if (tempBottom > target + 0.4) {
    tempBottom = Math.max(target, tempBottom - config.rampRate * 0.7)
    tempTop = Math.max(target - 0.4, tempTop - config.rampRate * 0.65)
  } else {
    tempBottom = target + (Math.random() - 0.5) * 0.4
    tempTop = target - 0.35 + (Math.random() - 0.5) * 0.4
  }
}

function publishReadings(mqttClient: mqtt.MqttClient): void {
  const now = Date.now()
  const b = tempBottom.toFixed(2)
  const t = tempTop.toFixed(2)

  mqttClient.publish('temp/1', `${config.vesselId},${b},${now}`)
  mqttClient.publish('temp/2', `${config.vesselId},${t},${now}`)

  const modeTag =
    activeSession && activeSession.currentTargetTemperature !== undefined
      ? `${activeSession.stepState} -> ${activeSession.currentTargetTemperature}°C (${activeSession.currentStepName ?? 'Step'})`
      : 'IDLE'

  console.log(`[Sim ESP32] [${config.vesselId}] ${modeTag} | Bottom: ${b}°C | Top: ${t}°C`)
}

console.log(
  `[Sim ESP32] Starting good-mode simulation for "${config.vesselId}" (start: ${config.startTemp}°C, ramp: ${config.rampRate}°C/s)`
)
console.log(`[Sim ESP32] Connecting to MQTT broker at ${BROKER_URL}...`)

const mqttClient = mqtt.connect(BROKER_URL, {
  clientId: `esp32-sim-${Math.random().toString(16).substring(2, 8)}`,
  clean: true,
  reconnectPeriod: 2000
})

mqttClient.on('connect', () => {
  console.log('[Sim ESP32] Connected to MQTT broker!')
  if (!publishTimer) {
    publishTimer = setInterval(() => {
      simulateGoodStep()
      publishReadings(mqttClient)
    }, PUBLISH_INTERVAL_MS)
  }
})

mqttClient.on('error', (err) => {
  if (!shuttingDown) {
    console.error('[Sim ESP32] MQTT error:', err.message)
  }
})

mqttClient.on('close', () => {
  if (!shuttingDown) {
    console.log('[Sim ESP32] Disconnected from MQTT broker')
  }
})

connectWs()

process.on('SIGINT', () => {
  shuttingDown = true
  console.log('\n[Sim ESP32] Stopping simulation...')
  if (publishTimer) {
    clearInterval(publishTimer)
    publishTimer = null
  }
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer)
    wsReconnectTimer = null
  }
  if (wsClient) {
    wsClient.close()
    wsClient = null
  }
  mqttClient.end(false, () => {
    process.exit(0)
  })
})
