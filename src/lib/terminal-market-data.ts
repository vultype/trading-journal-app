import {
  fetchCandles as fetchTwelveCandles,
  fetchDailyPivots as fetchTwelvePivots,
  fetchQuote as fetchTwelveQuote,
  type TDCandle,
  type TDQuote,
  type TF,
} from './twelvedata'

const BASE = 'https://biquote.io/api/XAUUSD'
const INTERVAL: Record<TF, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d' }

type Bar = {
  openTime: string
  open: number
  high: number
  low: number
  close: number
  isOpen: boolean
}

type Tick = { mid: number; timestamp: string; stale: boolean; marketState: string }

async function request<T>(path: string, revalidate: number): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    next: { revalidate },
    signal: AbortSignal.timeout(4_000),
  })
  if (!response.ok) throw new Error(`biquote HTTP ${response.status}`)
  return response.json() as Promise<T>
}

async function candles(tf: TF, count: number): Promise<(TDCandle & { complete: boolean })[]> {
  const params = new URLSearchParams({ interval: INTERVAL[tf], limit: String(count) })
  const data = await request<{ bars: Bar[] }>(`/ohlc?${params}`, tf === 'D1' ? 60 : tf === 'M5' ? 5 : tf === 'M1' ? 10 : tf === 'M15' ? 15 : 30)
  const bars = data.bars.map(bar => ({
    o: bar.open, h: bar.high, l: bar.low, c: bar.close,
    t: Date.parse(bar.openTime), complete: bar.isOpen === false,
  }))
  if (!bars.length || bars.some(({ o, h, l, c, t }) =>
    ![o, h, l, c].every(value => Number.isFinite(value) && value > 0) || !Number.isFinite(t)
  )) throw new Error('biquote candle tidak valid')
  return bars.sort((a, b) => a.t - b.t)
}

async function withFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await primary()
  } catch (error) {
    if (!process.env.TWELVE_DATA_API_KEY) throw error
    console.warn('biquote tidak tersedia, memakai Twelve Data', error instanceof Error ? error.name : 'Error')
    return fallback()
  }
}

export function fetchCandles(tf: TF, symbol = 'XAU/USD'): Promise<TDCandle[]> {
  const fallback = () => fetchTwelveCandles(tf, symbol)
  if (symbol !== 'XAU/USD') return fallback()
  return withFallback(async () => {
    const bars = await candles(tf, 150)
    return bars.map(({ o, h, l, c, t }) => ({ o, h, l, c, t }))
  }, fallback)
}

export function fetchQuote(): Promise<TDQuote> {
  return withFallback(async () => {
    const [tick, daily] = await Promise.all([
      request<Tick>('', 5),
      candles('D1', 3),
    ])
    const day = daily.at(-1)
    const previous = daily.at(-2)
    const price = tick.mid
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(Date.parse(tick.timestamp)) ||
        (tick.stale && tick.marketState !== 'closed') || !day || !previous?.complete) {
      throw new Error('biquote quote tidak valid atau kedaluwarsa')
    }
    return {
      price, source: 'biquote', timestamp: Date.parse(tick.timestamp), marketState: tick.marketState,
      changePct: (price / previous.c - 1) * 100,
      dayHigh: Math.max(day.h, price),
      dayLow: Math.min(day.l, price),
      open: day.o,
      previousClose: previous.c,
    }
  }, fetchTwelveQuote)
}

export function fetchDailyPivots() {
  return withFallback(async () => {
    const previous = (await candles('D1', 3)).filter(bar => bar.complete).at(-1)
    if (!previous) throw new Error('biquote pivot tidak tersedia')
    const { h, l, c } = previous
    const P = (h + l + c) / 3
    return { P, R1: 2 * P - l, R2: P + h - l, S1: 2 * P - h, S2: P - h + l }
  }, fetchTwelvePivots)
}
