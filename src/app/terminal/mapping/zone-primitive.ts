// Primitive lightweight-charts untuk menggambar kotak zona DI DALAM siklus render
// chart. Kotak otomatis ikut geser/zoom/autoscale tanpa loop requestAnimationFrame
// dan tanpa canvas overlay terpisah (sumber lag dan "kedip" di versi lama).
import type { CanvasRenderingTarget2D } from 'fancy-canvas'
import type {
  IChartApiBase, ISeriesApi, ISeriesPrimitive, ISeriesPrimitivePaneRenderer, ISeriesPrimitivePaneView,
  SeriesAttachedParameter, SeriesType, Time, UTCTimestamp,
} from 'lightweight-charts'

export type ChartZone = {
  id: string
  kind: 'demand' | 'supply' | 'range'
  low: number
  high: number
  start: UTCTimestamp
  label: string
  status: 'fresh' | 'tested' | 'broken'
  selected: boolean
  hovered: boolean
}

const COLORS = {
  demand: { fill: 'rgba(52, 211, 153, 0.13)', strong: 'rgba(52, 211, 153, 0.24)', line: 'rgba(52, 211, 153, 0.75)', text: '#6ee7b7' },
  supply: { fill: 'rgba(248, 113, 113, 0.13)', strong: 'rgba(248, 113, 113, 0.24)', line: 'rgba(248, 113, 113, 0.75)', text: '#fca5a5' },
  range: { fill: 'rgba(56, 189, 248, 0.07)', strong: 'rgba(56, 189, 248, 0.12)', line: 'rgba(125, 211, 252, 0.8)', text: '#7dd3fc' },
}

class ZoneRenderer implements ISeriesPrimitivePaneRenderer {
  constructor(private source: ZonePrimitive) {}

  draw(target: CanvasRenderingTarget2D) {
    const { chart, series, zones } = this.source
    if (!chart || !series || !zones.length) return
    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      const width = bitmapSize.width
      const labels: { y: number; text: string; color: string; selected: boolean }[] = []
      for (const zone of zones) {
        const x = chart.timeScale().timeToCoordinate(zone.start)
        const top = series.priceToCoordinate(zone.high)
        const bottom = series.priceToCoordinate(zone.low)
        if (top === null || bottom === null) continue
        const left = Math.max(0, Math.round((x ?? 0) * hr))
        if (left >= width) continue
        const y1 = Math.round(top * vr), y2 = Math.round(bottom * vr)
        const height = Math.max(2, y2 - y1)
        const palette = COLORS[zone.kind]
        const emphasis = zone.selected || zone.hovered
        ctx.globalAlpha = zone.status === 'broken' ? 0.35 : 1
        ctx.fillStyle = emphasis ? palette.strong : palette.fill
        ctx.fillRect(left, y1, width - left, height)
        ctx.strokeStyle = palette.line
        ctx.lineWidth = Math.max(1, Math.round((emphasis ? 2 : 1) * hr))
        ctx.setLineDash(zone.kind === 'range' || zone.status === 'tested' || zone.status === 'broken' ? [4 * hr, 3 * hr] : [])
        ctx.strokeRect(left + ctx.lineWidth / 2, y1 + ctx.lineWidth / 2, width - left - ctx.lineWidth, height - ctx.lineWidth)
        ctx.setLineDash([])
        ctx.globalAlpha = 1
        if (zone.label) labels.push({ y: (y1 + y2) / 2, text: zone.label, color: palette.text, selected: zone.selected })
      }
      // Label di tepi kanan, disusun agar tidak saling menimpa.
      const fontSize = Math.round(11 * vr)
      const rowHeight = Math.round(18 * vr)
      ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`
      ctx.textBaseline = 'middle'
      let previous = -Infinity
      for (const label of labels.sort((a, b) => a.y - b.y)) {
        const y = Math.max(label.y, previous + rowHeight)
        previous = y
        const textWidth = ctx.measureText(label.text).width
        const padX = Math.round(6 * hr)
        const boxX = width - textWidth - padX * 2 - Math.round(4 * hr)
        ctx.fillStyle = label.selected ? 'rgba(15, 23, 20, 0.96)' : 'rgba(11, 16, 14, 0.85)'
        ctx.fillRect(boxX, y - rowHeight / 2 + vr, textWidth + padX * 2, rowHeight - 2 * vr)
        ctx.fillStyle = label.color
        ctx.fillText(label.text, boxX + padX, y)
      }
    })
  }
}

class ZonePaneView implements ISeriesPrimitivePaneView {
  private paneRenderer: ZoneRenderer
  constructor(source: ZonePrimitive) { this.paneRenderer = new ZoneRenderer(source) }
  zOrder() { return 'bottom' as const }
  renderer() { return this.paneRenderer }
}

export class ZonePrimitive implements ISeriesPrimitive<Time> {
  chart: IChartApiBase<Time> | null = null
  series: ISeriesApi<SeriesType, Time> | null = null
  zones: ChartZone[] = []
  private requestUpdate: (() => void) | null = null
  private views: readonly ISeriesPrimitivePaneView[] = [new ZonePaneView(this)]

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

  setZones(zones: ChartZone[]) {
    this.zones = zones
    this.requestUpdate?.()
  }
}
