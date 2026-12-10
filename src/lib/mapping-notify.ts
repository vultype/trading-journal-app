// Cek Mapping untuk notifikasi Telegram: dipanggil cron (/api/terminal/cron-alert)
// dan halaman Mapping admin saat terbuka (/api/admin/mapping-check).
import { GET as getCalendar } from '@/app/api/terminal/calendar/route'
import { barsFresh, closedBars, type Bar, type MapTF } from '@/lib/mapping/core'
import { buildMappingModel } from '@/lib/mapping/model'
import { zoneTouchSignals } from '@/lib/mapping/touch'
import { advanceRegime, advanceTouch, formatMappingAlert, formatTouchAlert } from '@/lib/mapping-alert-flow'
import { getMappingSettings, recordAlertLog, withZoneTouchState, type AlertLogEntry } from '@/lib/alert-state'
import { sendTelegram } from '@/lib/telegram'
import { createJournalEntry, type JournalEntry } from '@/lib/setup-journal'
import { insertJournalEntries, updateOpenJournal } from '@/lib/setup-journal-store'
import { fetchCandles, fetchQuote } from '@/lib/terminal-market-data'

type Candle = Bar

/** Ambil semua feed lalu jalankan pengecekan. */
export function runMappingCheck(chatId: string) {
  return notifyMapping(chatId, {
    M5: fetchCandles('M5'), M15: fetchCandles('M15'), M30: fetchCandles('M30'),
    H1: fetchCandles('H1'), H4: fetchCandles('H4'), D1: fetchCandles('D1'),
  }, fetchQuote().catch(() => null))
}

export async function notifyMapping(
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
  const settings = await getMappingSettings()
  const model = buildMappingModel(
    Object.fromEntries(frames.map((tf, i) => [tf, loaded[i]])) as Partial<Record<MapTF, Candle[]>>,
    quote ? { price: quote.price, timestamp: quote.timestamp ?? null, marketState: quote.marketState ?? null, spread: quote.spread ?? null } : null,
    events, now, undefined, { m5Zones: settings.m5Zones },
  )
  const regime = model.regime
  const current = barsFresh(closed.M15, 'M15', now) && regime ? { status: regime.state, closedAt: regime.closedAt } : null
  const price = model.price ?? loaded[0].at(-1)?.c ?? 0
  const zones = current ? model.ranked : []
  const m5 = loaded[0]
  const lastM5 = m5.at(-1)?.t ?? 0
  const feedAlive = now - lastM5 < 20 * 60_000
  const signals = feedAlive ? zoneTouchSignals(model, m5.filter(bar => bar.t >= now - 10 * 60_000)) : []
  const bias = model.dayBias.direction
  const log: AlertLogEntry[] = []
  const journal: JournalEntry[] = []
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
    // Sentuh zona = kirim notif, tanpa syarat lain (maks 3 zona per cek, 1× per zona per jam).
    for (const signal of signals.slice(0, 3)) {
      state = advanceTouch(state, signal, price, now, bias)
      if (!state.pendingTouch) continue
      const pending = { ...state.pendingTouch, news: model.news?.title ?? null }
      if (pending.plan) journal.push(createJournalEntry({ ...signal, at: now, bias }, m5))
      const text = formatTouchAlert(pending)
      const sent = await sendTelegram(text, chatId)
      log.push({ at: now, kind: pending.counter ? 'scalp' : 'touch', title: pending.title, text, ok: sent.ok, ...(sent.ok ? {} : { error: sent.error }) })
      if (!sent.ok) return { state: { ...state, pendingTouch: undefined }, result: { status: 'error', count, error: sent.error } }
      state = { ...state, touched: { ...state.touched, [pending.zoneId]: now }, pendingTouch: undefined }
      count++
    }
    return { state, result: { status: current ? 'checked' : 'stale', count } }
  })
  const detail = !feedAlive ? 'candle M5 belum masuk' : signals.length ? `menyentuh: ${signals.map(s => s.zone.label).join(', ')}` : `harga ${price.toFixed(2)} · tidak di zona`
  await recordAlertLog(log, { at: now, status: result?.status ?? 'already_running', detail })
  // Jurnal setup: catat setup baru, lalu pantau yang masih berjalan (TP/SL) dari candle M5.
  await insertJournalEntries(journal)
  await updateOpenJournal(m5, now)
  return result ?? { status: 'already_running', count: 0 }
}

