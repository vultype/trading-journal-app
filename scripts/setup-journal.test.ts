// Jalankan: node --no-warnings --import ./scripts/lib/register-ts.mjs --test scripts/setup-journal.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Bar } from '../src/lib/mapping/core'
import { createJournalEntry, evaluateJournalEntry, journalStats, SETUP_TTL } from '../src/lib/setup-journal'

const M5 = 300_000
const T0 = 1_000 * M5
const bar = (i: number, l: number, h: number, c = (l + h) / 2): Bar => ({ t: T0 + i * M5, o: c, h, l, c })
const history = Array.from({ length: 40 }, (_, i) => bar(i - 40, 99.5, 100.5))
const base = (direction: 'bullish' | 'bearish' = 'bullish') => createJournalEntry({
  at: T0 - 1, direction, zone: { id: 'z1', label: 'Demand M15', low: 99, high: 100, distal: 99 },
  plan: direction === 'bullish' ? { entry: 100, stop: 98.5, targets: [101.5, 103] } : { entry: 100, stop: 101.5, targets: [98.5, 97] },
}, history)

test('snapshot awal menyimpan 36 candle sebelum setup', () => {
  const entry = base()
  assert.equal(entry.candles.length, 36)
  assert.equal(entry.status, 'running')
})

test('BUY kena TP2 → selesai TP2 dengan pips positif', () => {
  const after = [bar(0, 99.6, 100.4), bar(1, 100, 101.6), bar(2, 101, 103.2)]
  const e = evaluateJournalEntry(base(), [...history, ...after], T0 + 3 * M5)
  assert.equal(e.status, 'tp2')
  assert.equal(e.resultPips, 30)
  assert.equal(e.tp1At, T0 + M5)
})

test('BUY kena SL dulu → SL, pips negatif', () => {
  const e = evaluateJournalEntry(base(), [...history, bar(0, 98.4, 100.2)], T0 + M5)
  assert.equal(e.status, 'sl')
  assert.equal(e.resultPips, -15)
})

test('TP1 lalu kembali ke entry → selesai TP1, hasilnya SETENGAH TP1', () => {
  // Separuh posisi keluar di TP1 (+15 pip), separuh di breakeven (0) → +7,5 pip.
  // Mencatat +15 penuh menggelembungkan statistik: harga keluarnya entry, bukan TP1.
  const after = [bar(0, 99.8, 101.6), bar(1, 99.9, 101)]
  const e = evaluateJournalEntry(base(), [...history, ...after], T0 + 2 * M5)
  assert.equal(e.status, 'tp1')
  assert.equal(e.closedAt, T0 + M5)
  assert.equal(e.resultPips, 7.5)
  assert.equal(e.exitPrice, 100) // keluar di entry, bukan di TP1
})

test('kedaluwarsa setelah TP1 → separuh di TP1, separuh di harga terakhir', () => {
  // TP1 kena di candle pertama, lalu harga menggantung di 100,5 sampai 8 jam lewat.
  const after = [bar(0, 99.8, 101.6, 100.5)]
  const e = evaluateJournalEntry(base(), [...history, ...after], T0 + SETUP_TTL)
  assert.equal(e.status, 'tp1')
  assert.equal(e.resultPips, 10) // (15 + 5) / 2
})

test('candle TP1 sendiri tidak menutup di BE; masih berjalan setelah TP1', () => {
  const e = evaluateJournalEntry(base(), [...history, bar(0, 99.95, 101.6, 101)], T0 + M5)
  assert.equal(e.status, 'tp1')
  assert.equal(e.closedAt, undefined)
  assert.equal(e.resultPips, 10)
})

test('SELL berjalan: floating dari close terakhir, lalu kedaluwarsa setelah 8 jam', () => {
  const after = [bar(0, 99.4, 100.3, 99.5)]
  let e = evaluateJournalEntry(base('bearish'), [...history, ...after], T0 + M5)
  assert.equal(e.status, 'running')
  assert.equal(e.resultPips, 5)
  e = evaluateJournalEntry(e, [...history, ...after], T0 + SETUP_TTL)
  assert.equal(e.status, 'expired')
  assert.equal(e.resultPips, 5)
})

test('statistik jurnal', () => {
  const tp = evaluateJournalEntry(base(), [...history, bar(0, 100, 103.2)], T0 + M5)
  const sl = evaluateJournalEntry(base(), [...history, bar(0, 98.4, 100.2)], T0 + M5)
  const stats = journalStats([tp, sl, base()])
  assert.deepEqual(stats, { total: 3, running: 1, wins: 1, losses: 1, winRate: 50, pips: 15 })
})

test('snapshot berhenti 30 menit setelah setup selesai', () => {
  const after = Array.from({ length: 20 }, (_, i) => bar(i, 100, i === 2 ? 103.2 : 100.5))
  const e = evaluateJournalEntry(base(), [...history, ...after], T0 + 20 * M5)
  assert.equal(e.status, 'tp2')
  assert.equal(e.candles.at(-1)!.t, T0 + 8 * M5)
})
