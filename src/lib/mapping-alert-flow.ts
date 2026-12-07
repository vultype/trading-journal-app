import { nearestRegimeZone, type RankedZone } from '@/app/terminal/mapping/zones'
import { formatXauPips } from './xau-pips'

export type MarketRegimeStatus = 'sideways' | 'transition' | 'bullish' | 'bearish'
type Observation = { status: MarketRegimeStatus; closedAt: number }
type Alert = { from: 'sideways' | 'transition'; to: 'bullish' | 'bearish'; at: number; zone: string }
export type MappingAlertState = { version: 2; regimeM15?: Observation; pending?: Alert }

export function advanceRegime(previous: MappingAlertState | undefined, current: Observation | null, zones: RankedZone[], price: number) {
  // Discard v1 queues and seed a fresh baseline after migration.
  const state: MappingAlertState = previous?.version === 2 ? previous : { version: 2 }
  const prior = state.regimeM15
  if (!current || (prior && current.closedAt <= prior.closedAt)) return state
  const next: MappingAlertState = { version: 2, regimeM15: current }
  if (!prior || current.closedAt - prior.closedAt !== 900_000 ||
      (prior.status !== 'transition' && prior.status !== 'sideways') ||
      (current.status !== 'bullish' && current.status !== 'bearish')) return next
  const distance = (z: RankedZone) => Math.max(0, price - z.high, z.low - price)
  const zone = nearestRegimeZone(zones, price, current.status)
  next.pending = { from: prior.status, to: current.status, at: current.closedAt,
    zone: zone ? `Zona pantau: ${zone.label} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}\nJarak ke zona: ${formatXauPips(distance(zone))}` : 'Zona pantau searah belum tersedia' }
  return next
}

export function formatMappingAlert(event: Alert) {
  const bullish = event.to === 'bullish'
  const time = new Intl.DateTimeFormat('id-ID', {hour:'2-digit',minute:'2-digit', timeZone:'Asia/Jakarta'}).format(event.at)
  return ['XAU/USD · Regime M15', (event.from === 'sideways' ? 'Sideways' : 'Transisi') + ' → Trending ' + (bullish ? 'Bullish' : 'Bearish'),
    'Candle tutup ' + time + ' WIB', 'Alasan: struktur dan indikator tren M15 searah ' + (bullish ? 'naik' : 'turun'),
    event.zone, 'Buka Mapping: https://www.datalitiq.com/terminal/mapping'].join('\n')
}
