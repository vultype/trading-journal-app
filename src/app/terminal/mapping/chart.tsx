'use client'

// Chart zona XAU/USD.
// Anti-lag / anti-"reload":
//   • Chart dibuat SEKALI per mount (tidak di-key per timeframe).
//   • Ganti timeframe → setData sekali + fokus ke candle terbaru.
//   • Polling dengan TF sama → hanya candle yang berubah di-update (series.update),
//     posisi zoom/scroll pengguna dipertahankan.
//   • Zona digambar oleh primitive di dalam render chart (lihat zone-primitive.ts).
import { useEffect, useRef, useState } from 'react'
import {
  ColorType, createChart, CrosshairMode, LineStyle,
  type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type TickMarkType, type Time, type UTCTimestamp,
} from 'lightweight-charts'
import { emaSeries, sessionVwap, TF_MS, type Bar, type MapTF } from '@/lib/mapping/core'
import { ZonePrimitive, type ChartZone } from './zone-primitive'
import { StructurePrimitive, type StructureLayer } from './structure-primitive'

const seconds = (value: number) => Math.floor(value / 1000) as UTCTimestamp
const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })
const dateTime = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

export type ChartLevel = { price: number; title: string; color: string; dashed?: boolean; solid?: boolean; group?: 'levels' | 'range' }
export type ChartLayers = { zones: boolean; ema: boolean; vwap: boolean; levels: boolean; range: boolean; structure: boolean; trendline: boolean }
export type ZoneInput = Omit<ChartZone, 'start' | 'selected' | 'hovered'> & { baseTime: number; detail: string }

type Props = {
  tf: MapTF
  bars: Bar[]
  zones: ZoneInput[]
  levels: ChartLevel[]
  layers: ChartLayers
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** compact = 260px / ±36 candle (kartu regime), wide = 460px / ±72 candle (diperbesar). */
  size?: 'full' | 'compact' | 'wide'
  /** Kotak range sideways (ditampilkan bila layers.range aktif). `start` = ms candle pertama range. */
  rangeBox?: { low: number; high: number; start: number } | null
  /** Swing, BOS/CHoCH dan trendline untuk timeframe yang sedang tampil. */
  structure?: StructureLayer | null
  /** Mode gambar trendline manual: klik dua titik di chart. */
  drawing?: boolean
  onDrawPoint?: (point: { t: number; price: number }) => void
}

const HEIGHT = { full: 'h-[420px] sm:h-[520px]', compact: 'h-[260px]', wide: 'h-[460px]' } as const
function visibleWindow(length: number, width: number, size: 'full' | 'compact' | 'wide' = 'full') {
  const count = size === 'compact' ? 36 : size === 'wide' ? 72 : width > 0 && width < 560 ? 40 : 90
  return { from: Math.max(0, length - count), to: length + 3 }
}

export function MappingChart({ tf, bars, zones, levels, layers, selectedId, onSelect, size = 'full', rangeBox = null, structure = null, drawing = false, onDrawPoint }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const emaRef = useRef<ISeriesApi<'Line'> | null>(null)
  const vwapRef = useRef<ISeriesApi<'Line'> | null>(null)
  const primitiveRef = useRef<ZonePrimitive | null>(null)
  const structureRef = useRef<StructurePrimitive | null>(null)
  const drawRef = useRef<{ on: boolean; emit?: (point: { t: number; price: number }) => void }>({ on: false })
  const plotted = useRef<{ tf: MapTF | null; bars: Bar[] }>({ tf: null, bars: [] })
  const selectRef = useRef(onSelect)
  const [hovered, setHovered] = useState<{ id: string; x: number; y: number; width: number } | null>(null)

  useEffect(() => { selectRef.current = onSelect }, [onSelect])
  useEffect(() => { drawRef.current = { on: drawing, emit: onDrawPoint } }, [drawing, onDrawPoint])

  // ── buat chart sekali ──
  useEffect(() => {
    const el = host.current
    if (!el) return
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: 'rgba(255,255,255,0.55)', fontSize: 11 },
      grid: { vertLines: { color: 'rgba(255,255,255,0.04)' }, horzLines: { color: 'rgba(255,255,255,0.04)' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.08)' },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.08)', timeVisible: true, secondsVisible: false, rightOffset: 3,
        tickMarkFormatter: (time: Time, type: TickMarkType) => typeof time === 'number' ? (type <= 2 ? date : clock).format(time * 1000) : String(time),
      },
      localization: { timeFormatter: (time: Time) => typeof time === 'number' ? dateTime.format(time * 1000) + ' WIB' : String(time) },
    })
    const candles = chart.addCandlestickSeries({
      upColor: '#34d399', wickUpColor: '#34d399', downColor: '#f87171', wickDownColor: '#f87171',
      borderVisible: false, priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    })
    const ema = chart.addLineSeries({ color: 'rgba(147, 197, 253, 0.9)', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
    const vwap = chart.addLineSeries({ color: 'rgba(251, 191, 36, 0.85)', lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
    const primitive = new ZonePrimitive()
    candles.attachPrimitive(primitive)
    const structurePrimitive = new StructurePrimitive()
    candles.attachPrimitive(structurePrimitive)

    const zoneAt = (param: MouseEventParams<Time>) => {
      const point = param.point
      if (!point) return null
      const price = candles.coordinateToPrice(point.y)
      if (price === null) return null
      const hit = primitive.zones.filter(zone => zone.kind !== 'range' && price >= zone.low && price <= zone.high &&
        (chart.timeScale().timeToCoordinate(zone.start) ?? 0) <= point.x)
      return hit.sort((a, b) => (a.high - a.low) - (b.high - b.low))[0] ?? null
    }
    chart.subscribeClick(param => {
      // Mode gambar: klik = titik trendline, bukan memilih zona.
      const draw = drawRef.current
      if (draw.on && param.point) {
        const price = candles.coordinateToPrice(param.point.y)
        const time = chart.timeScale().coordinateToTime(param.point.x)
        if (price !== null && typeof time === 'number') draw.emit?.({ t: time * 1000, price })
        return
      }
      const zone = zoneAt(param)
      selectRef.current(zone ? zone.id : null)
    })
    let lastHover: string | null = null
    chart.subscribeCrosshairMove(param => {
      const zone = zoneAt(param)
      const id = zone?.id ?? null
      if (id === null && lastHover === null) return
      lastHover = id
      setHovered(zone && param.point ? { id: zone.id, x: param.point.x, y: param.point.y, width: el.clientWidth } : null)
    })

    chartRef.current = chart
    candleRef.current = candles
    emaRef.current = ema
    vwapRef.current = vwap
    primitiveRef.current = primitive
    structureRef.current = structurePrimitive
    return () => {
      chart.remove()
      chartRef.current = null
      candleRef.current = null
      emaRef.current = null
      vwapRef.current = null
      primitiveRef.current = null
      structureRef.current = null
      plotted.current = { tf: null, bars: [] }
    }
  }, [])

  // ── data candle: setData saat TF berganti, update inkremental saat polling ──
  useEffect(() => {
    const chart = chartRef.current, series = candleRef.current
    if (!chart || !series || !bars.length) return
    const toRow = (bar: Bar) => ({ time: seconds(bar.t), open: bar.o, high: bar.h, low: bar.l, close: bar.c })
    const previous = plotted.current
    const lastPrev = previous.bars.at(-1)
    const firstNew = lastPrev ? bars.findIndex(bar => bar.t >= lastPrev.t) : -1
    // Inkremental bila TF sama dan hanya ekor (≤ 3 candle) yang berubah/bertambah.
    const before = bars[firstNew - 1], oldBefore = previous.bars[previous.bars.length - 2]
    const sameHistory = previous.tf === tf && !!lastPrev && firstNew > 0 && bars.length - firstNew <= 3 &&
      !!before && !!oldBefore && before.t === oldBefore.t && before.c === oldBefore.c
    if (sameHistory) {
      for (const bar of bars.slice(firstNew)) series.update(toRow(bar))
    } else {
      const range = previous.tf === tf ? chart.timeScale().getVisibleLogicalRange() : null
      series.setData(bars.map(toRow))
      if (range && previous.bars.length) {
        // Pertahankan posisi pengguna: geser range sebanyak candle yang bertambah/terpotong di awal.
        const firstOld = previous.bars[0].t
        const offset = bars.findIndex(bar => bar.t === firstOld)
        const dropped = previous.bars.findIndex(bar => bar.t === bars[0].t)
        const shift = offset >= 0 ? offset : dropped >= 0 ? -dropped : 0
        chart.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift })
      } else chart.timeScale().setVisibleLogicalRange(visibleWindow(bars.length, chart.timeScale().width(), size))
    }
    plotted.current = { tf, bars }

    // EMA20 & VWAP sesi (bobot tickVolume) dari candle yang sama.
    const ema = emaSeries(bars.map(bar => bar.c), 20)
    emaRef.current?.setData(bars.slice(19).map((bar, i) => ({ time: seconds(bar.t), value: ema[i + 19] })))
    if (TF_MS[tf] <= TF_MS.H1) {
      const anchor = Math.floor(bars[bars.length - 1].t / TF_MS.D1) * TF_MS.D1
      const session = bars.filter(bar => bar.t >= anchor)
      vwapRef.current?.setData(session.map((bar, i) => ({ time: seconds(bar.t), value: sessionVwap(session.slice(0, i + 1)) ?? bar.c })))
    } else vwapRef.current?.setData([])
  }, [bars, tf, size])

  // ── visibilitas layer ──
  useEffect(() => {
    emaRef.current?.applyOptions({ visible: layers.ema })
    vwapRef.current?.applyOptions({ visible: layers.vwap })
  }, [layers.ema, layers.vwap])

  // ── zona → primitive ──
  const hoveredId = hovered?.id ?? null
  const boxLow = rangeBox?.low, boxHigh = rangeBox?.high, boxStart = rangeBox?.start
  useEffect(() => {
    const primitive = primitiveRef.current
    if (!primitive) return
    if (!bars.length) { primitive.setZones([]); return }
    const list: ChartZone[] = layers.zones ? zones.map(zone => {
      const anchor = bars.findLast(bar => bar.t <= zone.baseTime) ?? bars[0]
      return { ...zone, start: seconds(anchor.t), selected: zone.id === selectedId, hovered: zone.id === hoveredId }
    }) : []
    if (layers.range && boxLow !== undefined && boxHigh !== undefined && boxStart !== undefined) {
      const anchor = bars.findLast(bar => bar.t <= boxStart) ?? bars[0]
      list.unshift({ id: 'range-box', kind: 'range', low: boxLow, high: boxHigh, start: seconds(anchor.t), label: '', status: 'fresh', selected: false, hovered: false })
    }
    primitive.setZones(list)
  }, [zones, bars, layers.zones, layers.range, selectedId, hoveredId, boxLow, boxHigh, boxStart])

  // ── struktur market → primitive ──
  useEffect(() => {
    const primitive = structureRef.current
    if (!primitive) return
    primitive.setStructure({
      swings: layers.structure ? structure?.swings ?? [] : [],
      breaks: layers.structure ? structure?.breaks ?? [] : [],
      lines: layers.trendline ? structure?.lines ?? [] : [],
    })
  }, [structure, layers.structure, layers.trendline])

  // ── ukuran berubah (kartu regime diperbesar): tampilkan ulang jendela candle ──
  const lastSize = useRef(size)
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || lastSize.current === size) return
    lastSize.current = size
    if (plotted.current.bars.length) chart.timeScale().setVisibleLogicalRange(visibleWindow(plotted.current.bars.length, chart.timeScale().width(), size))
  }, [size])

  // ── level harian (price line). Kunci string mencegah pembuatan ulang tiap render. ──
  const shownLevels = levels.filter(level => level.group === 'range' ? layers.range : layers.levels)
  const levelKey = shownLevels.length ? JSON.stringify(shownLevels.map(level => [level.title, Number(level.price.toFixed(2)), level.color, !!level.dashed, !!level.solid])) : ''
  useEffect(() => {
    const series = candleRef.current
    if (!series || !levelKey) return
    const parsed = JSON.parse(levelKey) as [string, number, string, boolean, boolean][]
    const lines: IPriceLine[] = parsed.map(([title, price, color, dashed, solid]) => series.createPriceLine({
      price, color, lineWidth: solid ? 2 : 1, lineStyle: solid ? LineStyle.Solid : dashed ? LineStyle.Dashed : LineStyle.Dotted, axisLabelVisible: true, title,
    }))
    return () => { if (candleRef.current === series) lines.forEach(line => series.removePriceLine(line)) }
  }, [levelKey])

  // ── zona terpilih: pastikan masuk skala harga ──
  const selected = zones.find(zone => zone.id === selectedId)
  const selectedLow = selected?.low, selectedHigh = selected?.high
  useEffect(() => {
    const series = candleRef.current
    if (!series) return
    if (selectedLow === undefined || selectedHigh === undefined) {
      series.applyOptions({ autoscaleInfoProvider: undefined })
      return
    }
    series.applyOptions({
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const info = original()
        if (!info) return info
        return { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, selectedLow), maxValue: Math.max(info.priceRange.maxValue, selectedHigh) } }
      },
    })
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true })
  }, [selectedLow, selectedHigh])

  function focusLatest() {
    const chart = chartRef.current
    if (!chart || !plotted.current.bars.length) return
    selectRef.current(null)
    chart.timeScale().setVisibleLogicalRange(visibleWindow(plotted.current.bars.length, chart.timeScale().width(), size))
    chart.priceScale('right').applyOptions({ autoScale: true })
  }

  const hoverZone = hovered ? zones.find(zone => zone.id === hovered.id) : null
  return (
    <div className={`relative ${HEIGHT[size]} ${drawing ? '[&_canvas]:cursor-crosshair' : ''}`}>
      <div ref={host} className="absolute inset-0" />
      <button type="button" onClick={focusLatest}
        className="absolute left-2 top-2 z-10 rounded-lg border border-white/10 bg-[#0b100e]/90 px-2.5 py-1.5 text-[11px] font-medium text-white/70 backdrop-blur transition-colors hover:border-white/25 hover:text-white">
        Ke candle terbaru
      </button>
      {hoverZone && hovered && (
        <div role="tooltip" className="pointer-events-none absolute z-20 w-60 rounded-xl border border-white/10 bg-[#0b100e]/95 p-3 text-xs shadow-2xl backdrop-blur"
          style={{ left: Math.max(8, Math.min(hovered.x + 14, hovered.width - 250)), top: Math.max(8, hovered.y - 80) }}>
          <p className={`font-semibold ${hoverZone.kind === 'demand' ? 'text-emerald-300' : 'text-red-300'}`}>{hoverZone.label}</p>
          <p className="mt-1 tabular-nums text-white">{hoverZone.low.toFixed(2)} – {hoverZone.high.toFixed(2)}</p>
          <p className="mt-1 leading-relaxed text-white/60">{hoverZone.detail}</p>
          <p className="mt-1.5 text-[10px] text-white/40">Klik untuk memilih zona</p>
        </div>
      )}
    </div>
  )
}
