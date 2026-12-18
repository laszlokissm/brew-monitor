# brew-monitor

Desktop application for monitoring homebrewing sessions in real time using Electron, React, TypeScript, and SQLite.

## Features

- **Live Monitoring:** Tracks bottom and top vessel temperatures over MQTT with live charts and elapsed/step timers.
- **Recipes & Stages:** Create and edit multi-step recipes supporting `mash`, `boil`, and `chill` stages, with manual confirmation between mash and boil.
- **Alerts:** Configurable warning/alert temperature deviation bands, critical mash temperature limit, sensor timeout, and target debounce settings.
- **Session History:** Stores telemetry, notifications, and tasting/brew notes in SQLite, with `.brewsession` export and import.

## Architecture & Ports

| Service | Port / Details |
| --- | --- |
| Embedded MQTT broker (`aedes`) | TCP `1883` (listens on `0.0.0.0`) |
| HTTP API & WebSocket server | `3001` |
| Database | Local SQLite (`better-sqlite3`) |

### MQTT Sensor Format

- **Topics:** `temp/1` (bottom sensor), `temp/2` (top sensor)
- **Payload:** `vesselId,temperature,timestamp` (e.g. `kettle-1,65.4,1734510000`)

## Setup & Usage

```bash
npm install
npm run dev
```

### Running the Mock ESP32 Simulator

In a separate terminal while the app is running:

```bash
npm run mock:esp32:sim
```

## Build

```bash
npm run build       # Production bundle
npm run build:win   # Package for Windows (also build:mac, build:linux)
```
