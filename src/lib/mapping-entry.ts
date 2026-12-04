const minRR = 2
const tick = 0.01
export const mappingEntryValidity = 90_000

const configuredCost = process.env.NEXT_PUBLIC_MAPPING_COST_POINTS
const parsedCost = Number(configuredCost)
export const mappingCost = configuredCost?.trim() && Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : null

export function mappingEntryBand(buy: boolean, trigger: number, stop: number, target: number) {
  const sign = buy ? 1 : -1
  if (![trigger, stop, target].every(Number.isFinite) || (trigger - stop) * sign < 0 || (target - trigger) * sign <= 0) return null
  const cost = mappingCost ?? 0
  const maxRisk = (Math.abs(target - stop) - (minRR + 1) * cost) / (minRR + 1)
  const limit = stop + sign * maxRisk
  const low = buy ? (Math.floor(trigger * 100 + 1e-7) + 1) * tick : Math.ceil(limit * 100 - 1e-7) * tick
  const high = buy ? Math.floor(limit * 100 + 1e-7) * tick : (Math.ceil(trigger * 100 - 1e-7) - 1) * tick
  return low <= high && maxRisk > 0 ? { low, high } : null
}

export function mappingEntryRR(price: number, stop: number, target: number) {
  const cost = mappingCost ?? 0
  return (Math.abs(target - price) - cost) / (Math.abs(price - stop) + cost)
}

export function withinMappingEntry(price: number, band: { low: number; high: number }) {
  return price >= band.low - 1e-7 && price <= band.high + 1e-7
}
