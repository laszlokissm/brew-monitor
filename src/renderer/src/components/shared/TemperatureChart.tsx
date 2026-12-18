import React, { useMemo, useRef, useState } from 'react'
import {
  Chart as ChartJS,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  ChartOptions,
  ChartData
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import { formatDurationSeconds } from '../../utils/format'

ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Legend)

export type ChartWindowPreset = '1m' | '5m' | '15m' | '30m' | 'all'

export interface TemperaturePoint {
  timestamp: number
  tempBottom?: number | null
  tempTop?: number | null
  targetTemperature?: number | null
}

interface XYPoint {
  x: number
  y: number | null
}

interface TemperatureChartProps {
  data: TemperaturePoint[]
  startTime?: number
  mode?: 'live' | 'history'
  isEnded?: boolean
  maxTargetTemperature?: number
  height?: number
  emptyMessage?: string
}

const WINDOW_PRESETS: ReadonlyArray<{
  id: ChartWindowPreset
  label: string
  seconds: number | null
  stepSize?: number
}> = [
  { id: '1m', label: '1m', seconds: 60, stepSize: 10 },
  { id: '5m', label: '5m', seconds: 300, stepSize: 60 },
  { id: '15m', label: '15m', seconds: 900, stepSize: 180 },
  { id: '30m', label: '30m', seconds: 1800, stepSize: 300 },
  { id: 'all', label: 'All', seconds: null }
]

export const TemperatureChart: React.FC<TemperatureChartProps> = ({
  data,
  startTime,
  mode = 'history',
  isEnded = false,
  maxTargetTemperature,
  height = 280,
  emptyMessage = 'No temperature readings yet.'
}) => {
  const [preset, setPreset] = useState<ChartWindowPreset>(() => (mode === 'live' ? '5m' : 'all'))
  const [isFollowingLive, setIsFollowingLive] = useState<boolean>(() => mode === 'live' && !isEnded)
  const [viewEndSec, setViewEndSec] = useState<number>(0)
  const [isDraggingCanvas, setIsDraggingCanvas] = useState<boolean>(false)
  const [isDraggingThumb, setIsDraggingThumb] = useState<boolean>(false)

  const chartRef = useRef<ChartJS<'line', XYPoint[]> | null>(null)
  const canvasBoxRef = useRef<HTMLDivElement | null>(null)
  const scrollbarTrackRef = useRef<HTMLDivElement | null>(null)
  const canvasDragRef = useRef<{
    pointerId: number
    startX: number
    startEndSec: number
    plotWidth: number
  } | null>(null)
  const thumbDragRef = useRef<{
    pointerId: number
    startX: number
    startProgress: number
    trackUsableWidth: number
  } | null>(null)

  const origin = startTime ?? data[0]?.timestamp ?? 0

  const { chartData, latestSec } = useMemo(() => {
    const bottomPoints: XYPoint[] = []
    const topPoints: XYPoint[] = []
    const targetPoints: XYPoint[] = []
    let maxSeenSec = 0

    for (const p of data) {
      const sec = Math.max(0, (p.timestamp - origin) / 1000)
      if (sec > maxSeenSec) {
        maxSeenSec = sec
      }
      bottomPoints.push({ x: sec, y: p.tempBottom ?? null })
      topPoints.push({ x: sec, y: p.tempTop ?? null })
      targetPoints.push({ x: sec, y: p.targetTemperature ?? null })
    }

    const singlePointRadius = data.length === 1 ? 3 : 0

    const builtData: ChartData<'line', XYPoint[]> = {
      datasets: [
        {
          label: 'Bottom Temp',
          order: 1,
          data: bottomPoints,
          borderColor: 'rgba(37, 99, 235, 0.55)',
          backgroundColor: '#2563eb',
          borderWidth: 2,
          pointRadius: singlePointRadius,
          pointHitRadius: 8,
          spanGaps: true,
          tension: 0.15
        },
        {
          label: 'Top Temp',
          order: 1,
          data: topPoints,
          borderColor: 'rgba(13, 148, 136, 0.55)',
          backgroundColor: '#0d9488',
          borderWidth: 2,
          pointRadius: singlePointRadius,
          pointHitRadius: 8,
          spanGaps: true,
          tension: 0.15
        },
        {
          label: 'Target Temp',
          order: 0,
          data: targetPoints,
          borderColor: '#181b20',
          backgroundColor: '#181b20',
          borderWidth: 2.5,
          borderDash: [8, 4],
          pointRadius: singlePointRadius,
          pointHitRadius: 8,
          spanGaps: false,
          segment: {
            borderColor: (ctx) => (ctx.p0.parsed.y !== ctx.p1.parsed.y ? 'transparent' : undefined)
          }
        }
      ]
    }

    return {
      chartData: builtData,
      latestSec: maxSeenSec
    }
  }, [data, origin])

  const activePresetConfig = WINDOW_PRESETS.find((p) => p.id === preset) ?? WINDOW_PRESETS[1]
  const windowSec = activePresetConfig.seconds
  const canPan = windowSec !== null && latestSec > windowSec
  const minEndSec = windowSec !== null ? Math.min(windowSec, latestSec) : latestSec
  const maxEndSec = latestSec
  const followingNow = mode === 'live' && !isEnded && isFollowingLive && windowSec !== null

  let effectiveEndSec: number
  let xMin: number
  let xMax: number

  if (windowSec === null) {
    xMin = 0
    xMax = Math.max(latestSec, 5)
    effectiveEndSec = latestSec
  } else {
    effectiveEndSec = followingNow
      ? latestSec
      : Math.min(maxEndSec, Math.max(minEndSec, viewEndSec))
    xMax = effectiveEndSec
    xMin = effectiveEndSec - windowSec
  }

  const handleSelectPreset = (nextPreset: ChartWindowPreset): void => {
    const nextConfig = WINDOW_PRESETS.find((p) => p.id === nextPreset)
    const nextWindowSec = nextConfig?.seconds ?? null

    if (nextPreset === 'all' || nextWindowSec === null) {
      setPreset('all')
      setIsFollowingLive(false)
      return
    }

    if (mode === 'live' && !isEnded && (isFollowingLive || preset === 'all')) {
      setPreset(nextPreset)
      setIsFollowingLive(true)
      setViewEndSec(latestSec)
      return
    }

    const nextMinEnd = Math.min(nextWindowSec, latestSec)
    let nextEnd: number
    if (preset === 'all' && mode === 'history') {
      nextEnd = nextMinEnd
    } else {
      const currentSpan = windowSec ?? latestSec
      const currentCenter = effectiveEndSec - currentSpan / 2
      nextEnd = Math.min(latestSec, Math.max(nextMinEnd, currentCenter + nextWindowSec / 2))
    }

    setPreset(nextPreset)
    setIsFollowingLive(false)
    setViewEndSec(nextEnd)
  }

  const handleSnapLive = (): void => {
    if (preset === 'all') {
      setPreset('5m')
    }
    setIsFollowingLive(true)
    setViewEndSec(latestSec)
  }

  const handleSnapLatest = (): void => {
    setIsFollowingLive(false)
    setViewEndSec(maxEndSec)
  }

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!canPan || windowSec === null || e.button !== 0) return
    const box = canvasBoxRef.current
    if (!box) return

    const chartArea = chartRef.current?.chartArea
    const plotWidth =
      chartArea && chartArea.right > chartArea.left
        ? chartArea.right - chartArea.left
        : box.clientWidth
    if (plotWidth <= 0) return

    box.setPointerCapture(e.pointerId)
    canvasDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startEndSec: effectiveEndSec,
      plotWidth
    }
    setIsDraggingCanvas(true)
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = canvasDragRef.current
    if (!drag || drag.pointerId !== e.pointerId || windowSec === null) return

    const deltaPx = e.clientX - drag.startX
    const deltaSec = (deltaPx / drag.plotWidth) * windowSec
    const nextEnd = Math.min(maxEndSec, Math.max(minEndSec, drag.startEndSec - deltaSec))

    if (mode === 'live' && !isEnded && nextEnd >= maxEndSec - 0.5) {
      setIsFollowingLive(true)
      setViewEndSec(maxEndSec)
    } else {
      setIsFollowingLive(false)
      setViewEndSec(nextEnd)
    }
  }

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = canvasDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    if (canvasBoxRef.current?.hasPointerCapture(e.pointerId)) {
      canvasBoxRef.current.releasePointerCapture(e.pointerId)
    }
    canvasDragRef.current = null
    setIsDraggingCanvas(false)
  }

  const thumbRatio =
    windowSec !== null && latestSec > 0
      ? Math.min(1, Math.max(0.08, windowSec / Math.max(latestSec, windowSec)))
      : 1
  const scrollProgress =
    maxEndSec > minEndSec ? (effectiveEndSec - minEndSec) / (maxEndSec - minEndSec) : 1
  const thumbWidthPct = thumbRatio * 100
  const thumbLeftPct = scrollProgress * (1 - thumbRatio) * 100

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!canPan || e.button !== 0) return
    const track = scrollbarTrackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return

    const usableRatio = 1 - thumbRatio
    if (usableRatio <= 0) return

    const clickRatio = (e.clientX - rect.left) / rect.width
    const targetProgress = Math.min(1, Math.max(0, (clickRatio - thumbRatio / 2) / usableRatio))
    const nextEnd = minEndSec + targetProgress * (maxEndSec - minEndSec)

    if (mode === 'live' && !isEnded && targetProgress >= 0.995) {
      setIsFollowingLive(true)
      setViewEndSec(maxEndSec)
    } else {
      setIsFollowingLive(false)
      setViewEndSec(nextEnd)
    }
  }

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation()
    if (!canPan || e.button !== 0) return
    const track = scrollbarTrackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    const trackUsableWidth = rect.width * (1 - thumbRatio)
    if (trackUsableWidth <= 0) return

    e.currentTarget.setPointerCapture(e.pointerId)
    thumbDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startProgress: scrollProgress,
      trackUsableWidth
    }
    setIsDraggingThumb(true)
  }

  const handleThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = thumbDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return

    const deltaPx = e.clientX - drag.startX
    const nextProgress = Math.min(
      1,
      Math.max(0, drag.startProgress + deltaPx / drag.trackUsableWidth)
    )
    const nextEnd = minEndSec + nextProgress * (maxEndSec - minEndSec)

    if (mode === 'live' && !isEnded && nextProgress >= 0.995) {
      setIsFollowingLive(true)
      setViewEndSec(maxEndSec)
    } else {
      setIsFollowingLive(false)
      setViewEndSec(nextEnd)
    }
  }

  const handleThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = thumbDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    thumbDragRef.current = null
    setIsDraggingThumb(false)
  }

  const stepSize = activePresetConfig.stepSize

  const options = useMemo<ChartOptions<'line'>>(() => {
    const ySuggestedMax = Math.max(85, (maxTargetTemperature ?? 75) + 10)

    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: {
            boxWidth: 12,
            usePointStyle: false,
            color: '#5a6270',
            font: { size: 12 }
          }
        },
        tooltip: {
          callbacks: {
            title: (items) => {
              const xVal = items[0]?.parsed.x
              if (xVal === null || xVal === undefined) return ''
              const elapsedSec = Math.max(0, Math.round(xVal))
              const elapsedLabel = formatDurationSeconds(elapsedSec)
              if (origin > 0) {
                const wallTime = new Date(origin + elapsedSec * 1000).toLocaleTimeString([], {
                  hour12: false
                })
                return `${elapsedLabel} (${wallTime})`
              }
              return elapsedLabel
            }
          }
        }
      },
      scales: {
        x: {
          type: 'linear',
          min: xMin,
          max: xMax,
          grid: { color: '#f3f4f6' },
          ticks: {
            includeBounds: false,
            stepSize,
            maxTicksLimit: windowSec === null ? 8 : undefined,
            color: '#5a6270',
            maxRotation: 0,
            callback: (value) => {
              const sec = Number(value)
              if (sec < 0) return ''
              if (windowSec !== null && windowSec <= 300) {
                return formatDurationSeconds(Math.round(sec))
              }
              if (windowSec === null && latestSec <= 300) {
                return formatDurationSeconds(Math.round(sec))
              }
              return `${Math.round(sec / 60)} min`
            }
          }
        },
        y: {
          suggestedMin: 20,
          suggestedMax: ySuggestedMax,
          grid: { color: '#eceef2' },
          ticks: {
            color: '#5a6270',
            callback: (value) => `${value}°C`
          }
        }
      }
    }
  }, [xMin, xMax, stepSize, windowSec, latestSec, maxTargetTemperature, origin])

  if (data.length === 0) {
    return (
      <div className="chart-empty" style={{ height }}>
        {emptyMessage}
      </div>
    )
  }

  return (
    <div className="chart-wrapper">
      <div className="chart-toolbar">
        <div className="chart-presets" role="group" aria-label="Chart time window">
          {WINDOW_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`chart-preset-btn ${preset === p.id ? 'active' : ''}`}
              onClick={() => handleSelectPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="chart-toolbar-right">
          {canPan && !followingNow && (
            <span className="mono chart-range-label">
              {formatDurationSeconds(Math.max(0, Math.round(xMin)))} –{' '}
              {formatDurationSeconds(Math.round(xMax))}
            </span>
          )}

          {mode === 'live' && !isEnded && (
            <button
              type="button"
              className={`chart-live-btn ${followingNow ? 'active' : ''}`}
              disabled={followingNow}
              onClick={handleSnapLive}
            >
              <span className="chart-live-dot" />
              <span>Live</span>
            </button>
          )}

          {mode === 'live' && isEnded && canPan && effectiveEndSec < maxEndSec - 0.5 && (
            <button type="button" className="btn btn-sm" onClick={handleSnapLatest}>
              Latest
            </button>
          )}
        </div>
      </div>

      <div
        ref={canvasBoxRef}
        className={`chart-box ${canPan ? 'pannable' : ''} ${isDraggingCanvas ? 'dragging' : ''}`}
        style={{ height }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
      >
        <Line ref={chartRef} data={chartData} options={options} />
      </div>

      {windowSec !== null && (
        <div
          ref={scrollbarTrackRef}
          className={`chart-scrollbar ${canPan ? '' : 'disabled'}`}
          onPointerDown={handleTrackPointerDown}
        >
          <div
            className={`chart-scrollbar-thumb ${isDraggingThumb ? 'dragging' : ''}`}
            style={{
              width: `${thumbWidthPct}%`,
              left: `${thumbLeftPct}%`
            }}
            onPointerDown={handleThumbPointerDown}
            onPointerMove={handleThumbPointerMove}
            onPointerUp={handleThumbPointerUp}
            onPointerCancel={handleThumbPointerUp}
          />
        </div>
      )}
    </div>
  )
}
