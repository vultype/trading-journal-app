// Regime market per timeframe, dihitung dengan me-replay candle tertutup agar
// hasilnya sama setelah reload dan memakai histeresis supaya tidak flip-flop.
//
// Fitur per candle:
//   • ER   = Kaufman efficiency ratio 14 (lurus vs bolak-balik)
//   • ADX  = kekuatan tren Wilder 14
//   • slope = perubahan EMA20 dalam 5 candle, dibagi ATR
//   • range12 = lebar high-low 12 candle terakhir dibagi ATR
// Skor kekuatan tren 0–100 = 40% ER + 35% ADX(12→30) + 25% |slope|(0→1,2).
// Aturan:
//   • Trending: skor ≥ 60 (bertahan selama ≥ 45), close di sisi EMA20 searah slope,
//     |slope| ≥ 0,25.
//   • Sideways: skor < 35 dan range12 ≤ 4,5×ATR.
//   • Selain itu: transisi.
//   • Perubahan status butuh 3 candle berturut-turut (1 candle bila skor ≥ 75).
import { adxSeries, atrSeries, clamp, efficiencyAt, emaSeries, type Bar } from './core'

import { move, usd } from './words'
export type RegimeState = 'bullish' | 'bearish' | 'sideways' | 'transition'
/** slope = kemiringan EMA20 (5 candle) dalam satuan ATR; dipakai untuk arah condong saat transisi. */
export type RegimePoint = { t: number; state: RegimeState; strength: number; slope?: number }
export type RegimeResult = {
  state: RegimeState
  strength: number
  confidence: number
  since: number
  closedAt: number
  reasons: string[]
  range: { low: number; high: number } | null
  history: RegimePoint[]
  /** Status sebelum status sekarang (untuk narasi "bias X batal"). */
  previous: RegimeState | null
  /** Transisi dengan tren lemah dan range rapat: calon sideways. */
  potentialSideways: boolean
  /** ATR 7 candle dibanding ATR 40 candle. < 0,7 = market sepi. */
  activity: number
  rangeStats: { touchesTop: number; touchesBottom: number; widthAtr: number; width: number } | null
  /**
   * Kotak sideways acuan: saat sideways = 12 candle sebelum candle terakhir; saat
   * transisi setelah sideways (≤ 24 candle lalu) = 12 candle terakhir fase sideways.
   */
  box: { low: number; high: number } | null
  /** Candle M15 terakhir close di luar kotak sideways. */
  breakout: 'up' | 'down' | null
  metrics: { er: number; adx: number; slope: number; rangeAtr: number; atr: number; ema20: number }
}

export const REGIME_PARAMS = { enter: 60, stay: 45, sideways: 35, minSlope: 0.25, rangeAtr: 4.5, confirm: 3, fast: 75 }

export function regimeSeries(bars: Bar[], duration: number, params = REGIME_PARAMS): RegimeResult | null {
  if (bars.length < 40) return null
  const closes = bars.map(bar => bar.c)
  const atr = atrSeries(bars)
  const ema = emaSeries(closes, 20)
  const adx = adxSeries(bars)
  let state: RegimeState = 'transition'
  let since = bars[30].t
  let pending: RegimeState | null = null
  let pendingCount = 0
  const history: RegimePoint[] = []
  let last = { er: 0, adx: 0, slope: 0, rangeAtr: 0, strength: 0 }

  for (let i = 30; i < bars.length; i++) {
    const a = atr[i] || 1e-9
    const er = efficiencyAt(closes, i)
    const slope = (ema[i] - ema[i - 5]) / a
    const window = bars.slice(i - 11, i + 1)
    const rangeAtr = (Math.max(...window.map(bar => bar.h)) - Math.min(...window.map(bar => bar.l))) / a
    const strength = Math.round(100 * (0.4 * er + 0.35 * clamp((adx[i] - 12) / 18, 0, 1) + 0.25 * clamp(Math.abs(slope) / 1.2, 0, 1)))
    const dir: RegimeState = slope > 0 ? 'bullish' : 'bearish'
    const sideOk = dir === 'bullish' ? bars[i].c > ema[i] : bars[i].c < ema[i]
    const threshold: number = state === dir ? params.stay : params.enter
    const raw: RegimeState = strength >= threshold && sideOk && Math.abs(slope) >= params.minSlope ? dir
      : strength < params.sideways && rangeAtr <= params.rangeAtr ? 'sideways' : 'transition'

    if (raw === state) { pending = null; pendingCount = 0 }
    else {
      pendingCount = raw === pending ? pendingCount + 1 : 1
      pending = raw
      const needed = (raw === 'bullish' || raw === 'bearish') && strength >= params.fast ? 1 : params.confirm
      if (pendingCount >= needed) { state = raw; since = bars[i].t; pending = null; pendingCount = 0 }
    }
    history.push({ t: bars[i].t, state, strength, slope: Math.round(slope * 100) / 100 })
    last = { er, adx: adx[i], slope, rangeAtr, strength }
  }

  const lastBar = bars[bars.length - 1]
  const window = bars.slice(-12)
  const range = state === 'sideways' || state === 'transition'
    ? { low: Math.min(...window.map(bar => bar.l)), high: Math.max(...window.map(bar => bar.h)) } : null
  const atrNow = atr[atr.length - 1] || 1e-9
  const tolerance = 0.2 * atrNow
  const rangeStats = range ? {
    touchesTop: window.filter(bar => bar.h >= range.high - tolerance).length,
    touchesBottom: window.filter(bar => bar.l <= range.low + tolerance).length,
    widthAtr: (range.high - range.low) / atrNow,
    width: range.high - range.low,
  } : null
  const previous = [...history].reverse().find(point => point.state !== state)?.state ?? null
  // Kotak sideways acuan & breakout: bandingkan close terakhir dengan range SEBELUM candle itu,
  // supaya candle yang menembus tidak ikut memperlebar range-nya sendiri.
  let box: { low: number; high: number } | null = null
  const boxOf = (end: number) => {
    const slice = bars.slice(Math.max(0, end - 11), end + 1)
    return { low: Math.min(...slice.map(bar => bar.l)), high: Math.max(...slice.map(bar => bar.h)) }
  }
  if (state === 'sideways') box = boxOf(bars.length - 2)
  else if (state === 'transition') {
    const k = history.map(point => point.state).lastIndexOf('sideways')
    if (k >= 0 && history.length - 1 - k <= 24) box = boxOf(30 + k - (k === history.length - 1 ? 1 : 0))
  }
  const breakout = box ? lastBar.c > box.high ? 'up' as const : lastBar.c < box.low ? 'down' as const : null : null
  const potentialSideways = state === 'transition' && last.strength < params.stay && last.rangeAtr <= params.rangeAtr + 1.5
  const slow = atrSeries(bars, 40).at(-1) || atrNow
  const fast = atrSeries(bars, 7).at(-1) || atrNow
  const activity = fast / slow
  const slopeUsd = Math.abs(last.slope) * atrNow
  const reasons = [
    `Gerak harga ${last.er >= 0.4 ? 'lurus searah' : last.er <= 0.2 ? 'bolak-balik (choppy)' : 'cukup searah'} — efisiensi ${Math.round(last.er * 100)}%`,
    `Kekuatan tren (ADX) ${last.adx.toFixed(0)} — ${last.adx >= 25 ? 'kuat' : last.adx < 18 ? 'lemah' : 'menengah'}`,
    Math.abs(last.slope) < params.minSlope ? `Rata-rata 20 candle (EMA20) datar — hanya bergeser ${usd(slopeUsd)} dalam 5 candle`
      : `Rata-rata 20 candle (EMA20) ${last.slope > 0 ? 'naik' : 'turun'} ${usd(slopeUsd)} dalam 5 candle`,
    `Rentang 3 jam terakhir (12 candle M15): ${move(last.rangeAtr * atrNow)}`,
  ]
  const confidence = state === 'sideways' ? clamp(100 - last.strength, 0, 100)
    : state === 'transition' ? clamp(50 - Math.abs(last.strength - 47) , 20, 50) : last.strength
  return {
    state, strength: last.strength, confidence: Math.round(confidence), since,
    closedAt: lastBar.t + duration, reasons, range, history, previous, potentialSideways, activity, rangeStats, box, breakout,
    metrics: { er: last.er, adx: last.adx, slope: last.slope, rangeAtr: last.rangeAtr, atr: atr[atr.length - 1], ema20: ema[ema.length - 1] },
  }
}

export const regimeLabel: Record<RegimeState, string> = {
  bullish: 'Trending bullish', bearish: 'Trending bearish', sideways: 'Sideways', transition: 'Transisi',
}

export type RegimeVerdict = {
  tone: 'bullish' | 'bearish' | 'neutral' | 'warning'
  title: string
  advice: string
}

/**
 * Kesimpulan satu kalimat per regime, untuk scalper (eksekusi M1/M5).
 * `htf` = bias D1/H4, dipakai hanya sebagai catatan searah / berlawanan.
 */
export function regimeVerdict(regime: RegimeResult, price: number, htf: 'bullish' | 'bearish' | 'neutral' = 'neutral'): RegimeVerdict {
  const word = { bullish: 'bullish', bearish: 'bearish' } as const
  if (regime.activity < 0.7 && regime.state !== 'bullish' && regime.state !== 'bearish') {
    return { tone: 'warning', title: 'Market sedang sepi', advice: `Volatilitas ${Math.round(regime.activity * 100)}% dari normal. Hindari scalping agresif; tunggu volume masuk (pembukaan London / New York).` }
  }
  if (regime.state === 'bullish' || regime.state === 'bearish') {
    const buy = regime.state === 'bullish'
    const against = htf !== 'neutral' && htf !== regime.state
    // Histeresis menahan status tren beberapa candle; peringatkan lebih awal bila tren mulai patah.
    const wrongSide = buy ? price < regime.metrics.ema20 : price > regime.metrics.ema20
    if (regime.strength < 50 || (regime.strength < 60 && wrongSide)) {
      return {
        tone: 'warning',
        title: `Trend ${word[regime.state]} melemah · jangan ${buy ? 'buy' : 'sell'} dulu`,
        advice: `Kekuatan tren turun ke ${regime.strength}${wrongSide ? ` dan harga sudah ${buy ? 'di bawah' : 'di atas'} rata-rata 20 candle M15 (EMA20)` : ''}. Tunggu tren berlanjut lagi, atau status berubah (sideways / berbalik).`,
      }
    }
    return {
      tone: regime.state,
      title: `Trend ${word[regime.state]}, fokus cari ${buy ? 'buy' : 'sell'}`,
      advice: `Tunggu harga pullback ke ${buy ? 'demand' : 'supply'} M15/M30, lalu cari konfirmasi di M1/M5. ${against ? `D1/H4 masih ${word[htf]} — pakai target pendek.` : htf === regime.state ? 'Searah dengan D1/H4.' : ''}`.trim(),
    }
  }
  if (regime.breakout && regime.box) {
    const up = regime.breakout === 'up'
    const edge = up ? regime.box.high : regime.box.low
    return { tone: 'warning', title: `Keluar dari sideways ke ${up ? 'atas' : 'bawah'} · ${up ? 'Bullish' : 'Bearish'} belum terkonfirmasi`, advice: `Candle M15 close ${up ? 'di atas' : 'di bawah'} batas range ${edge.toFixed(2)}. Tunggu retest batas itu bertahan sebelum ${up ? 'buy' : 'sell'}.` }
  }
  if (regime.state === 'sideways') {
    return {
      tone: 'neutral', title: 'Market sideways, wait and see dulu',
      advice: regime.range ? `Harga bolak-balik di range 3 jam terakhir (12 candle M15) ${regime.range.low.toFixed(2)}–${regime.range.high.toFixed(2)}, lebar ${move(regime.range.high - regime.range.low)}. Hindari tengah range; kalau mau scalping, buy dekat batas bawah dan sell dekat batas atas dengan stop ketat, atau tunggu breakout + retest.` : 'Tunggu breakout + retest sebelum mengikuti arah.',
    }
  }
  // Transisi: jelaskan dari mana dan mau ke mana.
  const leaning: 'bullish' | 'bearish' = regime.metrics.slope >= 0 ? 'bullish' : 'bearish'
  const prev = regime.previous
  if (prev === 'bullish' || prev === 'bearish') {
    if (leaning !== prev) {
      return { tone: 'warning', title: `Bias ${word[prev]} batal · ${word[leaning][0].toUpperCase() + word[leaning].slice(1)} belum terkonfirmasi`, advice: `Jangan ${prev === 'bullish' ? 'buy' : 'sell'} lagi dulu. Tunggu 3 candle M15 mengonfirmasi arah ${word[leaning]} atau harga masuk range.` }
    }
    return { tone: 'warning', title: `Trend ${word[prev]} melemah`, advice: `Momentum ${word[prev]} berkurang. Kurangi ukuran posisi; tunggu trend berlanjut atau berubah jadi sideways.` }
  }
  if (prev === 'sideways' && regime.box) {
    return { tone: 'neutral', title: 'Masih di dalam range · belum breakout', advice: `Range sideways ${regime.box.low.toFixed(2)}–${regime.box.high.toFixed(2)}. Breakout baru sah bila candle M15 close di luar batas lalu retest bertahan.` }
  }
  if (regime.potentialSideways) {
    return { tone: 'neutral', title: 'Potensi sideways, wait and see', advice: 'Tren melemah dan harga mulai berputar di range sempit. Pantau batas atas & bawah range di chart.' }
  }
  return { tone: 'neutral', title: `Transisi · condong ${word[leaning]}, belum terkonfirmasi`, advice: 'Arah belum jelas. Tunggu konfirmasi regime sebelum entry.' }
}
