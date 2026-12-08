// Ringkasan market: satu kesimpulan yang dibangun dari faktor terukur.
// Untuk scalper (entry M1/M5, zona M15/M30). Urutan prioritas:
// kualitas data → news → regime M15 (+ market sepi) → FOMO → zona; D1/H4 = konteks.
import type { FomoResult } from './fomo'
import { regimeVerdict, type RegimeResult } from './regime'
import type { Bias } from './trend'
import type { RankedZone } from './zones'
import { move } from './words'

export type SummaryTone = 'bullish' | 'bearish' | 'neutral' | 'warning'
/** Zona yang disarankan untuk dipantau + kenapa. */
export type WatchItem = { zone: RankedZone; role: string }
export type MarketSummary = {
  tone: SummaryTone
  headline: string
  action: string
  reasons: string[]
  focusZone: RankedZone | null
  watch: WatchItem[]
}

export type SummaryInput = {
  fresh: boolean
  marketClosed: boolean
  news: { title: string; time: number } | null
  bias: Bias
  regime: RegimeResult | null
  conflicts: string[]
  fomo: FomoResult | null
  zones: RankedZone[]
  price: number
}

const fmt = (value: number) => value.toFixed(2)
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const zoneText = (zone: RankedZone) => `${zone.label} ${fmt(zone.low)}–${fmt(zone.high)}`
const away = (zone: RankedZone) => zone.distance === 0 ? 'harga sudah di dalam zona' : `${move(zone.distance)} dari harga`
const nearestOf = (zones: RankedZone[], kind: 'demand' | 'supply') =>
  zones.filter(zone => zone.kind === kind).sort((a, b) => a.distance - b.distance)[0] ?? null

function result(tone: SummaryTone, headline: string, action: string, reasons: string[], watch: WatchItem[]): MarketSummary {
  return { tone, headline, action, reasons, watch, focusZone: watch[0]?.zone ?? null }
}

/**
 * Sinyal notifikasi: regime M15 trending (bukan peringatan "melemah") dan harga
 * menyentuh zona searah (demand saat bullish, supply saat bearish).
 */
export function zoneTouchSignal(regime: RegimeResult | null, zones: RankedZone[], price: number, htf: Bias['direction'] = 'neutral', tolerance = 0.5) {
  if (!regime || (regime.state !== 'bullish' && regime.state !== 'bearish') || !(price > 0)) return null
  const verdict = regimeVerdict(regime, price, htf)
  if (verdict.tone !== regime.state) return null
  const zone = nearestOf(zones, regime.state === 'bullish' ? 'demand' : 'supply')
  if (!zone || zone.distance > tolerance) return null
  return { direction: regime.state, zone, verdict }
}

export function marketSummary(input: SummaryInput): MarketSummary {
  const { fresh, marketClosed, news, bias, regime, conflicts, fomo, zones, price } = input
  if (marketClosed) return result('neutral', 'Pasar tutup', 'Level di bawah adalah posisi terakhir sebelum pasar tutup.', [], [])
  if (!fresh) return result('warning', 'Data belum segar', 'Tunggu feed live pulih sebelum mengambil keputusan.', ['Candle tertutup terakhir lebih tua dari 2 durasi timeframe.'], [])
  if (news) return result('warning', 'News berdampak tinggi', `Hindari entry baru sekitar ${clock.format(news.time)} WIB (±30 menit). Spread & lonjakan harga bisa ekstrem.`, [news.title], [])
  if (!regime) return result('neutral', 'Menunggu data M15', 'Butuh minimal 40 candle M15 tertutup.', [], [])

  // Scalper: keputusan dipimpin regime M15; D1/H4 hanya konteks searah / berlawanan.
  const verdict = regimeVerdict(regime, price, bias.direction)
  const reasons = [...bias.reasons.map(reason => `Konteks ${reason}`)]
  reasons.push(...regime.reasons.map(reason => `M15 · ${reason}`))
  if (conflicts.length) reasons.push(`Timeframe tidak kompak: ${conflicts.join('; ')}.`)
  const demand = nearestOf(zones, 'demand'), supply = nearestOf(zones, 'supply')
  const htfNote = (dir: 'bullish' | 'bearish') => bias.direction !== 'neutral' && bias.direction !== dir
    ? ` Catatan: D1/H4 masih ${bias.direction === 'bullish' ? 'naik' : 'turun'}, jadi ambil target pendek.` : ''

  const trending = regime.state === 'bullish' || regime.state === 'bearish'
  if (trending && verdict.tone !== 'warning') {
    const dir = regime.state as 'bullish' | 'bearish'
    const buy = dir === 'bullish'
    const own = buy ? demand : supply
    const act = buy ? 'buy' : 'sell'
    const side = fomo ? (buy ? fomo.buy : fomo.sell) : null
    if (side) reasons.push(`Risiko mengejar ${act}: ${side.verdict.toLowerCase()} (${side.score}/100)${side.top ? ` · ${side.top.label.toLowerCase()} ${side.top.detail}` : ''}.`)
    const watch = own ? [{ zone: own, role: `Zona ${act} utama` }] : []
    const invalid = own ? ` Batal bila candle M15 close ${buy ? 'di bawah' : 'di atas'} ${fmt(own.distal)}.` : ''
    if (side?.level === 'Tinggi') {
      return result(verdict.tone, verdict.title, `Harga sudah lari jauh — jangan kejar ${act}. ${own ? `Tunggu harga ${buy ? 'turun' : 'naik'} kembali ke ${zoneText(own)} (${away(own)}).` : 'Tunggu pullback.'}${htfNote(dir)}`, reasons, watch)
    }
    if (own && own.distance === 0) {
      return result(verdict.tone, verdict.title, `Harga sedang di ${zoneText(own)}. Cari konfirmasi ${act} di M1/M5 (candle penolakan / break struktur kecil).${invalid}${htfNote(dir)}`, reasons, watch)
    }
    if (own) {
      return result(verdict.tone, verdict.title, `Pantau ${zoneText(own)} — ${away(own)}. Tunggu harga ${buy ? 'turun' : 'naik'} ke zona, lalu cari konfirmasi ${act} di M1/M5.${invalid}${htfNote(dir)}`, reasons, watch)
    }
    return result(verdict.tone, verdict.title, `Belum ada zona ${buy ? 'demand' : 'supply'} M15/M30 yang aktif di ${buy ? 'bawah' : 'atas'} harga — jangan kejar, tunggu zona baru terbentuk.${htfNote(dir)}`, reasons, [])
  }

  if (trending) {
    // Tren melemah: tetap tunjukkan zona searah, tapi entry ditahan.
    const buy = regime.state === 'bullish'
    const own = buy ? demand : supply
    return result(verdict.tone, verdict.title, `${verdict.advice}${own ? ` Kalau tren berlanjut, zona ${buy ? 'buy' : 'sell'} terdekat: ${zoneText(own)} (${away(own)}).` : ''}`, reasons,
      own ? [{ zone: own, role: `Zona ${buy ? 'buy' : 'sell'} bila tren berlanjut` }] : [])
  }

  if (regime.state === 'sideways' || regime.potentialSideways || verdict.title.startsWith('Market sedang sepi')) {
    const watch: WatchItem[] = []
    if (supply) watch.push({ zone: supply, role: 'Area sell (dekat atas)' })
    if (demand) watch.push({ zone: demand, role: 'Area buy (dekat bawah)' })
    return result(verdict.tone, verdict.title, verdict.advice, reasons, watch)
  }

  // Transisi: arah condong / breakout belum terkonfirmasi.
  const leaning: 'bullish' | 'bearish' = regime.range && price > regime.range.high ? 'bullish' : regime.range && price < regime.range.low ? 'bearish'
    : regime.metrics.slope >= 0 ? 'bullish' : 'bearish'
  const own = leaning === 'bullish' ? demand : supply
  const act = leaning === 'bullish' ? 'buy' : 'sell'
  return result(verdict.tone, verdict.title, `${verdict.advice}${own ? ` Bila ${leaning === 'bullish' ? 'naik' : 'turun'} terkonfirmasi, zona ${act} yang dipantau: ${zoneText(own)} (${away(own)}).` : ''}`, reasons,
    own ? [{ zone: own, role: `Zona ${act} bila terkonfirmasi` }] : [])
}
