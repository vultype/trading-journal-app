// Kuotasi lintas-aset untuk pilar Sentimen & Makro terminal.
//
// Sebelumnya SEMUA ini dari Twelve Data (6 simbol = 6 kredit per panggilan, tiap
// 45 dtk per tab). Kunci yang dipakai berbatas 800 kredit/hari, jadi habis dalam
// ±2 jam saat satu tab terbuka — setelah itu sentimen & makro mati total (502).
//
// Sekarang sumber utama biquote (tanpa kunci, tanpa kuota). Bentuk respons SENGAJA
// tidak berubah (kunci SPY/QQQ/VIXY/UUP/BTC/USD/XAG/USD) supaya klien & cron tidak
// perlu diubah. Nilainya:
//   SPY     ← US500   (indeks S&P 500 asli, bukan ETF)
//   QQQ     ← USTEC   (indeks Nasdaq 100 asli)
//   UUP     ← DXY     (indeks dolar ASLI, bukan ETF yang beku di luar jam bursa)
//   BTC/USD ← BTCUSD
//   XAG/USD ← XAGUSD
// VIX tidak tersedia di biquote → VIXY tetap dari Twelve Data, tetapi di-cache
// panjang (hanya ~40 kredit per hari bursa, bukan ratusan).

export type CrossQuote = { price: number; changePct: number } | null
export type Cross = Record<string, CrossQuote>

const BIQUOTE = 'https://biquote.io/api'
const TWELVE = 'https://api.twelvedata.com'
const FROM_BIQUOTE: Record<string, string> = {
  SPY: 'US500', QQQ: 'USTEC', UUP: 'DXY', 'BTC/USD': 'BTCUSD', 'XAG/USD': 'XAGUSD',
}

type Tick = { mid: number; dayDiffPercent: number; stale: boolean; marketState: string }

async function biquoteQuote(symbol: string): Promise<CrossQuote> {
  const response = await fetch(`${BIQUOTE}/${symbol}`, { cache: 'no-store', signal: AbortSignal.timeout(4_000) })
  if (!response.ok) throw new Error(`biquote ${symbol} HTTP ${response.status}`)
  const tick = (await response.json()) as Tick
  if (!Number.isFinite(tick.mid) || tick.mid <= 0 || !Number.isFinite(tick.dayDiffPercent)) {
    throw new Error(`biquote ${symbol} tidak valid`)
  }
  // Kuotasi basi saat pasar BUKA berarti feed mati — lebih jujur dianggap tidak
  // ada daripada dipakai seolah-olah hidup. Saat pasar tutup nilainya memang
  // beku di penutupan, dan itu tetap informasi yang sah.
  if (tick.stale && tick.marketState !== 'closed') return null
  return { price: tick.mid, changePct: tick.dayDiffPercent }
}

// Twelve Data: dipakai hanya untuk VIXY dan sebagai cadangan simbol lain.
async function twelveQuotes(symbols: string[]): Promise<Cross> {
  const key = process.env.TWELVE_DATA_API_KEY
  if (!key || !symbols.length) return {}
  const response = await fetch(`${TWELVE}/quote?symbol=${encodeURIComponent(symbols.join(','))}&apikey=${key}`, { cache: 'no-store', signal: AbortSignal.timeout(6_000) })
  const json = await response.json()
  if (json.status === 'error' || json.code) throw new Error(json.message || 'Twelve Data error')
  // Satu simbol → objek quote langsung; banyak simbol → dipetakan per simbol.
  const rows: Record<string, { close?: string; percent_change?: string }> = symbols.length === 1 ? { [symbols[0]]: json } : json
  const out: Cross = {}
  for (const symbol of symbols) {
    const q = rows[symbol]
    const price = parseFloat(q?.close ?? '')
    const changePct = parseFloat(q?.percent_change ?? '')
    out[symbol] = Number.isFinite(price) && Number.isFinite(changePct) ? { price, changePct } : null
  }
  return out
}

let vixyCache: { value: CrossQuote; at: number } | null = null
const VIXY_TTL_MS = 10 * 60_000

async function vixyQuote(usOpen: boolean): Promise<CrossQuote> {
  const now = Date.now()
  const fresh = !!vixyCache && now - vixyCache.at < VIXY_TTL_MS
  // Di luar jam bursa VIXY beku di penutupan: tidak ada gunanya membeli data
  // baru. Hanya diambil bila belum pernah ada (mulai dingin) atau sudah basi saat bursa buka.
  if (vixyCache && (fresh || !usOpen)) return vixyCache.value
  try {
    const value = (await twelveQuotes(['VIXY'])).VIXY ?? null
    vixyCache = { value, at: now }
    return value
  } catch {
    // Kuota habis / jaringan: pakai nilai lama bila ada, jangan menggagalkan
    // seluruh kuotasi lintas-aset hanya karena satu simbol.
    return vixyCache?.value ?? null
  }
}

export async function fetchCrossAsset(usOpen: boolean): Promise<Cross> {
  const entries = Object.entries(FROM_BIQUOTE)
  const settled = await Promise.allSettled(entries.map(([, symbol]) => biquoteQuote(symbol)))
  const data: Cross = {}
  const failed: string[] = []
  entries.forEach(([key], i) => {
    const result = settled[i]
    if (result.status === 'fulfilled') data[key] = result.value
    else failed.push(key)
  })
  // Cadangan: simbol yang gagal di biquote diambil dari Twelve Data dalam SATU
  // panggilan. Bila itu pun gagal, simbolnya null — klien sudah menangani null.
  if (failed.length) {
    try { Object.assign(data, await twelveQuotes(failed)) } catch { for (const key of failed) data[key] ??= null }
  }
  data.VIXY = await vixyQuote(usOpen)
  if (!Object.values(data).some(Boolean)) throw new Error('Semua sumber lintas-aset gagal')
  return data
}
