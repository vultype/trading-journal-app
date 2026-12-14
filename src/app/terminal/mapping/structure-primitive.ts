// Primitive lightweight-charts untuk struktur market: label swing HH/HL/LH/LL,
// garis BOS/CHoCH, dan trendline (otomatis + manual). Digambar di dalam siklus
// render chart seperti zone-primitive.ts, jadi ikut geser/zoom tanpa overlay
// canvas terpisah.
import type { CanvasRenderingTarget2D } from 'fancy-canvas'
import type {
  IChartApiBase, ISeriesApi, ISeriesPrimitive, ISeriesPrimitivePaneRenderer, ISeriesPrimitivePaneView,
  SeriesAttachedParameter, SeriesType, Time, UTCTimestamp,
} from 'lightweight-charts'

export type ChartSwing = { t: UTCTimestamp; price: number; type: 'high' | 'low'; label: string }
export type ChartBreak = {
  kind: 'BOS' | 'CHoCH'
  direction: 'bullish' | 'bearish'
  price: number
  from: UTCTimestamp
  to: UTCTimestamp
}
export type ChartTrendline = {
  id: string
  kind: 'support' | 'resistance'
  source: 'auto' | 'manual'
  from: { t: UTCTimestamp; price: number }
  to: { t: UTCTimestamp; price: number }
  broken: boolean
}
export type StructureLayer = { swings: ChartSwing[]; breaks: ChartBreak[]; lines: ChartTrendline[] }

const EMPTY: StructureLayer = { swings: [], breaks: [], lines: [] }
const UP = '#34d399'
const DOWN = '#f87171'
const CHOCH = '#fbbf24'
const MANUAL = '#c4b5fd'

class StructureRenderer implements ISeriesPrimitivePaneRenderer {
  constructor(private source: StructurePrimitive) {}

  draw(target: CanvasRenderingTarget2D) {
    const { chart, series, data } = this.source
    if (!chart || !series) return
    if (!data.swings.length && !data.breaks.length && !data.lines.length) return
    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      const time = chart.timeScale()
      const x = (t: UTCTimestamp) => { const value = time.timeToCoordinate(t); return value === null ? null : value * hr }
      const y = (price: number) => { const value = series.priceToCoordinate(price); return value === null ? null : value * vr }
      const right = bitmapSize.width
      ctx.lineCap = 'butt'

      // ── Trendline ──
      for (const line of data.lines) {
        const x1 = x(line.from.t), x2 = x(line.to.t)
        const y1 = y(line.from.price), y2 = y(line.to.price)
        if (x1 === null || x2 === null || y1 === null || y2 === null || x2 === x1) continue
        // Perpanjang ke kanan sampai tepi chart supaya garis tetap berguna.
        const slope = (y2 - y1) / (x2 - x1)
        const endX = Math.max(x2, right)
        const endY = y1 + slope * (endX - x1)
        const color = line.source === 'manual' ? MANUAL : line.kind === 'support' ? UP : DOWN
        ctx.strokeStyle = color
        ctx.globalAlpha = line.broken ? 0.4 : 0.9
        ctx.lineWidth = Math.max(1, Math.round(1.5 * hr))
        ctx.setLineDash(line.broken ? [5 * hr, 4 * hr] : [])
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(endX, endY)
        ctx.stroke()
        ctx.setLineDash([])
        // Titik jangkar supaya terlihat garis ini dibuat dari dua swing.
        ctx.fillStyle = color
        for (const [px, py] of [[x1, y1], [x2, y2]] as const) {
          ctx.beginPath()
          ctx.arc(px, py, Math.max(2, 2.5 * hr), 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }

      // ── Garis BOS / CHoCH ──
      const fontSize = Math.round(10 * vr)
      ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
      ctx.textBaseline = 'middle'
      for (const event of data.breaks) {
        const x1 = x(event.from), x2 = x(event.to)
        const py = y(event.price)
        if (x1 === null || x2 === null || py === null) continue
        const color = event.kind === 'CHoCH' ? CHOCH : event.direction === 'bullish' ? UP : DOWN
        ctx.strokeStyle = color
        ctx.lineWidth = Math.max(1, Math.round(1.2 * hr))
        ctx.setLineDash([4 * hr, 3 * hr])
        ctx.beginPath()
        ctx.moveTo(x1, py)
        ctx.lineTo(x2, py)
        ctx.stroke()
        ctx.setLineDash([])
        const text = event.kind
        const width = ctx.measureText(text).width
        const padX = Math.round(4 * hr)
        const boxX = Math.min(x2 + Math.round(3 * hr), right - width - padX * 2)
        ctx.fillStyle = 'rgba(11, 16, 14, 0.9)'
        ctx.fillRect(boxX, py - fontSize * 0.85, width + padX * 2, fontSize * 1.7)
        ctx.fillStyle = color
        ctx.fillText(text, boxX + padX, py)
      }

      // ── Label swing ──
      for (const swing of data.swings) {
        if (!swing.label) continue
        const px = x(swing.t), py = y(swing.price)
        if (px === null || py === null) continue
        const high = swing.type === 'high'
        const color = swing.label === 'HH' || swing.label === 'HL' ? UP : DOWN
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(px, py, Math.max(2, 2.5 * hr), 0, Math.PI * 2)
        ctx.fill()
        const width = ctx.measureText(swing.label).width
        ctx.globalAlpha = 0.95
        ctx.fillText(swing.label, px - width / 2, py + (high ? -fontSize * 1.3 : fontSize * 1.3))
        ctx.globalAlpha = 1
      }
    })
  }
}

class StructurePaneView implements ISeriesPrimitivePaneView {
  private paneRenderer: StructureRenderer
  constructor(source: StructurePrimitive) { this.paneRenderer = new StructureRenderer(source) }
  zOrder() { return 'top' as const }
  renderer() { return this.paneRenderer }
}

export class StructurePrimitive implements ISeriesPrimitive<Time> {
  chart: IChartApiBase<Time> | null = null
  series: ISeriesApi<SeriesType, Time> | null = null
  data: StructureLayer = EMPTY
  private requestUpdate: (() => void) | null = null
  private views: readonly ISeriesPrimitivePaneView[] = [new StructurePaneView(this)]

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.series = series
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.chart = null
    this.series = null
    this.requestUpdate = null
  }

  paneViews() { return this.views }

  setStructure(data: StructureLayer) {
    this.data = data
    this.requestUpdate?.()
  }
}
