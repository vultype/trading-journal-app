'use client'

import Link from 'next/link'
import { Activity, ArrowLeft, Crosshair, Layers, TrendingUp } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { useSubscription } from '@/hooks/useSubscription'
import { computeTF, efficiencyRatio, regimeOf } from '@/lib/terminal-signal'
import { MappingChart } from './chart'
import { mapZones, type Candle } from './zones'

const price = (value: number) => value.toFixed(2)
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

export default function MappingPage() {
  const { loading, userId } = useSubscription()
  const router = useRouter()
  const [candles, setCandles] = useState<Candle[]>([])
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState<'all' | 'supply' | 'demand'>('all')
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    if (!loading && !userId) router.replace('/login?next=%2Fterminal%2Fmapping')
  }, [loading, router, userId])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    async function refresh() {
      try {
        const response = await fetch('/api/terminal/candles?tf=M5', {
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
          setCandles(rows)
          setError(false)
        }
      } catch {
        if (!controller.signal.aborted) setError(true)
      }
    }
    void refresh()
    const interval = setInterval(() => { if (!document.hidden) void refresh() }, 6_000)
    return () => { controller.abort(); clearInterval(interval) }
  }, [userId])

  const zones = useMemo(() => mapZones(candles), [candles])
  const market = useMemo(() => {
    const closed = candles.filter(bar => bar.t + 300_000 <= Date.now())
    if (closed.length < 35) return null
    // computeTF mengabaikan elemen terakhir. Gandakan bar tertutup terakhir sebagai placeholder.
    const technical = computeTF([...closed, closed[closed.length - 1]].map(bar => ({ ...bar, v: 1 })))
    const diSpread = technical.plusDI - technical.minusDI
    const regime = regimeOf({
      bbSqueeze: technical.boll.squeeze, adx: technical.adx, adxTrend: technical.adxTrend,
      trendUp: diSpread >= 0, er: efficiencyRatio(closed.map(bar => bar.c), 14),
      diSpread: Math.abs(diSpread),
    })
    return {
      bias: technical.bias.label,
      trend: Math.abs(diSpread) < 3 ? 'Datar' : diSpread > 0 ? 'Naik' : 'Turun',
      regime: regime.phase === 'trending' ? 'Trending' : 'Ranging',
      adx: technical.adx.toFixed(1),
    }
  }, [candles])
  if (loading || !userId) return <div className="p-6">Memeriksa sesi…</div>
  const last = candles.at(-1)

  const visible = zones.map(zone => ({ ...zone, key: `${zone.kind}:${candles[zone.index]?.t}` }))
    .filter(zone => filter === 'all' || zone.kind === filter)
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
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
              <MappingChart candles={candles} zones={visible} selectedIndex={selectedZone?.index} selectedKind={selectedZone?.kind} />
              <aside className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0b1110] p-4">
                <h2 className="flex items-center gap-2 text-sm font-bold"><Layers size={16} className="text-primary" /> Zona M5</h2>
                <div className="flex gap-1 rounded-lg bg-black/25 p-1" role="group" aria-label="Filter zona">
                  {(['all', 'supply', 'demand'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value}
                    className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${filter === value ? 'bg-primary/15 text-primary' : 'text-white/55 hover:bg-white/5 hover:text-white'}`}
                    onClick={() => { setFilter(value); setSelected(null) }}>{value === 'all' ? 'Semua' : value === 'supply' ? 'Supply' : 'Demand'}</button>)}
                </div>
                {visible.length ? (
                  <ul className="space-y-2">
                    {visible.slice().sort((a, b) => distance(a.low, a.high) - distance(b.low, b.high)).map(zone => {
                      const gap = distance(zone.low, zone.high)
                      const active = selected === zone.key
                      return <li key={zone.key}><button type="button" aria-pressed={active}
                        onClick={() => setSelected(active ? null : zone.key)}
                        className={`w-full rounded-lg border p-3 text-left ${active ? 'border-primary/60 bg-primary/10' : 'border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.07]'}`}>
                        <span className={`block text-xs font-semibold ${zone.kind === 'supply' ? 'text-red-400' : 'text-emerald-400'}`}>{zone.kind === 'supply' ? 'Supply' : 'Demand'}</span>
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
