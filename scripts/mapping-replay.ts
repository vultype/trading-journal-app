// Uji ulang engine Mapping (lama vs baru) dengan data biquote XAU/USD.
//
// Jalankan:
//   node --no-warnings --import ./scripts/lib/register-ts.mjs scripts/mapping-replay.ts
//   node ... scripts/mapping-replay.ts --data ./tmp/biquote   (pakai file JSON lokal)
//   COST=0.3 node ...                                          (biaya spread+slip per trade, $)
//
// Keterbatasan data biquote (Desember 2026): M1 ±5 jam, M5 ±24 jam, M15 ±4 hari,
// M30 ±6 hari, H1 ±11 hari, H4 ±6 minggu, D1 ±1,5 tahun. Hasil intraday = indikasi.
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { mapZones } from '../src/lib/zones-legacy'
import { atrSeries, emaSeries, type Bar, type MapTF, TF_MS } from '../src/lib/mapping/core'
import { detectZones, rankZones, zoneReaction } from '../src/lib/mapping/zones'
import { regimeSeries } from '../src/lib/mapping/regime'
import { readTimeframe } from '../src/lib/mapping/trend'
import { fomoRisk } from '../src/lib/mapping/fomo'
import { marketStructure } from '../src/lib/indicators'
import { computeTF } from '../src/lib/terminal-signal'
import { m15MarketRegime } from '../src/lib/scalp-market-context'

const INTERVAL: Record<string, string> = { M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d' }
const COST = Number(process.env.COST ?? 0.3)
const dataDir = process.argv.includes('--data') ? process.argv[process.argv.indexOf('--data') + 1] : null

type Raw = { openTime: string; open: number; high: number; low: number; close: number; isOpen: boolean; tickVolume?: number }
async function load(tf: MapTF): Promise<Bar[]> {
  let raw: { bars: Raw[] }
  const file = dataDir ? path.join(dataDir, `${INTERVAL[tf]}.json`) : null
  if (file && existsSync(file)) raw = JSON.parse(readFileSync(file, 'utf8'))
  else {
    const response = await fetch(`https://biquote.io/api/XAUUSD/ohlc?interval=${INTERVAL[tf]}&limit=2000`, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`biquote ${tf} HTTP ${response.status}`)
    raw = await response.json()
  }
  return raw.bars.filter(bar => bar.isOpen === false)
    .map(bar => ({ t: Date.parse(bar.openTime), o: bar.open, h: bar.high, l: bar.low, c: bar.close, v: bar.tickVolume }))
    .sort((a, b) => a.t - b.t)
}

const pct = (hit: number, n: number) => {
  if (!n) return '—'.padEnd(16)
  const z = 1.96, p = hit / n, d = 1 + z * z / n
  const mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
  return `${(p * 100).toFixed(0)}% [${Math.max(0, (mid - half) * 100).toFixed(0)}–${((mid + half) * 100).toFixed(0)}]`.padEnd(16)
}

type Trade = 'win' | 'loss' | 'open'
function simulate(bars: Bar[], from: number, buy: boolean, entry: number, stop: number, reward: number, horizon = 40): Trade {
  const risk = Math.abs(entry - stop) + COST
  const target = buy ? entry + reward * risk : entry - reward * risk
  for (let m = from; m < Math.min(bars.length, from + horizon); m++) {
    if (buy ? bars[m].l <= stop : bars[m].h >= stop) return 'loss'
    if (m > from && (buy ? bars[m].h >= target : bars[m].l <= target)) return 'win'
  }
  return 'open'
}
const tally = () => ({ win: 0, loss: 0, open: 0 })

async function main() {
  const tfs: MapTF[] = ['M15', 'M30', 'H1', 'H4', 'D1']
  const data = Object.fromEntries(await Promise.all([...tfs, 'M5' as MapTF].map(async tf => [tf, await load(tf)]))) as Record<MapTF, Bar[]>
  console.log(`Data: ${Object.entries(data).map(([tf, bars]) => `${tf} ${bars.length}`).join(' · ')} · biaya $${COST}/trade\n`)

  console.log('1) ZONA — sentuhan pertama setelah terbentuk, stop di distal, target 2R (biaya dihitung)')
  const legacy = { base: tally(), flip: tally() }, fresh = tally(), random = tally()
  for (const tf of tfs) {
    const bars = data[tf], duration = TF_MS[tf], atr = atrSeries(bars)
    // Lama: kumpulkan zona saat pertama kali muncul di replay candle demi candle.
    const seen = new Map<string, { kind: string; flip?: string; low: number; high: number; at: number }>()
    for (let k = 30; k < bars.length; k++) {
      for (const zone of mapZones(bars.slice(0, k + 1), bars[k].t + duration, duration, true)) {
        const key = `${zone.kind}|${zone.flip ?? ''}|${bars[zone.index].t}`
        if (!seen.has(key)) seen.set(key, { kind: zone.kind, flip: zone.flip, low: zone.low, high: zone.high, at: k })
      }
    }
    for (const zone of seen.values()) {
      const buy = zone.kind === 'demand'
      for (let j = zone.at + 1; j < bars.length; j++) {
        const outside = buy ? bars[j - 1].c > zone.high : bars[j - 1].c < zone.low
        if (!outside || bars[j].l > zone.high || bars[j].h < zone.low) continue
        legacy[zone.flip ? 'flip' : 'base'][simulate(bars, j, buy, buy ? zone.high : zone.low, buy ? zone.low : zone.high, 2)]++
        break
      }
    }
    // Baru: detectZones, entry di proksimal, stop distal ± 0,1 ATR.
    const index = new Map(bars.map((bar, i) => [bar.t, i]))
    for (const zone of detectZones(bars, tf)) {
      const start = index.get(zone.formedTime)!
      const buy = zone.kind === 'demand'
      for (let k = start + 1; k < bars.length; k++) {
        if (buy ? bars[k].c < zone.distal : bars[k].c > zone.distal) break
        if (buy ? bars[k].l > zone.proximal : bars[k].h < zone.proximal) continue
        fresh[simulate(bars, k, buy, zone.proximal, buy ? zone.distal - 0.1 * zone.atr : zone.distal + 0.1 * zone.atr, 2)]++
        break
      }
    }
    for (let k = 20; k < bars.length - 1; k++) for (const buy of [true, false]) {
      random[simulate(bars, k + 1, buy, bars[k].c, buy ? bars[k].c - 0.5 * atr[k] : bars[k].c + 0.5 * atr[k], 2)]++
    }
  }
  const row = (name: string, t: ReturnType<typeof tally>) => console.log(`   ${name.padEnd(26)} n=${String(t.win + t.loss).padEnd(5)} menang ${pct(t.win, t.win + t.loss)}`)
  row('Lama · demand/supply', legacy.base); row('Lama · RBS/SBR (flip)', legacy.flip)
  row('Baru · demand/supply v2', fresh); row('Entri acak (pembanding)', random)
  console.log('   Impas untuk 2R ≈ 33%.')
  const reaction = tfs.map(tf => zoneReaction(data[tf], detectZones(data[tf], tf), COST))
    .reduce((a, r) => ({ samples: a.samples + r.samples, held: a.held + r.held, broke: a.broke + r.broke, pending: a.pending + r.pending }))
  console.log(`   Reaksi ≥1R sebelum tembus (zona baru): ${pct(reaction.held, reaction.held + reaction.broke)} n=${reaction.held + reaction.broke}\n`)

  console.log('2) BIAS — apakah arah sinyal sama dengan arah close 4 / 12 candle ke depan?')
  for (const horizon of [4, 12]) {
    for (const tf of tfs) {
      const bars = data[tf]
      const legacyHit = { hit: 0, n: 0 }, fresh = { hit: 0, n: 0 }
      let up = 0, total = 0
      for (let i = 60; i < bars.length - horizon; i++) {
        const forward = bars[i + horizon].c - bars[i].c
        total++; if (forward > 0) up++
        const label = marketStructure(bars.slice(Math.max(0, i - 80), i + 1)).label
        if (label !== 'Sideways') { legacyHit.n++; if ((label === 'Uptrend') === (forward > 0)) legacyHit.hit++ }
        const read = readTimeframe(bars.slice(Math.max(0, i - 120), i + 1), tf)
        if (read && read.direction !== 'neutral') { fresh.n++; if ((read.direction === 'bullish') === (forward > 0)) fresh.hit++ }
      }
      console.log(`   H=${String(horizon).padEnd(2)} ${tf.padEnd(4)} naik dasar ${pct(up, total)} struktur lama ${pct(legacyHit.hit, legacyHit.n)} EMA20-slope baru ${pct(fresh.hit, fresh.n)} n=${fresh.n}`)
    }
  }
  console.log('   → Bias dominan Mapping memakai D1+H4. M15–H1 hanya untuk timing.\n')

  console.log('3) REGIME — stabilitas dan besar gerak 8 candle berikutnya per status')
  for (const tf of ['M15', 'M30', 'H1'] as MapTF[]) {
    const bars = data[tf], duration = TF_MS[tf], atr = atrSeries(bars)
    const states: { t: number; state: string }[] = []
    const legacyStates: { t: number; state: string }[] = []
    for (let i = 60; i < bars.length; i++) {
      const window = bars.slice(Math.max(0, i - 149), i + 1)
      const result = regimeSeries(window, duration)
      if (result) states.push({ t: bars[i].t, state: result.state })
      if (tf === 'M15') {
        const frame = computeTF(window.map(bar => ({ ...bar, v: 1 })), duration, bars[i].t + duration)
        const legacyRegime = m15MarketRegime(frame, bars[i].t + duration)
        if (legacyRegime) legacyStates.push({ t: bars[i].t, state: legacyRegime.status })
      }
    }
    const describe = (name: string, list: typeof states) => {
      let flips = 0
      const move: Record<string, number[]> = {}
      list.forEach((point, k) => {
        if (k && point.state !== list[k - 1].state) flips++
        const i = bars.findIndex(bar => bar.t === point.t)
        if (i + 8 >= bars.length) return
        const next = bars.slice(i + 1, i + 9)
        ;(move[point.state] ??= []).push((Math.max(...next.map(bar => bar.h)) - Math.min(...next.map(bar => bar.l))) / atr[i])
      })
      const days = list.length > 1 ? (list.at(-1)!.t - list[0].t) / TF_MS.D1 : 1
      console.log(`   ${tf} ${name.padEnd(5)} flip ${(flips / days).toFixed(1)}/hari · ` +
        Object.entries(move).map(([state, values]) => `${state} n${values.length} gerak ${(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)}×ATR`).join(' · '))
    }
    describe('baru', states)
    if (tf === 'M15') describe('lama', legacyStates)
  }
  console.log()

  console.log('4) FOMO — hasil 8 candle ke depan bila entry searah gerak, per level risiko')
  for (const tf of ['M5', 'M15'] as MapTF[]) {
    const bars = data[tf], atr = atrSeries(bars)
    const groups: Record<string, number[]> = { Rendah: [], Sedang: [], Tinggi: [] }
    for (let i = 40; i < bars.length - 8; i++) {
      const slice = bars.slice(Math.max(0, i - 149), i + 1), price = bars[i].c
      const zones = rankZones({ [tf]: detectZones(slice, tf) }, price, atr[i])
      const result = fomoRisk(price, slice, slice, zones)
      if (!result) continue
      groups[result.buy.level].push((bars[i + 8].c - price) / atr[i])
      groups[result.sell.level].push((price - bars[i + 8].c) / atr[i])
    }
    console.log(`   ${tf} ` + Object.entries(groups).map(([level, values]) =>
      `${level}: n${values.length} untung ${pct(values.filter(v => v > 0).length, values.length).trim()} rata2 ${(values.reduce((a, b) => a + b, 0) / (values.length || 1)).toFixed(2)}×ATR`).join(' · '))
  }
  console.log('\nCatatan: sampel intraday kecil. Ulangi skrip ini berkala; angka bisa berubah seiring data bertambah.')
  void emaSeries
}

main().catch(error => { console.error(error); process.exit(1) })
