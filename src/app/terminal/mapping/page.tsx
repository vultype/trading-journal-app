'use client'

import Link from 'next/link'
import { ArrowLeft, Layers } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useSubscription } from '@/hooks/useSubscription'
import { computeTF, terminalVolatility } from '@/lib/terminal-signal'
import { MappingOverallBias } from '@/components/terminal/TradingTerminal'
import { TradingViewChart } from '@/components/terminal/TradingViewChart'
import { rankedZones, type Candle } from './zones'

const price = (value: number) => value.toFixed(2)
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

const chartIntervals = { M1: '1', M5: '5', M15: '15', M30: '30', H1: '60', H4: '240', D1: 'D' } as const
const chartTimeframes = Object.keys(chartIntervals) as (keyof typeof chartIntervals)[]

type ContextTF = 'M15' | 'M30' | 'H1'

function summarize(candles: Candle[], duration: number) {
  const closed = candles.filter(bar => bar.t + duration <= Date.now()).map(bar => ({ ...bar, v: 1 }))
  if (closed.length < 35) return null
  const last = closed[closed.length - 1]
  const technical = computeTF(closed, duration)
  const diSpread = technical.plusDI - technical.minusDI
  const comparisons = [
    technical.ema9.at(-1)! - technical.ema21.at(-1)!,
    diSpread,
    technical.rsi > 55 ? 1 : technical.rsi < 45 ? -1 : 0,
    last.c - closed[closed.length - 15].c,
  ]
  const bullish = (comparisons.reduce((sum, value) => sum + (value > 0 ? 1 : value < 0 ? 0 : .5), 0) / comparisons.length) * 100
  const { label: volatility } = terminalVolatility(closed)
  return {
    trend: bullish >= 62.5 ? 'Naik' : bullish <= 37.5 ? 'Turun' : 'Datar',
    bullish, bearish: 100 - bullish, atr: technical.atr,
    volatility,
  }
}

export default function MappingPage() {
  const { loading, userId, isAdmin } = useSubscription()
  const router = useRouter()
  const [candles, setCandles] = useState<Candle[]>([])
  const [context, setContext] = useState<Partial<Record<ContextTF, Candle[]>>>({})
  const [chartTimeframe, setChartTimeframe] = useState<keyof typeof chartIntervals>('M5')
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState<'all' | 'base' | 'flip'>('all')
  const [telegramTest, setTelegramTest] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  async function sendTelegramTest() {
    setTelegramTest('sending')
    try {
      const { data } = await createClient().auth.getSession()
      if (!data.session) throw new Error('Sesi tidak tersedia')
      const response = await fetch('/api/admin/mapping-telegram-test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      })
      if (!response.ok) throw new Error('Gagal kirim')
      setTelegramTest('sent')
    } catch {
      setTelegramTest('failed')
    }
  }
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    if (!loading && !userId) router.replace('/login?next=%2Fterminal%2Fmapping')
  }, [loading, router, userId])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    async function refresh(tf: 'M5' | ContextTF) {
      try {
        const response = await fetch(`/api/terminal/candles?tf=${tf}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        })
        const data: unknown = await response.json()
        if (!response.ok || !Array.isArray(data)) throw new Error('Feed tidak tersedia')
        const byTime = new Map<number, Candle>()
        for (const row of data) {
          if (!row || ![row.t, row.o, row.h, row.l, row.c].every(Number.isFinite) ||
              row.l <= 0 || row.l > Math.min(row.o, row.c) || row.h < Math.max(row.o, row.c)) continue
          byTime.set(row.t, row)
        }
        const rows = [...byTime.values()].sort((a, b) => a.t - b.t).slice(-90)
        if (rows.length < 20) throw new Error('Candle belum cukup')
        if (!controller.signal.aborted) {
          if (tf === 'M5') { setCandles(rows); setError(false) }
          else setContext(previous => ({ ...previous, [tf]: rows }))
        }
      } catch {
        if (!controller.signal.aborted) {
          if (tf === 'M5') setError(true)
          else setContext(previous => ({ ...previous, [tf]: [] }))
        }
      }
    }
    const refreshContext = () => { void refresh('M15'); void refresh('M30'); void refresh('H1') }
    void refresh('M5')
    refreshContext()
    const interval = setInterval(() => { if (!document.hidden) void refresh('M5') }, 6_000)
    const contextInterval = setInterval(() => { if (!document.hidden) refreshContext() }, 60_000)
    return () => { controller.abort(); clearInterval(interval); clearInterval(contextInterval) }
  }, [userId])

  const zones = useMemo(() => rankedZones({ M5: candles, ...context }, candles.at(-1)?.c ?? 0), [candles, context])
  const market = useMemo(() => summarize(candles, 300_000), [candles])
  const higher = useMemo(() => [
    { tf: 'M30', value: summarize(context.M30 ?? [], 1_800_000) },
    { tf: 'H1', value: summarize(context.H1 ?? [], 3_600_000) },
  ], [context])
  if (loading || !userId) return <div className="p-6">Memeriksa sesi…</div>
  const last = candles.at(-1)

  const visible = zones
    .filter(zone => filter === 'all' || (zone.flip ? filter === 'flip' : filter === 'base'))
  const distance = (low: number, high: number) => last ? Math.max(low - last.c, last.c - high, 0) : 0

  return (
    <main className="min-h-screen bg-[#060a09] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#060a09]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/terminal" aria-label="Kembali ke Terminal" className="rounded-lg border border-white/10 p-2 text-white/60 hover:bg-white/10 hover:text-white"><ArrowLeft size={16} /></Link>
            <div><h1 className="text-lg font-bold tracking-tight">Mapping</h1><p className="text-xs text-white/50">XAU/USD</p></div>
          </div>
          {last && <div className="text-right"><p className="text-xl font-bold tabular-nums">{price(last.c)}</p><p className="text-xs text-white/50">Candle M5 {time.format(last.t)} WIB{error ? ' · Data terakhir' : ''}</p></div>}
        </div>
      </header>
      <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-5 sm:px-6">
        {error && <p role="status" className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-300">{last ? 'Feed Datalitiq terputus. Level zona menampilkan data terakhir.' : 'Candle M5 belum tersedia. Mencoba lagi otomatis.'}</p>}
        {!last && !error && <p role="status" className="text-sm text-white/65">Mengambil candle M5…</p>}
        <MappingOverallBias zones={zones} userId={userId} onFocusZone={(key) => {
          setFilter('all')
          setSelected(key)
          const zone = zones.find(zone => zone.key === key)
          if (zone) setChartTimeframe(zone.tf)
          document.getElementById('mapping-zones')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }} />
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button type="button" disabled={telegramTest === 'sending'} onClick={sendTelegramTest}
              className="rounded-lg border border-white/10 px-3 py-2 font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50">
              {telegramTest === 'sending' ? 'Mengirim…' : 'Tes Telegram'}
            </button>
            <span role="status">{telegramTest === 'sent' ? 'Pesan demo dikirim.' : telegramTest === 'failed' ? 'Pesan demo gagal dikirim.' : ''}</span>
          </div>
        )}
        {last && (
          <section className="space-y-2" aria-label="Indikator lintas timeframe">
            <div className="grid gap-2 sm:grid-cols-3">
              {[{ tf: 'M5', value: market }, ...higher].map(({ tf, value }) => (
                <div key={tf} className="rounded-xl border border-white/[0.08] bg-[#0b1110] p-3">
                  <div className="flex items-center justify-between text-sm font-semibold"><span>{tf}</span><span>{value?.trend ?? 'Data belum tersedia'}</span></div>
                  {value && <>
                    <div className="mt-2 flex justify-between text-xs tabular-nums">
                      <span className="text-emerald-400">Bullish {value.bullish}%</span><span className="text-red-400">Bearish {value.bearish}%</span>
                    </div>
                    <div aria-hidden="true" className="my-2 h-1.5 overflow-hidden rounded-full bg-red-400/70"><div className="h-full bg-emerald-400" style={{ width: `${value.bullish}%` }} /></div>
                    <div className="flex justify-between gap-2 text-xs text-white/60"><span>Volatilitas {value.volatility}</span><span className="tabular-nums">ATR {price(value.atr)}</span></div>
                  </>}
                </div>
              ))}
            </div>
            <p className="text-xs text-white/50">Skor indikator dari EMA, DI, RSI, dan perubahan harga candle tertutup. Volatilitas membandingkan ATR 7 dengan ATR 40.</p>
          </section>
        )}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
          <section aria-labelledby="mapping-chart-title" className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="mapping-chart-title" className="text-sm font-bold">Chart XAU/USD · TradingView</h2>
              <div role="group" aria-label="Timeframe chart" className="flex flex-wrap gap-1 rounded-lg bg-white/[0.04] p-1">
                {chartTimeframes.map(tf => (
                  <button key={tf} type="button" aria-pressed={chartTimeframe === tf} onClick={() => setChartTimeframe(tf)}
                    className={`min-h-8 rounded px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary ${chartTimeframe === tf ? 'bg-primary/15 text-primary' : 'text-white/65 hover:bg-white/10 hover:text-white'}`}>
                    {tf}
                  </button>
                ))}
              </div>
            </div>
            <TradingViewChart symbol="OANDA:XAUUSD" interval={chartIntervals[chartTimeframe]} height="clamp(440px, 72dvh, 820px)" />
          </section>
          <aside id="mapping-zones" aria-labelledby="mapping-zones-title" className="scroll-mt-24 space-y-3 rounded-xl border border-white/[0.08] bg-[#0b1110] p-4">
            <h2 id="mapping-zones-title" className="flex items-center gap-2 text-sm font-bold"><Layers size={16} className="text-primary" /> Zona terdekat</h2>
            <div className="flex gap-1 rounded-lg bg-black/25 p-1" role="group" aria-label="Filter zona">
              {(['all', 'base', 'flip'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${filter === value ? 'bg-primary/15 text-primary' : 'text-white/55 hover:bg-white/5 hover:text-white'}`}
                onClick={() => { setFilter(value); setSelected(null) }}>{value === 'all' ? 'Gabungan' : value === 'base' ? 'Demand / Supply' : 'RBS / SBR'}</button>)}
            </div>
            {visible.length ? (
              <ul className="space-y-2">
                {visible.map(zone => {
                  const gap = distance(zone.low, zone.high)
                  const active = selected === zone.key
                  return <li key={zone.key}><button type="button" aria-pressed={active}
                    onClick={() => {
                      setSelected(active ? null : zone.key)
                      if (!active) setChartTimeframe(zone.tf)
                    }}
                    className={`w-full rounded-lg border p-3 text-left ${active ? 'border-primary/60 bg-primary/10' : 'border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.07]'}`}>
                    <span className={`block text-xs font-semibold ${zone.kind === 'supply' ? 'text-red-400' : 'text-emerald-400'}`}>{zone.label}{zone.priority && <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-primary">Prioritas tinggi</span>}</span>
                    <span className="mt-1 block text-sm font-bold tabular-nums">{price(zone.low)} – {price(zone.high)}</span>
                    <span className="mt-1 block text-xs text-white/55">{gap === 0 ? 'Di dalam zona' : `${price(gap)} poin ke zona`}</span>
                  </button></li>
                })}
              </ul>
            ) : <p className="text-sm text-white/55">Belum ada zona untuk filter ini.</p>}
            <p className="text-xs leading-relaxed text-white/60">Pilih zona untuk membuka timeframenya. Harga chart berasal dari OANDA di TradingView. Level zona dihitung oleh Datalitiq dan ditampilkan di daftar ini.</p>
          </aside>
        </div>
      </div>
    </main>
  )
}
