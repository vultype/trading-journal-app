import { mappingSetupTrigger, mappingSetupWindow, planTarget } from '@/app/terminal/mapping/setup-tracker'
import type { Candle, RankedZone } from '@/app/terminal/mapping/zones'
import type { ZoneTouchState } from './mapping-touches'
import type { scalpMarketContext } from './scalp-market-context'

type Stage = 'touch' | 'aligned' | 'entry' | 'failed' | 'target'
type Setup = {
  zone: RankedZone
  touchedAt: number
  alignedAt?: number
  plannedTarget?: number
  plannedSource?: string
  entryAt?: number
}

export type MappingAlertState = ZoneTouchState & {
  setups?: Setup[]
  pending?: Event[]
}

type Event = { stage: Stage; zone: RankedZone; at: number; detail: string }
type Input = {
  touches: { zone: RankedZone; at: number; wick: boolean }[]
  zones: RankedZone[]
  m1: Candle[]
  price: number
  observedAt: number
  now: number
  liveQuote: boolean
  context: ReturnType<typeof scalpMarketContext> | null
  guard: boolean
  fallbackLevels: Parameters<typeof planTarget>[3]
}

const minute = 60_000

export function advanceMappingAlerts(previous: Setup[], input: Input) {
  const { touches, zones, m1, price, observedAt, now, liveQuote, context, guard, fallbackLevels } = input
  const active = new Map(previous.map(setup => [setup.zone.key, setup]))
  const events: Event[] = []
  const closed = m1.filter(bar => bar.t + minute <= Math.min(now, observedAt))

  for (const { zone, at, wick } of touches) {
    const current = active.get(zone.key)
    const source = wick ? 'Wick M1 menyentuh zona.' : 'Harga masuk zona.'
    const progress = current?.entryAt ? 'Setup sebelumnya masih dipantau.' :
      current?.alignedAt ? 'Arah sudah dikonfirmasi. Menunggu pemicu entry.' : 'Menunggu konfirmasi arah.'
    events.push({ stage: 'touch', zone, at, detail: source + ' ' + progress })
    if (current) continue
    const touchPrice = Math.max(zone.low, Math.min(price, zone.high))
    active.set(zone.key, { zone, touchedAt: at, ...planTarget(zone, touchPrice, zones, fallbackLevels) })
  }

  const setups: Setup[] = []
  for (const setup of active.values()) {
    const { zone, alignedAt, entryAt, touchedAt } = setup
    const buy = zone.kind === 'demand'
    const stop = buy ? zone.low : zone.high
    const breaks = (value: number) => buy ? value < stop : value > stop
    const reachesTarget = (value: number) => setup.plannedTarget !== undefined &&
      (buy ? value >= setup.plannedTarget : value <= setup.plannedTarget)
    const firstLevel = closed.find(bar => bar.t + minute > (entryAt ?? touchedAt) &&
      (breaks(bar.c) || reachesTarget(bar.c)))
    const eventPrice = firstLevel?.c ?? price
    const eventTime = firstLevel ? firstLevel.t + minute : observedAt
    const direction = buy ? 'BULLISH' : 'BEARISH'
    const aligned = !!context && context.bias.direction === direction && !context.confirmation
    const fail = (reason: string, at = observedAt) => events.push({ stage: 'failed', zone, at, detail: reason })

    if (breaks(eventPrice)) {
      fail(`${zone.kind === 'demand' ? 'Demand' : 'Supply'} jebol. Harga ${eventPrice.toFixed(2)} melewati batas ${stop.toFixed(2)}.`, eventTime)
      continue
    }
    if (reachesTarget(eventPrice)) {
      if (entryAt) events.push({ stage: 'target', zone, at: eventTime, detail: `Harga mencapai TP ${setup.plannedTarget!.toFixed(2)} · ${setup.plannedSource}.` })
      else fail(`Harga sudah mencapai target ${setup.plannedTarget!.toFixed(2)} sebelum konfirmasi entry.`, eventTime)
      continue
    }
    if (entryAt) {
      setups.push(setup)
      continue
    }

    const alignmentReason = context?.bias.direction !== direction ? 'Bias M15 belum searah dengan zona.' :
      context.confirmation ? `${context.confirmation}.` : 'Arah belum terkonfirmasi.'
    if (alignedAt && context && !aligned) {
      fail('Konfirmasi arah batal. ' + alignmentReason)
      continue
    }
    if (now - touchedAt >= mappingSetupWindow) {
      const reason = !context ? 'Data struktur belum segar.' : !aligned ? alignmentReason :
        guard ? 'News Guard masih aktif.' : context.regime.phase !== 'trending' ? 'Regime M15 belum trending.' :
        setup.plannedTarget === undefined ? 'Target harga belum tersedia.' : !liveQuote ? 'Quote terbaru belum tersedia.' :
        'Pemicu M1 belum terkonfirmasi.'
      fail('Batas pantau 5 menit habis. ' + reason)
      continue
    }

    const next = { ...setup }
    if (context && aligned && !alignedAt) {
      next.alignedAt = observedAt
      events.push({ stage: 'aligned', zone, at: observedAt, detail:
        `Bias M15 ${context.biasLabel} · H1 ${context.h1Label} · Momentum M5 ${context.momentumLabel}. Menunggu pemicu entry.` })
    }
    if (next.plannedTarget === undefined) {
      const touchPrice = Math.max(zone.low, Math.min(price, zone.high))
      Object.assign(next, planTarget(zone, touchPrice, zones, fallbackLevels))
    }
    if (aligned && liveQuote && !guard && context.regime.phase === 'trending' && next.plannedTarget !== undefined) {
      const trigger = mappingSetupTrigger(next, m1, now, price)
      const validPrice = buy ? price > stop && price < next.plannedTarget : price < stop && price > next.plannedTarget
      if (trigger && observedAt >= trigger.closedAt && validPrice) {
        next.entryAt = observedAt
        events.push({ stage: 'entry', zone, at: observedAt, detail:
          `M1 ditutup melewati ${trigger.level.toFixed(2)}. Harga pantau ${price.toFixed(2)} · Batas batal ${stop.toFixed(2)} · TP ${next.plannedTarget.toFixed(2)} (${next.plannedSource}).` })
      }
    }
    setups.push(next)
  }

  return { setups, events: events.sort((a, b) => a.at - b.at) }
}

const headings: Record<Event['stage'], string> = {
  touch: '📍 Zona tersentuh',
  aligned: '✅ Konfirmasi searah',
  entry: '🟢 Boleh entry',
  failed: '❌ Setup gagal',
  target: '🎯 TP tercapai',
}
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

export function formatMappingAlert({ stage, zone, at, detail }: Event) {
  const side = zone.kind === 'demand' ? 'BUY' : 'SELL'
  return [
    `<b>${headings[stage]} · ${side}</b>`,
    `${zone.label} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)} · ${time.format(at)} WIB`,
    detail,
  ].join('\n')
}
