import { mapZones, type Candle } from '@/app/terminal/mapping/zones'

const minute = 60_000
export function scalpSetup(input: {
  m5: Candle[]; m1: Candle[]; now: number; price: number; atr: number
  direction: string; regime: string; blocked?: string; confirmation?: string
}) {
  const { m5, m1, now, price, atr, direction, regime, blocked, confirmation } = input
  const side = direction === 'BULLISH' ? 'demand' : direction === 'BEARISH' ? 'supply' : null
  const limit = Math.max(.5, atr * .25)
  const zones = side ? mapZones(m5, now).flatMap(zone => {
    if (zone.kind !== side || (side === 'demand' ? price < zone.low : price > zone.high)) return []
    return [{ ...zone, distance: Math.max(zone.low - price, price - zone.high, 0) }]
  }).sort((a, b) => a.distance - b.distance || Number(b.priority) - Number(a.priority)) : []
  const zone = zones[0]
  const closed = m1.filter(bar => bar.t + minute <= now)
  const trigger = closed.at(-1)
  const fresh = !!trigger && now - (trigger.t + minute) <= 90_000
  const recent = closed.slice(-8)
  const consecutive = recent.length === 8 && recent.every((bar, i) => i === 0 || bar.t - recent[i - 1].t === minute)
  const touched = trigger && zone && recent.slice(3, -1).findIndex(bar => bar.l <= zone.high && bar.h >= zone.low)
  const context = typeof touched === 'number' && touched >= 0 ? recent.slice(touched, touched + 3) : []
  const level = side === 'demand' ? Math.max(...context.map(bar => bar.h)) : Math.min(...context.map(bar => bar.l))
  const previous = recent.at(-2)
  const crossed = !!(trigger && previous && consecutive && context.length === 3 &&
    (side === 'demand' ? previous.c <= level && trigger.c > level : previous.c >= level && trigger.c < level))
  const ready = !!zone && zone.distance <= limit && regime === 'trending'
  const signaled = ready && fresh && crossed && !blocked && !confirmation
  return {
    zone, side, ready: ready && !blocked, signaled, triggerAt: signaled ? trigger?.t : undefined,
    reason: blocked ?? (!side ? 'Bias M15 netral' : regime !== 'trending' ? 'Regime M15 belum trending' :
      !zone ? 'Zona M5 searah belum tersedia' : !ready ? 'Harga masih di luar jarak pantau' : confirmation ?? (
      !fresh || !consecutive ? 'Data M1 belum segar atau tidak berurutan' : !crossed ? 'Menunggu candle M1 tutup melewati range sebelum sentuhan' : 'Pemicu M1 terkonfirmasi')),
  }
}
