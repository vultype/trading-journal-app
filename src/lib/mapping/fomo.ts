// Risiko FOMO = seberapa jauh harga sudah "lari" sehingga entry searah gerak
// berarti mengejar. Skor 0–100 per sisi dari lima faktor terukur:
//   • Jarak dari EMA20 M15 (ATR)          bobot 30%
//   • Jarak dari VWAP sesi (ATR)          bobot 20%
//   • Posisi di range 20 candle M15       bobot 20%
//   • Dorongan 3 candle M5 terakhir (ATR) bobot 15%
//   • Jarak ke zona searah terdekat (ATR) bobot 15%
// Uji ulang menunjukkan harga intraday XAU/USD yang sudah melebar cenderung
// berbalik, jadi skor tinggi = jangan kejar, tunggu pullback ke zona.
import { atrSeries, clamp, emaSeries, sessionVwap, type Bar } from './core'
import type { RankedZone } from './zones'

export type FomoFactor = { key: string; label: string; detail: string; value: number; weight: number }
export type FomoSide = { score: number; level: 'Rendah' | 'Sedang' | 'Tinggi'; factors: FomoFactor[]; top: FomoFactor | null }
export type FomoResult = { buy: FomoSide; sell: FomoSide; atr: number; ema20: number; vwap: number | null }

export function fomoRisk(price: number, m15: Bar[], m5: Bar[], zones: RankedZone[]): FomoResult | null {
  if (!(price > 0) || m15.length < 25 || m5.length < 20) return null
  const atr15 = atrSeries(m15).at(-1) || 0
  const atr5 = atrSeries(m5).at(-1) || 0
  if (!(atr15 > 0) || !(atr5 > 0)) return null
  const ema20 = emaSeries(m15.map(bar => bar.c), 20).at(-1)!
  const vwap = sessionVwap(m5)
  const window = m15.slice(-20)
  const hi = Math.max(...window.map(bar => bar.h), price)
  const lo = Math.min(...window.map(bar => bar.l), price)
  const pos = hi > lo ? (price - lo) / (hi - lo) : 0.5
  const recent = m5.slice(-3)
  const push = (price - recent[0].o) / atr5

  function side(buy: boolean): FomoSide {
    const sign = buy ? 1 : -1
    const emaGap = (price - ema20) * sign / atr15
    const vwapGap = vwap === null ? 0 : (price - vwap) * sign / atr15
    const edge = buy ? pos : 1 - pos
    const own = zones.filter(zone => zone.kind === (buy ? 'demand' : 'supply')).sort((a, b) => a.distance - b.distance)[0]
    const zoneGap = own ? own.distance / atr15 : null
    const factors: FomoFactor[] = [
      { key: 'ema', label: 'Jarak dari EMA20 M15', detail: `${emaGap >= 0 ? '+' : ''}${emaGap.toFixed(1)}×ATR`, value: clamp(emaGap / 2.5, 0, 1), weight: 0.3 },
      { key: 'vwap', label: 'Jarak dari VWAP sesi', detail: vwap === null ? 'VWAP belum ada' : `${vwapGap >= 0 ? '+' : ''}${vwapGap.toFixed(1)}×ATR`, value: clamp(vwapGap / 3, 0, 1), weight: 0.2 },
      { key: 'range', label: buy ? 'Dekat puncak range M15' : 'Dekat dasar range M15', detail: `${Math.round(edge * 100)}% dari range 20 candle`, value: clamp((edge - 0.5) / 0.5, 0, 1), weight: 0.2 },
      { key: 'push', label: 'Dorongan 3 candle M5', detail: `${(push * sign) >= 0 ? '+' : ''}${(push * sign).toFixed(1)}×ATR M5`, value: clamp(push * sign / 1.5, 0, 1), weight: 0.15 },
      { key: 'zone', label: buy ? 'Jarak ke demand terdekat' : 'Jarak ke supply terdekat', detail: zoneGap === null ? 'Belum ada zona searah' : `${zoneGap.toFixed(1)}×ATR`, value: zoneGap === null ? 0.7 : clamp(zoneGap / 3, 0, 1), weight: 0.15 },
    ]
    const score = Math.round(factors.reduce((sum, factor) => sum + factor.value * factor.weight, 0) * 100)
    const top = [...factors].sort((a, b) => b.value * b.weight - a.value * a.weight)[0]
    return { score, level: score >= 60 ? 'Tinggi' : score >= 35 ? 'Sedang' : 'Rendah', factors, top: top.value > 0.05 ? top : null }
  }
  return { buy: side(true), sell: side(false), atr: atr15, ema20, vwap }
}
