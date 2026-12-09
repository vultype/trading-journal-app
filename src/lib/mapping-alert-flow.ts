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
export type TouchAlert = { direction: 'bullish' | 'bearish'; zoneId: string; label: string; low: number; high: number; distal: number; price: number; at: number; title: string; bias?: Direction; counter?: boolean; plan?: { entry: number; stop: number; targets: number[] } | null }
export type MappingAlertState = {
  version: 2
  regimeM15?: Observation
  pending?: Alert
  /** zoneId → waktu notif sentuh terakhir (ms). Satu notif per zona per 4 jam. */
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
    zone: zone ? `Zona pantau: ${zone.label} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}\nJarak ke zona: ${formatXauPips(zone.distance)}` : 'Zona pantau searah belum tersedia',
  }
  return next
}

export function formatMappingAlert(event: Alert) {
  const bullish = event.to === 'bullish'
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(event.at)
  const bias = !event.bias ? null : event.bias === 'neutral' ? 'Bias D1/H4: netral — tidak ada edge arah, hati-hati.'
    : event.bias === event.to ? `Bias D1/H4: ${event.bias === 'bullish' ? 'bullish' : 'bearish'} · searah.`
      : `Bias D1/H4: ${event.bias === 'bullish' ? 'bullish' : 'bearish'} · BERLAWANAN, kemungkinan hanya koreksi.`
  return ['XAU/USD · Regime M15', (event.from === 'sideways' ? 'Sideways' : 'Transisi') + ' → Trending ' + (bullish ? 'Bullish' : 'Bearish'),
    'Candle tutup ' + time + ' WIB', 'Alasan: efisiensi gerak, ADX, dan kemiringan EMA20 M15 searah ' + (bullish ? 'naik' : 'turun'),
    ...(bias ? [bias] : []), event.zone, 'Buka Mapping: https://www.datalitiq.com/terminal/mapping'].join('\n')
}

const TOUCH_COOLDOWN = 4 * 3_600_000

/**
 * Notif "kesimpulan searah + harga menyentuh zona": dikirim sekali per zona
 * per 4 jam. `signal` berasal dari zoneTouchSignal (src/lib/mapping/summary.ts).
 */
export function advanceTouch(
  state: MappingAlertState,
  signal: { direction: 'bullish' | 'bearish'; zone: { id: string; label: string; low: number; high: number; distal: number }; verdict: { title: string }; counter?: boolean; plan?: TouchAlert['plan'] } | null,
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
    price, at: now, title: signal.verdict.title, bias, counter: !!signal.counter, plan: signal.plan ?? null,
  }
  return next
}

export function formatTouchAlert(event: TouchAlert) {
  const buy = event.direction === 'bullish'
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(event.at)
  const bias = !event.bias || event.bias === 'neutral' ? 'Bias hari ini: netral.'
    : event.bias === event.direction ? 'Bias hari ini: searah ✅' : `Bias hari ini: ${event.bias} — MELAWAN ⚠️`
  const p = event.plan
  const pips = (a: number, b: number) => formatXauPips(Math.abs(a - b))
  const planLines = p ? [
    `Entry ~${p.entry.toFixed(2)}`,
    `SL ${p.stop.toFixed(2)} (${pips(p.entry, p.stop)})`,
    ...p.targets.map((t, i) => `TP${i + 1} ${t.toFixed(2)} (${pips(t, p.entry)})`),
  ] : [`Batal bila M15 close ${buy ? 'di bawah' : 'di atas'} ${event.distal.toFixed(2)} (${formatXauPips(Math.abs(event.price - event.distal))} dari harga).`]
  return [
    `XAU/USD · Harga menyentuh area ${buy ? 'BUY' : 'SELL'} ${buy ? '🟢' : '🔴'}${event.counter ? ' · SCALP TIPIS' : ''}`,
    event.title,
    `${event.label} ${event.low.toFixed(2)}–${event.high.toFixed(2)} · harga ${event.price.toFixed(2)} (${time} WIB)`,
    ...planLines,
    event.counter ? 'Melawan bias: lot kecil, ambil TP1, jangan tahan lama.' : `Cari konfirmasi ${buy ? 'buy' : 'sell'} di M1/M5 (candle penolakan) sebelum entry.`,
    bias,
    'Buka Mapping: https://www.datalitiq.com/terminal/mapping',
  ].join('\n')
}
