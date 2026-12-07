// Run with npx tsx --test scripts/mapping-intermarket.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { goldDailyObservations, mappingIntermarket } from '../src/lib/mapping-intermarket'

const day = 86_400_000
const start = Date.UTC(2026, 8, 1)
const now = start + 41 * day
const days = Array.from({ length: 40 }, (_, i) => start + i * day)
const gold = goldDailyObservations(days.map((t,i) => ({ t, c: 3800 + (i % 3) * 7 })), now)
const dollars = gold.map(p => ({ date: p.date, value: 10_000 / p.value }))
const yields = gold.map(p => ({ date: p.date, value: 9 - p.value / 1000 }))

test('uses returns and yield differences, caps sample size and includes all three markets', () => {
  const result = mappingIntermarket(gold, { dollar: dollars, us02y: yields, us10y: yields }, now)
  assert.equal(result.score, -100)
  for (const row of result.rows) {
    assert.equal(row.samples, 30)
    assert.ok(row.r !== null && row.r < -0.999)
  }
  assert.equal(result.rows[1].change, 1.4)
  assert.equal(result.rows[1].unit, 'bp')
})

test('excludes incomplete gold and refuses a score from one asset family', () => {
  assert.deepEqual(goldDailyObservations([{t:now,c:3900}], now), [])
  assert.equal(mappingIntermarket(gold, {us02y:yields,us10y:yields}, now).score, null)
  assert.equal(mappingIntermarket(gold, {dollar:dollars,us10y:yields}, now + 9 * day).score, null)
})

test('requires sufficient aligned dates and non-constant changes', () => {
  const short = mappingIntermarket(gold, {dollar:dollars.slice(-10)}, now).rows[0]
  assert.equal(short.samples, 9)
  assert.equal(short.r, null)
  const flat = yields.map(p=>({...p,value:5}))
  assert.equal(mappingIntermarket(gold, {us02y:flat}, now).rows[1].r, null)
  const missingDate = mappingIntermarket(gold, {dollar:dollars.filter((_,i)=>i%6!==0)}, now).rows[0]
  assert.ok(missingDate.r !== null && missingDate.r < -0.999)
})
