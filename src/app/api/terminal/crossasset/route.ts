import { NextResponse } from 'next/server'
import { fetchCrossAsset, type Cross } from '@/lib/cross-asset'
import { usMarketOpen } from '@/lib/terminal-signal'

// Kuotasi lintas-aset (sentimen risiko, dolar, BTC, perak). Sumber & alasan
// penggantian Twelve Data: lihat src/lib/cross-asset.ts. Bentuk respons tidak berubah.
let cache: { data: Cross; at: number } | null = null
const TTL_MS = 30_000 // biquote tanpa kuota — cukup pendek agar segar, cukup panjang agar sopan

export async function GET() {
  const now = Date.now()
  if (cache && now - cache.at < TTL_MS) return NextResponse.json(cache.data)
  try {
    const data = await fetchCrossAsset(usMarketOpen(now))
    cache = { data, at: now }
    return NextResponse.json(data)
  } catch (err) {
    if (cache) return NextResponse.json(cache.data)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'fetch failed' }, { status: 502 })
  }
}
