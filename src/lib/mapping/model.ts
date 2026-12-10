// Merangkai seluruh engine menjadi satu model halaman Mapping.
// Murni & deterministik terhadap (bars, quote, calendar, now) sehingga bisa
// di-memo di client dan dipakai ulang oleh cron / skrip uji.
import { atrSeries, barsFresh, closedBars, TF_MS, type Bar, type MapTF } from './core'
import { fomoRisk, type FomoResult } from './fomo'
import { entryGuide, type EntryGuide } from './guide'
import { regimeSeries, regimeVerdict, type RegimeResult, type RegimeVerdict } from './regime'
import { marketSummary, type MarketSummary } from './summary'
import { clamp } from './core'
import { alignment, dayBias, dominantBias, readTimeframe, type Bias, type DayBias, type TfRead } from './trend'
import { detectZones, rankM5Zones, rankZones, zoneReaction, type MapZone, type RankedZone, type ZoneReaction } from './zones'

// Scalper: zona dicari di M15 & M30, entry dikonfirmasi di M1/M5.
export const ZONE_TFS: MapTF[] = ['M15', 'M30']
export const MATRIX_TFS: MapTF[] = ['D1', 'H4', 'H1', 'M30', 'M15', 'M5', 'M1']

export type ModelQuote = { price: number; timestamp: number | null; marketState: string | null; spread: number | null }
export type ModelEvent = { title: string; time: number; impact: 'High' | 'Medium' }
export type DailyLevels = { pdh: number; pdl: number; pdc: number; pivot: number; r1: number; s1: number; todayHigh: number; todayLow: number; todayOpen: number }

export type MappingModel = {
  price: number | null
  priceSource: 'quote' | 'candle' | null
  quoteFresh: boolean
  marketClosed: boolean
  fresh: boolean
  staleTfs: MapTF[]
  refAtr: number
  zonesByTf: Partial<Record<MapTF, MapZone[]>>
  ranked: RankedZone[]
  /** Zona M5 (opsional, kosong bila dimatikan). `confluence` terisi = berada di dalam zona M15/M30. */
  m5Zones: RankedZone[]
  reads: TfRead[]
  bias: Bias
  /** Bias hari ini (D1/H4/H1/Pivot): acuan arah tunggal untuk semua kartu. */
  dayBias: DayBias
  align: ReturnType<typeof alignment>
  regime: RegimeResult | null
  verdict: RegimeVerdict | null
  fomo: FomoResult | null
  levels: DailyLevels | null
  news: ModelEvent | null
  nextNews: ModelEvent | null
  reaction: ZoneReaction
  summary: MarketSummary
  /** Arah gabungan −100..+100: bias hari ini (50%) + kondisi M15 (30%) + M5/M1 (20%). */
  meter: number
  /** Kesimpulan searah + harga di zona searah (pemicu notifikasi Telegram). */
  touch: EntryGuide['touch'] | NonNullable<EntryGuide['scalp']>['touch']
  /** Panduan entry: checklist 7 langkah + rencana entry/stop/target. */
  guide: EntryGuide
}

export function dailyLevels(d1: Bar[], now: number): DailyLevels | null {
  // d1 sudah dinormalisasi server (Minggu dilipat ke Senin). Bar terakhir = hari berjalan.
  if (d1.length < 2) return null
  const today = d1[d1.length - 1]
  const running = today.t + TF_MS.D1 > now
  const previous = running ? d1[d1.length - 2] : today
  const current = running ? today : null
  const pivot = (previous.h + previous.l + previous.c) / 3
  return {
    pdh: previous.h, pdl: previous.l, pdc: previous.c, pivot, r1: 2 * pivot - previous.l, s1: 2 * pivot - previous.h,
    todayHigh: current?.h ?? NaN, todayLow: current?.l ?? NaN, todayOpen: current?.o ?? NaN,
  }
}

export function buildMappingModel(
  bars: Partial<Record<MapTF, Bar[]>>,
  quote: ModelQuote | null,
  calendar: ModelEvent[],
  now: number,
  cost = 0.3,
  options: { m5Zones?: boolean } = {},
): MappingModel {
  const closed: Partial<Record<MapTF, Bar[]>> = {}
  for (const [tf, list] of Object.entries(bars) as [MapTF, Bar[]][]) closed[tf] = closedBars(list, tf, now)

  const quoteFresh = !!quote?.timestamp && now - quote.timestamp < 45_000 && quote.timestamp <= now + 5_000 && quote.marketState !== 'closed'
  const marketClosed = quote?.marketState === 'closed'
  const lastM5 = bars.M5?.at(-1)
  const price = quoteFresh ? quote!.price : lastM5?.c ?? quote?.price ?? null
  const priceSource = quoteFresh ? 'quote' : lastM5 ? 'candle' : quote ? 'quote' : null
  const staleTfs = (['M5', 'M15'] as MapTF[]).filter(tf => !closed[tf] || !barsFresh(closed[tf]!, tf, now))
  const fresh = quoteFresh && staleTfs.length === 0

  const m15 = closed.M15 ?? []
  const refAtr = m15.length > 15 ? atrSeries(m15).at(-1)! : 0

  const zonesByTf: Partial<Record<MapTF, MapZone[]>> = {}
  for (const tf of ZONE_TFS) if (closed[tf]?.length) zonesByTf[tf] = detectZones(closed[tf]!, tf)
  const ranked = price ? rankZones(zonesByTf, price, refAtr, 3) : []
  let m5Zones: RankedZone[] = []
  if (options.m5Zones && closed.M5?.length) {
    zonesByTf.M5 = detectZones(closed.M5, 'M5')
    m5Zones = price ? rankM5Zones(zonesByTf.M5, ZONE_TFS.flatMap(tf => zonesByTf[tf] ?? []), price, refAtr) : []
  }

  const reads = MATRIX_TFS.flatMap(tf => {
    const read = closed[tf] ? readTimeframe(closed[tf]!, tf) : null
    return read ? [read] : []
  })
  const byTf = (tf: MapTF) => reads.find(read => read.tf === tf) ?? null
  const bias = dominantBias(byTf('D1'), byTf('H4'))
  const levels = bars.D1 ? dailyLevels(bars.D1, now) : null
  const today = dayBias(byTf('D1'), byTf('H4'), byTf('H1'), price, levels?.pivot ?? null)
  const align = alignment(reads)
  const regime = m15.length ? regimeSeries(m15, TF_MS.M15) : null
  const verdict = regime ? regimeVerdict(regime, price ?? regime.metrics.ema20, today.direction) : null
  const fomo = price && closed.M5 ? fomoRisk(price, m15, closed.M5, ranked) : null

  const high = calendar.filter(event => event.impact === 'High')
  const news = high.find(event => Math.abs(now - event.time) <= 30 * 60_000) ?? null
  const nextNews = high.find(event => event.time > now && event.time - now <= 24 * 3_600_000) ?? null

  const reaction = ZONE_TFS.reduce<ZoneReaction>((sum, tf) => {
    const list = closed[tf]
    if (!list?.length || !zonesByTf[tf]) return sum
    const result = zoneReaction(list, zonesByTf[tf]!, cost)
    return { samples: sum.samples + result.samples, held: sum.held + result.held, broke: sum.broke + result.broke, pending: sum.pending + result.pending }
  }, { samples: 0, held: 0, broke: 0, pending: 0 })

  const guide = entryGuide({
    price, fresh, marketClosed, news: news ? { title: news.title } : null, dayBias: today, regime, verdictTone: verdict?.tone ?? null,
    zones: ranked, fomo, reads, m1: closed.M1 ?? [], m5: closed.M5 ?? [], levels, atr: refAtr, cost,
  })

  // Kesimpulan = keputusan panduan entry (satu sumber). marketSummary tetap menangani
  // kondisi gerbang (pasar tutup, data tertunda, news) dan menyusun alasan detail.
  const base = marketSummary({
    fresh, marketClosed, news: news ? { title: news.title, time: news.time } : null,
    bias, regime, conflicts: align.conflicts, fomo, zones: ranked, price: price ?? 0,
  })
  const gated = marketClosed || !fresh || !!news || !regime
  const summary = gated ? base : {
    ...base,
    tone: guide.story.tone, headline: guide.story.headline, action: guide.story.action,
    reasons: [`Bias hari ini ${today.direction === 'neutral' ? 'netral' : today.direction} (${today.summary}).`, ...base.reasons.filter(reason => !reason.startsWith('Konteks '))],
    watch: guide.watch, focusZone: guide.watch[0]?.zone ?? null,
  }

  const sign = (d: string | undefined) => d === 'bullish' ? 1 : d === 'bearish' ? -1 : 0
  const m15Part = !regime ? 0
    : regime.state === 'bullish' || regime.state === 'bearish'
      ? sign(regime.state) * (regime.strength / 100) * (verdict?.tone === 'warning' ? 0.5 : 1)
      : regime.breakout ? (regime.breakout === 'up' ? 0.5 : -0.5) : 0
  const timing = (sign(byTf('M5')?.direction) + sign(byTf('M1')?.direction)) / 2
  const meter = Math.round(clamp((today.score / 6) * 50 + m15Part * 30 + timing * 20, -100, 100))

  // Notifikasi sentuh zona = harga di area entry versi panduan (sudah searah bias hari ini).
  const touchOk = guide.touch ?? guide.scalp?.touch ?? null
  return { guide, meter, touch: touchOk, dayBias: today, price, priceSource, quoteFresh, marketClosed, fresh, staleTfs, refAtr, zonesByTf, ranked, m5Zones, reads, bias, align, regime, verdict, fomo, levels, news, nextNews, reaction, summary }
}
