'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { useSubscription } from '@/hooks/useSubscription'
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
    const interval = setInterval(() => { if (!document.hidden) void refresh() }, 30_000)
    return () => { controller.abort(); clearInterval(interval) }
  }, [userId])

  const zones = useMemo(() => mapZones(candles), [candles])
  if (loading || !userId) return <div className="p-6">Memeriksa sesi…</div>

  const last = candles.at(-1)
  const low = Math.min(...candles.map(bar => bar.l))
  const high = Math.max(...candles.map(bar => bar.h))
  const pad = Math.max((high - low) * 0.06, 0.01)
  const y = (p: number) => 18 + (high + pad - p) / (high - low + 2 * pad) * 370
  const step = 850 / Math.max(candles.length, 1)
  const x = (i: number) => 14 + i * step + step / 2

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
            <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0b1110]">
              <svg viewBox="0 0 980 425" className="block w-full min-w-[660px]" role="img" aria-label="Chart candle XAU/USD lima menit dengan zona supply merah dan demand hijau">
                <title>Zona supply dan demand XAU/USD M5</title>
                {Array.from({ length: 6 }, (_, i) => {
                  const p = high + pad - (high - low + 2 * pad) * i / 5
                  return <g key={i}><line x1="14" x2="884" y1={y(p)} y2={y(p)} stroke="#23302e" /><text x="893" y={y(p) + 4} fill="#a5b5b1" fontSize="12">{price(p)}</text></g>
                })}
                {zones.map(zone => {
                  const color = zone.kind === 'supply' ? '#f87171' : '#34d399'
                  return <rect key={zone.index + zone.kind} x={x(zone.index)} y={y(zone.high)} width={884 - x(zone.index)} height={y(zone.low) - y(zone.high)} fill={color} fillOpacity=".19" stroke={color} strokeOpacity=".75">
                    <title>{zone.kind} {price(zone.low)}–{price(zone.high)}</title>
                  </rect>
                })}
                {candles.map((bar, i) => {
                  const color = bar.c >= bar.o ? '#34d399' : '#f87171'
                  return <g key={bar.t}>
                    <line x1={x(i)} x2={x(i)} y1={y(bar.h)} y2={y(bar.l)} stroke={color} />
                    <rect x={x(i) - step * .28} width={step * .56} y={y(Math.max(bar.o, bar.c))} height={Math.max(1, Math.abs(y(bar.o) - y(bar.c)))} fill={color} />
                    {i % 12 === 0 && <text x={x(i)} y="412" fill="#a5b5b1" fontSize="11">{time.format(bar.t)}</text>}
                  </g>
                })}
              </svg>
            </div>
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
