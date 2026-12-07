import type { MacroHistoryPoint } from './fred'

export const intermarketSeries = [
  { key: 'dollar', name: 'Indeks dolar AS', source: 'Broad USD · FRED', weight: 0.5 },
  { key: 'us02y', name: 'Yield AS 2Y', source: 'US02Y · FRED', weight: 0.2 },
  { key: 'us10y', name: 'Yield AS 10Y', source: 'US10Y · FRED', weight: 0.3 },
] as const

export type IntermarketKey = typeof intermarketSeries[number]['key']
type Point = MacroHistoryPoint
const day = 86_400_000

const valid = (value: number) => Number.isFinite(value)

export function goldDailyObservations(bars: { t: number; c: number }[], now: number): Point[] {
  return bars.filter(({t,c}) => valid(t) && c > 0 && valid(c) && t + day <= now)
    .map(({t,c}) => ({ date: new Date(t).toISOString().slice(0,10), value: c }))
}

function correlation(pairs: [number, number][]) {
  if (pairs.length < 20) return null
  const mean = (i: 0 | 1) => pairs.reduce((sum, pair) => sum + pair[i], 0) / pairs.length
  const x = mean(0), y = mean(1)
  let covariance = 0, varianceX = 0, varianceY = 0
  for (const [a,b] of pairs) {
    covariance += (a-x)*(b-y)
    varianceX += (a-x)**2
    varianceY += (b-y)**2
  }
  const scale = Math.sqrt(varianceX * varianceY)
  return scale > 0 ? Math.max(-1, Math.min(1, covariance / scale)) : null
}

function measures(gold: Point[], asset: Point[], yieldSeries: boolean) {
  const byDate = new Map(gold.map(p => [p.date, p.value]))
  const common = asset.filter(p => byDate.has(p.date))
  const pairs = common.slice(1).flatMap((p, i): [number, number][] => {
    const prior = common[i]
    // Both changes cover the same dates. Skip long gaps in either feed.
    if (Date.parse(p.date) - Date.parse(prior.date) > 4 * day) return []
    const previousGold = byDate.get(prior.date)!
    const goldReturn = byDate.get(p.date)! / previousGold - 1
    const move = yieldSeries ? p.value - prior.value : p.value / prior.value - 1
    return valid(goldReturn) && valid(move) ? [[goldReturn, move]] : []
  }).slice(-30)
  return { r: correlation(pairs), samples: pairs.length, through: common.at(-1)?.date }
}

export function mappingIntermarket(gold: Point[], histories: Partial<Record<IntermarketKey, Point[]>>, now: number) {
  const rows = intermarketSeries.map(series => {
    const asset = [...new Map((histories[series.key] ?? [])
      .filter(p => valid(p.value) && Date.parse(p.date) <= now)
      .map(p => [p.date, p])).values()].sort((a,b) => a.date.localeCompare(b.date))
    const current = asset.at(-1)
    const previous = asset.at(-2)
    const isYield = series.key !== 'dollar'
    const change = current && previous && (isYield || previous.value > 0)
      ? isYield ? (current.value - previous.value)*100 : (current.value / previous.value - 1)*100 : null
    const fresh = change !== null && Date.parse(current!.date) >= now - 5 * day &&
      Date.parse(current!.date) - Date.parse(previous!.date) <= 4 * day
    const move = change === null ? null : Math.round(change * 100) / 100
    return { ...series, ...measures(gold, asset, isYield), date: current?.date, change: move, fresh,
      unit: isYield ? 'bp' : '%', impact: fresh && move !== null ? -Math.sign(move) : null }
  })
  const eligible = rows.filter(row => row.impact !== null)
  const score = eligible.some(row => row.key === 'dollar') && eligible.some(row => row.key !== 'dollar')
    ? 100 * eligible.reduce((sum,row) => sum + row.impact! * row.weight, 0) / eligible.reduce((sum,row) => sum + row.weight, 0)
    : null
  return { rows, score }
}
