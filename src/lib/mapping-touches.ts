import { type Candle, type RankedZone } from '@/app/terminal/mapping/zones'

export type ZoneTouchState = {
  checkedThrough: number
  observedAt: number
  inside: string[]
  zones: RankedZone[]
}

const minute = 60_000
const inZone = (zone: RankedZone, price: number) => zone.low <= price && price <= zone.high

export function trackZoneTouches(
  previous: ZoneTouchState | undefined,
  zones: RankedZone[],
  candles: Candle[],
  price: number,
  observedAt: number,
) {
  if (previous && observedAt < previous.observedAt) return { touches: [], state: previous }
  const latestMinute = Math.floor(observedAt / minute) * minute
  const checkedThrough = previous?.checkedThrough ?? latestMinute - 2 * minute
  // Replay closed candles only. The live quote handles the current open candle.
  const recent = candles.filter(bar => bar.t > checkedThrough && bar.t < latestMinute && bar.t >= latestMinute - 10 * minute)
  const active = new Set(previous?.inside)
  const touched = new Map<string, { zone: RankedZone; at: number; wick: boolean }>()
  for (const candle of recent) {
    for (const zone of previous?.zones ?? zones) {
      if (zone.time >= candle.t) continue
      const overlaps = candle.l <= zone.high && candle.h >= zone.low
      if (overlaps && !active.has(zone.key) && !touched.has(zone.key)) touched.set(zone.key, { zone, at: candle.t, wick: true })
      if (!previous || candle.t + minute > previous.observedAt) {
        if (inZone(zone, candle.c)) active.add(zone.key)
        else active.delete(zone.key)
      }
    }
  }

  const inside = zones.filter(zone => inZone(zone, price))
  for (const zone of inside) {
    if (!active.has(zone.key) && !touched.has(zone.key)) touched.set(zone.key, { zone, at: observedAt, wick: false })
  }
  const state: ZoneTouchState = {
    observedAt,
    checkedThrough: recent.at(-1)?.t ?? checkedThrough,
    inside: inside.map(zone => zone.key),
    zones,
  }
  return { touches: [...touched.values()], state }
}
