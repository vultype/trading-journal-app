import { NextResponse } from 'next/server'
import { fetchCandles, fetchQuote } from '@/lib/terminal-market-data'
import { rankedZones, type Candle, type ZoneTF } from '@/app/terminal/mapping/zones'
import { trackZoneTouches } from '@/lib/mapping-touches'
import { formatMappingAlert, mappingRegimeTransition, matchingTouchStructures } from '@/lib/mapping-alert-flow'
import { m15MarketRegime } from '@/lib/scalp-market-context'
import { GET as getCrossAsset } from '@/app/api/terminal/crossasset/route'
import { fetchMacro, type MacroPoint } from '@/lib/fred'
import { computeTF, riskOnScore, scores, regimeOf, efficiencyRatio, usMarketOpen, type TF, type TFData, type CrossQuote } from '@/lib/terminal-signal'
import { sendTelegram } from '@/lib/telegram'
import { alertStateConfigured, logPrediction, evaluateDuePredictions, withZoneTouchState } from '@/lib/alert-state'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

async function fetchCross(): Promise<Record<'spy' | 'qqq' | 'vixy' | 'btc' | 'uup', CrossQuote>> {
  const response = await getCrossAsset()
  const data = response.ok ? await response.json() : {}
  return { spy: data.SPY ?? null, qqq: data.QQQ ?? null, vixy: data.VIXY ?? null, btc: data['BTC/USD'] ?? null, uup: data.UUP ?? null }
}

const toCandles = (bars: Candle[]) => bars.map(bar => ({ ...bar, v: 1 }))

function computeFrames(m5: Candle[], m15: Candle[], h1: Candle[], now: number): Record<TF, TFData> {
  return {
    M5: computeTF(toCandles(m5), 300_000, now),
    M15: computeTF(toCandles(m15), 900_000, now),
    H1: computeTF(toCandles(h1), 3_600_000, now),
  }
}

async function notifyMapping(
  chatId: string,
  sources: Record<ZoneTF, Promise<Candle[]>>,
  quoteSource: Promise<Awaited<ReturnType<typeof fetchQuote>> | null>,
) {
  const [m5, m15, m30, h1, m1, quote] = await Promise.all([
    sources.M5.catch(() => []), sources.M15.catch(() => []), sources.M30.catch(() => []), sources.H1.catch(() => []),
    fetchCandles('M1').catch(() => []), quoteSource,
  ])
  const now = Date.now()
  if (quote?.marketState === 'closed') return { status: 'market_closed', count: 0 }
  const freshQuote = quote?.timestamp && quote.timestamp <= now + 5_000 && now - quote.timestamp < 45_000 ? quote : null
  const latestM1 = m1.findLast(bar => bar.t + 60_000 <= now)
  const candleTime = latestM1 ? latestM1.t + 60_000 : null
  const freshCandle = candleTime !== null && now - candleTime < 90_000
  const price = freshQuote?.price ?? (freshCandle ? latestM1?.c : undefined)
  const observedAt = price ? freshQuote?.timestamp ?? candleTime : null
  const frameM15 = computeTF(toCandles(m15), 900_000, now)
  const marketRegime = m15MarketRegime(frameM15, now)
  const bars = { M15: toCandles(m15), M5: toCandles(m5) } as const

  const result = await withZoneTouchState<{ status: 'checked' | 'error'; count: number; pending: number; error?: string }>(async previous => {
    const { regime, alert } = mappingRegimeTransition(previous?.regimeM15, marketRegime ? {
      status: marketRegime.status, closedAt: frameM15.candles.at(-1)!.t + 900_000,
    } : undefined)
    const zones = price ? rankedZones({ M5: m5, M15: m15, M30: m30, H1: h1 }, m5.at(-1)?.c ?? price, now) : []
    const { touches, state } = price && observedAt
      ? trackZoneTouches(previous?.observedAt ? previous : undefined, zones, m1, price, observedAt)
      : { touches: [], state: previous ?? { checkedThrough: 0, observedAt: 0, inside: [], zones: [] } }
    const pending = [...(previous?.notifications ?? [])]
    if (alert) pending.push(alert)
    for (const { zone, at, wick } of touches) {
      // A wick replay reports the candle's opening time. Only use structure available by its close.
      const touchTime = Math.min(now, wick ? at + 60_000 : at)
      const aligned = matchingTouchStructures(zone, bars, touchTime)
      if (aligned.length) pending.push({ type: 'touch', zone, at, wick, aligned })
    }

    const header = '<b>Datalitiq Mapping · XAU/USD</b>'
    const footer = '<a href="https://www.datalitiq.com/terminal/mapping">Buka Mapping</a>'
    const batch: string[] = []
    let length = header.length + footer.length
    for (const event of pending) {
      const message = formatMappingAlert(event)
      if (length + message.length + 4 > 3800) break
      batch.push(message)
      length += message.length + 4
    }

    if (batch.length) {
      const telegram = await sendTelegram([header, ...batch, footer].join('\n\n'), chatId)
      if (!telegram.ok) return {
        result: { status: 'error', count: 0, error: telegram.error ?? 'Telegram gagal mengirim', pending: pending.length },
        state: { ...previous, ...state, regimeM15: regime, notifications: pending },
      }
    }
    return {
      result: { status: 'checked', count: batch.length, pending: pending.length - batch.length },
      state: { ...previous, ...state, regimeM15: regime, notifications: pending.slice(batch.length) },
    }
  })
  return result ?? { status: 'already_running', count: 0 }
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const provided = url.searchParams.get('key') || req.headers.get('x-cron-key') || ''
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET belum diset' }, { status: 503 })
  if (provided !== secret) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const mappingChat = process.env.MAPPING_TELEGRAM_CHAT_ID?.trim() || process.env.TELEGRAM_CHAT_ID?.trim()
  if (!mappingChat || !process.env.TELEGRAM_BOT_TOKEN) return NextResponse.json({ error: 'Telegram belum dikonfigurasi (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)' }, { status: 503 })
  if (!alertStateConfigured()) return NextResponse.json({ error: 'State store belum dikonfigurasi (SUPABASE_SERVICE_ROLE_KEY)' }, { status: 503 })

  try {
    const feeds = { M5: fetchCandles('M5'), M15: fetchCandles('M15'), H1: fetchCandles('H1') }
    const quoteFeed = fetchQuote().catch(() => null)
    const mappingCheck = notifyMapping(mappingChat, { ...feeds, M30: fetchCandles('M30') }, quoteFeed)
      .catch((error: unknown) => ({ status: 'error', count: 0, error: error instanceof Error ? error.message : 'Mapping gagal diperiksa' }))
    const marketData = Promise.all([
      feeds.M5, feeds.M15, feeds.H1, quoteFeed,
      fetchMacro().catch((): MacroPoint[] => []), fetchCross(),
    ] as const).catch(() => null)
    const mapping = await mappingCheck
    const sent: string[] = mapping.count ? ['mapping_market_alerts'] : []
    const response = (body: Record<string, unknown>) => NextResponse.json(
      { ok: mapping.status !== 'error', ...body, sent, mapping },
      { status: mapping.status === 'error' ? 502 : 200 },
    )
    const analysisData = await marketData
    if (!analysisData) return response({ skipped: 'analysis_feed_unavailable' })
    const [m5, m15, h1, quote, macroArr, cross] = analysisData
    if (!m5.length || !m15.length || !h1.length) return response({ skipped: 'insufficient_candles' })

    // 2) Hitung sinyal — sama persis dengan dashboard (volume placeholder = 1, seperti UI)
    const now = Date.now()
    const tf = computeFrames(m5, m15, h1, now)
    const macro = macroArr.length ? Object.fromEntries(macroArr.map(p => [p.key, p])) : null
    const usOpen = usMarketOpen(now)
    const riskOn = riskOnScore(cross, usOpen)
    if (Object.values(tf).some(frame => frame.candles.length < 35)) return response({ skipped: 'insufficient_candles' })
    const sc = scores(tf, macro, null, riskOn, usOpen ? cross.uup?.changePct ?? null : null)   // newsScore null → senti dari risk-on (sama dgn dashboard saat AI belum jalan)
    const adx = tf.M15.adx
    const trendUp = tf.M15.plusDI >= tf.M15.minusDI
    const regime = regimeOf({
      bbSqueeze: tf.M15.boll.squeeze, adx, adxTrend: tf.M15.adxTrend, trendUp,
      er: efficiencyRatio(tf.M15.candles.map(c => c.c), 14),
      diSpread: Math.abs(tf.M15.plusDI - tf.M15.minusDI),
      m5: { adx: tf.M5.adx, trendUp: tf.M5.plusDI >= tf.M5.minusDI },
      h1: { adx: tf.H1.adx, trendUp: tf.H1.plusDI >= tf.H1.minusDI },
    })
    const price = quote?.price ?? tf.M5.candles[tf.M5.candles.length - 1].c

    // #7 guard pasar tutup: candle M5 terbaru lebih tua dari 15 menit → jangan kirim alert dari data mati
    const lastCandleT = m5.length ? m5[m5.length - 1].t : 0
    if (lastCandleT && now - lastCandleT > 15 * 60_000) {
      return response({ skipped: 'market_closed', ageMin: Math.round((now - lastCandleT) / 60_000) })
    }

    // #8 kalibrasi: catat kesimpulan sekarang + evaluasi kesimpulan lama (gagal-diam bila tabel belum ada)
    await logPrediction({ dir: sc.label, confidence: sc.confidence, price, regime: regime.label })
    await evaluateDuePredictions(price)

    return response({ regime: regime.label, confidence: sc.confidence, dir: sc.label, adx: +adx.toFixed(1) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'gagal' }, { status: 502 })
  }
}
