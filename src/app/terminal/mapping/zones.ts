export type Candle = { t: number; o: number; h: number; l: number; c: number }
type Zone = { flip?: 'RBS' | 'SBR'; index: number; kind: 'supply' | 'demand'; low: number; high: number; priority: boolean }

export function mapZones(candles: Candle[], now = Date.now(), duration = 300_000, allCandidates = false): Zone[] {
  const offset = Math.max(0, candles.length - 90)
  const closed = candles.slice(offset).flatMap((bar, index) => bar.t + duration <= now ? [{ ...bar, index: offset + index }] : [])
  if (closed.length < 20) return []
  const latest = closed[closed.length - 1].c
  const result: Zone[] = []
  for (let i = closed.length - 4; i >= 2; i--) {
    const bar = closed[i]
    const neighbors = [closed[i - 2], closed[i - 1], closed[i + 1], closed[i + 2]]
    const later = closed.slice(i + 1)
    const next = later.slice(0, 3)
    const baseline = closed.slice(Math.max(0, i - 14), i)
    if (baseline.length < 5) continue
    const typicalRange = baseline.reduce((sum, item) => sum + item.h - item.l, 0) / baseline.length
    if (typicalRange <= 0 || bar.h === bar.l) continue
    const departure = Math.max(typicalRange * 0.5, (bar.h - bar.l) * 0.2)
    const minWidth = Math.max((bar.h - bar.l) * 0.2, 0.01)
    const supplyFloor = Math.min(Math.max(bar.o, bar.c), bar.h - minWidth)
    const demandCeiling = Math.max(Math.min(bar.o, bar.c), bar.l + minWidth)
    const candidates: Zone[] = []

    if (latest <= bar.h && neighbors.every(b => b.h < bar.h) &&
        next.some(b => b.c < supplyFloor - departure) && later.every(b => b.c <= bar.h)) {
      candidates.push({
        index: bar.index, kind: 'supply', low: supplyFloor, high: bar.h,
        priority: next.some(b => b.c <= supplyFloor - typicalRange) &&
          !later.slice(3).some(b => b.h >= supplyFloor && b.l <= bar.h),
      })
    }
    if (latest >= bar.l && neighbors.every(b => b.l > bar.l) &&
        next.some(b => b.c > demandCeiling + departure) && later.every(b => b.c >= bar.l)) {
      candidates.push({
        index: bar.index, kind: 'demand', low: bar.l, high: demandCeiling,
        priority: next.some(b => b.c >= demandCeiling + typicalRange) &&
          !later.slice(3).some(b => b.l <= demandCeiling && b.h >= bar.l),
      })
    }

    if (neighbors.every(b => b.h < bar.h)) {
      const breakout = later.findIndex((b, j) => j >= 2 && b.c > bar.h + departure && b.c > b.o)
      if (breakout >= 0) {
        const after = later.slice(breakout + 1)
        const retest = after.find(b => b.l <= bar.h && b.h >= supplyFloor && b.c > bar.h)
        if (retest && after.every(b => b.c >= supplyFloor)) {
          candidates.push({ index: retest.index, kind: 'demand', flip: 'RBS', low: supplyFloor, high: bar.h, priority: false })
        }
      }
    }
    if (neighbors.every(b => b.l > bar.l)) {
      const breakdown = later.findIndex((b, j) => j >= 2 && b.c < bar.l - departure && b.c < b.o)
      if (breakdown >= 0) {
        const after = later.slice(breakdown + 1)
        const retest = after.find(b => b.h >= bar.l && b.l <= demandCeiling && b.c < bar.l)
        if (retest && after.every(b => b.c <= demandCeiling)) {
          candidates.push({ index: retest.index, kind: 'supply', flip: 'SBR', low: bar.l, high: demandCeiling, priority: false })
        }
      }
    }
    for (const zone of candidates) {
      result.push(zone)
    }
  }
  if (allCandidates) return result
  const selected: Zone[] = []
  for (const zone of result.sort((a,b) => Number(b.priority) - Number(a.priority) || b.index - a.index)) {
    const group = selected.filter(other => other.kind === zone.kind && other.flip === zone.flip)
    if (group.length < 2 && !group.some(other => other.low <= zone.high && zone.low <= other.high) &&
        !selected.some(other => other.kind === zone.kind && other.index === zone.index)) selected.push(zone)
  }
  return selected.map(zone => ({ ...zone, low: Number(zone.low.toFixed(2)), high: Number(zone.high.toFixed(2)) }))
}

export const zoneDurations = { M5: 300_000, M15: 900_000, M30: 1_800_000, H1: 3_600_000 }
export type ZoneTF = keyof typeof zoneDurations
export type RankedZone = Zone & { tf: ZoneTF; time: number; key: string; label: string; retests?: number }

export function rankedZones(feeds: Partial<Record<ZoneTF, Candle[]>>, price: number, now = Date.now()): RankedZone[] {
  if (!(price > 0)) return []
  const candidates = (Object.keys(zoneDurations) as ZoneTF[]).flatMap(tf => {
    const bars = feeds[tf] ?? []
    const duration = zoneDurations[tf]
    const last = bars.at(-1)
    if (!last || now - last.t > duration * 3) return []
    return mapZones(bars, now, duration, true).flatMap(zone => {
      if (zone.kind === 'demand' ? price < zone.low : price > zone.high) return []
      const time = bars[zone.index].t
      const label = (zone.flip ?? (zone.kind === 'demand' ? 'Demand' : 'Supply')) + ' ' + tf
      const distance = Math.max(zone.low - price, price - zone.high, 0)
      const rank = distance / (zone.priority ? 1.5 : zone.flip ? 1.25 : 1)
      let retests = 0
      let previousOverlap = false
      // For flips, the defining retest is already included in the zone's anchor.
      for (const bar of bars.slice(zone.index + (zone.flip ? 1 : 4))) {
        if (bar.t + duration > now) break
        const overlaps = bar.l <= zone.high && bar.h >= zone.low
        if (overlaps && !previousOverlap) retests++
        previousOverlap = overlaps
      }
      return [{ ...zone, tf, time, key: label + ':' + time, label, rank, retests }]
    })
  })
  candidates.sort((a,b) => a.rank - b.rank || Number(b.priority) - Number(a.priority) || b.time - a.time)
  const kept: RankedZone[] = []
  for (const zone of candidates) {
    const group = kept.filter(other => other.kind === zone.kind && other.flip === zone.flip)
    if (group.length >= 2 || group.some(other => zone.low <= other.high && other.low <= zone.high)) continue
    kept.push(zone)
  }
  return kept
}

export function marketLocation(zones: RankedZone[], price: number, atr: number, momentum: number, bias: string) {
  const inside = zones.filter(zone => price >= zone.low && price <= zone.high)
  const correcting = (bias === 'BULLISH' && momentum < -15) || (bias === 'BEARISH' && momentum > 15)
  const status = inside.length ? 'Di dalam zona' : zones.length ? 'Di luar zona' : 'Menunggu zona'

  function assess(buy: boolean) {
    const side = buy ? 'demand' : 'supply'
    const own = inside.find(zone => zone.kind === side)
    const opposite = inside.find(zone => zone.kind !== side)
    const eligible = zones.filter(zone => zone.kind === side && (buy ? zone.high < price : zone.low > price))
    const gap = (zone: RankedZone) => buy ? price - zone.high : zone.low - price
    const zone = own ?? eligible.sort((a, b) => gap(a) - gap(b))[0]
    const distance = zone ? own ? 0 : gap(zone) : null
    const scale = Number.isFinite(atr) && atr > 0 ? atr * 5 : null
    const chasing = !!opposite || (distance !== null && distance >= atr && !!scale && (buy ? momentum > 15 : momentum < -15))
    const label = own && opposite ? 'Zona bertumpuk' : own ? 'Di dalam zona' :
      chasing ? 'Risiko FOMO' : !zone ? 'Zona belum tersedia' : 'Di luar zona'
    const fill = distance === 0 ? 0 : distance !== null && scale ? Math.min(100, distance / scale * 100) : null
    return { label, zone, distance, fill, caution: !!opposite || chasing, opposite }
  }

  return { status, correcting, buy: assess(true), sell: assess(false) }
}

export function nearestRegimeZone(zones: RankedZone[], price: number, status: string | undefined) {
  if (status !== 'bullish' && status !== 'bearish') return undefined
  const distance = (zone: RankedZone) => Math.max(0, price - zone.high, zone.low - price)
  return zones.filter(zone => zone.kind === (status === 'bullish' ? 'demand' : 'supply'))
    .sort((a, b) => distance(a) - distance(b))[0]
}
