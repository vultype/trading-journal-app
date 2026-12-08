// Fondasi engine Mapping: tipe candle, durasi timeframe, dan indikator berbasis
// deret (ATR, EMA, ADX) yang dihitung SEKALI per array lalu dipakai ulang.
// Semua fungsi di folder ini murni (tanpa React / fetch) agar bisa diuji ulang
// dengan data biquote lewat scripts/mapping-replay.ts.

export type Bar = { t: number; o: number; h: number; l: number; c: number; v?: number }
export type Side = 'bullish' | 'bearish'
export type Direction = Side | 'neutral'

export const TF_MS = {
  M1: 60_000, M5: 300_000, M15: 900_000, M30: 1_800_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
} as const
export type MapTF = keyof typeof TF_MS
export const MAP_TFS: MapTF[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1']

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Candle yang sudah tertutup pada waktu `now`. */
export function closedBars(bars: Bar[], tf: MapTF, now: number): Bar[] {
  const duration = TF_MS[tf]
  let end = bars.length
  while (end > 0 && bars[end - 1].t + duration > now) end--
  return end === bars.length ? bars : bars.slice(0, end)
}

/** Data dianggap segar bila candle tertutup terakhir tidak lebih tua dari 2 durasi (+1 menit). */
export function barsFresh(bars: Bar[], tf: MapTF, now: number) {
  const last = bars.at(-1)
  return !!last && now - (last.t + TF_MS[tf]) <= 2 * TF_MS[tf] + 60_000
}

/** ATR Wilder per bar. Nilai awal = rata-rata true range yang tersedia. */
export function atrSeries(bars: Bar[], period = 14): number[] {
  const out: number[] = new Array(bars.length)
  let atr = 0
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]
    const tr = i === 0 ? bar.h - bar.l
      : Math.max(bar.h - bar.l, Math.abs(bar.h - bars[i - 1].c), Math.abs(bar.l - bars[i - 1].c))
    atr = i < period ? (atr * i + tr) / (i + 1) : (atr * (period - 1) + tr) / period
    out[i] = atr
  }
  return out
}

export function emaSeries(values: number[], period: number): number[] {
  const k = 2 / (period + 1)
  const out: number[] = new Array(values.length)
  let prev = values[0] ?? 0
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[i] : values[i] * k + prev * (1 - k)
    out[i] = prev
  }
  return out
}

/** ADX Wilder per bar (0 sampai cukup data). */
export function adxSeries(bars: Bar[], period = 14): number[] {
  const out: number[] = new Array(bars.length).fill(0)
  let tr = 0, plus = 0, minus = 0, adx = 0, dxCount = 0, dxSum = 0
  for (let i = 1; i < bars.length; i++) {
    const { h, l } = bars[i], prev = bars[i - 1]
    const trueRange = Math.max(h - l, Math.abs(h - prev.c), Math.abs(l - prev.c))
    const up = h - prev.h, down = prev.l - l
    const pdm = up > down && up > 0 ? up : 0
    const mdm = down > up && down > 0 ? down : 0
    if (i <= period) { tr += trueRange; plus += pdm; minus += mdm }
    else { tr = tr - tr / period + trueRange; plus = plus - plus / period + pdm; minus = minus - minus / period + mdm }
    if (i < period) continue
    const pdi = tr ? 100 * plus / tr : 0
    const mdi = tr ? 100 * minus / tr : 0
    const dx = pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0
    if (dxCount < period) {
      dxSum += dx; dxCount++
      adx = dxSum / dxCount
    } else adx = (adx * (period - 1) + dx) / period
    out[i] = adx
  }
  return out
}

/** Kaufman efficiency ratio pada bar `i`: 1 = bergerak lurus, 0 = bolak-balik. */
export function efficiencyAt(closes: number[], i: number, n = 14) {
  if (i < n) return 0
  let path = 0
  for (let k = i - n + 1; k <= i; k++) path += Math.abs(closes[k] - closes[k - 1])
  return path ? Math.abs(closes[i] - closes[i - n]) / path : 0
}

/** VWAP sesi (anchor 00:00 UTC) dengan bobot tickVolume bila tersedia. */
export function sessionVwap(bars: Bar[]): number | null {
  const last = bars.at(-1)
  if (!last) return null
  const anchor = Math.floor(last.t / TF_MS.D1) * TF_MS.D1
  let pv = 0, vol = 0
  for (let i = bars.length - 1; i >= 0 && bars[i].t >= anchor; i--) {
    const bar = bars[i]
    const weight = bar.v && bar.v > 0 ? bar.v : 1
    pv += (bar.h + bar.l + bar.c) / 3 * weight
    vol += weight
  }
  return vol ? pv / vol : null
}

/** Pivot swing: high/low yang lebih ekstrem dari `side` candle kiri & kanan. */
export function swingPoints(bars: Bar[], side = 2) {
  const highs: { i: number; price: number }[] = []
  const lows: { i: number; price: number }[] = []
  for (let i = side; i < bars.length - side; i++) {
    let high = true, low = true
    for (let k = i - side; k <= i + side; k++) {
      if (k === i) continue
      if (bars[k].h >= bars[i].h) high = false
      if (bars[k].l <= bars[i].l) low = false
    }
    if (high) highs.push({ i, price: bars[i].h })
    if (low) lows.push({ i, price: bars[i].l })
  }
  return { highs, lows }
}
