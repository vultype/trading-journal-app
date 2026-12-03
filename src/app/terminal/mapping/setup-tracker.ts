import type { Candle } from './zones'

export type SetupZone = { key?: string; label?: string; kind: 'demand' | 'supply'; low: number; high: number; time: number }
type Touch = { plannedTarget?: number; plannedSource?: string; zone: SetupZone; touchedAt: number }
type EntryPlan = Touch & { target: number; stop: number; confirmedAt: number; triggerLevel: number; targetSource: string }
type Position = EntryPlan & { entry: number; enteredAt: number }
export type CompletedMappingSetup = { status: 'target' | 'stopped'; endedAt: number; exit: number } & Position
export type MappingSetup =
  | ({ status: 'touched' } & Touch)
  | ({ status: 'confirmed' } & EntryPlan)
  | ({ status: 'running' } & Position)
  | CompletedMappingSetup

const minute = 60_000

function planTarget(zone: SetupZone, quote: number, zones: SetupZone[], fallbackLevels: { highs: number[]; lows: number[] }) {
  const buy = zone.kind === 'demand'
  const beyondEntry = (level: number) => buy ? level > quote : level < quote
  const opposite = zones.filter(candidate => candidate.kind !== zone.kind)
    .map(candidate => ({ level: buy ? candidate.low : candidate.high, label: candidate.label ?? (buy ? 'Supply' : 'Demand') }))
    .filter(candidate => beyondEntry(candidate.level))
    .sort((a,b) => Math.abs(a.level - quote) - Math.abs(b.level - quote))[0]
  if (opposite) return { plannedTarget: opposite.level, plannedSource: opposite.label }
  const swings = (buy ? fallbackLevels.highs : fallbackLevels.lows).filter(beyondEntry)
  if (!swings.length) return {}
  return { plannedTarget: buy ? Math.min(...swings) : Math.max(...swings), plannedSource: buy ? 'Resistance M15' : 'Support M15' }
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
  if (!previous || previous.status === 'target' || previous.status === 'stopped') {
    const preferred = direction === 'BULLISH' ? 'demand' : direction === 'BEARISH' ? 'supply' : null
    const zone = zones.find(item => item.kind === preferred && inside(item)) ?? zones.find(inside)
    if (!zone || (previous && quoteAt <= previous.endedAt)) return previous
    return { status: 'touched', zone, touchedAt: quoteAt, ...planTarget(zone, quote, zones, fallbackLevels) }
  }

  const buy = previous.zone.kind === 'demand'
  const aligned = direction === (buy ? 'BULLISH' : 'BEARISH')
  const stop = buy ? previous.zone.low : previous.zone.high
  if (now - previous.touchedAt >= 5 * minute || (buy ? quote < stop : quote > stop)) return null
  if (previous.plannedTarget !== undefined && (buy ? quote >= previous.plannedTarget : quote <= previous.plannedTarget)) return null
  if (previous.status === 'confirmed') {
    if (!allowEntry || !aligned || now - previous.confirmedAt >= 90_000) {
      return { status: 'touched', zone: previous.zone, touchedAt: previous.touchedAt, plannedTarget: previous.plannedTarget, plannedSource: previous.plannedSource }
    }
    if (quoteAt <= previous.confirmedAt) return previous
    if (buy ? quote <= previous.triggerLevel : quote >= previous.triggerLevel) {
      return { status: 'touched', zone: previous.zone, touchedAt: previous.touchedAt, plannedTarget: previous.plannedTarget, plannedSource: previous.plannedSource }
    }
    if (buy ? quote >= previous.target || quote <= stop : quote <= previous.target || quote >= stop) return null
    return { ...previous, status: 'running', entry: quote, enteredAt: quoteAt }
  }

  if (!allowEntry || !aligned) return previous
  const touchedMinute = Math.floor(previous.touchedAt / minute) * minute
  const touchBar = m1.find(bar => bar.t === touchedMinute)
  const trigger = m1.filter(bar => bar.t + minute <= now).at(-1)
  if (!touchBar || !trigger || trigger.t <= touchBar.t || now - trigger.t - minute >= 90_000) return previous
  const sequence = m1.filter(bar => bar.t >= touchBar.t && bar.t <= trigger.t)
  if (!sequence.every((bar, index) => bar.t === touchBar.t + index * minute)) return previous
  const crossed = buy ? trigger.c > touchBar.h && quote > touchBar.h : trigger.c < touchBar.l && quote < touchBar.l
  if (!crossed) return previous

  const target = previous.plannedTarget
  if (target === undefined || (buy ? quote >= target : quote <= target)) return previous
  return {
    ...previous,
    status: 'confirmed', stop, target,
    confirmedAt: Math.max(trigger.t + minute, quoteAt),
    triggerLevel: buy ? touchBar.h : touchBar.l,
    targetSource: previous.plannedSource!,
  }
}
