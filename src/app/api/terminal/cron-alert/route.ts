import { NextResponse } from 'next/server'
import { fetchCandles, fetchQuote } from '@/lib/terminal-market-data'
import { advanceRegime, advanceTouch, formatMappingAlert, formatTouchAlert } from '@/lib/mapping-alert-flow'
import { buildMappingModel } from '@/lib/mapping/model'
import { GET as getCalendar } from '@/app/api/terminal/calendar/route'
import { barsFresh, closedBars, type Bar, type MapTF } from '@/lib/mapping/core'
import { GET as getCrossAsset } from '@/app/api/terminal/crossasset/route'
import { fetchMacro, type MacroPoint } from '@/lib/fred'
import { computeTF, riskOnScore, scores, regimeOf, efficiencyRatio, usMarketOpen, type TF, type TFData, type CrossQuote } from '@/lib/terminal-signal'
import { sendTelegram } from '@/lib/telegram'
import { alertStateConfigured, logPrediction, evaluateDuePredictions, recordAlertLog, withZoneTouchState, type AlertLogEntry } from '@/lib/alert-state'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

async function fetchCross(): Promise<Record<'spy' | 'qqq' | 'vixy' | 'btc' | 'uup', CrossQuote>> {
  const response = await getCrossAsset()
  const data = response.ok ? await response.json() : {}
  return { spy: data.SPY ?? null, qqq: data.QQQ ?? null, vixy: data.VIXY ?? null, btc: data['BTC/USD'] ?? null, uup: data.UUP ?? null }
}

type Candle = Bar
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
  sources: Partial<Record<MapTF, Promise<Candle[]>>>,
  quoteSource: Promise<Awaited<ReturnType<typeof fetchQuote>> | null>,
) {
  const frames = ['M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as const
  const [quote, calendar, ...loaded] = await Promise.all([
    quoteSource,
    getCalendar().then(r => (r.ok ? r.json() : [])).catch(() => []),
    ...frames.map(tf => sources[tf]?.catch((): Candle[] => []) ?? Promise.resolve<Candle[]>([])),
  ])
  const now = Date.now()
  if (quote?.marketState === 'closed') return { status: 'market_closed', count: 0 }
  const closed = Object.fromEntries(frames.map((tf, i) => [tf, closedBars(loaded[i], tf, now)])) as Record<(typeof frames)[number], Candle[]>
  // Engine yang sama dengan halaman Mapping & dashboard (src/lib/mapping): bias hari ini → M15 → timing.
  const events = Array.isArray(calendar) ? calendar.filter((e: { time?: number; title?: unknown }) => Number.isFinite(e?.time) && typeof e?.title === 'string') : []
  const model = buildMappingModel(
    Object.fromEntries(frames.map((tf, i) => [tf, loaded[i]])) as Partial<Record<MapTF, Candle[]>>,
    quote ? { price: quote.price, timestamp: quote.timestamp ?? null, marketState: quote.marketState ?? null, spread: quote.spread ?? null } : null,
    events, now,
  )
  const regime = model.regime
  const current = barsFresh(closed.M15, 'M15', now) && regime ? { status: regime.state, closedAt: regime.closedAt } : null
  const price = model.price ?? 0
  const zones = current ? model.ranked : []
  const quoteLive = !!quote?.timestamp && now - quote.timestamp < 120_000
  const bias = model.dayBias.direction
  const log: AlertLogEntry[] = []
  const result = await withZoneTouchState<{ status: string; count: number; error?: string }>(async previous => {
    let state = advanceRegime(previous, current, zones, bias)
    let count = 0
    if (current && state.pending?.at === current.closedAt) {
      const text = formatMappingAlert(state.pending)
      const sent = await sendTelegram(text, chatId)
      log.push({ at: now, kind: 'regime', title: `Regime M15 → ${state.pending.to}`, text, ok: sent.ok, ...(sent.ok ? {} : { error: sent.error }) })
      if (!sent.ok) return { state, result: { status: 'error', count, error: sent.error } }
      state = { ...state, pending: undefined }
      count++
    }
    // Harga menyentuh area entry (setup utama searah bias, atau scalp tipis melawan bias) → notif.
    const signal = quoteLive && !model.news ? model.touch : null
    state = advanceTouch(state, signal, price, now, bias)
    if (state.pendingTouch) {
      const text = formatTouchAlert(state.pendingTouch)
      const sent = await sendTelegram(text, chatId)
      log.push({ at: now, kind: state.pendingTouch.counter || state.pendingTouch.zoneId.startsWith('scalp:') ? 'scalp' : 'touch', title: state.pendingTouch.title, text, ok: sent.ok, ...(sent.ok ? {} : { error: sent.error }) })
      if (!sent.ok) return { state: { ...state, pendingTouch: undefined }, result: { status: 'error', count, error: sent.error } }
      state = { ...state, touched: { ...state.touched, [state.pendingTouch.zoneId]: now }, pendingTouch: undefined }
      count++
    }
    return { state, result: { status: current ? 'checked' : 'stale', count } }
  })
  const detail = !quoteLive ? 'harga belum live' : model.news ? `news: ${model.news.title}` : model.touch ? `di area: ${model.touch.zone.label}` : model.guide.headline
  await recordAlertLog(log, { at: now, status: result?.status ?? 'already_running', detail })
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
    const mappingCheck = notifyMapping(mappingChat, { M5: feeds.M5, M15: feeds.M15, M30: fetchCandles('M30'), H1: feeds.H1, H4: fetchCandles('H4'), D1: fetchCandles('D1') }, quoteFeed)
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
