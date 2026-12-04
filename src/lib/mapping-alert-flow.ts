import type { RankedZone } from '@/app/terminal/mapping/zones'
import type { ZoneTouchState } from './mapping-touches'
import { scalpFrameFresh, structureDirection } from './scalp-market-context'
import { computeTF, type Candle } from './terminal-signal'

export type MarketRegimeStatus = 'sideways' | 'transition' | 'bullish' | 'bearish'
export type ObservedRegime = { status: MarketRegimeStatus; closedAt: number; afterSideways?: boolean }
type Alert =
  | { type: 'touch'; zone: RankedZone; at: number; wick: boolean; aligned: ('M15' | 'M5')[] }
  | { type: 'regime'; status: 'bullish' | 'bearish'; at: number }

export type MappingAlertState = ZoneTouchState & {
  regimeM15?: ObservedRegime
  notifications?: Alert[]
}

export function matchingTouchStructures(zone: RankedZone, bars: Record<'M15' | 'M5', Candle[]>, touchTime: number) {
  const direction = zone.kind === 'demand' ? 'BULLISH' : 'BEARISH'
  return (['M15', 'M5'] as const).filter(tf => {
    const frame = computeTF(bars[tf], tf === 'M15' ? 900_000 : 300_000, touchTime)
    return scalpFrameFresh(frame, tf, touchTime) && structureDirection(frame) === direction
  })
}

export function mappingRegimeTransition(previous?: ObservedRegime, current?: ObservedRegime): { regime: ObservedRegime | undefined; alert?: Alert } {
  if (!current || (previous && current.closedAt <= previous.closedAt)) return { regime: previous }
  const afterSideways = previous?.status === 'sideways' || previous?.afterSideways === true
  const { status } = current
  const trending = status === 'bullish' || status === 'bearish'
  return {
    regime: { ...current, afterSideways: current.status === 'transition' && afterSideways },
    alert: afterSideways && trending ? { type: 'regime', status, at: current.closedAt } : undefined,
  }
}

const stamp = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
})

export function formatMappingAlert(event: Alert) {
  const time = stamp.format(event.at) + ' WIB'
  if (event.type === 'regime') {
    const up = event.status === 'bullish'
    return [`${up ? '🟢' : '🔴'} <b>Regime M15: Sideways → ${up ? 'Bullish' : 'Bearish'}</b>`, `Candle M15 tertutup · ${time}`].join('\n')
  }
  const { zone, aligned, wick } = event
  return [
    '📍 <b>Zona tersentuh · Struktur searah</b>',
    `${zone.label} · ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}`,
    `${zone.kind === 'demand' ? 'BUY · Bullish' : 'SELL · Bearish'} · ${aligned.join(' dan ')}`,
    `${wick ? 'Wick M1 menyentuh zona' : 'Harga masuk zona'} · ${time}`,
  ].join('\n')
}
