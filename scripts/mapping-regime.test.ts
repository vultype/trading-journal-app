// Run with npx tsx --test scripts/mapping-regime.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeTF, emaArr, type Candle } from '../src/lib/terminal-signal'
import { m15MarketRegime, scalpMarketContext } from '../src/lib/scalp-market-context'
import { advanceRegime, formatMappingAlert, type MappingAlertState } from '../src/lib/mapping-alert-flow'
import { mappingChannel } from '../src/lib/mapping-channel'

const duration = 900_000
function bar(t: number, c: number, width = 1): Candle {
  return { t, c, o:c, h:c+width, l:c-width, v:1 }
}
const advance = (state: MappingAlertState | undefined, status: 'transition'|'sideways'|'bullish'|'bearish', index: number) =>
  advanceRegime(state, { status, closedAt: index * duration }, [], 100)

for (const from of ['sideways','transition'] as const) for (const to of ['bullish','bearish'] as const) {
  test(from + ' → ' + to, () => {
    const first = advance(undefined, from, 1)
    assert.equal(first.pending, undefined)
    const result = advance(first, to, 2)
    assert.equal(result.pending?.from, from)
    assert.equal(result.pending?.to, to)
    assert.match(formatMappingAlert(result.pending!), /Zona pantau searah belum tersedia/)
    assert.deepEqual(advance(result,to,2),result) // retry the same payload
    assert.equal(advance({...result,pending:undefined},to,2).pending, undefined)
    assert.equal(advance(first,to,3).pending, undefined) // missed candle
  })
}
test('legacy queue is discarded, intermediate transition is retained', () => {
  const old = { notifications:[{type:'touch'}], regimeM15:{status:'sideways',closedAt:0} } as unknown as MappingAlertState
  const seeded = advance(old,'bullish',1)
  assert.deepEqual(Object.keys(seeded).sort(), ['regimeM15','version'])
  const state = advance(advance(seeded,'sideways',2),'transition',3)
  assert.equal(advance(state,'bearish',4).pending?.from,'transition')
})

const range = Array.from({length:64},(_,i) => bar(i*duration,100+(i%2)))
const end = range.length*duration
test('confirmed range, forming candle and stale data', () => {
  const frame = computeTF([...range, bar(end,500)],duration,end)
  const regime = m15MarketRegime(frame,end)
  assert.equal(regime?.status,'sideways')
  assert.deepEqual(regime?.range,{low:99,high:102})
  assert.deepEqual(regime?.evidence,[])
  assert.equal(m15MarketRegime(frame,end+2*duration),null)
  for (const price of [90,110]) {
    const broken = computeTF([...range,bar(end,price)],duration,end+duration)
    assert.match(m15MarketRegime(broken,end+duration)!.detail, /batas range/)
  }
})
test('early range warning without a confirmed range', () => {
  const prices = Array.from({length:64},(_,i) => i<56 ? i+40 : [100,101,100,101,99,100,98,100][i-56])
  const frame = computeTF(prices.map((c,i)=>bar(i*duration,c)),duration,end)
  const result = m15MarketRegime(frame,end)
  assert.equal(result?.range,null)
  assert.equal(result?.evidence.length,2)
})
for (const sign of [1,-1]) test('protected swing invalidation ' + sign, () => {
  const bars = Array.from({length:64},(_,i)=>bar(i*duration,300+sign*(i+5*Math.sin(i*Math.PI/4))))
  const m15 = computeTF(bars,duration,end)
  const m5bars = bars.flatMap(b=>[0,1,2].map(n=>bar(b.t+n*300_000,b.c)))
  const ctx = (extra: Candle[])=>scalpMarketContext({M15:m15,H1:m15,M5:computeTF([...m5bars,...extra],300_000,end+600_000)})
  const prior = ctx([]).bias
  assert.equal(prior.direction,sign===1?'BULLISH':'BEARISH')
  const breach = prior.boundary! - sign
  assert.equal(ctx([bar(end,breach)]).bias.direction,prior.direction)
  const broken = ctx([bar(end,breach),bar(end+300_000,breach)]).bias
  assert.equal(broken.direction,'NETRAL')
  assert.equal(broken.boundary,prior.boundary)
  assert.equal(broken.brokenAt,end+600_000)
  assert.equal(broken.brokenDirection,prior.direction)
  assert.equal(mappingChannel(bars,sign===1?'bullish':'bearish')?.length,2)
})
test('neutral structure and EMA reference', () => {
  const flat = computeTF(range,duration,end)
  assert.equal(scalpMarketContext({M5:flat,M15:flat,H1:flat}).bias.direction,'NETRAL')
  assert.equal(mappingChannel(range,'transition'),null)
  assert.ok(Math.abs(emaArr([...Array(19).fill(100),121],20).at(-1)! - 102) < 1e-9)
})

test('parallel cron calls compete for one database claim', async () => {
  const { withZoneTouchState } = await import('../src/lib/alert-state')
  const original = globalThis.fetch
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.invalid'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture'
  let row: { state: unknown; updated_at: string; id: string } | null = null
  globalThis.fetch = async (input, init) => {
    const request = new Request(input,init)
    const json = (value: unknown,status = 200) => new Response(JSON.stringify(value), {status, headers:{'Content-Type':'application/json'}})
    if (request.method === 'GET') return json(row ? [row] : [])
    const body = await request.json()
    if (request.method === 'POST') {
      if (row) return json({code:'23505',message:'duplicate'},409)
      row = body
    } else {
      const version = new URL(request.url).searchParams.get('updated_at')
      if (!row || version !== 'eq.'+row.updated_at) return json([])
      row = {...row,...body}
    }
    return json([{id:'xauusd_zone_touches'}])
  }
  try {
    let calls = 0
    const run = () => withZoneTouchState(async () => {
      calls++
      return {state:{version:2},result:'claimed'}
    })
    for (let i=0;i<2;i++) {
      const results = await Promise.all([run(),run()])
      assert.deepEqual(results.sort(),['claimed',null])
    }
    assert.equal(calls,2)
  } finally {
    globalThis.fetch = original
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl
    if (oldKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
    else process.env.SUPABASE_SERVICE_ROLE_KEY = oldKey
  }
})
