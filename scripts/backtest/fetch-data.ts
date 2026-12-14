// Unduh candle emas historis untuk backtest, lalu simpan ke cache JSON.
//
// SUMBER: Yahoo Finance GC=F (futures emas COMEX), gratis & tanpa API key.
// Ini BUKAN XAU/USD spot yang dipakai produksi (biquote). Lihat BATASAN di
// docs/audit/01-akurasi.md — ringkasnya: futures dan spot bergerak hampir 1:1
// dalam dolar, dan hampir semua ukuran di engine bersifat relatif (kelipatan
// ATR), jadi kalibrasi parameter tetap berarti. Yang TIDAK bisa dipercaya dari
// sumber ini: level harian / pivot (batas sesi futures berbeda) dan spread.
//
// biquote (sumber produksi) hanya menyimpan ~190 candle M15 (4 hari) dan tidak
// menerima rentang tanggal, jadi tidak bisa dipakai untuk backtest.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { TF_MS, type Bar, type MapTF } from '../../src/lib/mapping/core'

const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart'
const SYMBOL = 'GC=F'

type YahooResult = {
  chart: {
    result: [{ timestamp: number[]; indicators: { quote: [{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }] } }] | null
    error: { code: string; description: string } | null
  }
}

async function yahoo(interval: string, range: string): Promise<Bar[]> {
  const url = `${CHART}/${encodeURIComponent(SYMBOL)}?interval=${interval}&range=${range}`
  // User-Agent generik: tidak membawa identitas pengguna ke layanan luar.
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; market-data-fetch)' } })
  if (!response.ok) throw new Error(`Yahoo HTTP ${response.status} untuk ${interval}`)
  const body = await response.json() as YahooResult
  const result = body.chart.result?.[0]
  if (!result) throw new Error(`Yahoo: ${body.chart.error?.description ?? 'data kosong'} (${interval})`)
  const { timestamp, indicators } = result
  const q = indicators.quote[0]
  const bars: Bar[] = []
  for (let i = 0; i < timestamp.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i]
    if (o === null || h === null || l === null || c === null) continue
    if (![o, h, l, c].every(v => Number.isFinite(v) && v > 0)) continue
    bars.push({ t: timestamp[i] * 1000, o, h, l, c, ...(q.volume[i] ? { v: q.volume[i]! } : {}) })
  }
  return bars.sort((a, b) => a.t - b.t)
}

/** Gabungkan candle kecil menjadi timeframe lebih besar, dikunci ke kelipatan durasi (UTC). */
export function aggregate(bars: Bar[], tf: MapTF): Bar[] {
  const size = TF_MS[tf]
  const out: Bar[] = []
  for (const bar of bars) {
    const slot = Math.floor(bar.t / size) * size
    const last = out[out.length - 1]
    if (last && last.t === slot) {
      last.h = Math.max(last.h, bar.h)
      last.l = Math.min(last.l, bar.l)
      last.c = bar.c
      if (bar.v) last.v = (last.v ?? 0) + bar.v
    } else out.push({ t: slot, o: bar.o, h: bar.h, l: bar.l, c: bar.c, ...(bar.v ? { v: bar.v } : {}) })
  }
  return out
}

export type Dataset = {
  symbol: string
  source: string
  fetchedAt: number
  bars: Record<MapTF, Bar[]>
}

/**
 * M5 diunduh sekali lalu digabung naik ke M15/M30/H1/H4 supaya seluruh timeframe
 * berasal dari deret yang SAMA (tidak ada beda pembulatan antar permintaan).
 * D1 diunduh terpisah karena butuh riwayat jauh lebih panjang.
 */
export async function fetchDataset(): Promise<Dataset> {
  const [m5, m1, d1] = await Promise.all([
    yahoo('5m', '60d'),
    yahoo('1m', '7d').catch(() => [] as Bar[]),
    yahoo('1d', '2y'),
  ])
  if (m5.length < 1000) throw new Error(`Candle M5 terlalu sedikit (${m5.length})`)
  return {
    symbol: SYMBOL,
    source: 'Yahoo Finance (futures emas COMEX) — BUKAN spot XAU/USD biquote',
    fetchedAt: Date.now(),
    bars: {
      M1: m1, M5: m5,
      M15: aggregate(m5, 'M15'), M30: aggregate(m5, 'M30'),
      H1: aggregate(m5, 'H1'), H4: aggregate(m5, 'H4'),
      D1: d1,
    },
  }
}

/** Ambil dari cache bila ada, selain itu unduh dan simpan. */
export async function loadDataset(path: string, refresh = false): Promise<Dataset> {
  if (!refresh) {
    try {
      const cached = JSON.parse(await readFile(path, 'utf8')) as Dataset
      if (cached.bars?.M5?.length) return cached
    } catch { /* belum ada cache */ }
  }
  const data = await fetchDataset()
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify(data))
  return data
}
