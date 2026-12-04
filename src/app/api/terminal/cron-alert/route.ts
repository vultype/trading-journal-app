import { NextResponse } from 'next/server'
import { fetchCandles, fetchQuote } from '@/lib/terminal-market-data'
import { rankedZones, type Candle, type ZoneTF } from '@/app/terminal/mapping/zones'
import { withinMappingEntry } from '@/lib/mapping-entry'
import { trackZoneTouches } from '@/lib/mapping-touches'
import { advanceMappingAlerts, formatMappingAlert, recordMappingOutcomes } from '@/lib/mapping-alert-flow'
import { scalpCandlesFresh, scalpMarketContext, swingLevels } from '@/lib/scalp-market-context'
import { GET as getCrossAsset } from '@/app/api/terminal/crossasset/route'
import { fetchMacro, type MacroPoint } from '@/lib/fred'
import { computeTF, riskOnScore, scores, confluence, regimeOf, efficiencyRatio, adxLabel, usMarketOpen, type TF, type TFData, type CrossQuote } from '@/lib/terminal-signal'
import { sendTelegram, telegramConfigured } from '@/lib/telegram'
import { getAlertState, setAlertState, alertStateConfigured, logPrediction, evaluateDuePredictions, withZoneTouchState, type AlertState } from '@/lib/alert-state'

// ─────────────────────────────────────────────────────────────────────────
// CRON NOTIFIKASI TELEGRAM — dipanggil berkala (mis. cron-job.org tiap 5 menit).
// Hitung ulang regime & confidence pakai lib SAMA dengan dashboard, lalu kirim
// notif Telegram HANYA saat kondisi BERUBAH (edge-triggered):
//   1) Regime baru masuk "Trending"        → notif + % confidence
//   2) "Layak masuk": Trending + confidence ≥66% + 3 TF (M5/M15/H1) searah
// Dijaga CRON_SECRET. State disimpan di Supabase supaya tidak spam.
// ─────────────────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const CONF_MIN = 66            // ambang confidence "layak masuk"
const TRENDING_COOLDOWN = 60 * 60_000   // jangan ulang notif Trending dalam 60 mnt
const LAYAK_COOLDOWN = 45 * 60_000      // jangan ulang notif "layak masuk" arah sama dalam 45 mnt

const NEWS_GUARD_MS = 30 * 60_000 // News Guard: ±30 menit di sekitar rilis USD berdampak tinggi

// Cek apakah SEKARANG berada dalam jendela rilis USD High-impact (ForexFactory mingguan).
async function newsGuardActive(now: number): Promise<{ active: boolean; event?: string; minutes?: number }> {
  try {
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { cache: 'no-store', signal: AbortSignal.timeout(3_000), headers: { 'User-Agent': 'Mozilla/5.0 (DatalitiqTerminal)' } })
    if (!res.ok) return { active: false }
    const j = (await res.json()) as { title?: string; country?: string; date?: string; impact?: string }[]
    for (const e of j) {
      if (e.country !== 'USD' || e.impact !== 'High' || !e.date) continue
      const t = new Date(e.date).getTime()
      if (Number.isFinite(t) && Math.abs(now - t) <= NEWS_GUARD_MS) {
        return { active: true, event: e.title, minutes: Math.round((t - now) / 60_000) }
      }
    }
    return { active: false }
  } catch { return { active: false } } // kalender gagal → jangan blokir alert
}

async function fetchCross(): Promise<Record<'spy' | 'qqq' | 'vixy' | 'btc' | 'uup', CrossQuote>> {
  const response = await getCrossAsset()
  const data = response.ok ? await response.json() : {}
  return { spy: data.SPY ?? null, qqq: data.QQQ ?? null, vixy: data.VIXY ?? null, btc: data['BTC/USD'] ?? null, uup: data.UUP ?? null }
}

const dirWord = (d: string) => d === 'BULLISH' ? 'BELI (naik)' : d === 'BEARISH' ? 'JUAL (turun)' : 'Netral'
const emoji = (d: string) => d === 'BULLISH' ? '🟢' : d === 'BEARISH' ? '🔴' : '⚪️'

function fmtTrending(o: { price: number; conf: number; dir: string; adx: number; desc: string; conflu: string; zone: string }): string {
  return [
    `${emoji(o.dir)} <b>TRENDING terbentuk — XAU/USD</b>`,
    ``,
    `Harga: <b>$${o.price.toFixed(2)}</b>`,
    `Arah bias: <b>${dirWord(o.dir)}</b>`,
    `Confidence: <b>${o.conf}%</b>`,
    `ADX: <b>${o.adx.toFixed(0)}</b> (${adxLabel(o.adx)}) · ${o.desc}`,
    `Konfluensi 3 TF: ${o.conflu}`,
    `Area pullback: <b>${o.zone}</b>`,
    ``,
    `<i>Pasar mulai bergerak searah. Tunggu harga kembali ke area pullback di atas, konfirmasi, baru entry. Selalu pasang stop.</i>`,
  ].join('\n')
}

function fmtLayak(o: { price: number; conf: number; dir: string; adx: number; tf: string }): string {
  return [
    `${emoji(o.dir)}🔥 <b>LAYAK MASUK — XAU/USD</b>`,
    ``,
    `Setup high-conviction terpenuhi:`,
    `• Regime: <b>Trending</b>`,
    `• Confidence: <b>${o.conf}%</b> (≥${CONF_MIN}%)`,
    `• 3 timeframe SEARAH: ${o.tf}`,
    ``,
    `Harga: <b>$${o.price.toFixed(2)}</b>`,
    `Aksi: <b>${dirWord(o.dir)}</b> · ADX ${o.adx.toFixed(0)}`,
    ``,
    `<i>Sinyal paling bersih. Tetap kelola risiko & pasang stop loss.</i>`,
  ].join('\n')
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
  guardSource: ReturnType<typeof newsGuardActive>,
) {
  const [m5, m15, m30, h1, m1, quote, guard] = await Promise.all([
    sources.M5.catch(() => []), sources.M15.catch(() => []), sources.M30.catch(() => []), sources.H1.catch(() => []),
    fetchCandles('M1').catch(() => []), quoteSource, guardSource,
  ])
  const now = Date.now()
  if (quote?.marketState === 'closed') return { status: 'market_closed', count: 0 }
  const freshQuote = quote?.timestamp && quote.timestamp <= now + 5_000 && now - quote.timestamp < 45_000 ? quote : null
  const latestM1 = m1.findLast(bar => bar.t + 60_000 <= now)
  const candleTime = latestM1 ? latestM1.t + 60_000 : null
  const freshCandle = candleTime !== null && now - candleTime < 90_000
  const price = freshQuote?.price ?? (freshCandle ? latestM1?.c : undefined)
  const observedAt = freshQuote?.timestamp ?? candleTime
  if (!price || !observedAt) return { status: 'no_fresh_price', count: 0 }
  const zones = rankedZones({ M5: m5, M15: m15, M30: m30, H1: h1 }, m5.at(-1)?.c ?? price, now)

  const frames = [m5, m15, h1].every(bars => bars.length >= 35) ? computeFrames(m5, m15, h1, now) : null
  const context = frames && scalpCandlesFresh(frames, now) ? scalpMarketContext(frames) : null
  const fallbackLevels = swingLevels(toCandles(m15.filter(bar => bar.t + 900_000 <= now)))

  const result = await withZoneTouchState<{ status: 'checked' | 'error'; count: number; pending: number; error?: string }>(async previous => {
    const { touches, state } = trackZoneTouches(previous, zones, m1, price, observedAt)
    const fresh = !previous || observedAt >= previous.observedAt
    const { setups, events } = fresh ? advanceMappingAlerts(previous?.setups ?? [], {
      touches, zones, m1, price, observedAt, now, liveQuote: !!freshQuote, context, guard: guard.active, fallbackLevels,
    }) : { setups: previous.setups ?? [], events: [] }
    const outcomes = recordMappingOutcomes(previous?.outcomes, events)
    const pending = [...(previous?.pending ?? []), ...events].filter(event =>
      event.stage !== 'entry' || (event.expiresAt !== undefined && now < event.expiresAt &&
        !!event.band && withinMappingEntry(price, event.band) && !!freshQuote &&
        !guard.active && context?.regime.phase === 'trending' && !context.sideways.hold && !context.confirmation &&
        context.bias.direction === (event.zone.kind === 'demand' ? 'BULLISH' : 'BEARISH') &&
        setups.some(setup => setup.zone.key === event.zone.key && setup.entryAt === event.at)),
    )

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
        state: { ...state, setups, pending, outcomes },
      }
    }
    return {
      result: { status: 'checked', count: batch.length, pending: pending.length - batch.length },
      state: { ...state, setups, outcomes, pending: pending.slice(batch.length) },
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
  const mappingEnabled = !!(mappingChat && process.env.TELEGRAM_BOT_TOKEN)
  if (!telegramConfigured() && !mappingEnabled) return NextResponse.json({ error: 'Telegram belum dikonfigurasi (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)' }, { status: 503 })
  if (!alertStateConfigured()) return NextResponse.json({ error: 'State store belum dikonfigurasi (SUPABASE_SERVICE_ROLE_KEY)' }, { status: 503 })

  try {
    const feeds = { M5: fetchCandles('M5'), M15: fetchCandles('M15'), H1: fetchCandles('H1') }
    const quoteFeed = fetchQuote().catch(() => null)
    const guardFeed = newsGuardActive(Date.now())
    const mappingCheck = mappingEnabled && mappingChat
      ? notifyMapping(mappingChat, { ...feeds, M30: fetchCandles('M30') }, quoteFeed, guardFeed)
          .catch((error: unknown) => ({ status: 'error', count: 0, error: error instanceof Error ? error.message : 'Zona gagal diperiksa' }))
      : Promise.resolve({ status: 'not_configured', count: 0 })
    const marketData = telegramConfigured() ? Promise.all([
      feeds.M5, feeds.M15, feeds.H1, quoteFeed,
      fetchMacro().catch((): MacroPoint[] => []), fetchCross(),
    ] as const).catch(() => null) : null
    const mapping = await mappingCheck
    const sent: string[] = mapping.count ? ['mapping_setup_flow'] : []
    const response = (body: Record<string, unknown>) => NextResponse.json(
      { ok: mapping.status !== 'error', ...body, sent, mapping },
      { status: mapping.status === 'error' ? 502 : 200 },
    )
    if (!marketData) return response({})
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
    const conf = confluence(tf)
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

    // News Guard menahan status entry dan alert analisis. Sentuhan dan konfirmasi arah tetap dipantau.
    // State sengaja TIDAK di-update supaya rising-edge trending tetap terkirim setelah guard lewat.
    const guard = await guardFeed
    if (guard.active) {
      return response({ skipped: 'news_guard', event: guard.event, minutes: guard.minutes, regime: regime.label, confidence: sc.confidence })
    }

    const trending = regime.phase === 'trending'
    const layak = trending && sc.confidence >= CONF_MIN && conf.strength === 'kuat'
    const layakDir = conf.label === 'BULLISH' || conf.label === 'BEARISH' ? conf.label : null
    const tfWord = `M5 ${tf.M5.bias.label} · M15 ${tf.M15.bias.label} · H1 ${tf.H1.bias.label}`

    // 3) State sebelumnya
    const prev: AlertState = (await getAlertState()) ?? {}
    // Run pertama (belum ada state): kirim konfirmasi aktif + seed, jangan blast sinyal lama
    if (!prev.seededAt) {
      if (telegramConfigured()) await sendTelegram([
        `✅ <b>Notifikasi Datalitiq aktif</b>`,
        ``,
        `Mulai sekarang kamu akan dapat notif saat XAU/USD masuk <b>Trending</b> & saat setup <b>layak masuk</b> (high conviction).`,
        ``,
        `Kondisi saat ini: <b>${regime.label}</b> · Confidence ${sc.confidence}% · Harga $${price.toFixed(2)}`,
      ].join('\n'))
      await setAlertState({ lastRegime: regime.label, trendingActive: trending, lastTrendingAt: trending ? now : undefined, layakActive: layak, lastLayakAt: layak ? now : undefined, lastLayakDir: layakDir ?? undefined, seededAt: now })
      return response({ seeded: true, regime: regime.label, confidence: sc.confidence })
    }

    const next: AlertState = { ...prev, lastRegime: regime.label }

    // 4a) Notif TRENDING — rising edge + cooldown
    if (telegramConfigured() && trending && !prev.trendingActive && (now - (prev.lastTrendingAt ?? 0) > TRENDING_COOLDOWN)) {
      // Zona pullback = HARGA konkret (EMA21 & rata-rata sesi M15), bukan nama indikator
      const e21 = tf.M15.ema21[tf.M15.ema21.length - 1]
      const zLo = Math.min(e21, tf.M15.vwap), zHi = Math.max(e21, tf.M15.vwap)
      const zone = zHi - zLo < 1 ? `$${((zLo + zHi) / 2).toFixed(2)}` : `$${zLo.toFixed(2)}–$${zHi.toFixed(2)}`
      const r = await sendTelegram(fmtTrending({ price, conf: sc.confidence, dir: sc.label, adx, desc: regime.desc, conflu: `${conf.bulls} bull / ${conf.bears} bear (${conf.strength})`, zone }))
      if (r.ok) { sent.push('trending'); next.lastTrendingAt = now }
    }
    next.trendingActive = trending

    // 4b) Notif LAYAK MASUK — rising edge / arah berganti + cooldown per arah
    const layakEdge = layak && (!prev.layakActive || prev.lastLayakDir !== layakDir)
    const layakCooldownOk = prev.lastLayakDir === layakDir ? (now - (prev.lastLayakAt ?? 0) > LAYAK_COOLDOWN) : true
    if (telegramConfigured() && layakEdge && layakCooldownOk && layakDir) {
      const r = await sendTelegram(fmtLayak({ price, conf: sc.confidence, dir: layakDir, adx, tf: tfWord }))
      if (r.ok) { sent.push('layak'); next.lastLayakAt = now; next.lastLayakDir = layakDir }
    }
    next.layakActive = layak

    await setAlertState(next)
    return response({ regime: regime.label, confidence: sc.confidence, trending, layak, dir: sc.label, adx: +adx.toFixed(1) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'gagal' }, { status: 502 })
  }
}
