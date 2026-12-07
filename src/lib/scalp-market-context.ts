import { mappingSideways } from './mapping-sideways'
import { marketStructure } from './indicators'
import { efficiencyRatio, regimeOf, type Candle, type Dir, type TF, type TFData } from './terminal-signal'

const DURATION: Record<TF, number> = { M5: 300_000, M15: 900_000, H1: 3_600_000 }

// Level swing intraday (pivot lokal) dari candle — untuk zona S/R yang DEKAT harga (scalping).
// Swing high = high lebih tinggi dari `left` candle sebelum & `right` sesudahnya; swing low sebaliknya.
export function swingLevels(candles: Candle[], left = 3, right = 3, lookback = 70): { highs: number[]; lows: number[] } {
  const c = candles.slice(-lookback)
  const highs: number[] = [], lows: number[] = []
  for (let i = left; i < c.length - right; i++) {
    let isHigh = true, isLow = true
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue
      if (c[j].h >= c[i].h) isHigh = false
      if (c[j].l <= c[i].l) isLow = false
    }
    if (isHigh) highs.push(c[i].h)
    if (isLow) lows.push(c[i].l)
  }
  return { highs, lows }
}
// Replay closed candles so a reload does not reset the confirmed direction.
function confirmedScalpBias(m5: Candle[], m15: Candle[]) {
  let brokenAt: number | null = null
  let direction: Dir = 'NETRAL'
  let brokenDirection: Dir = 'NETRAL'
  let boundary: number | null = null
  let m15Count = 0
  let candidate: Dir = 'NETRAL'
  let candidateLevel: number | undefined
  let previous: Candle | undefined
  let brokenCandidate: { direction: Dir; level: number | undefined } | undefined

  for (const bar of m5) {
    const before = m15Count
    while (m15Count < m15.length && m15[m15Count].t + DURATION.M15 <= bar.t + DURATION.M5) m15Count++
    if (m15Count !== before) {
      const history = m15.slice(0, m15Count)
      const trend = marketStructure(history).label
      candidate = trend === 'Uptrend' ? 'BULLISH' : trend === 'Downtrend' ? 'BEARISH' : 'NETRAL'
      const swings = swingLevels(history)
      candidateLevel = candidate === 'BULLISH' ? swings.lows.at(-1) : candidate === 'BEARISH' ? swings.highs.at(-1) : undefined
    }
    const prior = previous?.t === bar.t - DURATION.M5 ? previous : undefined
    previous = bar
    if (!prior) continue

    if (direction !== 'NETRAL' && boundary !== null) {
      const support = direction === 'BULLISH'
      const protectedLevel = boundary
      const breaks = (price: number) => support ? price < protectedLevel : price > protectedLevel
      if (breaks(prior.c) && breaks(bar.c)) {
        brokenAt = bar.t + DURATION.M5
        brokenDirection = direction
        brokenCandidate = candidate === direction ? { direction, level: candidateLevel } : undefined
        direction = 'NETRAL'
        continue
      }
      if (candidate === direction && candidateLevel !== undefined && !breaks(bar.c)) {
        const tighterBoundary: number = support ? Math.max(boundary, candidateLevel) : Math.min(boundary, candidateLevel)
        if (support ? Math.min(prior.c, bar.c) > tighterBoundary : Math.max(prior.c, bar.c) < tighterBoundary) boundary = tighterBoundary
      }
      continue
    }

    if (candidate === 'NETRAL' || candidateLevel === undefined) continue
    if (candidate === brokenCandidate?.direction && candidateLevel === brokenCandidate.level) continue
    const entryBoundary = candidateLevel
    const bothOnSide = candidate === 'BULLISH'
      ? Math.min(prior.c, bar.c) > entryBoundary
      : Math.max(prior.c, bar.c) < entryBoundary
    if (bothOnSide) {
      direction = candidate
      boundary = entryBoundary
      brokenDirection = 'NETRAL'
      brokenCandidate = undefined
      brokenAt = null
    }
  }
  return { direction, boundary, brokenDirection, brokenAt }
}

export function structureDirection(frame: TFData): Dir {
  return frame.structure.label === 'Uptrend' ? 'BULLISH' :
    frame.structure.label === 'Downtrend' ? 'BEARISH' : 'NETRAL'
}

export function momentumDirection(score: number): Dir {
  return score > 15 ? 'BULLISH' : score < -15 ? 'BEARISH' : 'NETRAL'
}

const labels = { BULLISH: 'Bullish', BEARISH: 'Bearish', NETRAL: 'Netral' }

function m15RegimeStrength(m15: TFData) {
  return regimeOf({
    bbSqueeze: m15.boll.squeeze,
    adx: m15.adx,
    adxTrend: m15.adxTrend,
    trendUp: m15.plusDI >= m15.minusDI,
    er: efficiencyRatio(m15.candles.map(bar => bar.c), 14),
    diSpread: Math.abs(m15.plusDI - m15.minusDI),
  })
}

function sidewaysEvidence(m15: TFData) {
  const bars = m15.candles.slice(-8)
  if (bars.length < 8 || bars.some((b,i) => i > 0 && b.t - bars[i-1].t !== DURATION.M15)) return []
  const overlap = bars.slice(1).filter((b,i) => Math.min(b.h,bars[i].h) > Math.max(b.l,bars[i].l)).length
  const travel = bars.slice(1).reduce((sum,b,i) => sum + Math.abs(b.c-bars[i].c), 0)
  const inefficient = travel > 0 && Math.abs(bars[7].c-bars[0].c) <= travel * 0.35
  if (!inefficient || (overlap < 5 && m15.adxTrend !== 'turun')) return []
  return ['Dalam 8 candle M15, gerak bersih kecil dibanding total perjalanan harga.',
    overlap >= 5 ? `${overlap} dari 7 pasangan candle saling tumpang tindih.` : 'ADX melemah dibanding empat candle sebelumnya.']
}

export function m15MarketRegime(m15: TFData, now: number) {
  if (!scalpFrameFresh(m15, 'M15', now)) return null
  const closedAt = m15.candles.at(-1)!.t + DURATION.M15
  const trend = m15RegimeStrength(m15)
  const structure = structureDirection(m15)
  const directional = trend.phase === 'trending' && structure !== 'NETRAL' && trend.dir.toUpperCase() === structure
  const sideways = mappingSideways(m15, 'ranging')
  if (sideways.range && !sideways.breakout) {
    return { status: 'sideways' as const, evidence: [], detail: sideways.detail, range: sideways.range, closedAt }
  }
  if (directional && (!sideways.breakout || (sideways.breakout === 'up') === (trend.dir === 'bullish'))) {
    return { status: trend.dir === 'bullish' ? 'bullish' as const : 'bearish' as const, evidence: sidewaysEvidence(m15), detail: m15.structure.detail, range: null, closedAt }
  }
  return {
    status: 'transition' as const,
    evidence: sidewaysEvidence(m15),
    detail: sideways.breakout
      ? `Candle M15 ditutup ${sideways.breakout === 'up' ? 'di atas' : 'di bawah'} batas range ${(sideways.breakout === 'up' ? sideways.range?.high : sideways.range?.low)?.toFixed(2)}. Tren ${sideways.breakout === 'up' ? 'naik' : 'turun'} belum terkonfirmasi.`
      : 'Tren dan range M15 belum terkonfirmasi.',
    range: sideways.range,
    closedAt,
  }
}

export function scalpMarketContext(tf: Record<TF, TFData>) {
  const { M5: m5, M15: m15, H1: h1 } = tf
  const bias = confirmedScalpBias(m5.candles, m15.candles)
  const h1Direction = structureDirection(h1)
  const opposed = bias.direction !== 'NETRAL' && h1Direction !== 'NETRAL' && h1Direction !== bias.direction
  const h1Label = labels[h1Direction] + (opposed ? ' · Berlawanan' :
    h1Direction !== 'NETRAL' && h1Direction === bias.direction ? ' · Searah' : '')
  const biasLabel = bias.direction === 'NETRAL' && bias.brokenDirection !== 'NETRAL'
    ? `Bias ${labels[bias.brokenDirection].toLowerCase()} batal · ${bias.brokenDirection === 'BULLISH' ? 'Bearish' : 'Bullish'} belum terkonfirmasi` : labels[bias.direction]

  const rawRegime = m15RegimeStrength(m15)
  const regime = bias.brokenDirection !== 'NETRAL' ||
    (rawRegime.phase === 'trending' && rawRegime.dir.toUpperCase() !== bias.direction)
    ? { ...rawRegime, phase: 'ranging' as const, dir: 'netral' as const, label: 'Transisi',
        c: 'text-amber-400', desc: 'Arah tren M15 belum terkonfirmasi oleh struktur.' }
    : rawRegime

  const m5Direction = momentumDirection(m5.momentum)
  const correction = bias.direction !== 'NETRAL' && m5Direction !== 'NETRAL' && m5Direction !== bias.direction
  const confirmation = opposed ? 'Konteks H1 berlawanan dengan struktur M15' :
    m5Direction === 'NETRAL' || m5Direction !== bias.direction ? 'Menunggu momentum M5 searah struktur M15' : undefined

  return { bias, biasLabel, h1Label, regime, sideways: mappingSideways(m15, regime.phase), confirmation, momentum: m5.momentum,
    momentumLabel: labels[m5Direction] + (correction ? ' · Koreksi' : ''),
    momentumM15Label: labels[momentumDirection(m15.momentum)] }
}

export function scalpFrameFresh(frame: TFData, timeframe: TF, now: number) {
  const latest = frame.candles.at(-1)
  const duration = DURATION[timeframe]
  return frame.candles.length >= 35 && !!latest && latest.t + duration <= now &&
    now - latest.t <= 2 * duration + 60_000
}

export function scalpCandlesFresh(tf: Record<TF, TFData>, now: number, frames: TF[] = ['M5', 'M15', 'H1']) {
  return frames.every(frame => scalpFrameFresh(tf[frame], frame, now))
}
