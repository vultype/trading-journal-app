import { mappingSetupTrigger, mappingSetupWindow, planTarget } from '@/app/terminal/mapping/setup-tracker'
import { mappingCost, mappingEntryBand, mappingEntryRR, mappingEntryValidity, withinMappingEntry } from './mapping-entry'
import type { Candle, RankedZone } from '@/app/terminal/mapping/zones'
import type { ZoneTouchState } from './mapping-touches'
import type { scalpMarketContext } from './scalp-market-context'

type Stage = 'touch' | 'aligned' | 'entry' | 'failed' | 'target' | 'missed'
type Setup = {
  zone: RankedZone
  touchedAt: number
  alignedAt?: number
  plannedTarget?: number
  plannedSource?: string
  entryAt?: number
  entryPrice?: number
}

export type MappingAlertState = ZoneTouchState & {
  setups?: Setup[]
  pending?: Event[]
  outcomes?: Partial<Record<'Demand/Supply' | 'RBS/SBR', {
    samples: number; targets: number; sumR: number
  }>>
}

type Event = { stage: Stage; zone: RankedZone; at: number; detail: string; expiresAt?: number; band?: NonNullable<ReturnType<typeof mappingEntryBand>>; realizedR?: number }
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
    const fail = (reason: string, at = observedAt, realizedR?: number) => events.push({ stage: 'failed', zone, at, detail: reason, realizedR })

    if (breaks(eventPrice)) {
      fail(`${zone.kind === 'demand' ? 'Demand' : 'Supply'} jebol. Harga ${eventPrice.toFixed(2)} melewati batas ${stop.toFixed(2)}.`, eventTime, setup.entryPrice === undefined ? undefined : -1)
      continue
    }
    if (reachesTarget(eventPrice)) {
      if (entryAt) events.push({ stage: 'target', zone, at: eventTime, realizedR: setup.entryPrice === undefined ? undefined : mappingEntryRR(setup.entryPrice, stop, setup.plannedTarget!), detail: `Harga mencapai TP ${setup.plannedTarget!.toFixed(2)} · ${setup.plannedSource}.` })
      else events.push({ stage: 'missed', zone, at: eventTime, detail: 'Harga sudah mencapai target sebelum entry.' })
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
        guard ? 'News Guard masih aktif.' : context.sideways.hold ? context.sideways.detail : context.regime.phase !== 'trending' ? 'Regime M15 belum trending.' :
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
    if (aligned && liveQuote && !guard && !context.sideways.hold && context.regime.phase === 'trending' && next.plannedTarget !== undefined) {
      const trigger = mappingSetupTrigger(next, m1, now, price)
      const validPrice = buy ? price > stop && price < next.plannedTarget : price < stop && price > next.plannedTarget
      if (trigger && observedAt >= trigger.closedAt && validPrice) {
        const band = mappingEntryBand(buy, trigger.level, stop, next.plannedTarget)
        if (!band || !withinMappingEntry(price, band)) {
          events.push({ stage: 'missed', zone, at: observedAt, detail: 'Harga di luar rentang entry dengan RR minimum 2R.' })
          continue
        }
        const expiresAt = Math.min(trigger.closedAt + mappingEntryValidity, touchedAt + mappingSetupWindow)
        if (now >= expiresAt) {
          events.push({ stage: 'missed', zone, at: observedAt, detail: 'Masa berlaku pemicu M1 berakhir.' })
          continue
        }
        next.entryAt = observedAt
        next.entryPrice = price
        const rr = mappingEntryRR(price, stop, next.plannedTarget)
        const rrLabel = mappingCost === null ? 'RR kotor · biaya belum tersedia' : 'Estimasi RR setelah biaya'
        events.push({ stage: 'entry', zone, at: observedAt, expiresAt, band, detail:
          `Rentang entry ${band.low.toFixed(2)}–${band.high.toFixed(2)} · Harga pantau ${price.toFixed(2)}.\nBatas batal ${stop.toFixed(2)} · TP ${next.plannedTarget.toFixed(2)} (${next.plannedSource}).\n${rrLabel} ${rr.toFixed(2)}R · Berlaku sampai ${expiryTime.format(expiresAt)} WIB.` })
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
  missed: '⌛ Entry terlewat',
}
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

const expiryTime = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Jakarta' })

export function recordMappingOutcomes(previous: MappingAlertState['outcomes'], events: Event[]) {
  const outcomes = { ...previous }
  for (const event of events) {
    if (event.realizedR === undefined) continue
    const kind = event.zone.flip ? 'RBS/SBR' : 'Demand/Supply'
    const before = outcomes[kind] ?? { samples: 0, targets: 0, sumR: 0 }
    outcomes[kind] = {
      samples: before.samples + 1,
      targets: before.targets + Number(event.stage === 'target'),
      sumR: before.sumR + event.realizedR,
    }
  }
  return outcomes
}

export function formatMappingAlert({ stage, zone, at, detail }: Event) {
  const side = zone.kind === 'demand' ? 'BUY' : 'SELL'
  return [
    `<b>${headings[stage]} · ${side}</b>`,
    `${zone.label} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)} · ${time.format(at)} WIB`,
    detail,
  ].join('\n')
}
