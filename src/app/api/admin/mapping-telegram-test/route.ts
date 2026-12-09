import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { ADMIN_EMAIL } from '@/lib/notify-admin'
import { sendTelegram } from '@/lib/telegram'
import { fetchQuote } from '@/lib/terminal-market-data'
import { formatMappingAlert, formatTouchAlert } from '@/lib/mapping-alert-flow'
import { getAlertLog, recordAlertLog } from '@/lib/alert-state'

export const dynamic = 'force-dynamic'
type DemoKind = 'buy' | 'sell' | 'scalp' | 'regime'

async function admin(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return 401
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return 503
  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const { data: { user } } = await supabase.auth.getUser(token)
  return user?.email && user.email === ADMIN_EMAIL ? 200 : 403
}

/** Log notifikasi + cek terakhir cron. */
export async function GET(request: Request) {
  const status = await admin(request)
  if (status !== 200) return NextResponse.json({ ok: false }, { status })
  try {
    return NextResponse.json({ ok: true, configured: !!process.env.SUPABASE_SERVICE_ROLE_KEY, telegram: !!process.env.TELEGRAM_BOT_TOKEN, ...(await getAlertLog()) })
  } catch (error) {
    return NextResponse.json({ ok: false, entries: [], error: error instanceof Error ? error.message : 'Log belum bisa dibaca' }, { status: 200 })
  }
}

/** Kirim pesan DEMO dengan format persis notifikasi asli (pakai harga live bila tersedia). */
export async function POST(request: Request) {
  const status = await admin(request)
  if (status !== 200) return NextResponse.json({ ok: false }, { status })
  const chat = process.env.MAPPING_TELEGRAM_CHAT_ID?.trim() || process.env.TELEGRAM_CHAT_ID?.trim()
  if (!chat || !process.env.TELEGRAM_BOT_TOKEN) return NextResponse.json({ ok: false, error: 'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diset' }, { status: 503 })

  const body = await request.json().catch(() => ({})) as { kind?: DemoKind }
  const kind: DemoKind = ['buy', 'sell', 'scalp', 'regime'].includes(body.kind ?? '') ? body.kind! : 'buy'
  const price = await fetchQuote().then(q => q.price).catch(() => 3750)
  const now = Date.now()
  const buy = kind !== 'sell' && kind !== 'scalp'
  const low = buy ? price - 1.5 : price - 0.3, high = buy ? price + 0.3 : price + 1.5
  const stop = buy ? low - 1.2 : high + 1.2
  const risk = Math.abs(price - stop)
  const sign = buy ? 1 : -1
  const message = kind === 'regime'
    ? formatMappingAlert({ from: 'sideways', to: 'bullish', at: now, bias: 'bullish', zone: `Zona pantau: Demand M15 ${low.toFixed(2)}–${high.toFixed(2)}\nJarak ke zona: 0 pips` })
    : formatTouchAlert({
      direction: buy ? 'bullish' : 'bearish', zoneId: 'demo', label: buy ? 'Demand M15' : 'Supply M30', low, high, distal: buy ? low : high,
      price, at: now, bias: kind === 'scalp' ? 'bullish' : buy ? 'bullish' : 'bearish', counter: kind === 'scalp',
      title: kind === 'scalp' ? 'Scalp melawan bias · SELL di Supply M30' : buy ? 'Bias hari ini bullish · M15 trending bullish → cari buy' : 'Bias hari ini bearish · M15 trending bearish → cari sell',
      plan: { entry: price, stop, targets: kind === 'scalp' ? [price + sign * risk] : [price + sign * risk * 1.5, price + sign * risk * 2.5] },
    })
  const text = `🧪 DEMO — bukan sinyal pasar\n${message}`
  const result = await sendTelegram(text, chat)
  const titles: Record<DemoKind, string> = { buy: 'Demo · sentuh area BUY', sell: 'Demo · sentuh area SELL', scalp: 'Demo · scalp melawan bias', regime: 'Demo · regime M15 berubah' }
  await recordAlertLog([{ at: now, kind: 'demo', title: titles[kind], text, ok: result.ok, ...(result.ok ? {} : { error: result.error }) }])
  return NextResponse.json({ ok: result.ok, error: result.ok ? undefined : result.error }, { status: result.ok ? 200 : 502 })
}
