export type Candle = { t: number; o: number; h: number; l: number; c: number }
type Zone = { index: number; kind: 'supply' | 'demand'; low: number; high: number }

export function mapZones(candles: Candle[], now = Date.now()): Zone[] {
  const closed = candles.filter(bar => bar.t + 300_000 <= now)
  if (closed.length < 20) return []
  const latest = closed[closed.length - 1].c
  const result: Zone[] = []

  for (let i = closed.length - 4; i >= 2; i--) {
    const bar = closed[i]
    const neighbors = [closed[i - 2], closed[i - 1], closed[i + 1], closed[i + 2]]
    const later = closed.slice(i + 1)
    const next = later.slice(0, 3)
    const minWidth = Math.max((bar.h - bar.l) * 0.2, 0.01)
    const supplyFloor = Math.min(Math.max(bar.o, bar.c), bar.h - minWidth)
    const demandCeiling = Math.max(Math.min(bar.o, bar.c), bar.l + minWidth)
    const candidates: Zone[] = []

    if (latest <= bar.h && neighbors.every(b => b.h < bar.h) &&
        next.some(b => b.c < supplyFloor - minWidth) && later.every(b => b.c <= bar.h)) {
      candidates.push({ index: i, kind: 'supply', low: supplyFloor, high: bar.h })
    }
    if (latest >= bar.l && neighbors.every(b => b.l > bar.l) &&
        next.some(b => b.c > demandCeiling + minWidth) && later.every(b => b.c >= bar.l)) {
      candidates.push({ index: i, kind: 'demand', low: bar.l, high: demandCeiling })
    }

    for (const zone of candidates) {
      const sameKind = result.filter(existing => existing.kind === zone.kind)
      if (sameKind.length < 2 && !sameKind.some(existing => existing.low <= zone.high && zone.low <= existing.high)) {
        result.push(zone)
      }
    }
    if (result.length === 4) break
  }
  return result
}
