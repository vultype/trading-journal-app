// Jurnal setup otomatis: setiap notif sentuh zona dicatat sebagai satu setup,
// lalu dipantau dari candle M5 sampai kena TP2, SL, atau kedaluwarsa.
// Snapshot candle disimpan supaya chart zona + Entry/SL/TP bisa digambar ulang.
// Modul ini murni (tanpa I/O) supaya bisa dites.
import type { Bar, Direction } from './mapping/core'

export type SetupStatus = 'running' | 'tp1' | 'tp2' | 'sl' | 'expired'

export type JournalEntry = {
  id: string
  at: number
  direction: 'bullish' | 'bearish'
  counter: boolean
  bias?: Direction
  strength?: string
  zone: { label: string; low: number; high: number; distal: number }
  plan: { entry: number; stop: number; targets: number[] }
  /** Candle M5: ~3 jam sebelum setup + candle sesudahnya sampai selesai. */
  candles: Bar[]
  status: SetupStatus
  tp1At?: number
  closedAt?: number
  exitPrice?: number
  /** Hasil dalam pips (1 pip = $0,10). Untuk running: floating dari close terakhir. */
  resultPips?: number
  /** Gerak terbaik / terburuk sejak entry, dalam pips. */
  mfePips?: number
  maePips?: number
  lastPrice?: number
  note?: string
}

const M5 = 300_000
const BEFORE = 36            // 3 jam konteks sebelum setup
const AFTER_CLOSE = 6        // 30 menit sesudah selesai, supaya reaksi terlihat
const MAX_BARS = 160
export const SETUP_TTL = 8 * 3_600_000

const pips = (distance: number) => Math.round(distance * 100) / 10
const round = (v: number) => Math.round(v * 100) / 100

/**
 * Hasil saat stop breakeven kena SESUDAH TP1.
 *
 * Aturannya: separuh posisi keluar di TP1, separuh sisanya keluar di entry (BE).
 * Jadi hasilnya setengah TP1, BUKAN TP1 penuh. Versi sebelumnya mencatat TP1
 * penuh dan exitPrice = TP1, padahal harga keluarnya adalah entry — itu
 * menggelembungkan statistik pips setiap kali harga menyentuh TP1 lalu balik.
 */
const beResult = (entry: number, tp1: number) => pips(Math.abs(tp1 - entry)) / 2

export function createJournalEntry(input: {
  at: number
  direction: 'bullish' | 'bearish'
  counter?: boolean
  bias?: Direction
  strength?: string
  zone: { id: string; label: string; low: number; high: number; distal: number }
  plan: { entry: number; stop: number; targets: number[] }
}, m5: Bar[]): JournalEntry {
  const { zone } = input
  return {
    id: `${zone.id}:${input.at}`,
    at: input.at,
    direction: input.direction,
    counter: !!input.counter,
    ...(input.bias ? { bias: input.bias } : {}),
    ...(input.strength ? { strength: input.strength } : {}),
    zone: { label: zone.label, low: zone.low, high: zone.high, distal: zone.distal },
    plan: input.plan,
    candles: m5.filter(bar => bar.t <= input.at).slice(-BEFORE),
    status: 'running',
  }
}

function mergeBars(current: Bar[], incoming: Bar[]) {
  const map = new Map(current.map(bar => [bar.t, bar]))
  for (const bar of incoming) map.set(bar.t, bar)
  return [...map.values()].sort((a, b) => a.t - b.t)
}

/**
 * Perbarui status setup dari candle M5. Aturan (konservatif):
 *  - Candle yang dibuka setelah notif saja yang dihitung.
 *  - Satu candle kena SL dan TP sekaligus → dianggap SL.
 *  - Setelah TP1, SL pindah ke entry (BE). Kembali ke entry → selesai sebagai TP1.
 *  - TP2 → selesai TP2. Lewat 8 jam tanpa SL/TP2 → kedaluwarsa (hasil = close terakhir, atau TP1 bila sudah kena).
 */
export function evaluateJournalEntry(entry: JournalEntry, m5: Bar[], now: number): JournalEntry {
  if (entry.closedAt) return extendSnapshot(entry, m5)
  const buy = entry.direction === 'bullish'
  const dir = buy ? 1 : -1
  const { entry: price, stop, targets } = entry.plan
  // Rencana tanpa target / harga tidak masuk akal tidak bisa dinilai: biarkan
  // berjalan sampai kedaluwarsa daripada membandingkan dengan NaN (selalu false).
  if (!Number.isFinite(price) || !Number.isFinite(stop) || !targets.every(Number.isFinite) || !targets.length) {
    return extendSnapshot({ ...entry, note: entry.note ?? 'Rencana tidak lengkap — tidak bisa dinilai otomatis.' }, m5)
  }
  const [tp1, tp2 = tp1] = targets
  const after = m5.filter(bar => bar.t >= entry.at)
  let next: JournalEntry = { ...entry }
  let mfe = entry.mfePips ?? 0
  let mae = entry.maePips ?? 0
  let tp1At = entry.tp1At
  for (const bar of after) {
    const best = buy ? bar.h : bar.l
    const worst = buy ? bar.l : bar.h
    mfe = Math.max(mfe, pips((best - price) * dir))
    mae = Math.min(mae, pips((worst - price) * dir))
    // Setelah candle TP1, SL pindah ke entry (BE).
    const be = !!tp1At && bar.t > tp1At
    const activeStop = be ? price : stop
    const hitStop = buy ? worst <= activeStop : worst >= activeStop
    const hitTp2 = buy ? best >= tp2 : best <= tp2
    const hitTp1 = buy ? best >= tp1 : best <= tp1
    if (hitStop) {
      next = be
        ? { ...next, status: 'tp1', closedAt: bar.t, exitPrice: price, resultPips: beResult(price, tp1) }
        : { ...next, status: 'sl', closedAt: bar.t, exitPrice: stop, resultPips: -pips(Math.abs(price - stop)) }
      break
    }
    if (hitTp2) {
      next = { ...next, status: 'tp2', tp1At: tp1At ?? bar.t, closedAt: bar.t, exitPrice: tp2, resultPips: pips(Math.abs(tp2 - price)) }
      break
    }
    if (hitTp1 && !tp1At) tp1At = bar.t
  }
  const last = m5.at(-1)?.c ?? entry.lastPrice
  next = { ...next, mfePips: mfe, maePips: mae, ...(tp1At ? { tp1At } : {}), ...(last !== undefined ? { lastPrice: round(last) } : {}) }
  if (!next.closedAt) {
    if (tp1At) next.status = 'tp1'
    const floating = last !== undefined ? pips((last - price) * dir) : undefined
    if (now - entry.at >= SETUP_TTL) {
      next = tp1At
        // Separuh keluar di TP1, separuh di harga terakhir saat kedaluwarsa.
        ? { ...next, status: 'tp1', closedAt: now, exitPrice: last, resultPips: last === undefined
            ? beResult(price, tp1)
            : Math.round((pips(Math.abs(tp1 - price)) / 2 + pips((last - price) * dir) / 2) * 10) / 10 }
        : { ...next, status: 'expired', closedAt: now, exitPrice: last, resultPips: floating }
    } else if (floating !== undefined) next.resultPips = floating
  }
  return extendSnapshot(next, m5)
}

/** Simpan candle sampai 30 menit sesudah setup selesai, lalu potong. */
function extendSnapshot(entry: JournalEntry, m5: Bar[]): JournalEntry {
  const end = entry.closedAt ? entry.closedAt + AFTER_CLOSE * M5 : Infinity
  const candles = mergeBars(entry.candles, m5.filter(bar => bar.t > entry.at - BEFORE * M5)).filter(bar => bar.t <= end).slice(-MAX_BARS)
  return { ...entry, candles }
}

/** Setup selesai (tidak dipantau lagi) setelah snapshot sesudah close lengkap. */
export function journalSettled(entry: JournalEntry, now: number) {
  return !!entry.closedAt && now - entry.closedAt > AFTER_CLOSE * M5
}

export function journalStats(entries: JournalEntry[]) {
  const closed = entries.filter(e => e.closedAt && e.status !== 'expired')
  const wins = closed.filter(e => e.status === 'tp1' || e.status === 'tp2').length
  const done = entries.filter(e => e.closedAt)
  return {
    total: entries.length,
    running: entries.filter(e => !e.closedAt).length,
    wins,
    losses: closed.filter(e => e.status === 'sl').length,
    winRate: closed.length ? Math.round((wins / closed.length) * 100) : null,
    pips: Math.round(done.reduce((sum, e) => sum + (e.resultPips ?? 0), 0) * 10) / 10,
  }
}
