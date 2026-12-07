'use client'

import { useEffect, useMemo, useRef } from 'react'
import { ColorType, createChart, LineStyle, type AutoscaleInfoProvider, type CandlestickData, type TickMarkType, type Time, type UTCTimestamp } from 'lightweight-charts'
import { emaArr } from '@/lib/terminal-signal'
import { mappingChannel } from '@/lib/mapping-channel'
import type { SidewaysRange } from '@/lib/mapping-sideways'
import { type Candle, type RankedZone } from './zones'

const seconds = (value: number) => Math.floor(value / 1000) as UTCTimestamp
const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })
const dateTime = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

function latestWindow(length: number, width: number) {
  const count = width > 0 && width < 520 ? 24 : 34
  return { from: Math.max(0, length - count), to: length + 2 }
}

export function MappingChart({ timeframe, overlays, target, candles, zones, selectedKey, range, compact = false }: { timeframe: string; overlays?: { showEma: boolean; showChannel: boolean; setShowEma: (enabled: boolean) => void; setShowChannel: (enabled: boolean) => void; direction?: string; now: number }; target: number | null; range: SidewaysRange | null; candles: Candle[]; zones: RankedZone[]; selectedKey?: string; compact?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const chartRef = useRef<ReturnType<typeof createChart> | null>(null)
  const seriesRef = useRef<ReturnType<ReturnType<typeof createChart>['addCandlestickSeries']> | null>(null)
  const plotted = useRef<CandlestickData[]>([])
  const rangeRef = useRef<SidewaysRange | null>(null)
  const focusOverlays = useRef(true)
  const selection = useRef<RankedZone | undefined>(undefined)
  const zoneRef = useRef<{ time: UTCTimestamp; label: string; high: number; low: number; rbs: boolean; supply: boolean; selected: boolean; priority: boolean }[]>([])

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
        tickMarkFormatter: (time: Time, type: TickMarkType) => typeof time === 'number' ? (type <= 2 ? date : clock).format(time * 1000) : String(time) },
      localization: { timeFormatter: (time: Time) => typeof time === 'number' ? dateTime.format(time * 1000) + ' WIB' : String(time) },
    })
    const series = chart.addCandlestickSeries({
      upColor: '#34d399', wickUpColor: '#34d399', downColor: '#f87171', wickDownColor: '#f87171',
      autoscaleInfoProvider: ((original) => {
        const info = original()
        if (!info || !focusOverlays.current) return info
        const zone = selection.current
        const bounds = rangeRef.current
        return { ...info, priceRange: {
          minValue: Math.min(info.priceRange.minValue, zone?.low ?? Infinity, bounds?.low ?? Infinity),
          maxValue: Math.max(info.priceRange.maxValue, zone?.high ?? -Infinity, bounds?.high ?? -Infinity),
        } }
      }) satisfies AutoscaleInfoProvider,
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
        return x === null || top === null || bottom === null ? [] : [{ x, top, bottom, label: zone.label, rbs: zone.rbs, supply: zone.supply, selected: zone.selected, priority: zone.priority }]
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
          if (x >= width || top >= height || bottom <= 0) continue
          const left = Math.max(0, x)
          ctx.fillStyle = rbs ? '#38bdf844' : supply ? (selected ? '#f8717170' : '#f8717145') : (selected ? '#34d39970' : '#34d39945')
          ctx.lineWidth = selected || priority ? 2 : 1
          ctx.strokeStyle = rbs ? '#38bdf8' : supply ? '#f87171a0' : '#34d399a0'
          ctx.fillRect(left, top, width - left, bottom - top)
          ctx.strokeRect(left, top, width - left, bottom - top)
        }
        const labels = rects.filter(r => r.x < width && r.top < height && r.bottom > 0)
          .sort((a,b) => a.top - b.top)
        ctx.font = '600 11px system-ui'
        let previousY = -22
        labels.forEach((r, index) => {
          const y = Math.max(previousY + 21, Math.min(height - 20 - (labels.length - 1 - index) * 21, Math.max(1, (r.top + r.bottom) / 2 - 9)))
          const x = Math.max(1, width - ctx.measureText(r.label).width - 18)
          ctx.fillStyle = '#0b1717'
          ctx.fillRect(x, y, width - x, 18)
          ctx.fillStyle = r.rbs ? '#7dd3fc' : r.supply ? '#fda4af' : '#6ee7b7'
          ctx.fillText(r.label, x + 6, y + 13)
          previousY = y
        })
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
    if (selectedKey) focusOverlays.current = true
  }, [selectedKey])

  useEffect(() => {
    const series = seriesRef.current
    if (!series) return
    selection.current = zones.find(zone => zone.key === selectedKey)
    zoneRef.current = zones.flatMap(zone => {
      const start = candles.findLast(bar => bar.t <= zone.time) ?? candles[0]
      return start ? [{ label: zone.label, time: seconds(start.t), high: zone.high, low: zone.low, rbs: zone.flip === 'RBS', supply: zone.kind === 'supply', priority: zone.priority, selected: zone.key === selectedKey }] : []
    })
    const rows = candles.map(bar => ({ time: seconds(bar.t), open: bar.o, high: bar.h, low: bar.l, close: bar.c }))
    const previous = plotted.current
    const scale = chartRef.current?.timeScale()
    const range = scale?.getVisibleLogicalRange()
    const atLatest = !range || range.to >= previous.length - 2
    series.setData(rows)
    if (!previous.length && scale && rows.length) scale.setVisibleLogicalRange(latestWindow(rows.length, scale.width()))
    else if (range && previous.length) {
      const dropped = rows.findIndex(row => row.time === previous[0].time) === -1
        ? Math.max(0, previous.findIndex(row => row.time === rows[0]?.time)) : 0
      const shift = atLatest ? rows.length - previous.length : -dropped
      scale?.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift })
    }
    plotted.current = rows
  }, [candles, zones, selectedKey])

  useEffect(() => {
    const series = seriesRef.current
    if (!series || target === null) return
    const line = series.createPriceLine({ price: target, color: '#fbbf24', lineWidth: 2, lineStyle: 2, title: 'TP' })
    return () => { if (seriesRef.current === series) series.removePriceLine(line) }
  }, [target])

  const rangeLow = range?.low
  const rangeHigh = range?.high
  useEffect(() => {
    const series = seriesRef.current
    if (!series || rangeLow === undefined || rangeHigh === undefined) return
    focusOverlays.current = true
    rangeRef.current = { low: rangeLow, high: rangeHigh }
    const options = { color: '#7dd3fc', lineWidth: 1 as const, lineStyle: LineStyle.Dashed }
    const low = series.createPriceLine({ ...options, price: rangeLow, title: 'Bawah M15' })
    const high = series.createPriceLine({ ...options, price: rangeHigh, title: 'Atas M15' })
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true })
    return () => {
      rangeRef.current = null
      if (seriesRef.current !== series) return
      series.removePriceLine(low)
      series.removePriceLine(high)
    }
  }, [rangeLow, rangeHigh])

  const ema = useMemo(() => emaArr(candles.map(bar => bar.c), 20).slice(19)
    .map((value,i) => ({ time: seconds(candles[i+19].t), value })), [candles])
  const duration = ({M1:1,M5:5,M15:15,M30:30,H1:60,H4:240,D1:1440}[timeframe] ?? 0)*60_000
  const cutoff = duration ? Math.floor((overlays?.now ?? 0)/duration)*duration : 0
  const channel = useMemo(() => overlays?.showChannel
    ? mappingChannel(candles.filter(bar => bar.t + duration <= cutoff), overlays.direction) : null,
    [candles, duration, cutoff, overlays?.showChannel, overlays?.direction])
  const emaVisible = overlays?.showEma
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || !emaVisible || !ema.length) return
    const line = chart.addLineSeries({ color: '#93c5fd', lineWidth: 2, priceLineVisible: false, lastValueVisible: false })
    line.setData(ema)
    return () => { if (chartRef.current === chart) chart.removeSeries(line) }
  }, [ema, emaVisible])
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || !channel) return
    const lines = channel.map(points => {
      const line = chart.addLineSeries({ color: '#c4b5fd', lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false })
      line.setData(points.map(p => ({time: seconds(p.t), value: p.value})))
      return line
    })
    return () => { if (chartRef.current === chart) lines.forEach(line => chart.removeSeries(line)) }
  }, [channel])

  function focusLatest() {
    const chart = chartRef.current
    if (!chart || !plotted.current.length) return
    focusOverlays.current = compact
    const scale = chart.timeScale()
    scale.setVisibleLogicalRange(latestWindow(plotted.current.length, scale.width()))
    chart.priceScale('right').applyOptions({ autoScale: true })
  }

  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0b1110]">
      <div className="flex items-center justify-between px-3 py-2 text-xs text-white/65">
        <span>XAU/USD · {timeframe} · WIB</span>
        <button type="button" className="rounded px-2 py-1 hover:bg-white/10" onClick={focusLatest}>Fokus candle terbaru</button>
      </div>
      {overlays && <div className="flex flex-wrap items-center gap-4 px-3 pb-2 text-xs">
        <label className="flex items-center gap-2 text-blue-200"><input type="checkbox" checked={overlays.showEma} onChange={e => overlays.setShowEma(e.target.checked)} /> EMA 20 {overlays.showEma && (ema.at(-1)?.value.toFixed(2) ?? '· Menunggu 20 candle')}</label>
        <label className="flex items-center gap-2 text-violet-200"><input type="checkbox" checked={overlays.showChannel} onChange={e => overlays.setShowChannel(e.target.checked)} /> Channel sesuai tren M15</label>
        {overlays.showChannel && !channel && <span>Menunggu tren M15 dan dua swing searah pada chart.</span>}
      </div>}
      <div className={compact ? "relative h-56" : "relative h-[430px] sm:h-[520px]"}>
        <div ref={host} className="absolute inset-0" />
        <canvas ref={overlay} className="pointer-events-none absolute left-0 top-0 z-10" aria-hidden="true" />
      </div>
    </div>
  )
}
