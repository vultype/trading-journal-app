import type { Candle } from './zones'
import { mappingEntryBand, mappingEntryValidity, withinMappingEntry } from '@/lib/mapping-entry'

export type SetupZone = { key?: string; label?: string; kind: 'demand' | 'supply'; low: number; high: number; time: number }
type Touch = { plannedTarget?: number; plannedSource?: string; zone: SetupZone; touchedAt: number }
type EntryPlan = Touch & { target: number; stop: number; confirmedAt: number; triggerLevel: number; targetSource: string; entryBand: NonNullable<ReturnType<typeof mappingEntryBand>>; expiresAt: number }
type Position = EntryPlan & { entry: number; enteredAt: number }
type Finished = { endedAt: number; leftZone?: boolean }
export type CompletedMappingSetup = { status: 'target' | 'stopped'; exit: number } & Position & Finished
export type MappingSetup =
  | ({ status: 'touched' } & Touch)
  | ({ status: 'confirmed' } & EntryPlan)
  | ({ status: 'running' } & Position)
  | ({ status: 'missed'; reason: string } & Touch & Finished)
  | CompletedMappingSetup

const minute = 60_000
export const mappingSetupWindow = 5 * minute

export function planTarget(zone: SetupZone, quote: number, zones: SetupZone[], fallbackLevels: { highs: number[]; lows: number[] }) {
  const buy = zone.kind === 'demand'
  const beyondEntry = (level: number) => buy ? level > quote : level < quote
  const swings = (buy ? fallbackLevels.highs : fallbackLevels.lows)
    .map(level => ({ level, label: buy ? 'Resistance M15' : 'Support M15' }))
  const nearest = [...zones.filter(candidate => candidate.kind !== zone.kind)
    .map(candidate => ({ level: buy ? candidate.low : candidate.high, label: candidate.label ?? (buy ? 'Supply' : 'Demand') })), ...swings]
    .filter(candidate => beyondEntry(candidate.level))
    .sort((a, b) => Math.abs(a.level - quote) - Math.abs(b.level - quote))[0]
  return nearest ? { plannedTarget: nearest.level, plannedSource: nearest.label } : {}
}

export function advanceMappingSetup(
  previous: MappingSetup | null,
  input: {
    quote: number; quoteAt: number; now: number; zones: SetupZone[]; m1: Candle[]
    direction: string; allowEntry: boolean; fallbackLevels: { highs: number[]; lows: number[] }
  },
): MappingSetup | null {
  const { quote, quoteAt, now, zones, m1, direction, allowEntry, fallbackLevels } = input
  if (previous?.status === 'running') {
    if (quoteAt <= previous.enteredAt) return previous
    const buy = previous.zone.kind === 'demand'
    if (buy ? quote >= previous.target : quote <= previous.target) return { ...previous, status: 'target', endedAt: quoteAt, exit: quote }
    if (buy ? quote <= previous.stop : quote >= previous.stop) return { ...previous, status: 'stopped', endedAt: quoteAt, exit: quote }
    return previous
  }

  const inside = (zone: SetupZone) => quote >= zone.low && quote <= zone.high
  if (!previous || previous.status === 'target' || previous.status === 'stopped' || previous.status === 'missed') {
    if (previous && quoteAt <= previous.endedAt) return previous
    const preferred = direction === 'BULLISH' ? 'demand' : direction === 'BEARISH' ? 'supply' : null
    const blockedZone = previous && !previous.leftZone && inside(previous.zone) ? previous.zone : null
    const eligible = (item: SetupZone) => {
      if (!inside(item) || quote === (item.kind === 'demand' ? item.low : item.high)) return false
      if (!blockedZone) return true
      if (item.key && blockedZone.key) return item.key !== blockedZone.key
      return item.time !== blockedZone.time || item.kind !== blockedZone.kind
    }
    const zone = zones.find(item => item.kind === preferred && eligible(item)) ?? zones.find(eligible)
    if (!zone) return previous && !blockedZone && !previous.leftZone ? { ...previous, leftZone: true } : previous
    return { status: 'touched', zone, touchedAt: quoteAt, ...planTarget(zone, quote, zones, fallbackLevels) }
  }

  const buy = previous.zone.kind === 'demand'
  const aligned = direction === (buy ? 'BULLISH' : 'BEARISH')
  const stop = buy ? previous.zone.low : previous.zone.high
  const miss = (reason: string): MappingSetup => ({
    status: 'missed', zone: previous.zone, touchedAt: previous.touchedAt, endedAt: quoteAt, reason,
  })
  if (quoteAt < previous.touchedAt) return previous
  if (buy ? quote <= stop : quote >= stop) return miss('Harga menyentuh batas invalidasi zona.')
  if (now - previous.touchedAt >= mappingSetupWindow) {
    return miss(previous.status === 'confirmed' ? 'Masa berlaku pemicu M1 berakhir.' : 'Waktu konfirmasi setelah sentuhan habis.')
  }
  if (previous.plannedTarget !== undefined && (buy ? quote >= previous.plannedTarget : quote <= previous.plannedTarget)) return miss('Harga sudah mencapai target sebelum entry.')
  if (previous.status === 'confirmed') {
    if (now >= previous.expiresAt) return miss('Masa berlaku pemicu M1 berakhir.')
    if (buy ? quote > previous.entryBand.high : quote < previous.entryBand.low) return miss('Harga sudah melewati batas entry.')
    if (!allowEntry || !aligned) {
      return { status: 'touched', zone: previous.zone, touchedAt: previous.touchedAt, plannedTarget: previous.plannedTarget, plannedSource: previous.plannedSource }
    }
    if (quoteAt <= previous.confirmedAt) return previous
    if (buy ? quote <= previous.triggerLevel : quote >= previous.triggerLevel) {
      return { status: 'touched', zone: previous.zone, touchedAt: previous.touchedAt, plannedTarget: previous.plannedTarget, plannedSource: previous.plannedSource }
    }
    if (buy ? quote >= previous.target || quote <= stop : quote <= previous.target || quote >= stop) return null
    if (!withinMappingEntry(quote, previous.entryBand)) return previous
    return { ...previous, status: 'running', entry: quote, enteredAt: quoteAt }
  }

  if (!allowEntry || !aligned) return previous
  const trigger = mappingSetupTrigger(previous, m1, now, quote)
  if (!trigger || quoteAt < trigger.closedAt) return previous

  const target = previous.plannedTarget
  if (target === undefined || (buy ? quote >= target : quote <= target)) return previous
  const entryBand = mappingEntryBand(buy, trigger.level, stop, target)
  if (!entryBand || !withinMappingEntry(quote, entryBand)) return miss('Ruang ke target tidak cukup pada harga sekarang.')
  return {
    ...previous,
    status: 'confirmed', stop, target, entryBand,
    expiresAt: Math.min(trigger.closedAt + mappingEntryValidity, previous.touchedAt + mappingSetupWindow),
    confirmedAt: Math.max(trigger.closedAt, quoteAt),
    triggerLevel: trigger.level,
    targetSource: previous.plannedSource!,
  }
}

export function mappingSetupTrigger(
  touch: { zone: SetupZone; touchedAt: number },
  candles: Candle[],
  now: number,
  price: number,
) {
  const touchedMinute = Math.floor(touch.touchedAt / minute) * minute
  const touchBar = candles.find(bar => bar.t === touchedMinute)
  const trigger = candles.findLast(bar => bar.t + minute <= now)
  if (!touchBar || !trigger || trigger.t <= touchBar.t || now - trigger.t - minute >= 90_000) return null
  const sequence = candles.filter(bar => bar.t >= touchBar.t && bar.t <= trigger.t)
  if (!sequence.every((bar, index) => bar.t === touchBar.t + index * minute)) return null

  const buy = touch.zone.kind === 'demand'
  const level = buy ? touchBar.h : touchBar.l
  const crossed = buy ? trigger.c > level && price > level : trigger.c < level && price < level
  return crossed ? { level, closedAt: trigger.t + minute } : null
}
