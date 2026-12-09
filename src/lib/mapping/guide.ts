// Panduan entry: mengubah kondisi live terminal menjadi checklist 7 langkah +
// rencana (area entry, stop, target, rasio risiko:reward) untuk scalper
// (zona M15/M30, konfirmasi M1/M5).
//
// Catatan jujur: uji ulang data biquote belum menunjukkan zona punya keunggulan
// entry. Panduan ini alat disiplin / checklist, bukan sinyal dan bukan jaminan.
import type { Bar, Direction } from './core'
import type { FomoResult } from './fomo'
import type { RegimeResult } from './regime'
import type { Bias, TfRead } from './trend'
import type { RankedZone } from './zones'
import { pipsText, toPips } from './words'

export type StepStatus = 'ok' | 'warn' | 'wait' | 'stop'
export type GuideStep = {
  key: string
  title: string
  status: StepStatus
  /** Kondisi sekarang, satu kalimat. */
  detail: string
  /** Cara memeriksa / bertindak untuk langkah ini. */
  howto: string
}
export type PlanTarget = { label: string; price: number; pips: number; rr: number }
export type EntryPlan = {
  side: 'buy' | 'sell'
  mode: 'trend' | 'range'
  /** Nama area: "Demand M15" / "Tepi bawah range". */
  area: string
  entryLow: number
  entryHigh: number
  /** Harga acuan entry (harga sekarang bila sudah di area, selain itu tepi area). */
  entry: number
  stop: number
  stopPips: number
  targets: PlanTarget[]
}
export type EntryGuide = {
  side: 'buy' | 'sell' | 'wait'
  state: 'ready' | 'waiting' | 'blocked' | 'idle'
  headline: string
  /** "Yang ditunggu": syarat pertama yang belum terpenuhi. */
  next: string
  steps: GuideStep[]
  met: number
  plan: EntryPlan | null
}

export type GuideLevels = { pdh: number; pdl: number; pdc: number; pivot: number; r1: number; s1: number }
export type GuideInput = {
  price: number | null
  fresh: boolean
  marketClosed: boolean
  news: { title: string } | null
  bias: Bias
  regime: RegimeResult | null
  /** Nada kesimpulan regime ('warning' = tren melemah / transisi). */
  verdictTone: 'bullish' | 'bearish' | 'neutral' | 'warning' | null
  zones: RankedZone[]
  fomo: FomoResult | null
  reads: TfRead[]
  m1: Bar[]
  m5: Bar[]
  levels: GuideLevels | null
  /** Rata-rata gerak candle M15 ($) dan biaya (spread + margin) ($). */
  atr: number
  cost: number
}

/** Jarak maksimum (dolar) dari area agar dianggap "sudah di zona". */
export const ZONE_REACH = 0.5

/**
 * Candle penolakan: dalam 3 candle tertutup terakhir, ada candle yang menyentuh
 * area, punya sumbu panjang ke arah area (≥ 50% range) dan close kuat menjauhi area.
 * Mengembalikan berapa candle yang lalu (0 = candle terakhir) atau null.
 */
export function rejectionCandle(bars: Bar[], side: 'buy' | 'sell', areaLow: number, areaHigh: number): number | null {
  const recent = bars.slice(-3)
  for (let i = recent.length - 1; i >= 0; i--) {
    const bar = recent[i]
    const range = bar.h - bar.l
    if (!(range > 0)) continue
    const touches = side === 'buy' ? bar.l <= areaHigh && bar.l >= areaLow - range : bar.h >= areaLow && bar.h <= areaHigh + range
    if (!touches) continue
    const wick = side === 'buy' ? Math.min(bar.o, bar.c) - bar.l : bar.h - Math.max(bar.o, bar.c)
    const strongClose = side === 'buy' ? bar.c > bar.o && bar.c >= bar.l + 0.6 * range : bar.c < bar.o && bar.c <= bar.h - 0.6 * range
    if (wick >= 0.5 * range && strongClose) return recent.length - 1 - i
  }
  return null
}

const nearestOf = (zones: RankedZone[], kind: 'demand' | 'supply') =>
  zones.filter(zone => zone.kind === kind).sort((a, b) => a.distance - b.distance)[0] ?? null

function buildPlan(
  side: 'buy' | 'sell', mode: 'trend' | 'range', price: number,
  area: { name: string; low: number; high: number; stopRef: number },
  targets: { label: string; price: number }[], buffer: number,
): EntryPlan {
  const buy = side === 'buy'
  const inside = price >= area.low && price <= area.high
  const entry = inside ? price : buy ? area.high : area.low
  const stop = buy ? area.stopRef - buffer : area.stopRef + buffer
  const risk = Math.abs(entry - stop)
  const minReward = risk * 0.8
  const beyond = targets
    .filter(target => (buy ? target.price - entry : entry - target.price) >= minReward)
    .sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry))
  const picked: { label: string; price: number }[] = []
  for (const target of beyond) {
    if (picked.every(other => Math.abs(other.price - target.price) >= risk * 0.3)) picked.push(target)
    if (picked.length === 2) break
  }
  const sign = buy ? 1 : -1
  if (!picked.length) picked.push({ label: 'Target 1,5R', price: entry + sign * risk * 1.5 })
  if (picked.length < 2) picked.push({ label: 'Target 2,5R', price: entry + sign * risk * 2.5 })
  return {
    side, mode, area: area.name, entryLow: area.low, entryHigh: area.high, entry, stop, stopPips: toPips(risk),
    targets: picked.map(target => {
      const reward = Math.abs(target.price - entry)
      return { label: target.label, price: target.price, pips: toPips(reward), rr: risk > 0 ? Math.round(reward / risk * 10) / 10 : 0 }
    }),
  }
}

export function entryGuide(input: GuideInput): EntryGuide {
  const { price, fresh, marketClosed, news, bias, regime, verdictTone, zones, fomo, reads, m1, m5, levels, atr, cost } = input
  const idle = (headline: string, next: string): EntryGuide => ({ side: 'wait', state: 'idle', headline, next, steps: [], met: 0, plan: null })
  if (marketClosed) return idle('Pasar tutup', 'Tunggu pasar buka.')
  if (!price || !regime) return idle('Menunggu data', 'Butuh harga live dan minimal 40 candle M15.')

  // ── tentukan arah & mode ──
  let side: 'buy' | 'sell' | 'wait' = 'wait'
  let mode: 'trend' | 'range' | 'none' = 'none'
  const range = regime.range
  if (regime.state === 'bullish' || regime.state === 'bearish') {
    side = regime.state === 'bullish' ? 'buy' : 'sell'
    mode = 'trend'
  } else if ((regime.state === 'sideways' || regime.potentialSideways) && range && range.high > range.low) {
    const pos = (price - range.low) / (range.high - range.low)
    mode = 'range'
    side = pos <= 0.3 ? 'buy' : pos >= 0.7 ? 'sell' : 'wait'
  }
  const leaning: 'buy' | 'sell' = side !== 'wait' ? side : regime.metrics.slope >= 0 ? 'buy' : 'sell'
  const candidate = leaning
  const want: Direction = candidate === 'buy' ? 'bullish' : 'bearish'
  const word = candidate === 'buy' ? 'bullish' : 'bearish'
  const steps: GuideStep[] = []

  // 1 — data & news
  const unsafe = !fresh ? 'Data belum segar' : news ? `News berdampak tinggi: ${news.title}` : null
  steps.push({
    key: 'safe', title: 'Data & news aman', status: unsafe ? 'stop' : 'ok',
    detail: unsafe ?? 'Feed segar dan tidak ada news besar ±30 menit.',
    howto: 'Jangan entry saat data tertunda atau ±30 menit di sekitar news USD berdampak tinggi — spread melebar dan harga melompat.',
  })

  // 2 — arah besar
  const ctx = bias.direction
  steps.push({
    key: 'context', title: 'Arah besar (D1 + H4)',
    status: ctx === want ? 'ok' : 'warn',
    detail: ctx === want ? `Searah: D1/H4 ${word}.` : ctx === 'neutral' ? 'D1/H4 netral — tidak ada dukungan arah besar.' : `Berlawanan: D1/H4 ${ctx}.`,
    howto: ctx === want ? 'Searah dengan arah besar: boleh bertahan lebih lama menuju target 2.' : 'Tanpa dukungan arah besar, ambil target pendek (target 1) dan jangan menambah posisi.',
  })

  // 3 — kondisi M15
  const quiet = regime.activity < 0.7 && mode !== 'trend'
  let regimeStatus: StepStatus = 'wait', regimeDetail = ''
  if (mode === 'trend') {
    regimeStatus = verdictTone === 'warning' ? 'wait' : 'ok'
    regimeDetail = verdictTone === 'warning' ? `Trend ${word} mulai melemah — jangan ${candidate} dulu.` : `Trend ${word} di M15 (kekuatan ${regime.strength}).`
  } else if (mode === 'range') {
    regimeStatus = quiet ? 'warn' : 'ok'
    regimeDetail = quiet ? 'Sideways dan sepi — gerak kecil, hati-hati.' : 'Sideways: main di tepi range, bukan di tengah.'
  } else {
    regimeDetail = regime.state === 'transition' ? 'Transisi — arah belum jelas.' : 'Belum ada kondisi yang jelas.'
  }
  steps.push({
    key: 'regime', title: 'Kondisi M15', status: regimeStatus, detail: regimeDetail,
    howto: 'Trending → ikut arah dan beli/jual saat pullback ke zona. Sideways → hanya beli dekat batas bawah / jual dekat batas atas dengan stop ketat. Transisi/sepi → lebih baik menunggu.',
  })

  // 4 — harga di area
  const zone = nearestOf(zones, candidate === 'buy' ? 'demand' : 'supply')
  let area: { name: string; low: number; high: number; stopRef: number } | null = null
  let reach = Infinity
  if (mode === 'range' && range) {
    const width = range.high - range.low
    area = candidate === 'buy'
      ? { name: 'Tepi bawah range', low: range.low, high: range.low + 0.25 * width, stopRef: range.low }
      : { name: 'Tepi atas range', low: range.high - 0.25 * width, high: range.high, stopRef: range.high }
    reach = price >= area.low && price <= area.high ? 0 : Math.min(Math.abs(price - area.low), Math.abs(price - area.high))
  } else if (zone) {
    area = { name: zone.label, low: zone.low, high: zone.high, stopRef: zone.distal }
    reach = zone.distance
  }
  const inArea = reach <= ZONE_REACH
  steps.push({
    key: 'zone', title: mode === 'range' ? 'Harga di tepi range' : 'Harga di zona searah',
    status: area && inArea ? 'ok' : 'wait',
    detail: !area ? `Belum ada zona ${candidate === 'buy' ? 'demand' : 'supply'} aktif.`
      : inArea ? `Harga di ${area.name} ${area.low.toFixed(2)}–${area.high.toFixed(2)}.`
        : `${area.name} ${area.low.toFixed(2)}–${area.high.toFixed(2)} masih ${pipsText(reach)} dari harga — tunggu harga ke sana.`,
    howto: 'Pasang alert di area itu dan tunggu. Jangan kejar harga yang sudah menjauh dari zona.',
  })

  // 5 — risiko mengejar
  const fomoSide = fomo ? (candidate === 'buy' ? fomo.buy : fomo.sell) : null
  steps.push({
    key: 'chase', title: 'Tidak sedang mengejar',
    status: !fomoSide ? 'wait' : fomoSide.level === 'Tinggi' ? 'wait' : fomoSide.level === 'Sedang' ? 'warn' : 'ok',
    detail: fomoSide ? `${fomoSide.verdict} — ${fomoSide.explain}` : 'Menunggu candle M5/M15.',
    howto: 'Kalau harga sudah lari jauh dari rata-rata, tunggu kembali ke zona. Entry saat harga masih dekat area, bukan di ujung gerakan.',
  })

  // 6 — arah M5 & M1
  const dirOf = (tf: 'M5' | 'M1') => reads.find(read => read.tf === tf)?.direction ?? null
  const d5 = dirOf('M5'), d1 = dirOf('M1')
  const label = (d: Direction | null) => d === 'bullish' ? 'bullish' : d === 'bearish' ? 'bearish' : d === 'neutral' ? 'netral' : 'belum ada data'
  const both = d5 === want && d1 === want
  steps.push({
    key: 'entry-tf', title: 'M5 & M1 searah',
    status: both ? 'ok' : 'wait',
    detail: both ? `M5 dan M1 sama-sama ${word}.` : `M5 ${label(d5)}, M1 ${label(d1)} — tunggu keduanya ${word}.`,
    howto: 'Saat harga masuk zona, M5/M1 biasanya masih melawan (pullback). Masuk setelah keduanya berbalik searah, bukan saat masih melawan.',
  })

  // 7 — candle penolakan
  let candle: { tf: 'M5' | 'M1'; ago: number } | null = null
  if (area) {
    const r5 = rejectionCandle(m5, candidate, area.low, area.high)
    const r1 = rejectionCandle(m1, candidate, area.low, area.high)
    if (r1 !== null) candle = { tf: 'M1', ago: r1 }
    if (r5 !== null && (!candle || r5 < candle.ago)) candle = { tf: 'M5', ago: r5 }
  }
  steps.push({
    key: 'candle', title: 'Candle penolakan di area',
    status: candle ? 'ok' : 'wait',
    detail: candle ? `Terlihat di ${candle.tf} (${candle.ago === 0 ? 'candle terakhir' : `${candle.ago} candle lalu`}): sumbu panjang ke area, close menjauh.` : 'Belum ada candle dengan sumbu panjang & close kuat di area (M1/M5).',
    howto: 'Cari candle M1/M5 yang menyentuh area lalu close kuat menjauh (sumbu panjang). Itu tanda penolakan; entry di candle berikutnya, stop di balik area.',
  })

  // ── hasil ──
  const met = steps.filter(step => step.status === 'ok' || step.status === 'warn').length
  const blocked = steps.find(step => step.status === 'stop')
  const unmet = steps.find(step => step.status === 'wait')
  const ready = !blocked && !unmet && side !== 'wait'
  let plan: EntryPlan | null = null
  if (side !== 'wait' && mode !== 'none' && area) {
    const buy = side === 'buy'
    const cand: { label: string; price: number }[] = []
    const opposite = zones.filter(z => z.kind === (buy ? 'supply' : 'demand'))
    for (const z of opposite) cand.push({ label: z.label, price: buy ? z.low : z.high })
    if (range) cand.push({ label: buy ? 'Batas atas range' : 'Batas bawah range', price: buy ? range.high : range.low })
    if (levels) {
      const lv = buy ? [['High kemarin', levels.pdh], ['R1', levels.r1], ['Pivot', levels.pivot]] as const : [['Low kemarin', levels.pdl], ['S1', levels.s1], ['Pivot', levels.pivot]] as const
      for (const [name, value] of lv) cand.push({ label: name, price: value })
    }
    plan = buildPlan(side, mode === 'range' ? 'range' : 'trend', price, area, cand, cost + 0.15 * atr)
  }
  const sideWord = side === 'buy' ? 'BUY' : side === 'sell' ? 'SELL' : ''
  const headline = blocked ? 'Jangan entry sekarang'
    : side === 'wait' ? (mode === 'range' ? 'Harga di tengah range — tunggu tepi' : 'Belum ada setup')
      : ready ? `Siap entry ${sideWord}` : `Tunggu setup ${sideWord}`
  const next = blocked ? blocked.detail : side === 'wait' ? (mode === 'range' ? 'Tunggu harga mendekati batas atas atau bawah range.' : 'Tunggu M15 trending atau membentuk range yang jelas.')
    : ready ? 'Semua syarat terpenuhi — eksekusi dengan stop di bawah rencana.' : unmet ? unmet.detail : 'Perhatikan peringatan di bawah.'
  return {
    side, state: blocked ? 'blocked' : ready ? 'ready' : side === 'wait' ? 'idle' : 'waiting',
    headline, next, steps, met, plan,
  }
}
