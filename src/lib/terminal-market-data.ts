import {
  fetchCandles as fetchTwelveCandles,
  fetchDailyPivots as fetchTwelvePivots,
  fetchQuote as fetchTwelveQuote,
  type TDCandle,
  type TDQuote,
  type TF,
} from './twelvedata'

const ROOT = 'https://biquote.io/api'
const INTERVAL: Record<TF, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d' }
const DAY = 86_400_000

// Simbol Twelve Data yang punya padanan di biquote. Semua indikator yang memakai
// candle ini bersifat relatif (EMA, RSI, VWAP), jadi skala harga DXY vs UUP
// atau US500 vs SPY tidak berpengaruh. IEF dan VIXY tidak ada di biquote.
const BIQUOTE_SYMBOL: Record<string, string> = {
  'XAU/USD': 'XAUUSD', UUP: 'DXY', SPY: 'US500', QQQ: 'USTEC', 'BTC/USD': 'BTCUSD', 'XAG/USD': 'XAGUSD',
  'EUR/USD': 'EURUSD', 'USD/JPY': 'USDJPY', 'GBP/USD': 'GBPUSD', 'USD/CHF': 'USDCHF',
}

type Bar = {
  openTime: string
  open: number
  high: number
  low: number
  close: number
  isOpen: boolean
  tickVolume?: number
}

type Tick = { mid: number; bid?: number; ask?: number; spread?: number; timestamp: string; stale: boolean; marketState: string }
export type MarketCandle = TDCandle & { v?: number }
type Row = MarketCandle & { complete: boolean }

async function request<T>(path: string, revalidate: number): Promise<T> {
  const response = await fetch(`${ROOT}${path}`, {
    next: { revalidate },
    signal: AbortSignal.timeout(4_000),
  })
  if (!response.ok) throw new Error(`biquote HTTP ${response.status}`)
  return response.json() as Promise<T>
}

const revalidateFor = (tf: TF) => tf === 'D1' || tf === 'H4' ? 60 : tf === 'M5' ? 5 : tf === 'M1' ? 10 : tf === 'M15' ? 15 : 30

async function candles(symbol: string, tf: TF, count: number): Promise<Row[]> {
  const params = new URLSearchParams({ interval: INTERVAL[tf], limit: String(count) })
  const data = await request<{ bars: Bar[] }>(`/${symbol}/ohlc?${params}`, revalidateFor(tf))
  const bars = data.bars.map(bar => ({
    o: bar.open, h: bar.high, l: bar.low, c: bar.close,
    t: Date.parse(bar.openTime), complete: bar.isOpen === false,
    ...(Number.isFinite(bar.tickVolume) && bar.tickVolume! > 0 ? { v: bar.tickVolume } : {}),
  }))
  if (!bars.length || bars.some(({ o, h, l, c, t }) =>
    ![o, h, l, c].every(value => Number.isFinite(value) && value > 0) || !Number.isFinite(t)
  )) throw new Error('biquote candle tidak valid')
  return bars.sort((a, b) => a.t - b.t)
}

/**
 * Candle D1 biquote punya dua cacat: (1) bar Minggu hanya sesi malam sebagian,
 * sehingga hari Senin membaca "kemarin" = potongan Minggu; (2) sebagian bar Jumat
 * hilang. Normalisasi: lipat bar Minggu ke hari Senin berikutnya, lalu isi hari
 * kerja yang hilang dari candle H4 (dikelompokkan per hari UTC).
 */
export function normalizeDaily(daily: Row[], h4: Row[] = []): Row[] {
  const byDay = new Map<number, Row>()
  const merge = (day: number, bar: Row, complete: boolean) => {
    const prev = byDay.get(day)
    byDay.set(day, prev
      ? { t: day, o: prev.t <= bar.t ? prev.o : bar.o, h: Math.max(prev.h, bar.h), l: Math.min(prev.l, bar.l), c: bar.t >= prev.t ? bar.c : prev.c, v: (prev.v ?? 0) + (bar.v ?? 0) || undefined, complete: prev.complete && complete }
      : { ...bar, t: day, complete })
  }
  const tradingDay = (t: number) => {
    const day = Math.floor(t / DAY) * DAY
    const weekday = new Date(day).getUTCDay()
    return weekday === 0 ? day + DAY : weekday === 6 ? day + 2 * DAY : day
  }
  // Bar Minggu dilipat ke Senin; urutkan dulu agar open = bar paling awal.
  const sorted = [...daily].sort((a, b) => a.t - b.t)
  for (const bar of sorted) {
    const day = tradingDay(bar.t)
    // Bar Minggu belum "complete" untuk Senin sampai Senin selesai.
    merge(day, { ...bar }, day === Math.floor(bar.t / DAY) * DAY ? bar.complete : false)
  }
  // Senin yang sudah selesai: tandai complete bila bar Senin aslinya complete.
  for (const bar of sorted) {
    const day = Math.floor(bar.t / DAY) * DAY
    if (new Date(day).getUTCDay() === 1 && bar.complete) {
      const row = byDay.get(day)
      if (row) row.complete = true
    }
  }
  if (h4.length) {
    const groups = new Map<number, Row[]>()
    for (const bar of h4) {
      const day = tradingDay(bar.t)
      if (!groups.has(day)) groups.set(day, [])
      groups.get(day)!.push(bar)
    }
    const first = sorted[0]?.t ?? 0
    const lastComplete = Math.max(...sorted.filter(bar => bar.complete).map(bar => bar.t), 0)
    for (const [day, bars] of groups) {
      if (byDay.has(day) || day < first || day > lastComplete) continue
      bars.sort((a, b) => a.t - b.t)
      byDay.set(day, {
        t: day, o: bars[0].o, h: Math.max(...bars.map(bar => bar.h)), l: Math.min(...bars.map(bar => bar.l)),
        c: bars[bars.length - 1].c, v: bars.reduce((sum, bar) => sum + (bar.v ?? 0), 0) || undefined, complete: true,
      })
    }
  }
  return [...byDay.values()].sort((a, b) => a.t - b.t)
}

async function dailyBars(count: number): Promise<Row[]> {
  const [daily, h4] = await Promise.all([
    candles('XAUUSD', 'D1', count + 6),
    candles('XAUUSD', 'H4', 200).catch((): Row[] => []),
  ])
  return normalizeDaily(daily, h4).slice(-count)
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

const strip = (rows: Row[]): MarketCandle[] => rows.map(({ o, h, l, c, t, v }) => (v ? { o, h, l, c, t, v } : { o, h, l, c, t }))

export function fetchCandles(tf: TF, symbol = 'XAU/USD'): Promise<MarketCandle[]> {
  const fallback = () => fetchTwelveCandles(tf, symbol)
  const mapped = BIQUOTE_SYMBOL[symbol]
  if (!mapped) return fallback()
  return withFallback(async () => {
    if (symbol === 'XAU/USD' && tf === 'D1') return strip(await dailyBars(150))
    return strip(await candles(mapped, tf, 150))
  }, fallback)
}

export type MarketQuote = TDQuote & { bid?: number; ask?: number; spread?: number }

export function fetchQuote(): Promise<MarketQuote> {
  return withFallback(async () => {
    const [tick, daily] = await Promise.all([
      request<Tick>('/XAUUSD', 5),
      dailyBars(3),
    ])
    const day = daily.at(-1)
    const previous = daily.filter(bar => bar.complete && bar.t < (day?.t ?? 0)).at(-1)
    const price = tick.mid
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(Date.parse(tick.timestamp)) ||
        (tick.stale && tick.marketState !== 'closed') || !day || !previous) {
      throw new Error('biquote quote tidak valid atau kedaluwarsa')
    }
    return {
      price, source: 'biquote', timestamp: Date.parse(tick.timestamp), marketState: tick.marketState,
      changePct: (price / previous.c - 1) * 100,
      dayHigh: Math.max(day.h, price),
      dayLow: Math.min(day.l, price),
      open: day.o,
      previousClose: previous.c,
      ...(Number.isFinite(tick.bid) ? { bid: tick.bid } : {}),
      ...(Number.isFinite(tick.ask) ? { ask: tick.ask } : {}),
      ...(Number.isFinite(tick.spread) && tick.spread! >= 0 ? { spread: tick.spread } : {}),
    }
  }, fetchTwelveQuote)
}

export function fetchDailyPivots() {
  return withFallback(async () => {
    const daily = await dailyBars(4)
    const today = daily.at(-1)
    const previous = daily.filter(bar => bar.complete && bar.t < (today?.t ?? 0)).at(-1)
    if (!previous) throw new Error('biquote pivot tidak tersedia')
    const { h, l, c } = previous
    const P = (h + l + c) / 3
    return { P, R1: 2 * P - l, R2: P + h - l, S1: 2 * P - h, S2: P - h + l }
  }, fetchTwelvePivots)
}
