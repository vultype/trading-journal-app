// Jalankan: node --no-warnings --import ./scripts/lib/register-ts.mjs --test scripts/mapping-structure.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { TF_MS, type Bar } from '../src/lib/mapping/core'
import {
  autoTrendlines, detectSwings, marketStructure, STRUCTURE_PARAMS, trendlinePrice,
} from '../src/lib/mapping/structure'

const M15 = TF_MS.M15
const P = STRUCTURE_PARAMS.M15

/** Bangun candle dari deret harga: tiap titik jadi satu candle dengan wick kecil. */
function series(prices: number[], wick = 0.3): Bar[] {
  return prices.map((price, i) => {
    const prev = i ? prices[i - 1] : price
    return { t: i * M15, o: prev, c: price, h: Math.max(prev, price) + wick, l: Math.min(prev, price) - wick }
  })
}

/** Zigzag: naik-turun berulang dengan amplitudo `amp`, digeser `drift` per ayunan. */
function zigzag(legs: number[], start = 100, step = 2): number[] {
  const out: number[] = [start]
  let price = start
  for (const target of legs) {
    const up = target > price
    while (up ? price < target : price > target) {
      price += up ? Math.min(step, target - price) : -Math.min(step, price - target)
      out.push(Math.round(price * 100) / 100)
    }
  }
  return out
}

test('swing bergantian high/low dan diberi label HH/HL/LH/LL', () => {
  // 100 → 120 → 110 → 135 → 125 → 140 : HH & HL (tren naik bersih).
  // Leg terakhir perlu ada supaya swing low 125 sempat terkonfirmasi.
  const bars = series(zigzag([120, 110, 135, 125, 140]))
  const swings = detectSwings(bars, P)
  const types = swings.map(s => s.type)
  for (let i = 1; i < types.length; i++) assert.notEqual(types[i], types[i - 1], 'swing harus bergantian')
  const labels = swings.map(s => s.label).filter(Boolean)
  assert.ok(labels.includes('HH'), `harus ada HH, dapat ${labels.join(',')}`)
  assert.ok(labels.includes('HL'), `harus ada HL, dapat ${labels.join(',')}`)
  assert.ok(!labels.includes('LL'), 'tren naik bersih tidak boleh punya LL')
})

test('swing tidak repaint: confirmedAt selalu sesudah candle swing', () => {
  const bars = series(zigzag([120, 110, 135, 125, 140]))
  for (const swing of detectSwings(bars, P)) {
    assert.ok(swing.confirmedAt > swing.t, 'swing dikonfirmasi oleh candle sesudahnya')
    assert.equal(swing.confirmedAt, bars[swing.index + P.side].t)
  }
})

test('swing yang sudah terkonfirmasi tidak berubah saat candle baru masuk', () => {
  const prices = zigzag([120, 110, 135, 125, 150])
  const full = series(prices)
  const early = detectSwings(full.slice(0, prices.length - 6), P)
  const later = detectSwings(full, P)
  // Setiap swing lama yang sudah terkonfirmasi di data pendek harus tetap ada di data panjang.
  const cutoff = full[prices.length - 7].t
  for (const swing of early.filter(s => s.confirmedAt <= cutoff)) {
    const same = later.find(other => other.t === swing.t && other.type === swing.type)
    assert.ok(same, `swing ${swing.type} @${swing.t} hilang setelah candle baru masuk`)
    assert.equal(same!.price, swing.price)
  }
})

test('tren naik bersih menghasilkan BOS bullish, bukan CHoCH', () => {
  const bars = series(zigzag([120, 112, 136, 128, 152]))
  const result = marketStructure(bars, 'M15')
  assert.ok(result, 'struktur harus terbentuk')
  assert.equal(result!.trend, 'bullish')
  const bullish = result!.events.filter(e => e.direction === 'bullish')
  assert.ok(bullish.length >= 2, `harus ada beberapa penembusan naik, dapat ${result!.events.length}`)
  assert.ok(bullish.slice(1).every(e => e.kind === 'BOS'), 'penembusan naik berturut-turut dalam tren naik = BOS')
})

test('CHoCH muncul saat tren naik ditembus ke bawah', () => {
  // Naik dulu (BOS bullish), lalu jatuh menembus swing low terakhir.
  const bars = series(zigzag([120, 112, 136, 126, 150, 140, 105]))
  const result = marketStructure(bars, 'M15')!
  const choch = result.events.find(e => e.kind === 'CHoCH' && e.direction === 'bearish')
  assert.ok(choch, `harus ada CHoCH bearish, dapat: ${result.events.map(e => `${e.kind}/${e.direction}`).join(', ')}`)
  assert.equal(choch!.from, 'bullish')
  assert.equal(choch!.to, 'bearish')
  assert.equal(result.trend, 'bearish')
})

test('wick yang melewati level tidak dihitung sebagai BOS (harus close)', () => {
  const base = series(zigzag([120, 110, 132, 124, 130]))
  const swings = detectSwings(base, P)
  const high = swings.filter(s => s.type === 'high').at(-1)!
  // Candle dengan high jauh di atas swing tapi close di bawahnya.
  const sweep: Bar[] = [...base, { t: base.length * M15, o: 118, h: high.price + 5, l: 117, c: high.price - 1 }]
  const after = marketStructure(sweep, 'M15')!
  const broke = after.events.some(e => e.direction === 'bullish' && e.at === sweep.at(-1)!.t)
  assert.equal(broke, false, 'wick saja tidak boleh memicu BOS')
})

test('ayunan kecil di bawah ambang ATR diabaikan, ayunan besar tetap tertangkap', () => {
  // 40 candle bergoyang ±0,2 lalu satu ayunan besar ke 110.
  const tiny: number[] = []
  for (let i = 0; i < 40; i++) tiny.push(100 + (i % 2 ? 0.2 : -0.2))
  assert.equal(detectSwings(series(tiny, 0.05), P).length, 0, 'goyangan kecil bukan struktur')
  const withBig = series([...tiny, ...zigzag([110, 104, 112], 100, 1)], 0.05)
  assert.ok(detectSwings(withBig, P).length >= 2, 'ayunan besar harus tetap terdeteksi')
})

test('pending level: arah berikutnya diberi label BOS / CHoCH sesuai tren', () => {
  const result = marketStructure(series(zigzag([120, 112, 136, 128, 152])), 'M15')!
  assert.equal(result.trend, 'bullish')
  if (result.pending.down) assert.equal(result.pending.down.kind, 'CHoCH', 'tren naik → tembus ke bawah = CHoCH')
  if (result.pending.up) assert.equal(result.pending.up.kind, 'BOS', 'tren naik → tembus ke atas = BOS')
})

test('trendline support menanjak terdeteksi dan harga garis dihitung linier', () => {
  const line = { from: { t: 0, price: 100 }, to: { t: 100, price: 110 } }
  assert.equal(trendlinePrice(line, 50), 105)
  assert.equal(trendlinePrice(line, 150), 115)
})

test('autoTrendlines hanya memilih support menanjak / resistance menurun', () => {
  const bars = series(zigzag([120, 112, 136, 126, 150]))
  const swings = detectSwings(bars, P)
  const atr = bars.map(() => 2)
  for (const line of autoTrendlines(bars, swings, atr, P.tolAtr)) {
    const rising = line.to.price > line.from.price
    assert.equal(line.kind === 'support', rising, `${line.kind} arah garis salah`)
    assert.ok(line.touches >= 2)
  }
})

test('data terlalu pendek tidak menghasilkan struktur', () => {
  assert.equal(marketStructure(series([100, 101, 102]), 'M15'), null)
})
