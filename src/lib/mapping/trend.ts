// Pembacaan arah per timeframe + bias dominan.
//
// Uji ulang (scripts/mapping-replay.ts, data biquote) menunjukkan kemiringan
// EMA20 pada D1 dan H4 searah dengan pergerakan 4–12 candle berikutnya lebih
// sering dari base rate (±64–69% vs ±53–56%), sedangkan sinyal tren M15–H1
// TIDAK punya daya prediksi (cenderung berbalik / mean-revert). Karena itu:
//   • Bias dominan = D1 + H4.
//   • M5–H1 hanya dibaca sebagai posisi/momentum untuk timing, bukan arah.
import { atrSeries, emaSeries, swingPoints, type Bar, type Direction, type MapTF } from './core'
import { regimeSeries, type RegimeState } from './regime'
import { TF_MS } from './core'
import { signedUsd, toPips, volLevel, type VolLevel } from './words'

export type TfRead = {
  tf: MapTF
  direction: Direction
  /** Perubahan EMA20 dalam 5 candle, dibagi ATR. */
  slope: number
  structure: 'HH/HL' | 'LH/LL' | 'Campur'
  regime: RegimeState | null
  atr: number
  /** Rata-rata gerak satu candle dalam pips (ATR14 × 10). */
  avgMovePips: number
  /** ATR7 / ATR40: > 1 = sedang lebih lincah dari biasanya. */
  volRatio: number
  volLevel: VolLevel
  ema20: number
  close: number
  closedAt: number
}

export const SLOPE_MIN = 0.3

export function readTimeframe(bars: Bar[], tf: MapTF): TfRead | null {
  if (bars.length < 30) return null
  const closes = bars.map(bar => bar.c)
  const ema = emaSeries(closes, 20)
  const atr = atrSeries(bars)
  const i = bars.length - 1
  const a = atr[i] || 1e-9
  const slope = (ema[i] - ema[i - 5]) / a
  const close = bars[i].c
  const direction: Direction = slope >= SLOPE_MIN && close > ema[i] ? 'bullish'
    : slope <= -SLOPE_MIN && close < ema[i] ? 'bearish' : 'neutral'
  const slowAtr = atrSeries(bars, 40)[i] || a
  const fastAtr = atrSeries(bars, 7)[i] || a
  const volRatio = fastAtr / slowAtr
  const swings = swingPoints(bars.slice(-80), 2)
  const [h1, h2] = swings.highs.slice(-2).map(point => point.price)
  const [l1, l2] = swings.lows.slice(-2).map(point => point.price)
  const structure = h2 !== undefined && l2 !== undefined
    ? h2 > h1 && l2 > l1 ? 'HH/HL' : h2 < h1 && l2 < l1 ? 'LH/LL' : 'Campur' : 'Campur'
  return {
    tf, direction, slope, structure, regime: regimeSeries(bars, TF_MS[tf])?.state ?? null,
    atr: a, avgMovePips: toPips(a), volRatio, volLevel: volLevel(volRatio), ema20: ema[i], close, closedAt: bars[i].t + TF_MS[tf],
  }
}

export type Bias = {
  direction: Direction
  strength: 'kuat' | 'sedang' | 'lemah'
  basis: MapTF[]
  reasons: string[]
}

const word = { bullish: 'naik', bearish: 'turun', neutral: 'datar' } as const
export const structureWord = { 'HH/HL': 'puncak & lembah makin tinggi', 'LH/LL': 'puncak & lembah makin rendah', Campur: 'struktur campur' } as const

/** Bias dominan dari D1 dan H4 (lihat catatan uji ulang di atas). */
export function dominantBias(d1: TfRead | null, h4: TfRead | null): Bias {
  const reads = [d1, h4].filter((read): read is TfRead => !!read)
  if (!reads.length) return { direction: 'neutral', strength: 'lemah', basis: [], reasons: ['Data D1/H4 belum tersedia'] }
  const reasons = reads.map(read => `${read.tf}: rata-rata 20 candle ${word[read.direction]} (${signedUsd(read.slope * read.atr)} / 5 candle), ${structureWord[read.structure]}`)
  const dirs = reads.map(read => read.direction)
  if (dirs.length === 2 && dirs[0] !== 'neutral' && dirs[0] === dirs[1]) {
    return { direction: dirs[0], strength: 'kuat', basis: ['D1', 'H4'], reasons }
  }
  if (dirs.includes('bullish') && dirs.includes('bearish')) {
    return { direction: 'neutral', strength: 'lemah', basis: reads.map(read => read.tf), reasons: [...reasons, 'D1 dan H4 berlawanan'] }
  }
  const active = reads.find(read => read.direction !== 'neutral')
  if (active) return { direction: active.direction, strength: 'sedang', basis: [active.tf], reasons }
  return { direction: 'neutral', strength: 'lemah', basis: reads.map(read => read.tf), reasons }
}

const WEIGHT: Partial<Record<MapTF, number>> = { D1: 3, H4: 3, H1: 2, M30: 1.5, M15: 1, M5: 0.5 }

/** Skor keselarasan −100..+100 dan daftar konflik antar timeframe. */
export function alignment(reads: TfRead[]) {
  let sum = 0, total = 0
  for (const read of reads) {
    const weight = WEIGHT[read.tf] ?? 0
    total += weight
    sum += weight * (read.direction === 'bullish' ? 1 : read.direction === 'bearish' ? -1 : 0)
  }
  const score = total ? Math.round(sum / total * 100) : 0
  const higher = reads.filter(read => read.tf === 'D1' || read.tf === 'H4').filter(read => read.direction !== 'neutral')
  const lower = reads.filter(read => read.tf === 'M5' || read.tf === 'M15' || read.tf === 'M30' || read.tf === 'H1')
  const conflicts: string[] = []
  for (const big of higher) {
    const against = lower.filter(read => read.direction !== 'neutral' && read.direction !== big.direction)
    if (against.length) conflicts.push(`${big.tf} ${word[big.direction]}, ${against.map(read => read.tf).join('/')} ${word[against[0].direction]}`)
  }
  const label = Math.abs(score) >= 60 ? 'Selaras kuat' : Math.abs(score) >= 30 ? 'Cukup selaras' : 'Tidak selaras'
  return { score, label, conflicts }
}

export type DayBiasPart = { key: 'D1' | 'H4' | 'H1' | 'pivot'; label: string; direction: Direction; weight: number }
export type DayBias = {
  direction: Direction
  /** −6..+6: D1 ×2, H4 ×2, H1 ×1, posisi vs Pivot ×1. */
  score: number
  strength: 'kuat' | 'sedang' | 'lemah'
  parts: DayBiasPart[]
  /** Satu kalimat alasan, mis. "H4 bullish, harga di atas Pivot; D1 & H1 netral". */
  summary: string
}

/**
 * Bias hari ini = SATU arah acuan untuk semua kartu (kesimpulan, panduan entry,
 * level kunci, dashboard). Gabungan arah D1, H4, H1 dan posisi harga vs Pivot.
 */
export function dayBias(d1: TfRead | null, h4: TfRead | null, h1: TfRead | null, price: number | null, pivot: number | null): DayBias {
  const parts: DayBiasPart[] = [
    { key: 'D1', label: 'D1', direction: d1?.direction ?? 'neutral', weight: 2 },
    { key: 'H4', label: 'H4', direction: h4?.direction ?? 'neutral', weight: 2 },
    { key: 'H1', label: 'H1', direction: h1?.direction ?? 'neutral', weight: 1 },
    { key: 'pivot', label: 'Pivot', direction: price === null || pivot === null ? 'neutral' : price > pivot ? 'bullish' : price < pivot ? 'bearish' : 'neutral', weight: 1 },
  ]
  const score = parts.reduce((sum, part) => sum + part.weight * (part.direction === 'bullish' ? 1 : part.direction === 'bearish' ? -1 : 0), 0)
  const direction: Direction = score >= 2 ? 'bullish' : score <= -2 ? 'bearish' : 'neutral'
  const strength = Math.abs(score) >= 4 ? 'kuat' : Math.abs(score) >= 2 ? 'sedang' : 'lemah'
  const say = (part: DayBiasPart) => part.key === 'pivot'
    ? `harga ${part.direction === 'bullish' ? 'di atas' : part.direction === 'bearish' ? 'di bawah' : 'di'} Pivot`
    : `${part.label} ${part.direction === 'neutral' ? 'netral' : part.direction}`
  const active = parts.filter(part => part.direction !== 'neutral')
  const flat = parts.filter(part => part.direction === 'neutral' && part.key !== 'pivot')
  const summary = (active.length ? active.map(say).join(', ') : 'Semua timeframe besar netral') +
    (flat.length && active.length ? `; ${flat.map(part => part.label).join(' & ')} netral` : '')
  return { direction, score, strength, parts, summary }
}
