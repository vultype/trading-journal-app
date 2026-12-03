'use client'

import Link from 'next/link'
import { Activity, ArrowLeft, Crosshair, Layers, TrendingUp } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useSubscription } from '@/hooks/useSubscription'
import { computeTF, efficiencyRatio, regimeOf, terminalVolatility } from '@/lib/terminal-signal'
import { MappingOverallBias } from '@/components/terminal/TradingTerminal'
import { MappingChart } from './chart'
import { mapZones, type Candle } from './zones'

const price = (value: number) => value.toFixed(2)
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

type ContextTF = 'M30' | 'H1'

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
  const regime = regimeOf({
    bbSqueeze: technical.boll.squeeze, adx: technical.adx, adxTrend: technical.adxTrend,
    trendUp: diSpread >= 0, er: efficiencyRatio(closed.map(bar => bar.c), 14),
    diSpread: Math.abs(diSpread),
  })
  const { label: volatility } = terminalVolatility(closed)
  return {
    bias: technical.bias.label,
    trend: bullish >= 62.5 ? 'Naik' : bullish <= 37.5 ? 'Turun' : 'Datar',
    regime: regime.phase === 'trending' ? 'Trending' : 'Ranging',
    adx: technical.adx.toFixed(1),
    bullish, bearish: 100 - bullish, atr: technical.atr,
    volatility,
  }
}

export default function MappingPage() {
  const { loading, userId, isAdmin } = useSubscription()
  const router = useRouter()
  const [candles, setCandles] = useState<Candle[]>([])
  const [context, setContext] = useState<Partial<Record<ContextTF, Candle[]>>>({})
  const [activeTarget, setActiveTarget] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState<'all' | 'supply' | 'demand' | 'rbs'>('all')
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
    const refreshContext = () => { void refresh('M30'); void refresh('H1') }
    void refresh('M5')
    refreshContext()
    const interval = setInterval(() => { if (!document.hidden) void refresh('M5') }, 6_000)
    const contextInterval = setInterval(() => { if (!document.hidden) refreshContext() }, 60_000)
    return () => { controller.abort(); clearInterval(interval); clearInterval(contextInterval) }
  }, [userId])

  const zones = useMemo(() => mapZones(candles), [candles])
  const market = useMemo(() => summarize(candles, 300_000), [candles])
  const higher = useMemo(() => [
    { tf: 'M30', value: summarize(context.M30 ?? [], 1_800_000) },
    { tf: 'H1', value: summarize(context.H1 ?? [], 3_600_000) },
  ], [context])
  if (loading || !userId) return <div className="p-6">Memeriksa sesi…</div>
  const last = candles.at(-1)

  const visible = zones.map(zone => ({ ...zone, key: `${zone.kind}:${candles[zone.index]?.t}` }))
    .filter(zone => filter === 'all' || (zone.rbs ? filter === 'rbs' : zone.kind === filter))
  const selectedZone = visible.find(zone => zone.key === selected)
  const distance = (low: number, high: number) => last ? Math.max(low - last.c, last.c - high, 0) : 0
  const cards = [
    { label: 'Bias M5', value: market?.bias, icon: Crosshair, tone: market?.bias === 'BULLISH' ? 'text-emerald-400' : market?.bias === 'BEARISH' ? 'text-red-400' : 'text-white' },
    { label: 'Tren M5', value: market?.trend, icon: TrendingUp, tone: market?.trend === 'Naik' ? 'text-emerald-400' : market?.trend === 'Turun' ? 'text-red-400' : 'text-white', detail: market && `ADX ${market.adx}` },
    { label: 'Regime M5', value: market?.regime, icon: Activity, tone: market?.regime === 'Ranging' ? 'text-amber-300' : 'text-primary' },
  ]

  return (
    <main className="min-h-screen bg-[#060a09] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#060a09]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/terminal" aria-label="Kembali ke Terminal" className="rounded-lg border border-white/10 p-2 text-white/60 hover:bg-white/10 hover:text-white"><ArrowLeft size={16} /></Link>
            <div><h1 className="text-lg font-bold tracking-tight">Mapping</h1><p className="text-xs text-white/50">XAU/USD · M5</p></div>
          </div>
          {last && <div className="text-right"><p className="text-xl font-bold tabular-nums">{price(last.c)}</p><p className="text-xs text-white/50">Candle {time.format(last.t)} WIB{error ? ' · Data terakhir' : ''}</p></div>}
        </div>
      </header>
      <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-5 sm:px-6">
        {error && <p role="status" className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-300">{last ? 'Koneksi feed terputus. Chart menampilkan data terakhir.' : 'Candle M5 belum tersedia. Mencoba lagi otomatis.'}</p>}
        {!last && !error && <p role="status" className="text-sm text-white/65">Mengambil candle M5…</p>}
        <MappingOverallBias onTarget={setActiveTarget} userId={userId} onFocusZone={(kind, candleTime) => {
          setFilter('all')
          setSelected(`${kind}:${candleTime}`)
          document.getElementById('mapping-chart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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
          <>
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {cards.map(({ label, value, icon: Icon, tone, detail }) => (
                <div key={label} className="rounded-xl border border-white/[0.08] bg-[#0b1110] p-3 sm:p-4">
                  <div className="flex items-center gap-1.5 text-xs text-white/55"><Icon size={14} className={tone} />{label}</div>
                  <div className={`mt-2 text-sm font-bold sm:text-xl ${tone}`}>{value ?? '—'}</div>
                  {detail && <p className="mt-1 text-xs tabular-nums text-white/50">{detail}</p>}
                </div>
              ))}
            </div>
            <section className="space-y-2" aria-label="Tren lintas timeframe">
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
              <p className="text-xs text-white/50">Skor arah dari EMA, DI, RSI, dan momentum candle tertutup. Volatilitas membandingkan ATR 7 dengan ATR 40.</p>
            </section>
            <div id="mapping-chart" className="grid scroll-mt-24 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
              <MappingChart target={activeTarget} candles={candles} zones={visible} selectedIndex={selectedZone?.index} selectedKind={selectedZone?.kind} />
              <aside className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0b1110] p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold"><Layers size={16} className="text-primary" /> Zona M5</h2>
                <div className="flex gap-1 rounded-lg bg-black/25 p-1" role="group" aria-label="Filter zona">
                  {(['all', 'supply', 'demand', 'rbs'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value}
                    className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${filter === value ? 'bg-primary/15 text-primary' : 'text-white/55 hover:bg-white/5 hover:text-white'}`}
                    onClick={() => { setFilter(value); setSelected(null) }}>{value === 'all' ? 'Semua' : value === 'rbs' ? 'RBS' : value === 'supply' ? 'Supply' : 'Demand'}</button>)}
                </div>
                {visible.length ? (
                  <ul className="space-y-2">
                    {visible.slice().sort((a, b) => distance(a.low, a.high) - distance(b.low, b.high)).map(zone => {
                      const gap = distance(zone.low, zone.high)
                      const active = selected === zone.key
                      return <li key={zone.key}><button type="button" aria-pressed={active}
                        onClick={() => setSelected(active ? null : zone.key)}
                        className={`w-full rounded-lg border p-3 text-left ${active ? 'border-primary/60 bg-primary/10' : 'border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.07]'}`}>
                        <span className={`block text-xs font-semibold ${zone.kind === 'supply' ? 'text-red-400' : 'text-emerald-400'}`}>{zone.rbs ? 'RBS · Resistance menjadi support' : zone.kind === 'supply' ? 'Supply' : 'Demand'}{zone.priority && <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-primary">Prioritas tinggi</span>}</span>
                        <span className="mt-1 block text-sm font-bold tabular-nums">{price(zone.low)} – {price(zone.high)}</span>
                        <span className="mt-1 block text-xs text-white/55">{gap === 0 ? 'Di dalam zona' : `${price(gap)} poin ke zona`}</span>
                      </button></li>
                    })}
                  </ul>
                ) : <p className="text-sm text-white/55">Belum ada zona untuk filter ini.</p>}
                <p className="text-xs leading-relaxed text-white/45">Bias, tren, regime, dan zona dihitung dari candle M5 yang sudah tutup.</p>
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
