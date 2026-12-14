// Panduan entry = SATU keputusan untuk seluruh Mapping (dan dashboard).
// Hierarki: Bias hari ini (D1/H4/H1/Pivot) menentukan ARAH → kondisi M15
// menentukan CARA (ikut tren / main range / breakout) → M5/M1 menentukan TIMING.
// Tidak pernah menyarankan entry melawan bias hari ini.
//
// Catatan jujur: uji ulang data biquote belum menunjukkan zona punya keunggulan
// entry. Panduan ini alat disiplin / checklist, bukan sinyal dan bukan jaminan.
import type { Bar, Direction } from './core'
import type { FomoResult } from './fomo'
import type { RegimeResult } from './regime'
import type { DayBias, TfRead } from './trend'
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
  mode: 'trend' | 'range' | 'breakout' | 'scalp'
  /** Setup melawan bias hari ini (scalp tipis). */
  counter?: boolean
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
export type GuideTouch = {
  direction: 'bullish' | 'bearish'
  zone: { id: string; label: string; low: number; high: number; distal: number }
  /**
   * Id zona supply/demand asli (`MapZone.id`) bila area ini memang sebuah zona.
   * null untuk area tepi range / batas breakout. Dipakai `touch.ts` agar rencana
   * Entry/SL/TP di Telegram & jurnal SAMA dengan yang tampil di panduan entry —
   * `zone.id` di atas sudah diberi awalan mode sehingga tidak pernah cocok.
   */
  zoneId: string | null
  verdict: { title: string }
  /** true = melawan bias hari ini (scalp tipis). */
  counter: boolean
  plan: { entry: number; stop: number; targets: number[] } | null
}
export type GuideMode = 'trend' | 'range' | 'breakout' | 'none'
export type EntryGuide = {
  side: 'buy' | 'sell' | 'wait'
  mode: GuideMode
  state: 'ready' | 'waiting' | 'blocked' | 'idle'
  /** Kesimpulan untuk kartu ringkasan (sumber yang sama dengan panduan). */
  story: { tone: 'bullish' | 'bearish' | 'neutral' | 'warning'; headline: string; action: string }
  /** Harga sedang di area entry searah bias (zona / tepi range / retest) — pemicu notifikasi Telegram. */
  touch: GuideTouch | null
  /**
   * Scalp tipis: harga sedang DI zona yang tidak dipakai setup utama (biasanya melawan
   * bias hari ini). Target pendek, lot kecil.
   */
  scalp: { plan: EntryPlan; touch: GuideTouch; note: string } | null
  /** Zona yang perlu dipantau beserta perannya. */
  watch: { zone: RankedZone; role: string }[]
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
  dayBias: DayBias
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
  side: 'buy' | 'sell', mode: EntryPlan['mode'], price: number,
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
  const { price, fresh, marketClosed, news, dayBias, regime, verdictTone, zones, fomo, reads, m1, m5, levels, atr, cost } = input
  const idle = (headline: string, next: string): EntryGuide => ({
    side: 'wait', mode: 'none', state: 'idle', headline, next, steps: [], met: 0, plan: null, watch: [], touch: null, scalp: null,
    story: { tone: 'neutral', headline, action: next },
  })
  if (marketClosed) return idle('Pasar tutup', 'Tunggu pasar buka.')
  if (!price || !regime) return idle('Menunggu data', 'Butuh harga live dan minimal 40 candle M15.')

  const bias = dayBias.direction
  const biasWord = bias === 'neutral' ? 'netral' : bias
  const st = regime.state
  const box = regime.box ?? regime.range
  const width = box ? box.high - box.low : 0
  const pos = box && width > 0 ? (price - box.low) / width : 0.5

  // ── 1. ARAH & CARA ──
  let side: 'buy' | 'sell' | 'wait' = 'wait'
  let mode: GuideMode = 'none'
  let waitReason = ''
  if (st === 'bullish' || st === 'bearish') {
    if (bias === 'neutral' || bias === st) { side = st === 'bullish' ? 'buy' : 'sell'; mode = 'trend' }
    else waitReason = `M15 trending ${st} melawan bias hari ini (${biasWord}) — kemungkinan hanya koreksi. Tunggu M15 kembali ${biasWord}.`
  } else if (box && width > 0) {
    if (regime.breakout) {
      const up = regime.breakout === 'up'
      if (bias === 'neutral' || (bias === 'bullish') === up) { side = up ? 'buy' : 'sell'; mode = 'breakout' }
      else waitReason = `Breakout ke ${up ? 'atas' : 'bawah'} melawan bias hari ini (${biasWord}) — rawan palsu. Tunggu.`
    } else if (bias === 'neutral') {
      mode = 'range'
      side = pos <= 0.3 ? 'buy' : pos >= 0.7 ? 'sell' : 'wait'
      if (pos > 1 || pos < 0) {
        // Harga live sudah di luar range tapi candle M15 belum close di luar: jangan lawan, jangan kejar.
        const up = pos > 1
        side = 'wait'
        waitReason = `Harga sudah ${up ? 'di atas' : 'di bawah'} range ${box.low.toFixed(2)}–${box.high.toFixed(2)} (${pipsText(up ? price - box.high : box.low - price)}), tapi candle M15 belum close di luar. Bila close ${up ? 'di atas' : 'di bawah'} ${(up ? box.high : box.low).toFixed(2)} → ${up ? 'buy' : 'sell'} saat retest; bila kembali masuk range → ${up ? 'sell di tepi atas' : 'buy di tepi bawah'}.`
      } else if (side === 'wait') waitReason = 'Bias hari ini netral dan harga di tengah range — tunggu harga ke batas atas / bawah.'
    } else {
      const buy = bias === 'bullish'
      side = buy ? 'buy' : 'sell'
      // Searah bias: dekat tepi "murah" → beli di tepi range; dekat tepi "mahal" → tunggu breakout searah bias.
      mode = (buy ? pos >= 0.6 : pos <= 0.4) ? 'breakout' : 'range'
    }
  } else waitReason = 'M15 transisi tanpa range yang jelas — tunggu M15 trending atau membentuk range.'
  const candidate: 'buy' | 'sell' = side !== 'wait' ? side : bias === 'bearish' ? 'sell' : bias === 'bullish' ? 'buy' : regime.metrics.slope >= 0 ? 'buy' : 'sell'
  const buy = candidate === 'buy'
  const want: Direction = buy ? 'bullish' : 'bearish'
  const word = buy ? 'bullish' : 'bearish'
  const act = buy ? 'buy' : 'sell'
  const steps: GuideStep[] = []

  // ── 2. AREA ──
  const own = nearestOf(zones, buy ? 'demand' : 'supply')
  const opposite = nearestOf(zones, buy ? 'supply' : 'demand')
  let area: { name: string; low: number; high: number; stopRef: number } | null = null
  if (mode === 'range' && box) {
    area = buy ? { name: 'Tepi bawah range', low: box.low, high: box.low + 0.25 * width, stopRef: box.low }
      : { name: 'Tepi atas range', low: box.high - 0.25 * width, high: box.high, stopRef: box.high }
  } else if (mode === 'breakout' && box) {
    const edge = buy ? box.high : box.low
    area = { name: `Batas ${buy ? 'atas' : 'bawah'} range`, low: edge - 0.25 * atr, high: edge + 0.25 * atr, stopRef: buy ? edge - 0.75 * atr : edge + 0.75 * atr }
  } else if (own) {
    area = { name: own.label, low: own.low, high: own.high, stopRef: own.distal }
  }
  const reach = !area ? Infinity : price >= area.low && price <= area.high ? 0 : Math.min(Math.abs(price - area.low), Math.abs(price - area.high))
  const inArea = reach <= ZONE_REACH

  // ── 3. CHECKLIST ──
  const unsafe = !fresh ? 'Data belum segar' : news ? `News berdampak tinggi: ${news.title}` : null
  steps.push({
    key: 'safe', title: 'Data & news aman', status: unsafe ? 'stop' : 'ok',
    detail: unsafe ?? 'Feed segar dan tidak ada news besar ±30 menit.',
    howto: 'Jangan entry saat data tertunda atau ±30 menit di sekitar news USD berdampak tinggi — spread melebar dan harga melompat.',
  })
  steps.push({
    key: 'bias', title: 'Bias hari ini',
    status: bias === want ? 'ok' : bias === 'neutral' ? 'warn' : 'stop',
    detail: `${bias === 'neutral' ? 'Netral' : bias === 'bullish' ? 'Bullish' : 'Bearish'} (${dayBias.summary}).${bias === 'neutral' ? ' Tanpa dukungan arah besar — target pendek.' : ''}`,
    howto: 'Bias hari ini = gabungan D1, H4, H1 dan posisi harga terhadap Pivot. Hanya entry searah bias; kalau netral, ambil target pendek.',
  })
  const quiet = regime.activity < 0.7 && mode !== 'trend'
  let regimeStatus: StepStatus = 'wait', regimeDetail = waitReason
  if (mode === 'trend') {
    regimeStatus = verdictTone === 'warning' ? 'wait' : 'ok'
    regimeDetail = verdictTone === 'warning' ? `Trend ${word} M15 mulai melemah — tunggu menguat lagi.` : `M15 trending ${word} (kekuatan ${regime.strength}) — searah bias.`
  } else if (mode === 'range' && box) {
    regimeStatus = quiet ? 'warn' : 'ok'
    regimeDetail = `Range M15 ${box.low.toFixed(2)}–${box.high.toFixed(2)}${quiet ? ' dan sepi' : ''} — ${act} dekat batas ${buy ? 'bawah' : 'atas'}, jangan di tengah.`
  } else if (mode === 'breakout' && box) {
    const done = regime.breakout === (buy ? 'up' : 'down')
    regimeStatus = done ? 'ok' : 'wait'
    regimeDetail = done ? `Candle M15 sudah close ${buy ? 'di atas' : 'di bawah'} range ${(buy ? box.high : box.low).toFixed(2)}.`
      : `Harga dekat batas ${buy ? 'atas' : 'bawah'} range. Tunggu candle M15 close ${buy ? 'di atas' : 'di bawah'} ${(buy ? box.high : box.low).toFixed(2)}.`
  }
  steps.push({
    key: 'regime', title: mode === 'breakout' ? 'Breakout M15 terkonfirmasi' : 'Kondisi M15', status: regimeStatus, detail: regimeDetail || 'Belum ada kondisi yang jelas.',
    howto: 'Trending searah bias → beli/jual saat pullback ke zona. Sideways → entry di batas range searah bias. Di atap/dasar range → tunggu candle M15 close menembus lalu retest.',
  })
  steps.push({
    key: 'zone', title: mode === 'range' ? 'Harga di tepi range' : mode === 'breakout' ? 'Harga retest batas range' : 'Harga di zona searah',
    status: area && inArea ? 'ok' : 'wait',
    detail: !area ? `Belum ada zona ${buy ? 'demand' : 'supply'} aktif.`
      : mode === 'range' && box && (buy ? price < box.low : price > box.high)
        ? `Harga sudah ${buy ? 'di bawah' : 'di atas'} range. ${buy ? 'Buy' : 'Sell'} hanya bila harga kembali masuk ${buy ? 'di atas' : 'di bawah'} ${(buy ? box.low : box.high).toFixed(2)}; candle M15 close ${buy ? 'di bawah' : 'di atas'} level itu = setup batal.`
      : inArea ? `Harga di ${area.name} ${area.low.toFixed(2)}–${area.high.toFixed(2)}.`
        : `${area.name} ${area.low.toFixed(2)}–${area.high.toFixed(2)} masih ${pipsText(reach)} dari harga — tunggu harga ke sana.`,
    howto: 'Pasang alert di area itu dan tunggu. Jangan kejar harga yang sudah menjauh dari area.',
  })
  const fomoSide = fomo ? (buy ? fomo.buy : fomo.sell) : null
  steps.push({
    key: 'chase', title: 'Tidak sedang mengejar',
    status: !fomoSide ? 'wait' : fomoSide.level === 'Tinggi' ? 'wait' : fomoSide.level === 'Sedang' ? 'warn' : 'ok',
    detail: fomoSide ? `${fomoSide.verdict} — ${fomoSide.explain}` : 'Menunggu candle M5/M15.',
    howto: 'Kalau harga sudah lari jauh dari rata-rata, tunggu kembali ke area. Entry dekat area, bukan di ujung gerakan.',
  })
  const dirOf = (tf: 'M5' | 'M1') => reads.find(read => read.tf === tf)?.direction ?? null
  const d5 = dirOf('M5'), d1 = dirOf('M1')
  const label = (d: Direction | null) => d === 'bullish' ? 'bullish' : d === 'bearish' ? 'bearish' : d === 'neutral' ? 'netral' : 'belum ada data'
  const both = d5 === want && d1 === want
  steps.push({
    key: 'entry-tf', title: 'M5 & M1 searah',
    status: both ? 'ok' : 'wait',
    detail: both ? `M5 dan M1 sama-sama ${word}.` : `M5 ${label(d5)}, M1 ${label(d1)} — tunggu keduanya ${word}.`,
    howto: 'Saat harga masuk area, M5/M1 biasanya masih melawan (pullback). Masuk setelah keduanya berbalik searah.',
  })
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
    howto: 'Cari candle M1/M5 yang menyentuh area lalu close kuat menjauh. Entry di candle berikutnya, stop di balik area.',
  })

  // ── 4. HASIL ──
  const met = steps.filter(step => step.status === 'ok' || step.status === 'warn').length
  const blocked = steps.find(step => step.status === 'stop' && step.key === 'safe')
  const unmet = steps.find(step => step.status === 'wait' || step.status === 'stop')
  const ready = !blocked && !unmet && side !== 'wait'
  let plan: EntryPlan | null = null
  if (side !== 'wait' && mode !== 'none' && area) {
    const cand: { label: string; price: number }[] = []
    for (const z of zones.filter(z => z.kind === (buy ? 'supply' : 'demand'))) cand.push({ label: z.label, price: buy ? z.low : z.high })
    if (box && mode === 'range') cand.push({ label: buy ? 'Batas atas range' : 'Batas bawah range', price: buy ? box.high : box.low })
    if (levels) {
      const lv = buy ? [['High kemarin', levels.pdh], ['R1', levels.r1], ['Pivot', levels.pivot]] as const : [['Low kemarin', levels.pdl], ['S1', levels.s1], ['Pivot', levels.pivot]] as const
      for (const [name, value] of lv) cand.push({ label: name, price: value })
    }
    plan = buildPlan(side, mode as 'trend' | 'range' | 'breakout', price, area, cand, cost + 0.15 * atr)
  }
  const SIDE = buy ? 'BUY' : 'SELL'
  const headline = blocked ? 'Jangan entry sekarang'
    : side === 'wait' ? 'Belum ada setup searah bias'
      : ready ? `Siap entry ${SIDE}` : `Tunggu setup ${SIDE}`
  const next = blocked ? blocked.detail : side === 'wait' ? (waitReason || 'Tunggu kondisi yang jelas.')
    : ready ? 'Semua syarat terpenuhi — eksekusi sesuai rencana, stop tidak digeser menjauh.' : unmet ? unmet.detail : 'Perhatikan peringatan di bawah.'

  // ── 5. CERITA UNTUK KARTU KESIMPULAN ──
  const prefix = bias === 'neutral' ? 'Bias hari ini netral' : `Bias hari ini ${bias}`
  const at = (a: { name: string; low: number; high: number }) => `${a.name} ${a.low.toFixed(2)}–${a.high.toFixed(2)}`
  const chasing = fomoSide?.level === 'Tinggi'
  let story: EntryGuide['story']
  if (blocked) story = { tone: 'warning', headline: 'Jangan entry sekarang', action: blocked.detail }
  else if (side === 'wait') {
    story = { tone: st === 'bullish' || st === 'bearish' || regime.breakout ? 'warning' : 'neutral', headline: `${prefix} · tunggu`, action: `${waitReason}${own ? ` Zona ${act} yang dipantau bila arah kembali searah: ${own.label} ${own.low.toFixed(2)}–${own.high.toFixed(2)} (${pipsText(own.distance)} dari harga).` : ''}` }
  } else if (mode === 'trend') {
    story = {
      tone: want, headline: `${prefix} · M15 trending ${word} → cari ${act}`,
      action: ready ? `Semua syarat terpenuhi di ${at(area!)} — eksekusi sesuai rencana.`
        : chasing ? `Harga sudah lari — jangan kejar. ${area ? `Tunggu kembali ke ${at(area)} (${pipsText(reach)}).` : 'Tunggu pullback.'}`
          : area ? `${inArea ? `Harga di ${at(area)}.` : `Tunggu pullback ke ${at(area)} (${pipsText(reach)} dari harga).`} Entry setelah candle penolakan M1/M5; batal bila M15 close ${buy ? 'di bawah' : 'di atas'} ${area.stopRef.toFixed(2)}.`
            : `Belum ada zona ${buy ? 'demand' : 'supply'} M15/M30 — jangan kejar, tunggu zona terbentuk.`,
    }
  } else if (mode === 'range' && box && area) {
    story = {
      tone: want, headline: `${prefix} · M15 sideways → ${act} dekat batas ${buy ? 'bawah' : 'atas'} range`,
      action: `Range ${box.low.toFixed(2)}–${box.high.toFixed(2)}. ${(buy ? price < box.low : price > box.high)
        ? `Harga sudah ${buy ? 'di bawah' : 'di atas'} range — ${act} hanya bila kembali ${buy ? 'di atas' : 'di bawah'} ${(buy ? box.low : box.high).toFixed(2)}; candle M15 close ${buy ? 'di bawah' : 'di atas'} level itu = batal.`
        : inArea ? 'Harga sudah di area — tunggu candle penolakan M1/M5.' : `Tunggu harga ke ${at(area)} (${pipsText(reach)}).`} Jangan ${buy ? 'sell' : 'buy'} melawan bias hari ini.`,
    }
  } else if (mode === 'breakout' && box && area) {
    const done = regime.breakout === (buy ? 'up' : 'down')
    const edge = (buy ? box.high : box.low).toFixed(2)
    story = done
      ? { tone: want, headline: `${prefix} · breakout M15 ke ${buy ? 'atas' : 'bawah'} → ${act} saat retest`, action: `Candle M15 sudah close ${buy ? 'di atas' : 'di bawah'} ${edge}. Tunggu harga kembali menguji ${at(area)} lalu tertahan (candle penolakan M1/M5). Jangan kejar bila sudah jauh.` }
      : { tone: 'neutral', headline: `${prefix} · harga di ${buy ? 'atap' : 'dasar'} range M15 → tunggu breakout`, action: `Jangan ${act} di ${buy ? 'atap' : 'dasar'} range dan jangan ${buy ? 'sell' : 'buy'} melawan bias. ${buy ? 'Buy' : 'Sell'} hanya bila candle M15 close ${buy ? 'di atas' : 'di bawah'} ${edge} lalu retest bertahan. Alternatif: tunggu pullback ke batas ${buy ? 'bawah' : 'atas'} range ${(buy ? box.low : box.high).toFixed(2)}.` }
  } else story = { tone: 'neutral', headline, action: next }
  if (quiet && !blocked) story = { ...story, action: `${story.action} Market sepi (volatilitas ${Math.round(regime.activity * 100)}% dari normal) — kecilkan lot.` }

  const watch: EntryGuide['watch'] = []
  if (own) watch.push({ zone: own, role: `Zona ${act}${side === 'wait' ? ' (bila searah lagi)' : ''}` })
  if (opposite) watch.push({ zone: opposite, role: buy ? 'Hambatan / target (supply)' : 'Hambatan / target (demand)' })

  // Notifikasi: harga di area searah bias, data aman, dan kondisi M15 mendukung (bukan tren melemah / breakout belum jadi).
  const regimeOk = steps.find(step => step.key === 'regime')?.status
  const toTouch = (p: EntryPlan | null) => p ? { entry: p.entry, stop: p.stop, targets: p.targets.map(t => t.price) } : null
  const touch: GuideTouch | null = !blocked && side !== 'wait' && area && inArea && (regimeOk === 'ok' || regimeOk === 'warn')
    ? {
      direction: want as 'bullish' | 'bearish',
      zone: { id: `${mode}:${side}:${own && mode === 'trend' ? own.id : (buy ? area.low : area.high).toFixed(0)}`, label: area.name, low: area.low, high: area.high, distal: area.stopRef },
      zoneId: mode === 'trend' && own ? own.id : null,
      verdict: { title: story.headline }, counter: false, plan: toTouch(plan),
    } : null

  // ── 6. SCALP TIPIS: harga di zona yang bukan setup utama (biasanya melawan bias) ──
  let scalp: EntryGuide['scalp'] = null
  if (!blocked && !touch) {
    const hit = zones
      .filter(z => z.distance <= ZONE_REACH && !(touch && z.id === own?.id))
      .sort((a, b) => a.distance - b.distance || b.strength - a.strength)[0]
    if (hit) {
      const sBuy = hit.kind === 'demand'
      const sSide = sBuy ? 'buy' : 'sell'
      const dir: 'bullish' | 'bearish' = sBuy ? 'bullish' : 'bearish'
      const counter = bias !== 'neutral' && bias !== dir
      const opp = nearestOf(zones, sBuy ? 'supply' : 'demand')
      const sPlan = buildPlan(sSide, 'scalp', price, { name: hit.label, low: hit.low, high: hit.high, stopRef: hit.distal },
        opp ? [{ label: opp.label, price: sBuy ? opp.low : opp.high }] : [], cost + 0.1 * atr)
      // Scalp tipis: TP1 = 1R, TP2 = zona lawan bila dekat (≤ 2R) selain itu 1,5R.
      const risk = Math.abs(sPlan.entry - sPlan.stop)
      const sign = sBuy ? 1 : -1
      const t2 = opp && Math.abs((sBuy ? opp.low : opp.high) - sPlan.entry) <= risk * 2 && Math.abs((sBuy ? opp.low : opp.high) - sPlan.entry) > risk
        ? { label: opp.label, price: sBuy ? opp.low : opp.high } : { label: 'TP 1,5R', price: sPlan.entry + sign * risk * 1.5 }
      sPlan.targets = [{ label: 'TP 1R', price: sPlan.entry + sign * risk }, t2].map(t => ({
        label: t.label, price: t.price, pips: toPips(t.price - sPlan.entry), rr: risk > 0 ? Math.round(Math.abs(t.price - sPlan.entry) / risk * 10) / 10 : 0,
      }))
      sPlan.counter = counter
      const note = counter
        ? `Melawan bias hari ini (${bias}) — scalp tipis: lot kecil, ambil TP1, stop tidak digeser.`
        : 'Zona di luar setup utama — scalp tipis dengan target pendek.'
      scalp = {
        plan: sPlan, note,
        touch: { direction: dir, zone: { id: `scalp:${hit.id}`, label: hit.label, low: hit.low, high: hit.high, distal: hit.distal }, zoneId: hit.id,
          verdict: { title: `${counter ? 'Scalp melawan bias' : 'Scalp tipis'} · ${sSide.toUpperCase()} di ${hit.label}` }, counter, plan: toTouch(sPlan) },
      }
    }
  }

  return {
    side, mode, state: blocked ? 'blocked' : ready ? 'ready' : side === 'wait' ? 'idle' : 'waiting',
    story, watch, headline, next, steps, met, plan, touch, scalp,
  }
}
