'use client'

import { useEffect, useRef } from 'react'
import { ColorType, createChart, type CandlestickData, type Time, type UTCTimestamp } from 'lightweight-charts'
import { type Candle, type mapZones } from './zones'

const seconds = (value: number) => Math.floor(value / 1000) as UTCTimestamp
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

export function MappingChart({ target, candles, zones, selectedIndex, selectedKind }: { target: number | null; candles: Candle[]; zones: ReturnType<typeof mapZones>; selectedIndex?: number; selectedKind?: 'supply' | 'demand' }) {
  const host = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const chartRef = useRef<ReturnType<typeof createChart> | null>(null)
  const seriesRef = useRef<ReturnType<ReturnType<typeof createChart>['addCandlestickSeries']> | null>(null)
  const plotted = useRef<CandlestickData[]>([])
  const zoneRef = useRef<{ time: UTCTimestamp; high: number; low: number; rbs: boolean; supply: boolean; selected: boolean; priority: boolean }[]>([])

  useEffect(() => {
    const el = host.current
    const canvas = overlay.current
    const ctx = canvas?.getContext('2d')
    if (!el || !canvas || !ctx) return
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#0b1110' }, textColor: '#a5b5b1' },
      grid: { vertLines: { color: '#192522' }, horzLines: { color: '#192522' } },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 4,
        tickMarkFormatter: (time: Time) => typeof time === 'number' ? clock.format(time * 1000) : String(time) },
      localization: { timeFormatter: (time: Time) => typeof time === 'number' ? clock.format(time * 1000) + ' WIB' : String(time) },
    })
    const series = chart.addCandlestickSeries({
      upColor: '#34d399', wickUpColor: '#34d399', downColor: '#f87171', wickDownColor: '#f87171',
      borderVisible: false, priceFormat: { type: 'price', precision: 2, minMove: .01 },
    })
    chartRef.current = chart
    seriesRef.current = series
    let frame = 0
    let lastGeometry = ''
    const draw = () => {
      const width = chart.timeScale().width()
      const height = el.clientHeight - chart.timeScale().height()
      const ratio = window.devicePixelRatio || 1
      const rects = zoneRef.current.flatMap(zone => {
        const x = chart.timeScale().timeToCoordinate(zone.time)
        const top = series.priceToCoordinate(zone.high)
        const bottom = series.priceToCoordinate(zone.low)
        return x === null || top === null || bottom === null ? [] : [{ x, top, bottom, rbs: zone.rbs, supply: zone.supply, selected: zone.selected, priority: zone.priority }]
      })
      const geometry = JSON.stringify([width, height, ratio, rects])
      if (lastGeometry !== geometry && width > 0 && height > 0) {
        lastGeometry = geometry
        canvas.width = Math.ceil(width * ratio)
        canvas.height = Math.ceil(height * ratio)
        canvas.style.width = width + 'px'
        canvas.style.height = height + 'px'
        ctx.scale(ratio, ratio)
        for (const { x, top, bottom, supply, rbs, selected, priority } of rects) {
          if (x >= width) continue
          const left = Math.max(0, x)
          ctx.fillStyle = rbs ? '#38bdf844' : supply ? (selected ? '#f8717155' : '#f8717130') : (selected ? '#34d39955' : '#34d39930')
          ctx.lineWidth = selected || priority ? 2 : 1
          ctx.strokeStyle = rbs ? '#38bdf8' : supply ? '#f87171a0' : '#34d399a0'
          ctx.fillRect(left, top, width - left, bottom - top)
          ctx.strokeRect(left, top, width - left, bottom - top)
        }
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
      plotted.current = []
    }
  }, [])

  useEffect(() => {
    const series = seriesRef.current
    if (!series) return
    zoneRef.current = zones.flatMap(zone => {
      const start = candles[zone.index]
      return start ? [{ time: seconds(start.t), high: zone.high, low: zone.low, rbs: !!zone.rbs, supply: zone.kind === 'supply', priority: zone.priority, selected: zone.index === selectedIndex && zone.kind === selectedKind }] : []
    })
    const rows = candles.map(bar => ({ time: seconds(bar.t), open: bar.o, high: bar.h, low: bar.l, close: bar.c }))
    const previous = plotted.current
    const scale = chartRef.current?.timeScale()
    const range = scale?.getVisibleLogicalRange()
    const atLatest = !range || range.to >= previous.length - 2
    series.setData(rows)
    if (!previous.length) scale?.setVisibleLogicalRange({ from: Math.max(0, rows.length - 55), to: rows.length + 3 })
    else if (range) {
      const dropped = rows.findIndex(row => row.time === previous[0].time) === -1
        ? Math.max(0, previous.findIndex(row => row.time === rows[0]?.time)) : 0
      const shift = atLatest ? rows.length - previous.length : -dropped
      scale?.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift })
    }
    plotted.current = rows
  }, [candles, zones, selectedIndex, selectedKind])

  useEffect(() => {
    const series = seriesRef.current
    if (!series || target === null) return
    const line = series.createPriceLine({ price: target, color: '#fbbf24', lineWidth: 2, lineStyle: 2, title: 'TP' })
    return () => { if (seriesRef.current === series) series.removePriceLine(line) }
  }, [target])

  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b1110]">
      <div className="flex items-center justify-between px-3 py-2 text-xs text-white/65">
        <span>XAU/USD · M5 · WIB</span>
        <button type="button" className="rounded px-2 py-1 hover:bg-white/10" onClick={() => chartRef.current?.timeScale().scrollToRealTime()}>Ke candle terbaru</button>
      </div>
      <div className="relative h-[430px] sm:h-[520px]">
        <div ref={host} className="absolute inset-0" />
        <canvas ref={overlay} className="pointer-events-none absolute left-0 top-0 z-10" aria-hidden="true" />
      </div>
    </div>
  )
}
