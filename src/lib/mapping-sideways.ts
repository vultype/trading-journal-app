import type { RegimePhase, TFData } from './terminal-signal'

export type SidewaysRange = { low: number; high: number }
type RangeState = SidewaysRange & { status: 'inside' | 'break-up' | 'break-down' | 'retested'; at: number; buffer: number }
const windowSize = 8

export function mappingSideways(m15: TFData, regime: RegimePhase) {
  const bars = m15.candles.slice(-48)
  const measure = (index: number) => {
    const recent = bars.slice(index - windowSize, index)
    const baseline = bars.slice(index - windowSize * 2, index - windowSize)
    const typical = baseline.reduce((sum, bar) => sum + bar.h - bar.l, 0) / windowSize
    const low = Math.min(...recent.map(bar => bar.l))
    const high = Math.max(...recent.map(bar => bar.h))
    const travel = recent.slice(1).reduce((sum, bar, n) => sum + Math.abs(bar.c - recent[n].c), 0)
    const progress = Math.abs(recent[recent.length - 1].c - recent[0].c)
    const crossings = recent.slice(1).filter((bar, n) => bar.l <= recent[n].h && bar.h >= recent[n].l).length
    return { low, high, typical, inefficient: travel === 0 || progress / travel <= 0.35, overlapping: crossings >= 5 }
  }

  const range = bars.reduce<RangeState | null>((previous, bar, index) => {
    const i = index + 1
    if (i < windowSize * 2) return previous
    const active = previous?.status === 'retested' && i - previous.at >= 4 ? null : previous
    if (active?.status === 'inside') {
      if (bar.c > active.high + active.buffer) return { ...active, status: 'break-up', at: i }
      if (bar.c < active.low - active.buffer) return { ...active, status: 'break-down', at: i }
      return active
    }
    if (active?.status === 'break-up' || active?.status === 'break-down') {
      const up = active.status === 'break-up'
      const edge = up ? active.high : active.low
      if (up ? bar.c <= edge : bar.c >= edge) return { ...active, status: 'inside', at: i }
      if (up ? bar.l <= edge + active.buffer : bar.h >= edge - active.buffer) {
        return { ...active, status: 'retested', at: i }
      }
      return active
    }
    if (active) return active

    const { low, high, typical, inefficient, overlapping } = measure(i)
    return typical > 0 && high > low && high - low <= 4 * typical && inefficient && overlapping
      ? { low, high, status: 'inside', buffer: Math.max(0.01, typical * 0.15), at: i }
      : null
  }, null)

  const latest = bars.length >= windowSize * 2 ? measure(bars.length) : null
  const early = !!latest?.inefficient && latest.overlapping && (m15.adxTrend === 'turun' || m15.boll.squeeze)
  const bounds = range ?? ((early || regime === 'ranging') && latest && latest.high > latest.low ? latest : null)
  const displayRange = bounds ? { low: bounds.low, high: bounds.high } : null
  const observed = range?.status
  if (observed === 'break-up' || observed === 'break-down') {
    return { hold: true, label: 'Breakout · tunggu retest', detail: `M15 tutup ${observed === 'break-up' ? 'di atas' : 'di bawah'} range. Tunggu retest yang bertahan di sisi breakout.`, range: displayRange }
  }
  if (regime === 'ranging') {
    return { hold: true, label: 'Sideways / transisi', detail: 'Regime M15 belum trending. Tahan entry dan pantau batas range.', range: displayRange }
  }
  if (observed === 'retested') {
    return { hold: false, label: 'Retest bertahan', detail: 'Candle M15 menguji batas range dan tutup di sisi breakout. Periksa syarat entry lainnya.', range: displayRange }
  }
  if (early || observed === 'inside') {
    return { hold: true, label: 'Risiko sideways', detail: early
      ? 'Candle M15 tumpang tindih, kemajuan arah kecil, dan ADX melemah atau volatilitas menyempit.'
      : 'Harga masih tertahan di range M15. Tunggu penutupan di luar batas dan retest.', range: displayRange }
  }
  return { hold: false, label: 'Tren masih aktif', detail: 'Filter sideways tidak menahan setup. Periksa syarat entry lainnya.', range: null }
}
