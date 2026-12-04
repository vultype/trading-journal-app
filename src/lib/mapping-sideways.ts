import type { RegimePhase, TFData } from './terminal-signal'

export type SidewaysRange = { low: number; high: number }
type RangeState = SidewaysRange & { status: 'inside' | 'break-up' | 'break-down' | 'retested'; at: number; buffer: number }
const windowSize = 8
const m15Duration = 900_000

function repeatedTest(indices: number[]) {
  return indices.length >= 2 && indices.at(-1)! - indices[0] >= 2
}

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
    const tolerance = typical * 0.25
    const lowerTests = recent.flatMap((bar, n) => bar.l <= low + tolerance ? [n] : [])
    const upperTests = recent.flatMap((bar, n) => bar.h >= high - tolerance ? [n] : [])
    const continuous = recent.at(-1)!.t - baseline[0].t === (2 * windowSize - 1) * m15Duration
    return continuous && typical > 0 && high > low && high - low <= 4 * typical &&
      (travel === 0 || progress / travel <= 0.35) && crossings >= 5 &&
      repeatedTest(lowerTests) && repeatedTest(upperTests) ? { low, high, typical } : null
  }

  const range = bars.reduce<RangeState | null>((previous, bar, index) => {
    const i = index + 1
    if (i < windowSize * 2) return previous
    const lifetime = previous?.status === 'inside' ? 16 : previous?.status === 'retested' ? 4 : 8
    const active = previous && bar.t - bars[index - 1].t === m15Duration &&
      (previous.status === 'inside' || i - previous.at < lifetime) ? previous : null
    if (active && active.status !== 'retested') {
      if (active.status !== 'break-up' && bar.c > active.high + active.buffer) return { ...active, status: 'break-up', at: i }
      if (active.status !== 'break-down' && bar.c < active.low - active.buffer) return { ...active, status: 'break-down', at: i }
    }
    if (active?.status === 'inside') {
      const updated = measure(i)
      if (updated && Math.abs(updated.low - active.low) <= active.buffer && Math.abs(updated.high - active.high) <= active.buffer) {
        return { ...active, at: i }
      }
      if (i - active.at < lifetime) return active
      return updated ? { low: updated.low, high: updated.high, status: 'inside', buffer: Math.max(0.01, updated.typical * 0.15), at: i } : null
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
    if (active?.status === 'retested') {
      if (bar.c >= active.low && bar.c <= active.high) return { ...active, status: 'inside', at: i }
      return active
    }

    const candidate = measure(i)
    return candidate
      ? { low: candidate.low, high: candidate.high, status: 'inside', buffer: Math.max(0.01, candidate.typical * 0.15), at: i }
      : null
  }, null)

  const displayRange = range ? { low: range.low, high: range.high } : null
  const observed = range?.status
  const close = bars.at(-1)?.c
  const retestOutside = range?.status === 'retested' && close !== undefined
    ? close > range.high ? 'up' : close < range.low ? 'down' : null
    : null
  const breakout = observed === 'break-up' ? 'up' : observed === 'break-down' ? 'down' : retestOutside
  if (observed === 'break-up' || observed === 'break-down') {
    return { hold: true, label: 'Breakout · tunggu retest', detail: `M15 tutup ${observed === 'break-up' ? 'di atas' : 'di bawah'} range. Tunggu retest yang bertahan di sisi breakout.`, range: displayRange, breakout }
  }
  if (regime === 'ranging') {
    return { hold: true, label: observed === 'inside' ? 'Sideways M15' : 'Transisi M15', detail: observed === 'inside' ? 'Harga berkonsolidasi di dalam range M15.' : 'Tren M15 belum terkonfirmasi.', range: observed === 'inside' || breakout ? displayRange : null, breakout }
  }
  if (observed === 'retested') {
    return { hold: false, label: 'Retest bertahan', detail: 'Candle M15 menguji batas range dan tutup di sisi breakout. Periksa syarat entry lainnya.', range: displayRange, breakout }
  }
  if (observed === 'inside') {
    return { hold: true, label: 'Risiko sideways', detail: 'Harga masih tertahan di range M15. Tunggu penutupan di luar batas dan retest.', range: displayRange, breakout }
  }
  return { hold: false, label: 'Tren masih aktif', detail: 'Filter sideways tidak menahan setup. Periksa syarat entry lainnya.', range: null, breakout }
}
