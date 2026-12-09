// Alert Telegram Mapping: kirim satu pesan saat regime M15 berubah dari
// sideways/transisi menjadi trending, lengkap dengan bias D1/H4 dan zona pantau.
// State disimpan di terminal_alert_state (lihat alert-state.ts) agar cron paralel
// tidak mengirim pesan ganda.
import type { Direction } from './mapping/core'
import type { RankedZone } from './mapping/zones'
import { formatXauPips } from './xau-pips'

export type MarketRegimeStatus = 'sideways' | 'transition' | 'bullish' | 'bearish'
type Observation = { status: MarketRegimeStatus; closedAt: number }
type Alert = { from: 'sideways' | 'transition'; to: 'bullish' | 'bearish'; at: number; zone: string; bias?: Direction }
export type TouchAlert = { direction: 'bullish' | 'bearish'; zoneId: string; label: string; low: number; high: number; distal: number; price: number; at: number; title: string; bias?: Direction; counter?: boolean; plan?: { entry: number; stop: number; targets: number[] } | null; strength?: string; news?: string | null }
export type MappingAlertState = {
  version: 2
  regimeM15?: Observation
  pending?: Alert
  /** zoneId → waktu notif sentuh terakhir (ms). Satu notif per zona per jam. */
  touched?: Record<string, number>
  pendingTouch?: TouchAlert
}

/** Zona searah regime yang paling dekat dengan harga. */
export function nearestRegimeZone(zones: RankedZone[], status: string | undefined) {
  if (status !== 'bullish' && status !== 'bearish') return undefined
  return zones.filter(zone => zone.kind === (status === 'bullish' ? 'demand' : 'supply'))
    .sort((a, b) => a.distance - b.distance)[0]
}

export function advanceRegime(previous: MappingAlertState | undefined, current: Observation | null, zones: RankedZone[], bias?: Direction) {
  // State v1 dibuang dan baseline baru dibuat setelah migrasi.
  const state: MappingAlertState = previous?.version === 2 ? previous : { version: 2 }
  const prior = state.regimeM15
  if (!current || (prior && current.closedAt <= prior.closedAt)) return state
  const next: MappingAlertState = { version: 2, regimeM15: current, ...(state.touched ? { touched: state.touched } : {}) }
  if (!prior || current.closedAt - prior.closedAt !== 900_000 ||
      (prior.status !== 'transition' && prior.status !== 'sideways') ||
      (current.status !== 'bullish' && current.status !== 'bearish')) return next
  const zone = nearestRegimeZone(zones, current.status)
  next.pending = {
    from: prior.status, to: current.status, at: current.closedAt, bias,
    zone: zone ? `${zone.label} ${zone.low.toFixed(2)} – ${zone.high.toFixed(2)} · ${formatXauPips(zone.distance)}` : 'Belum ada zona searah',
  }
  return next
}

const LINK = '<a href="https://www.datalitiq.com/terminal/mapping">Buka Mapping →</a>'
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const wibTime = (at: number) => new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(at)
const cap = (d: string) => d.charAt(0).toUpperCase() + d.slice(1)

export function formatMappingAlert(event: Alert) {
  const bullish = event.to === 'bullish'
  const bias = !event.bias || event.bias === 'neutral' ? 'Bias hari ini: netral'
    : event.bias === event.to ? `Bias hari ini: ${cap(event.bias)} · searah ✅` : `Bias hari ini: ${cap(event.bias)} · melawan ⚠️`
  return [
    `${bullish ? '🟢' : '🔴'} <b>Regime M15 → Trending ${bullish ? 'Bullish' : 'Bearish'}</b>`,
    `XAU/USD · dari ${event.from === 'sideways' ? 'sideways' : 'transisi'} · ${wibTime(event.at)} WIB`,
    '',
    `📍 Zona pantau: ${esc(event.zone)}`,
    bias,
    '',
    LINK,
  ].join('\n')
}

const TOUCH_COOLDOWN = 3_600_000

/**
 * Notif "kesimpulan searah + harga menyentuh zona": dikirim sekali per zona
 * per 4 jam. `signal` berasal dari zoneTouchSignal (src/lib/mapping/summary.ts).
 */
export function advanceTouch(
  state: MappingAlertState,
  signal: { direction: 'bullish' | 'bearish'; zone: { id: string; label: string; low: number; high: number; distal: number }; verdict: { title: string }; counter?: boolean; plan?: TouchAlert['plan']; strength?: string } | null,
  price: number,
  now: number,
  bias?: Direction,
): MappingAlertState {
  const touched = Object.fromEntries(Object.entries(state.touched ?? {}).filter(([, at]) => now - at < TOUCH_COOLDOWN))
  const next: MappingAlertState = { ...state, touched, pendingTouch: undefined }
  if (!signal || touched[signal.zone.id]) return next
  const { zone } = signal
  next.pendingTouch = {
    direction: signal.direction, zoneId: zone.id, label: zone.label, low: zone.low, high: zone.high, distal: zone.distal,
    price, at: now, title: signal.verdict.title, bias, counter: !!signal.counter, plan: signal.plan ?? null, ...(signal.strength ? { strength: signal.strength } : {}),
  }
  return next
}

export function formatTouchAlert(event: TouchAlert) {
  const buy = event.direction === 'bullish'
  const p = event.plan
  const pips = (a: number, b: number) => `${Math.round(Math.abs(a - b) * 10)} pips`
  const row = (name: string, value: number, note = '') => `${name.padEnd(6)}${value.toFixed(2).padStart(8)}${note ? `   ${note}` : ''}`
  const plan = p ? [
    row('Entry', p.entry),
    row('SL', p.stop, `-${pips(p.entry, p.stop)}`),
    ...p.targets.map((t, i) => row(`TP${i + 1}`, t, `+${pips(t, p.entry)}`)),
  ] : [row('Batal', event.distal, 'close M15 lewat')]
  const bias = !event.bias || event.bias === 'neutral' ? 'Bias hari ini: netral'
    : event.bias === event.direction ? `Bias hari ini: ${cap(event.bias)} · searah ✅` : `Bias hari ini: ${cap(event.bias)} · melawan ⚠️ lot kecil, ambil TP1`
  return [
    `${buy ? '🟢' : '🔴'} <b>${buy ? 'BUY' : 'SELL'} · Sentuh ${buy ? 'Demand' : 'Supply'}</b>${event.counter ? '  ⚡ <i>scalp</i>' : ''}`,
    `XAU/USD <b>${event.price.toFixed(2)}</b> · ${wibTime(event.at)} WIB`,
    '',
    `📍 ${esc(event.label)}${event.strength ? ` · ${esc(event.strength)}` : ''}`,
    `${event.low.toFixed(2)} – ${event.high.toFixed(2)}`,
    '',
    `<pre>${plan.join('\n')}</pre>`,
    bias,
    ...(event.news ? [`⚠️ News: ${esc(event.news)}`] : []),
    '',
    LINK,
  ].join('\n')
}
