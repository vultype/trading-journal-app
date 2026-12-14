// Jalankan: node --no-warnings --import ./scripts/lib/register-ts.mjs --test scripts/mapping-engine.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { closedBars, TF_MS, type Bar } from '../src/lib/mapping/core'
import { detectZones, M5_NESTED_BONUS, rankM5Zones, rankZones } from '../src/lib/mapping/zones'
import { regimeSeries, regimeVerdict } from '../src/lib/mapping/regime'
import { alignment, dayBias, dominantBias, readTimeframe } from '../src/lib/mapping/trend'
import { fomoRisk } from '../src/lib/mapping/fomo'
import { marketSummary } from '../src/lib/mapping/summary'
import { normalizeDaily } from '../src/lib/terminal-market-data'

const M15 = TF_MS.M15
const flat = (n: number, price = 100, width = 0.5, start = 0): Bar[] =>
  Array.from({ length: n }, (_, i) => ({ t: start + i * M15, o: price, h: price + width, l: price - width, c: price + (i % 2 ? 0.1 : -0.1) }))

test('zona demand: base kecil + impuls ≥ 1 ATR, lalu segar → diuji → rusak', () => {
  const bars = flat(30)
  const t = (i: number) => i * M15
  bars.push({ t: t(30), o: 100, h: 100.3, l: 99.4, c: 99.9 })         // base
  bars.push({ t: t(31), o: 99.9, h: 102.5, l: 99.8, c: 102.4 })       // impuls
  bars.push({ t: t(32), o: 102.4, h: 103, l: 102, c: 102.8 })
  let zones = detectZones(bars, 'M15').filter(zone => zone.baseTime === t(30) && zone.kind === 'demand')
  assert.equal(zones.length, 1)
  assert.equal(zones[0].status, 'fresh')
  assert.equal(zones[0].distal, 99.4)
  assert.ok(zones[0].proximal > zones[0].distal && zones[0].proximal <= 100.3)

  bars.push({ t: t(33), o: 102, h: 102, l: 99.8, c: 100.5 })          // sentuh
  zones = detectZones(bars, 'M15').filter(zone => zone.baseTime === t(30) && zone.kind === 'demand')
  assert.equal(zones[0].status, 'tested')
  assert.equal(zones[0].touches, 1)

  bars.push({ t: t(34), o: 100.5, h: 100.6, l: 98.8, c: 99 })          // close di bawah distal
  zones = detectZones(bars, 'M15').filter(zone => zone.baseTime === t(30) && zone.kind === 'demand')
  assert.equal(zones[0].status, 'broken')
  assert.equal(rankZones({ M15: zones }, 99, 1).length, 0, 'zona rusak tidak boleh ditampilkan')
})

test('rankZones menggabungkan zona tumpang tindih dan mencatat konfluensi', () => {
  const base = { proximal: 101, distal: 100, low: 100, high: 101, baseTime: 0, formedTime: 0, departureAtr: 2, widthAtr: 0.5, atr: 2, touches: 0, lastTouchTime: null, status: 'fresh' as const, brokenTime: null, ageBars: 5 }
  const ranked = rankZones({
    M15: [{ ...base, id: 'a', tf: 'M15', kind: 'demand' }],
    H1: [{ ...base, id: 'b', tf: 'H1', kind: 'demand', low: 100.5, high: 101.5, proximal: 101.5, distal: 100.5 }],
  }, 103, 1)
  assert.equal(ranked.length, 1)
  assert.equal(ranked[0].confluence.length, 1)
  assert.equal(ranked[0].distance, 103 - ranked[0].high)
})

test('regime: tren lurus = bullish, range rapat = sideways, histeresis menahan 1 candle lawan', () => {
  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  assert.equal(regimeSeries(trend, M15)?.state, 'bullish')
  const range = flat(80, 100, 0.6)
  assert.equal(regimeSeries(range, M15)?.state, 'sideways')
  const noisy = [...trend, { t: 80 * M15, o: 181, h: 181.5, l: 178, c: 178.5 }]
  assert.equal(regimeSeries(noisy, M15)?.state, 'bullish', 'satu candle lawan belum mengubah status')
})

test('bias: D1 + H4 searah = kuat, berlawanan = netral; konflik intraday dilaporkan', () => {
  const up: Bar[] = Array.from({ length: 60 }, (_, i) => ({ t: i * TF_MS.D1, o: 100 + i, h: 101 + i, l: 99.5 + i, c: 100.8 + i }))
  const down: Bar[] = up.map((bar, i) => ({ ...bar, o: 200 - i, h: 201 - i, l: 199 - i, c: 199.2 - i }))
  const d1 = readTimeframe(up, 'D1')!, h4 = readTimeframe(up, 'H4')!
  assert.equal(dominantBias(d1, h4).direction, 'bullish')
  assert.equal(dominantBias(d1, h4).strength, 'kuat')
  assert.equal(dominantBias(d1, readTimeframe(down, 'H4')).direction, 'neutral')
  const m15 = readTimeframe(down, 'M15')!
  assert.ok(alignment([d1, h4, m15]).conflicts.length > 0)
})

test('FOMO beli tinggi saat harga jauh di atas EMA dan dekat puncak range', () => {
  const bars: Bar[] = [...flat(30), ...Array.from({ length: 6 }, (_, i) => ({ t: (30 + i) * M15, o: 100 + i * 2, h: 102.2 + i * 2, l: 99.9 + i * 2, c: 102 + i * 2 }))]
  const result = fomoRisk(112, bars, bars, [])!
  assert.equal(result.buy.level, 'Tinggi')
  assert.ok(result.sell.score < result.buy.score)
})

test('ringkasan scalper: dipimpin regime M15; data basi & news tetap didahulukan', () => {
  const neutral = { direction: 'neutral' as const, strength: 'lemah' as const, basis: [], reasons: ['x'] }
  const base = { fresh: true, marketClosed: false, news: null, bias: neutral, regime: null, conflicts: [], fomo: null, zones: [], price: 100 }
  assert.match(marketSummary(base).headline, /Menunggu data M15/)
  assert.match(marketSummary({ ...base, fresh: false }).headline, /belum segar/)
  assert.match(marketSummary({ ...base, news: { title: 'CPI', time: Date.now() } }).headline, /News/)
  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  const up = regimeSeries(trend, M15)!
  assert.match(marketSummary({ ...base, regime: up, price: 181 }).headline, /Trend bullish, fokus cari buy/)
  const side = regimeSeries(flat(80, 100, 0.6), M15)!
  assert.match(marketSummary({ ...base, regime: side }).headline, /sideways|sepi/i)
})

test('kesimpulan regime: sideways, sepi, dan bias batal', () => {
  const side = regimeSeries(flat(80, 100, 0.6), M15)!
  assert.match(regimeVerdict(side, 100).title, /Market sideways, wait and see/)
  const quiet = regimeSeries([...flat(60, 100, 3), ...flat(30, 100, 0.4, 60 * M15)], M15)!
  assert.ok(quiet.activity < 0.7)
  assert.match(regimeVerdict(quiet, 100).title, /Market sedang sepi/)
  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  const drop = (k: number): Bar[] => Array.from({ length: k }, (_, i) => ({ t: (80 + i) * M15, o: 180 - i * 1.5, h: 180.6 - i * 1.5, l: 178.2 - i * 1.5, c: 178.5 - i * 1.5 }))
  const weak = regimeSeries([...trend, ...drop(6)], M15)!
  assert.match(regimeVerdict(weak, 171).title, /Trend bullish melemah · jangan buy dulu/)
  assert.match(marketSummary({ fresh: true, marketClosed: false, news: null, bias: { direction: 'neutral', strength: 'lemah', basis: [], reasons: [] }, regime: weak, conflicts: [], fomo: null, zones: [], price: 171 }).headline, /melemah/)
  const turned = regimeSeries([...trend, ...drop(8)], M15)!
  const verdict = regimeVerdict(turned, 168)
  assert.equal(turned.state, 'transition', `state ${turned.state}`)
  assert.match(verdict.title, /Bias bullish batal · Bearish belum terkonfirmasi/)
})

test('closedBars membuang candle yang masih berjalan', () => {
  const bars = flat(5)
  assert.equal(closedBars(bars, 'M15', 4 * M15 + 1).length, 4)
  assert.equal(closedBars(bars, 'M15', 5 * M15).length, 5)
})

test('normalizeDaily: Minggu dilipat ke Senin, Jumat hilang diisi dari H4', () => {
  const day = (iso: string) => Date.parse(iso + 'T00:00:00Z')
  const row = (t: number, o: number, h: number, l: number, c: number, complete = true) => ({ t, o, h, l, c, complete })
  const daily = [
    row(day('2026-12-03'), 10, 12, 9, 11),                 // Kamis
    row(day('2026-12-06'), 20, 21, 19.5, 20.5),            // Minggu (parsial)
    row(day('2026-12-07'), 20.5, 23, 18, 22),              // Senin
    row(day('2026-12-08'), 22, 22.5, 21, 21.5, false),     // Selasa berjalan
  ]
  const h4 = [0, 4, 8, 12, 16].map((hour, i) => row(day('2026-12-04') + hour * 3_600_000, 11 + i, 13 + i, 10 + i, 12 + i))
  const out = normalizeDaily(daily, h4)
  assert.deepEqual(out.map(bar => new Date(bar.t).toISOString().slice(0, 10)), ['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'])
  const monday = out[2]
  assert.equal(monday.o, 20)        // open dari sesi Minggu
  assert.equal(monday.h, 23)
  assert.equal(monday.l, 18)
  assert.equal(monday.c, 22)
  assert.equal(monday.complete, true)
  const friday = out[1]
  assert.equal(friday.o, 11)
  assert.equal(friday.c, 16)
  assert.equal(friday.h, 17)
})

test('notif sentuh zona: sekali per zona, butuh regime trending searah', async () => {
  const { advanceTouch, formatTouchAlert } = await import('../src/lib/mapping-alert-flow')
  const { zoneTouchSignal } = await import('../src/lib/mapping/summary')
  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  const up = regimeSeries(trend, M15)!
  const base = { proximal: 180, distal: 178, low: 178, high: 180, baseTime: 0, formedTime: 0, departureAtr: 2, widthAtr: 0.5, atr: 2, touches: 0, lastTouchTime: null, status: 'fresh' as const, brokenTime: null, ageBars: 5 }
  const zones = rankZones({ M15: [{ ...base, id: 'z1', tf: 'M15', kind: 'demand' }] }, 180.2, 1.4)
  const signal = zoneTouchSignal(up, zones, 180.2)
  assert.equal(signal?.direction, 'bullish')
  const far = rankZones({ M15: [{ ...base, id: 'z1', tf: 'M15', kind: 'demand' }] }, 185, 1.4)
  assert.equal(zoneTouchSignal(up, far, 185), null, 'jauh dari zona → tidak ada notif')
  const first = advanceTouch({ version: 2 }, signal, 180.2, 1_000)
  assert.ok(first.pendingTouch)
  assert.match(formatTouchAlert(first.pendingTouch!), /BUY · Sentuh Demand/)
  const again = advanceTouch({ version: 2, touched: { [signal!.zone.id]: 1_000 } }, signal, 180.2, 60_000)
  assert.equal(again.pendingTouch, undefined, 'zona yang sama tidak dikirim ulang')
})

test('panduan entry: candle penolakan, checklist, dan rencana R:R', async () => {
  const { rejectionCandle, entryGuide } = await import('../src/lib/mapping/guide')
  const M1 = TF_MS.M1
  // Buy: sumbu bawah panjang di area 99–100, close kuat di atas.
  const hammer: Bar[] = [{ t: 0, o: 101, h: 101.2, l: 100.6, c: 100.8 }, { t: M1, o: 100.2, h: 100.9, l: 98.9, c: 100.7 }]
  assert.equal(rejectionCandle(hammer, 'buy', 99, 100), 0)
  assert.equal(rejectionCandle([{ t: 0, o: 101, h: 101.2, l: 100.6, c: 100.8 }], 'buy', 99, 100), null, 'tidak menyentuh area')
  assert.equal(rejectionCandle(hammer, 'sell', 99, 100), null)

  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  const regime = regimeSeries(trend, M15)!
  const base = { proximal: 180, distal: 178, low: 178, high: 180, baseTime: 0, formedTime: 0, departureAtr: 2, widthAtr: 0.5, atr: 2, touches: 0, lastTouchTime: null, status: 'fresh' as const, brokenTime: null, ageBars: 5 }
  const zones = rankZones({ M15: [{ ...base, id: 'd', tf: 'M15', kind: 'demand' }, { ...base, id: 's', tf: 'M15', kind: 'supply', low: 190, high: 192, proximal: 190, distal: 192 }] }, 179.5, 1.4)
  const input = {
    price: 179.5, fresh: true, marketClosed: false, news: null,
    dayBias: dayBias(null, null, null, 179.5, 170),
    regime, verdictTone: 'bullish' as const, zones, fomo: null, reads: [], m1: [], m5: [], levels: null, atr: 2, cost: 0.2,
  }
  const guide = entryGuide(input)
  assert.equal(guide.side, 'buy')
  assert.equal(guide.steps.length, 7)
  assert.notEqual(guide.state, 'ready', 'belum ready tanpa M5/M1 & candle penolakan')
  assert.ok(guide.plan && guide.plan.stop < guide.plan.entryLow, 'stop di bawah zona demand')
  assert.ok(guide.plan!.targets[0].price > guide.plan!.entry && guide.plan!.targets[0].rr >= 0.8)
  assert.equal(entryGuide({ ...input, news: { title: 'CPI' } }).state, 'blocked')
  assert.equal(guide.touch?.direction, 'bullish', 'harga di demand searah bias → pemicu notifikasi')
  assert.equal(entryGuide({ ...input, news: { title: 'CPI' } }).touch, null, 'news → tidak ada notifikasi')
  assert.equal(entryGuide({ ...input, price: 185 }).touch, null, 'jauh dari area → tidak ada notifikasi')
  assert.equal(entryGuide({ ...input, marketClosed: true }).state, 'idle')
})

test('bias hari ini: gabungan D1/H4/H1/Pivot', () => {
  const read = (direction: 'bullish' | 'bearish' | 'neutral') => ({ direction }) as Parameters<typeof dayBias>[0]
  assert.equal(dayBias(read('bullish'), read('bullish'), read('neutral'), 10, 9).direction, 'bullish')
  assert.equal(dayBias(read('bullish'), read('bullish'), read('neutral'), 10, 9).strength, 'kuat')
  assert.equal(dayBias(read('neutral'), read('neutral'), read('bearish'), 10, 9).direction, 'neutral', 'H1 & pivot saling meniadakan')
  assert.equal(dayBias(null, read('bearish'), read('neutral'), 8, 9).direction, 'bearish')
})

test('panduan entry tidak pernah melawan bias hari ini (kasus range-top, M1 naik)', async () => {
  const { entryGuide } = await import('../src/lib/mapping/guide')
  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  const raw = regimeSeries(trend, M15)!
  // M15 transisi, range 3736–3775, harga di atap range (3771), M1 & M5 naik, bias hari ini bullish.
  const regime = { ...raw, state: 'transition' as const, previous: 'sideways' as const, potentialSideways: true, range: { low: 3736.65, high: 3775.12 }, box: { low: 3736.65, high: 3775.12 }, breakout: null, activity: 1 }
  const bull = { direction: 'bullish', score: 3, strength: 'sedang', parts: [], summary: 'H4 bullish, harga di atas Pivot' } as const
  const up = [{ tf: 'M5', direction: 'bullish' }, { tf: 'M1', direction: 'bullish' }] as unknown as Parameters<typeof entryGuide>[0]['reads']
  const input = { price: 3771.4, fresh: true, marketClosed: false, news: null, dayBias: { ...bull, parts: [] }, regime, verdictTone: 'neutral' as const, zones: [], fomo: null, reads: up, m1: [], m5: [], levels: null, atr: 4, cost: 0.3 }
  const g = entryGuide(input)
  assert.equal(g.side, 'buy', 'bias bullish → hanya buy')
  assert.equal(g.mode, 'breakout')
  assert.match(g.story.headline, /tunggu breakout/)
  assert.doesNotMatch(g.steps.find(s => s.key === 'entry-tf')!.detail, /bearish/)
  // Setelah candle M15 close di atas range → buy saat retest.
  const broke = entryGuide({ ...input, regime: { ...regime, breakout: 'up' as const }, price: 3777 })
  assert.match(broke.story.headline, /retest/)
  // Bias bearish + breakout ke atas → tunggu, bukan buy.
  const against = entryGuide({ ...input, dayBias: { ...bull, direction: 'bearish', score: -3, parts: [] }, regime: { ...regime, breakout: 'up' as const } })
  assert.equal(against.side, 'wait')
  // Bias netral, tengah range → tunggu ke tepi.
  const mid = entryGuide({ ...input, dayBias: { ...bull, direction: 'neutral', score: 0, parts: [] }, price: 3755 })
  assert.equal(mid.side, 'wait')
  assert.equal(mid.mode, 'range')
})

test('scalp tipis: harga di zona lawan bias → plan pendek + notif bertanda counter', async () => {
  const { entryGuide } = await import('../src/lib/mapping/guide')
  const { formatTouchAlert, advanceTouch } = await import('../src/lib/mapping-alert-flow')
  const trend: Bar[] = Array.from({ length: 80 }, (_, i) => ({ t: i * M15, o: 100 + i, h: 100 + i + 1.2, l: 100 + i - 0.2, c: 100 + i + 1 }))
  const raw = regimeSeries(trend, M15)!
  const regime = { ...raw, state: 'transition' as const, previous: null, potentialSideways: false, range: null, box: null, breakout: null, activity: 1 }
  const base = { proximal: 190, distal: 192, low: 190, high: 192, baseTime: 0, formedTime: 0, departureAtr: 2, widthAtr: 0.5, atr: 2, touches: 0, lastTouchTime: null, status: 'fresh' as const, brokenTime: null, ageBars: 5 }
  const zones = rankZones({ M15: [{ ...base, id: 's', tf: 'M15', kind: 'supply' }, { ...base, id: 'd', tf: 'M15', kind: 'demand', low: 180, high: 182, proximal: 182, distal: 180 }] }, 191, 1.4)
  const g = entryGuide({ price: 191, fresh: true, marketClosed: false, news: null, dayBias: { direction: 'bullish', score: 4, strength: 'kuat', parts: [], summary: 'D1 & H4 bullish' },
    regime, verdictTone: 'neutral', zones, fomo: null, reads: [], m1: [], m5: [], levels: null, atr: 2, cost: 0.2 })
  assert.ok(g.scalp, 'harga di supply → scalp tersedia')
  assert.equal(g.scalp!.plan.side, 'sell')
  assert.equal(g.scalp!.touch.counter, true, 'sell melawan bias bullish')
  assert.ok(g.scalp!.plan.stop > 192, 'SL di atas supply')
  assert.equal(g.scalp!.plan.targets[0].rr, 1, 'TP1 = 1R')
  const state = advanceTouch({ version: 2 }, g.scalp!.touch, 191, 1_000, 'bullish')
  const text = formatTouchAlert(state.pendingTouch!)
  assert.match(text, /scalp/)
  assert.match(text, /SL\s+\d/)
  assert.match(text, /TP1\s+\d/)
})

test('ruang gerak harian: ADR, terpakai, sisa ruang', async () => {
  const { dailyRange } = await import('../src/lib/mapping/daily-range')
  const D = TF_MS.D1
  const d1: Bar[] = Array.from({ length: 12 }, (_, i) => ({ t: i * D, o: 100, h: 105, l: 95, c: 101 }))
  d1.push({ t: 12 * D, o: 100, h: 103, l: 98, c: 102 })
  const r = dailyRange(d1, [], 102, 12 * D + 3_600_000, 10)!
  assert.equal(r.adr, 10)
  assert.equal(r.todayRange, 5)
  assert.equal(r.used, 0.5)
  assert.equal(r.projHigh, 108)
  assert.equal(r.roomUp, 6)
  assert.equal(r.roomDown, 9)
})

test('sentuh zona tanpa syarat: harga / candle M5 menyentuh zona → sinyal + rencana SL/TP', async () => {
  const { touchedZones, zonePlan } = await import('../src/lib/mapping/touch')
  const z = (kind: 'demand' | 'supply', low: number, high: number) => ({ id: `${kind}-${low}`, kind, low, high, distal: kind === 'demand' ? low : high, proximal: kind === 'demand' ? high : low, label: kind, strengthLabel: 'Kuat' }) as never
  const demand = z('demand', 100, 101), supply = z('supply', 110, 111)
  assert.equal(touchedZones([demand, supply], 100.5, []).length, 1, 'harga di dalam demand')
  assert.equal(touchedZones([demand, supply], 105, []).length, 0, 'jauh dari zona')
  assert.equal(touchedZones([demand, supply], 105, [{ t: 0, o: 105, h: 105, l: 100.9, c: 104 }]).length, 1, 'wick candle M5 menyentuh demand')
  const plan = zonePlan(demand, [demand, supply], 100.8, 2)
  assert.ok(plan.stop < 100, 'SL di bawah zona demand')
  assert.ok(plan.targets[0] > plan.entry && plan.targets[1] > plan.targets[0], 'TP di atas entry')
})

test('zona M5: bonus kekuatan hanya bila berada di dalam zona M15/M30 searah', () => {
  const M5 = TF_MS.M5
  const bars: Bar[] = Array.from({ length: 30 }, (_, i) => ({ t: i * M5, o: 100, h: 100.5, l: 99.5, c: 100 + (i % 2 ? 0.1 : -0.1) }))
  bars.push({ t: 30 * M5, o: 100, h: 100.3, l: 99.4, c: 99.9 })
  bars.push({ t: 31 * M5, o: 99.9, h: 102.5, l: 99.8, c: 102.4 })
  bars.push({ t: 32 * M5, o: 102.4, h: 103, l: 102, c: 102.8 })
  const m5 = detectZones(bars, 'M5').filter(zone => zone.kind === 'demand' && zone.baseTime === 30 * M5)
  assert.equal(m5.length, 1)
  const alone = rankM5Zones(m5, [], 103, 1)
  assert.equal(alone[0].label, 'Demand M5')
  assert.deepEqual(alone[0].confluence, [])
  const parent = { ...m5[0], tf: 'M15' as const, low: 99, high: 101, proximal: 101, distal: 99 }
  const nested = rankM5Zones(m5, [parent], 103, 1)
  assert.equal(nested[0].label, 'Demand M5 dalam M15')
  assert.equal(nested[0].strength, Math.min(100, alone[0].strength + M5_NESTED_BONUS))
  // zona besar searah lain / lawan arah tidak dihitung
  assert.deepEqual(rankM5Zones(m5, [{ ...parent, kind: 'supply' as const }], 103, 1)[0].confluence, [])
})

// ── Regresi: rencana Telegram/jurnal harus memakai rencana panduan entry ──
// Dulu dibandingkan lewat `zone.id` panduan yang berawalan mode ("trend:buy:…"),
// sehingga tidak pernah cocok dengan id MapZone dan rencana panduan selalu dibuang.
test('zoneTouchSignals memakai rencana panduan entry saat zonanya sama', async () => {
  const { touchBuffer, zoneTouchSignals } = await import('../src/lib/mapping/touch')
  const zone = {
    id: 'M15:demand:1000', tf: 'M15', kind: 'demand', proximal: 100.8, distal: 100, low: 100, high: 100.8,
    baseTime: 1000, formedTime: 2000, departureAtr: 2, widthAtr: 0.4, atr: 2, touches: 0, lastTouchTime: null,
    status: 'fresh', brokenTime: null, ageBars: 5, strength: 70, strengthLabel: 'Kuat',
    distance: 0, distanceAtr: 0, confluence: [], label: 'Demand M15',
  }
  const guidePlan = { entry: 100.8, stop: 99.5, targets: [{ price: 102.1 }, { price: 103.4 }] }
  const model = {
    price: 100.5, ranked: [zone], m5Zones: [], regime: { metrics: { atr: 2 } }, dayBias: { direction: 'bullish' },
    guide: { touch: { zoneId: 'M15:demand:1000' }, plan: guidePlan, scalp: null },
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [signal] = zoneTouchSignals(model as any, [])
  assert.ok(signal, 'harga di dalam zona harus menghasilkan sinyal')
  assert.equal(signal.plan.entry, 100.8)
  assert.deepEqual(signal.plan.targets, [102.1, 103.4], 'target harus dari panduan, bukan hitungan cadangan')

  // Tanpa kecocokan zona → rencana cadangan (zonePlan), targetnya beda.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [fallback] = zoneTouchSignals({ ...model, guide: { touch: null, plan: null, scalp: null } } as any, [])
  assert.notDeepEqual(fallback.plan.targets, [102.1, 103.4])

  // Buffer sentuhan menyesuaikan tebal zona: zona M5 tipis tidak boleh pakai buffer penuh.
  assert.equal(touchBuffer({ low: 100, high: 100.8 }), 0.3)
  assert.equal(Math.round(touchBuffer({ low: 100, high: 100.3 }) * 100) / 100, 0.15)
  assert.equal(touchBuffer({ low: 100, high: 100.05 }), 0.1)
})
