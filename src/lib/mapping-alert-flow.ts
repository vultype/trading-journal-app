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
export type MappingAlertState = { version: 2; regimeM15?: Observation; pending?: Alert }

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
  const next: MappingAlertState = { version: 2, regimeM15: current }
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
