// Sentuhan zona tanpa syarat: setiap zona supply/demand aktif yang disentuh harga
// (atau candle M5 terbaru) memicu notifikasi, lengkap dengan rencana Entry/SL/TP.
import type { Bar } from './core'
import type { MappingModel } from './model'
import type { RankedZone } from './zones'

export type ZoneTouchSignal = {
  direction: 'bullish' | 'bearish'
  zone: { id: string; label: string; low: number; high: number; distal: number }
  strength: string
  verdict: { title: string }
  counter: boolean
  plan: { entry: number; stop: number; targets: number[] }
}

const BUFFER_MAX = 0.3  // $0,30 = 3 pips, untuk zona M15/M30 yang tebal
const BUFFER_MIN = 0.1  // $0,10 = 1 pip

/**
 * Toleransi sentuhan, menyesuaikan tebal zona. Zona M5 bisa setipis 3 pips —
 * buffer tetap $0,30 akan menyalakan notifikasi saat harga masih jauh di luar
 * zona, jadi buffer dibatasi setengah lebar zona.
 */
export const touchBuffer = (zone: { low: number; high: number }) =>
  Math.min(BUFFER_MAX, Math.max(BUFFER_MIN, (zone.high - zone.low) * 0.5))

/** Zona yang disentuh harga sekarang atau oleh candle M5 dalam `windowMs` terakhir. */
export function touchedZones(ranked: RankedZone[], price: number | null, recent: Bar[]): RankedZone[] {
  return ranked.filter(zone => {
    const buffer = touchBuffer(zone)
    const lo = zone.low - buffer, hi = zone.high + buffer
    if (price !== null && price >= lo && price <= hi) return true
    return recent.some(bar => bar.l <= hi && bar.h >= lo)
  })
}

export function zonePlan(zone: RankedZone, ranked: RankedZone[], price: number | null, atr: number) {
  const buy = zone.kind === 'demand'
  const pad = Math.max(0.5, atr * 0.1)
  const entry = price !== null && price >= zone.low && price <= zone.high ? price : buy ? zone.high : zone.low
  const stop = buy ? zone.distal - pad : zone.distal + pad
  const risk = Math.max(Math.abs(entry - stop), 0.5)
  const dir = buy ? 1 : -1
  const tp1 = entry + dir * risk
  const opposite = ranked
    .filter(z => z.kind !== zone.kind && (buy ? z.low > entry + risk * 1.2 : z.high < entry - risk * 1.2))
    .map(z => (buy ? z.low : z.high))
    .sort((a, b) => (buy ? a - b : b - a))[0]
  const tp2 = opposite !== undefined && Math.abs(opposite - entry) <= risk * 3 ? opposite : entry + dir * risk * 2
  const r = (v: number) => Math.round(v * 100) / 100
  return { entry: r(entry), stop: r(stop), targets: [r(tp1), r(tp2)] }
}

export function zoneTouchSignals(model: MappingModel, recent: Bar[]): ZoneTouchSignal[] {
  const atr = model.regime?.metrics.atr ?? 3
  const bias = model.dayBias.direction
  // Zona M5 hanya memicu notifikasi bila berada di dalam zona M15/M30 (konfluensi);
  // sinyal zona besar yang sama dibuang supaya satu sentuhan = satu notif yang presisi.
  const nested = touchedZones(model.m5Zones.filter(zone => zone.confluence.length), model.price, recent)
  const parents = touchedZones(model.ranked, model.price, recent)
    .filter(zone => !nested.some(child => child.kind === zone.kind && child.low <= zone.high && zone.low <= child.high))
  return [...nested, ...parents].map(zone => {
    const direction = zone.kind === 'demand' ? 'bullish' as const : 'bearish' as const
    const counter = bias !== 'neutral' && bias !== direction
    // Pakai rencana panduan entry bila zonanya sama, supaya angka = tiket di dashboard.
    // Dibandingkan lewat `zoneId` (id MapZone asli), bukan `zone.id` panduan yang berawalan mode.
    const guidePlan = model.guide.touch?.zoneId === zone.id ? model.guide.plan
      : model.guide.scalp?.touch.zoneId === zone.id ? model.guide.scalp.plan : null
    const plan = guidePlan ? { entry: guidePlan.entry, stop: guidePlan.stop, targets: guidePlan.targets.map(t => t.price) } : zonePlan(zone, model.ranked, model.price, atr)
    return {
      direction, counter, plan, strength: zone.strengthLabel,
      zone: { id: zone.id, label: zone.label, low: zone.low, high: zone.high, distal: zone.distal },
      verdict: { title: `${direction === 'bullish' ? 'BUY' : 'SELL'} · ${zone.label}` },
    }
  })
}
