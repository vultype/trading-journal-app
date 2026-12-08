// Ringkasan market: satu kesimpulan yang dibangun dari faktor terukur.
// Untuk scalper (entry M1/M5, zona M15/M30). Urutan prioritas:
// kualitas data → news → regime M15 (+ market sepi) → FOMO → zona; D1/H4 = konteks.
import type { FomoResult } from './fomo'
import { regimeVerdict, type RegimeResult } from './regime'
import type { Bias } from './trend'
import type { RankedZone } from './zones'

export type SummaryTone = 'bullish' | 'bearish' | 'neutral' | 'warning'
export type MarketSummary = {
  tone: SummaryTone
  headline: string
  action: string
  reasons: string[]
  focusZone: RankedZone | null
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

export function marketSummary(input: SummaryInput): MarketSummary {
  const { fresh, marketClosed, news, bias, regime, conflicts, fomo, zones } = input
  if (marketClosed) {
    return { tone: 'neutral', headline: 'Pasar tutup', action: 'Level di bawah adalah posisi terakhir sebelum pasar tutup.', reasons: [], focusZone: null }
  }
  if (!fresh) {
    return { tone: 'warning', headline: 'Data belum segar', action: 'Tunggu feed live pulih sebelum mengambil keputusan.', reasons: ['Candle tertutup terakhir lebih tua dari 2 durasi timeframe.'], focusZone: null }
  }
  if (news) {
    return {
      tone: 'warning', headline: 'News berdampak tinggi',
      action: `Hindari entry baru sekitar ${clock.format(news.time)} WIB (±30 menit).`,
      reasons: [news.title], focusZone: null,
    }
  }
  if (!regime) {
    return { tone: 'neutral', headline: 'Menunggu data M15', action: 'Butuh minimal 40 candle M15 tertutup.', reasons: [], focusZone: null }
  }

  // Scalper: keputusan dipimpin regime M15; D1/H4 hanya konteks searah / berlawanan.
  const verdict = regimeVerdict(regime, input.price, bias.direction)
  const reasons = [...bias.reasons.map(reason => `Konteks ${reason}`)]
  reasons.push(...regime.reasons.map(reason => `M15 · ${reason}`))
  if (conflicts.length) reasons.push(`Konflik timeframe: ${conflicts.join('; ')}.`)
  const nearest = [...zones].sort((a, b) => a.distance - b.distance)[0] ?? null

  if (verdict.tone !== 'warning' && (regime.state === 'bullish' || regime.state === 'bearish')) {
    const buy = regime.state === 'bullish'
    const own = zones.filter(zone => zone.kind === (buy ? 'demand' : 'supply')).sort((a, b) => a.distance - b.distance)[0] ?? null
    const side = fomo ? (buy ? fomo.buy : fomo.sell) : null
    if (side) reasons.push(`Risiko FOMO ${buy ? 'beli' : 'jual'} ${side.level.toLowerCase()} (${side.score})${side.top ? ` · ${side.top.label.toLowerCase()} ${side.top.detail}` : ''}.`)
    const note = bias.direction !== 'neutral' && bias.direction !== regime.state ? ` D1/H4 masih ${bias.direction}, ambil target pendek.` : ''
    if (side?.level === 'Tinggi') {
      return { tone: verdict.tone, headline: verdict.title, action: `Harga sudah lari — jangan kejar. ${own ? `Tunggu pullback ke ${zoneText(own)}.` : 'Tunggu pullback.'}${note}`, reasons, focusZone: own }
    }
    if (own && own.distance === 0) {
      return { tone: verdict.tone, headline: verdict.title, action: `Harga di ${zoneText(own)}. Cari konfirmasi ${buy ? 'buy' : 'sell'} di M1/M5; batal bila close ${buy ? 'di bawah' : 'di atas'} ${fmt(own.distal)}.${note}`, reasons, focusZone: own }
    }
    if (own) {
      return { tone: verdict.tone, headline: verdict.title, action: `Pantau ${zoneText(own)} (${fmt(own.distance)} / ${own.distanceAtr.toFixed(1)}×ATR dari harga), lalu konfirmasi di M1/M5.${note}`, reasons, focusZone: own }
    }
    return { tone: verdict.tone, headline: verdict.title, action: `Zona ${buy ? 'demand' : 'supply'} M15/M30 belum ada — tunggu zona baru terbentuk.${note}`, reasons, focusZone: null }
  }
  return { tone: verdict.tone, headline: verdict.title, action: verdict.advice, reasons, focusZone: nearest }
}
