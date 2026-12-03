'use client'

import Link from 'next/link'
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

  return (
    <main className="min-h-screen bg-[#060a09] px-4 py-7 text-white">
      <div className="mx-auto max-w-6xl space-y-5">
        <Link href="/terminal" className="text-sm text-white/65 hover:text-white">← Terminal</Link>
        <header className="flex flex-wrap items-end justify-between gap-2">
          <h1 className="text-2xl font-bold">Mapping <span className="text-base font-medium text-white/55">XAU/USD · M5</span></h1>
          {last && <p className="text-sm text-white/65">Candle terakhir {time.format(last.t)} WIB · {price(last.c)}</p>}
        </header>
        {error && <p role="status" className="text-sm text-amber-300">{last ? 'Feed sedang terputus. Chart menampilkan data terakhir.' : 'Candle M5 belum tersedia. Mencoba lagi otomatis.'}</p>}
        {!last && !error && <p role="status" className="text-sm text-white/65">Mengambil candle M5…</p>}
        {last && (
          <>
            <div className="grid grid-cols-3 gap-2">
              {[
                ['Bias M5', market?.bias],
                ['Tren M5', market ? `${market.trend} · ADX ${market.adx}` : null],
                ['Regime M5', market?.regime],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-white/10 p-3">
                  <div className="text-xs text-white/55">{label}</div>
                  <div className="mt-1 text-sm font-semibold">{value ?? 'Data belum cukup'}</div>
                </div>
              ))}
            </div>
            <MappingChart candles={candles} zones={zones} />
            {zones.length ? (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {zones.map(zone => <li key={zone.index + zone.kind} className="rounded-lg border border-white/10 p-3">
                  <div className={zone.kind === 'supply' ? 'text-red-400' : 'text-emerald-400'}>{zone.kind === 'supply' ? 'Supply' : 'Demand'}</div>
                  <div className="mt-1 tabular-nums">{price(zone.low)} – {price(zone.high)}</div>
                </li>)}
              </ul>
            ) : <p className="text-sm text-white/65">Belum ada zona yang lolos filter swing pada candle ini.</p>}
            <p className="text-sm text-white/55">Zona dihitung dari swing M5 yang diikuti pergerakan menjauh. Candle yang belum tutup hanya ditampilkan di chart.</p>
          </>
        )}
      </div>
    </main>
  )
}
