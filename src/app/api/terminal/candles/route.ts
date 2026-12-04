import { NextResponse } from 'next/server'
import { fetchCandles } from '@/lib/terminal-market-data'
import type { TF } from '@/lib/twelvedata'

const VALID: TF[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1']
// Simbol yang boleh diminta lewat query ?symbol= — whitelist supaya endpoint tak
// disalahgunakan untuk fetch simbol sembarang. XAU/USD = chart harga utama;
// UUP/IEF = proxy candle DXY & yield 10Y untuk pilar Makro per-timeframe.
// VIXY/SPY/QQQ/BTC/USD/XAG/USD = halaman detail market (/terminal/data/market/*),
// simbol yang sama persis sudah dipakai live-quote di /api/terminal/crossasset.
// Pasangan forex mayor = bahan indeks dolar sintetis (src/lib/dollar-fx.ts).
// Dipakai karena UUP adalah ETF yang BEKU di luar jam bursa AS — forex trading
// ~24 jam sehingga pilar Makro tetap hidup di sesi Asia/Eropa.
const ALLOWED_SYMBOLS = new Set([
  'XAU/USD', 'UUP', 'IEF', 'VIXY', 'SPY', 'QQQ', 'BTC/USD', 'XAG/USD',
  'EUR/USD', 'USD/JPY', 'GBP/USD', 'USD/CHF',
])
const cache = new Map<string, { data: Awaited<ReturnType<typeof fetchCandles>>; at: number }>()
// TF besar (H4/D1) berubah lambat → cache lebih lama biar hemat kredit.
const xauTtl: Partial<Record<TF, number>> = { M1: 10_000, M5: 5_000, M15: 15_000 }
const ttl = (tf: TF, symbol: string) => (symbol === 'XAU/USD' ? xauTtl[tf] : undefined) ?? ttlForTimeframe(tf)
const ttlForTimeframe = (tf: TF) => (tf === 'D1' ? 30 * 60_000 : tf === 'H4' ? 10 * 60_000 : 45_000)

export async function GET(req: Request) {
  const url = new URL(req.url)
  const tf = (url.searchParams.get('tf') ?? 'M5') as TF
  const symbol = url.searchParams.get('symbol') ?? 'XAU/USD'
  if (!VALID.includes(tf)) return NextResponse.json({ error: 'tf tidak valid' }, { status: 400 })
  if (!ALLOWED_SYMBOLS.has(symbol)) return NextResponse.json({ error: 'symbol tidak valid' }, { status: 400 })

  const cacheKey = `${symbol}:${tf}`
  const now = Date.now()
  const hit = cache.get(cacheKey)
  if (hit && now - hit.at < ttl(tf, symbol)) return NextResponse.json(hit.data)
  try {
    const data = await fetchCandles(tf, symbol)
    cache.set(cacheKey, { data, at: now })
    return NextResponse.json(data)
  } catch (err) {
    if (hit) return NextResponse.json(hit.data)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'fetch failed' }, { status: 502 })
  }
}
