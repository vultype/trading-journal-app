// Struktur market: swing HH/HL/LH/LL, BOS, CHoCH, dan trendline otomatis.
//
// Prinsip yang dipegang:
//   • TIDAK REPAINT. Sebuah swing baru "ada" setelah `side` candle di kanannya
//     tertutup. Event BOS/CHoCH dihitung dengan memutar ulang candle dan hanya
//     memakai swing yang sudah terkonfirmasi pada candle itu, sehingga hasil
//     hari ini sama dengan hasil yang terlihat besok.
//   • Noise disaring dua lapis: fraktal (`side` candle kiri/kanan) DAN ambang
//     ATR (`minAtr`), supaya ayunan kecil M5 tidak dihitung sebagai struktur.
//   • Penembusan dinilai dari CLOSE, bukan wick. Wick yang melewati level
//     adalah sapuan likuiditas, bukan perubahan struktur.
//
// Istilah:
//   • BOS   (Break of Structure)   = menembus swing SEARAH tren → tren berlanjut.
//   • CHoCH (Change of Character)  = menembus swing BERLAWANAN tren → tren
//     berpotensi berbalik. CHoCH pertama setelah tren panjang adalah peringatan,
//     bukan izin langsung masuk posisi.
import { atrSeries, TF_MS, type Bar, type MapTF } from './core'

export type StructureTrend = 'bullish' | 'bearish' | 'range'
export type SwingLabel = 'HH' | 'HL' | 'LH' | 'LL'

export type Swing = {
  /** Waktu candle tempat swing terbentuk. */
  t: number
  price: number
  type: 'high' | 'low'
  /** Dibandingkan swing sejenis sebelumnya. null = belum ada pembanding. */
  label: SwingLabel | null
  /** Waktu candle yang mengonfirmasi swing; sesudah ini swing tidak berubah lagi. */
  confirmedAt: number
  index: number
}

export type StructureEvent = {
  kind: 'BOS' | 'CHoCH'
  direction: 'bullish' | 'bearish'
  /** Harga swing yang ditembus. */
  level: number
  /** Waktu swing yang ditembus. */
  swingAt: number
  /** Waktu candle yang close-nya menembus. */
  at: number
  from: StructureTrend
  to: StructureTrend
}

/** Level yang akan memicu event berikutnya bila ada candle close menembusnya. */
export type StructurePending = { kind: 'BOS' | 'CHoCH'; price: number; swingAt: number }

export type Trendline = {
  id: string
  kind: 'support' | 'resistance'
  source: 'auto' | 'manual'
  from: { t: number; price: number }
  to: { t: number; price: number }
  /** Berapa candle menyentuh garis dalam toleransi. */
  touches: number
  broken: boolean
  brokenAt: number | null
}

export type StructureResult = {
  tf: MapTF
  trend: StructureTrend
  swings: Swing[]
  events: StructureEvent[]
  /** Event terakhir (BOS/CHoCH paling baru). */
  last: StructureEvent | null
  pending: { up: StructurePending | null; down: StructurePending | null }
  trendlines: Trendline[]
  atr: number
}

export type StructureParams = {
  /** Jumlah candle kiri & kanan untuk fraktal. Makin besar makin lambat tapi makin bersih. */
  side: number
  /** Ayunan minimal dari swing lawan sebelumnya, dalam satuan ATR. */
  minAtr: number
  /** Toleransi penembusan close, dalam satuan ATR. 0 = cukup close melewati level. */
  tolAtr: number
  /** Jumlah swing terakhir yang dipakai untuk label & trendline. */
  maxSwings: number
}

/**
 * M5 paling berisik jadi fraktalnya lebih lebar dan ambang ayunannya lebih besar.
 * H1 ke atas sudah bersih sehingga ambangnya bisa lebih kecil.
 */
export const STRUCTURE_PARAMS: Record<MapTF, StructureParams> = {
  M1: { side: 3, minAtr: 1, tolAtr: 0.05, maxSwings: 24 },
  M5: { side: 3, minAtr: 0.8, tolAtr: 0.05, maxSwings: 24 },
  M15: { side: 2, minAtr: 0.6, tolAtr: 0.05, maxSwings: 24 },
  M30: { side: 2, minAtr: 0.6, tolAtr: 0.05, maxSwings: 24 },
  H1: { side: 2, minAtr: 0.5, tolAtr: 0.05, maxSwings: 24 },
  H4: { side: 2, minAtr: 0.5, tolAtr: 0.05, maxSwings: 20 },
  D1: { side: 2, minAtr: 0.5, tolAtr: 0.05, maxSwings: 20 },
}

/** Titik fraktal mentah sebelum disaring ambang ATR. */
type Pivot = { index: number; price: number; type: 'high' | 'low' }

/**
 * Fraktal: candle `i` jadi calon swing high bila tidak ada high yang LEBIH TINGGI
 * dalam `side` candle kiri/kanan. High yang sama tinggi (equal highs — sering di
 * emas) tidak membatalkan; yang dipakai adalah kemunculan pertama.
 */
function fractals(bars: Bar[], side: number): Pivot[] {
  const out: Pivot[] = []
  for (let i = side; i < bars.length - side; i++) {
    let high = true, low = true
    for (let k = i - side; k <= i + side && (high || low); k++) {
      if (k === i) continue
      if (bars[k].h > bars[i].h || (k < i && bars[k].h === bars[i].h)) high = false
      if (bars[k].l < bars[i].l || (k < i && bars[k].l === bars[i].l)) low = false
    }
    if (high) out.push({ index: i, price: bars[i].h, type: 'high' })
    if (low) out.push({ index: i, price: bars[i].l, type: 'low' })
  }
  return out.sort((a, b) => a.index - b.index)
}

/**
 * Swing bergantian high → low → high (zigzag). Dua fraktal sejenis berurutan
 * digabung (ambil yang paling ekstrem); ayunan yang lebih kecil dari
 * `minAtr × ATR` diabaikan karena itu noise, bukan struktur.
 */
export function detectSwings(bars: Bar[], params: StructureParams): Swing[] {
  const { side, minAtr } = params
  if (bars.length < side * 2 + 5) return []
  const atr = atrSeries(bars)
  const points: Swing[] = []
  for (const pivot of fractals(bars, side)) {
    const next: Swing = {
      t: bars[pivot.index].t, price: pivot.price, type: pivot.type, label: null,
      confirmedAt: bars[pivot.index + side].t, index: pivot.index,
    }
    const last = points.at(-1)
    if (!last) { points.push(next); continue }
    if (last.type === next.type) {
      // Dua high (atau dua low) berurutan: simpan yang paling ekstrem.
      const better = next.type === 'high' ? next.price > last.price : next.price < last.price
      if (better) points[points.length - 1] = next
      continue
    }
    // Ganti arah hanya bila ayunannya cukup besar.
    if (Math.abs(next.price - last.price) < minAtr * (atr[pivot.index] || 1e-9)) continue
    points.push(next)
  }
  // Label HH/HL/LH/LL dibanding swing sejenis sebelumnya.
  const labelled = points.map((swing, i) => {
    const prev = [...points.slice(0, i)].reverse().find(other => other.type === swing.type)
    if (!prev) return swing
    const label: SwingLabel = swing.type === 'high'
      ? swing.price > prev.price ? 'HH' : 'LH'
      : swing.price > prev.price ? 'HL' : 'LL'
    return { ...swing, label }
  })
  return labelled.slice(-params.maxSwings)
}

/**
 * Putar ulang candle untuk menghasilkan BOS/CHoCH tanpa melihat masa depan:
 * pada setiap candle hanya swing yang `confirmedAt`-nya sudah lewat yang dipakai.
 */
function replayEvents(bars: Bar[], swings: Swing[], atr: number[], tolAtr: number): {
  events: StructureEvent[]; trend: StructureTrend; refHigh: Swing | null; refLow: Swing | null
} {
  const events: StructureEvent[] = []
  let trend: StructureTrend = 'range'
  let refHigh: Swing | null = null
  let refLow: Swing | null = null
  let cursor = 0
  const ordered = [...swings].sort((a, b) => a.index - b.index)

  for (let i = 0; i < bars.length; i++) {
    // Swing baru dipakai setelah candle yang mengonfirmasinya tertutup.
    while (cursor < ordered.length && ordered[cursor].confirmedAt <= bars[i].t) {
      const swing = ordered[cursor++]
      if (swing.type === 'high') refHigh = swing
      else refLow = swing
    }
    const bar = bars[i]
    const tol = tolAtr * (atr[i] || 1e-9)
    if (refHigh && bar.c > refHigh.price + tol) {
      const kind = trend === 'bearish' ? 'CHoCH' : 'BOS'
      events.push({ kind, direction: 'bullish', level: refHigh.price, swingAt: refHigh.t, at: bar.t, from: trend, to: 'bullish' })
      trend = 'bullish'
      refHigh = null // level sudah dipakai; tunggu swing high berikutnya
    } else if (refLow && bar.c < refLow.price - tol) {
      const kind = trend === 'bullish' ? 'CHoCH' : 'BOS'
      events.push({ kind, direction: 'bearish', level: refLow.price, swingAt: refLow.t, at: bar.t, from: trend, to: 'bearish' })
      trend = 'bearish'
      refLow = null
    }
  }
  return { events, trend, refHigh, refLow }
}

/** Harga garis pada waktu `t` (interpolasi/ekstrapolasi linier). */
export function trendlinePrice(line: Pick<Trendline, 'from' | 'to'>, t: number): number {
  const span = line.to.t - line.from.t
  if (!span) return line.to.price
  return line.from.price + (line.to.price - line.from.price) * ((t - line.from.t) / span)
}

/**
 * Trendline otomatis: hubungkan dua swing sejenis (support dari swing low yang
 * makin tinggi, resistance dari swing high yang makin rendah). Garis dianggap
 * sah bila tidak ada CLOSE yang menembusnya di antara kedua titik, dan dihitung
 * patah bila sesudahnya ada close yang melewatinya.
 */
export function autoTrendlines(bars: Bar[], swings: Swing[], atr: number[], tolAtr: number, minTouches = 2): Trendline[] {
  const out: Trendline[] = []
  const tolAt = (i: number) => Math.max(tolAtr, 0.15) * (atr[i] || 1e-9)
  for (const kind of ['support', 'resistance'] as const) {
    const wantLow = kind === 'support'
    const pts = swings.filter(swing => swing.type === (wantLow ? 'low' : 'high')).slice(-4)
    let best: Trendline | null = null
    for (let a = 0; a < pts.length - 1; a++) {
      for (let b = a + 1; b < pts.length; b++) {
        const first = pts[a], second = pts[b]
        const rising = second.price > first.price
        // Garis tren klasik: support menanjak, resistance menurun.
        if (wantLow !== rising) continue
        const line = { from: { t: first.t, price: first.price }, to: { t: second.t, price: second.price } }
        let valid = true, touches = 0, broken = false, brokenAt: number | null = null
        for (let i = first.index; i < bars.length; i++) {
          const bar = bars[i]
          const level = trendlinePrice(line, bar.t)
          const tol = tolAt(i)
          const outside = wantLow ? bar.c < level - tol : bar.c > level + tol
          if (outside) {
            if (i <= second.index) { valid = false; break }   // garis sudah batal sebelum jadi
            if (!broken) { broken = true; brokenAt = bar.t }
          }
          if (!broken && Math.abs((wantLow ? bar.l : bar.h) - level) <= tol) touches++
        }
        if (!valid || touches < minTouches) continue
        const candidate: Trendline = {
          id: `auto:${kind}:${first.t}:${second.t}`, kind, source: 'auto', ...line, touches, broken, brokenAt,
        }
        // Pilih garis dengan sentuhan terbanyak; seri → yang anchor-nya paling baru.
        if (!best || candidate.touches > best.touches || (candidate.touches === best.touches && candidate.to.t > best.to.t)) best = candidate
      }
    }
    // Garis yang sudah lama patah tidak berguna lagi.
    if (!best) continue
    const brokenAt = best.brokenAt
    const sinceBreak = brokenAt === null ? 0 : bars.length - bars.findIndex(bar => bar.t === brokenAt)
    if (!best.broken || sinceBreak <= 12) out.push(best)
  }
  return out
}

export function marketStructure(bars: Bar[], tf: MapTF, params: StructureParams = STRUCTURE_PARAMS[tf]): StructureResult | null {
  if (bars.length < 30) return null
  const atr = atrSeries(bars)
  const swings = detectSwings(bars, params)
  if (swings.length < 2) return null
  const { events, trend, refHigh, refLow } = replayEvents(bars, swings, atr, params.tolAtr)
  const pending = {
    up: refHigh ? { kind: (trend === 'bearish' ? 'CHoCH' : 'BOS') as 'BOS' | 'CHoCH', price: refHigh.price, swingAt: refHigh.t } : null,
    down: refLow ? { kind: (trend === 'bullish' ? 'CHoCH' : 'BOS') as 'BOS' | 'CHoCH', price: refLow.price, swingAt: refLow.t } : null,
  }
  return {
    tf, trend, swings, events: events.slice(-12), last: events.at(-1) ?? null, pending,
    trendlines: autoTrendlines(bars, swings, atr, params.tolAtr),
    atr: atr.at(-1) ?? 0,
  }
}

export const TREND_LABEL: Record<StructureTrend, string> = {
  bullish: 'Struktur naik', bearish: 'Struktur turun', range: 'Belum ada struktur',
}

export const SWING_MEANING: Record<SwingLabel, string> = {
  HH: 'Higher High — puncak lebih tinggi dari puncak sebelumnya',
  HL: 'Higher Low — lembah lebih tinggi dari lembah sebelumnya',
  LH: 'Lower High — puncak lebih rendah dari puncak sebelumnya',
  LL: 'Lower Low — lembah lebih rendah dari lembah sebelumnya',
}

/** Satu kalimat untuk kartu/tooltip. */
export function structureSummary(result: StructureResult, tf: MapTF): string {
  const last = result.last
  if (!last) return `${tf}: belum ada BOS/CHoCH yang terkonfirmasi.`
  const arah = last.direction === 'bullish' ? 'naik' : 'turun'
  const jam = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(last.at + TF_MS[tf])
  return last.kind === 'CHoCH'
    ? `${tf}: CHoCH ${arah} di ${last.level.toFixed(2)} (${jam} WIB) — struktur berbalik, tunggu konfirmasi sebelum ikut arah baru.`
    : `${tf}: BOS ${arah} di ${last.level.toFixed(2)} (${jam} WIB) — struktur ${arah} berlanjut.`
}
