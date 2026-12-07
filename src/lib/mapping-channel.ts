import type { Candle } from '@/app/terminal/mapping/zones'

// Two confirmed higher lows / lower highs anchor the line. The parallel
// boundary encloses all closed candles since the first anchor.
export function mappingChannel(candles: Candle[], direction: string | undefined) {
  if (direction !== 'bullish' && direction !== 'bearish') return null
  const up = direction === 'bullish'
  const edge = (bar: Candle) => up ? bar.l : bar.h
  const pivots: number[] = []
  for (let i = Math.max(2, candles.length - 80); i < candles.length - 2; i++) {
    if ([-2,-1,1,2].every(d => up ? edge(candles[i]) < edge(candles[i+d]) : edge(candles[i]) > edge(candles[i+d]))) pivots.push(i)
  }
  if (pivots.length < 2) return null
  const [a,b] = pivots.slice(-2)
  const slope = (edge(candles[b]) - edge(candles[a])) / (b-a)
  if (up ? slope <= 0 : slope >= 0) return null
  const line = (i: number) => edge(candles[a]) + slope * (i-a)
  const bars = candles.slice(a)
  if (bars.some((bar,i) => up ? bar.c < line(i+a) : bar.c > line(i+a))) return null
  const width = Math.max(...bars.map((bar,i) => up ? bar.h-line(i+a) : line(i+a)-bar.l))
  const ends = [a, candles.length-1]
  return [0, up ? width : -width].map(offset => ends.map(i => ({ t: candles[i].t, value: line(i)+offset })))
}
