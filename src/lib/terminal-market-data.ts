import {
  fetchCandles as fetchTwelveCandles,
  fetchDailyPivots as fetchTwelvePivots,
  fetchQuote as fetchTwelveQuote,
  type TDCandle,
  type TDQuote,
  type TF,
} from './twelvedata'

const BASE = 'https://api-fxpractice.oanda.com/v3'
const GOLD = 'XAU_USD'

type Candle = {
  time: string
  complete: boolean
  mid: { o: string; h: string; l: string; c: string }
}

type Pricing = {
  prices: { closeoutBid: string; closeoutAsk: string }[]
}

async function request<T>(path: string, revalidate: number): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${process.env.OANDA_API_TOKEN}` },
    next: { revalidate },
    signal: AbortSignal.timeout(4_000),
  })
  if (!response.ok) throw new Error(`OANDA HTTP ${response.status}`)
  return response.json() as Promise<T>
}

async function candles(tf: TF, count: number): Promise<(TDCandle & { complete: boolean })[]> {
  const params = new URLSearchParams({ granularity: tf === 'D1' ? 'D' : tf, price: 'M', count: String(count) })
  const data = await request<{ candles: Candle[] }>(
    `/instruments/${GOLD}/candles?${params}`,
    tf === 'D1' ? 60 : 30,
  )
  const bars = data.candles.map(({ mid, time, complete }) => ({
    o: Number(mid.o), h: Number(mid.h), l: Number(mid.l),
    c: Number(mid.c), t: Date.parse(time), complete,
  }))
  if (!bars.length || bars.some(({ o, h, l, c, t }) =>
    ![o, h, l, c].every(value => Number.isFinite(value) && value > 0) || !Number.isFinite(t)
  )) throw new Error('OANDA candle tidak valid')
  return bars.sort((a, b) => a.t - b.t)
}

async function withFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  if (process.env.OANDA_API_TOKEN) {
    try {
      return await primary()
    } catch (error) {
      if (!process.env.TWELVE_DATA_API_KEY) throw error
      console.warn('OANDA tidak tersedia, memakai Twelve Data', error instanceof Error ? error.name : 'Error')
    }
  }
  return fallback()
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
    const account = process.env.OANDA_ACCOUNT_ID
    if (!account) throw new Error('OANDA_ACCOUNT_ID belum diset')
    const [pricing, daily] = await Promise.all([
      request<Pricing>(`/accounts/${encodeURIComponent(account)}/pricing?instruments=${GOLD}`, 5),
      candles('D1', 3),
    ])
    const current = pricing.prices[0]
    const bid = Number(current?.closeoutBid)
    const ask = Number(current?.closeoutAsk)
    const day = daily.at(-1)
    const previous = daily.at(-2)
    if (!Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ask) || ask < bid || !day || !previous?.complete) {
      throw new Error('OANDA quote tidak valid')
    }
    const price = (bid + ask) / 2
    return {
      price,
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
    if (!previous) throw new Error('OANDA pivot tidak tersedia')
    const { h, l, c } = previous
    const P = (h + l + c) / 3
    return { P, R1: 2 * P - l, R2: P + h - l, S1: 2 * P - h, S2: P - h + l }
  }, fetchTwelvePivots)
}
