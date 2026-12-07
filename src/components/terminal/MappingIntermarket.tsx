'use client'

import { useEffect, useMemo, useState } from 'react'
import type { MacroHistoryPoint } from '@/lib/fred'
import { goldDailyObservations, intermarketSeries, mappingIntermarket, type IntermarketKey } from '@/lib/mapping-intermarket'
import styles from '@/app/terminal/mapping/mapping.module.css'

type History = { gold: {t: number; c: number}[]; assets: Partial<Record<IntermarketKey, MacroHistoryPoint[]>> }

export function useMappingIntermarket(now: number) {
  const [history, setHistory] = useState<History>()
  useEffect(() => {
    const controller = new AbortController()
    async function read(url: string) {
      const response = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]) })
      if (!response.ok) throw new Error('Feed intermarket tidak tersedia')
      const result = await response.json()
      if (!Array.isArray(result)) throw new Error('Feed intermarket tidak valid')
      return result
    }
    async function refresh() {
      const [gold, ...series] = await Promise.allSettled([
        read('/api/terminal/candles?tf=D1'),
        ...intermarketSeries.map(({ key }) => read(`/api/terminal/macro-history?key=${key}&limit=60`)),
      ])
      if (controller.signal.aborted) return
      setHistory(previous => ({
        gold: gold.status === 'fulfilled' ? gold.value : previous?.gold ?? [],
        assets: { ...previous?.assets, ...Object.fromEntries(intermarketSeries.flatMap(({ key }, i) =>
          series[i].status === 'fulfilled' ? [[key, series[i].value]] : [])) },
      }))
    }
    void refresh()
    const interval = setInterval(refresh, 30*60_000)
    return () => { controller.abort(); clearInterval(interval) }
  }, [])
  const day = Math.floor(now / 86_400_000) * 86_400_000
  return useMemo(() => history ? mappingIntermarket(goldDailyObservations(history.gold, day), history.assets, day) : null, [history, day])
}

const decimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2, signDisplay: 'exceptZero' })

export function MappingIntermarket({ data, bias }: { data: ReturnType<typeof useMappingIntermarket>; bias: string }) {
  const score = data?.score ?? null
  const tone = score === null ? undefined : score >= 20 ? 'bullish' : score <= -20 ? 'bearish' : 'neutral'
  const alignment = !tone ? 'Data belum cukup' : tone === 'neutral' ? 'Campuran atau netral' :
    bias === 'NETRAL' ? 'Struktur M15 belum searah' : tone === bias.toLowerCase() ? 'Searah dengan struktur M15' : 'Berlawanan dengan struktur M15'
  return (
    <section className="mt-4 rounded-xl border border-white/10 p-3" aria-label="Intermarket harian">
      <h3 className="text-sm font-semibold">Intermarket harian</h3>
      <p data-direction={tone} className={`mt-1 text-sm font-semibold ${styles.directionText}`}>
        {alignment}{score !== null && ` · Skor ${decimal.format(Math.round(score))}`}
      </p>
      {data && <dl className="mt-3 divide-y divide-white/10 text-xs">
        {data.rows.map(row => {
          const direction = row.impact === null ? undefined : row.impact > 0 ? 'bullish' : row.impact < 0 ? 'bearish' : 'neutral'
          return <div key={row.key} className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 py-2.5">
            <dt className="font-semibold">{row.name}<span className="mt-0.5 block font-normal text-white/65">{row.source}{row.date && ` · ${row.date}`}</span></dt>
            <dd data-direction={direction} className={`text-right font-medium tabular-nums ${styles.directionText}`}>
              {row.change === null ? 'Tidak tersedia' : `${decimal.format(row.change)} ${row.unit}`}
              <span className="mt-0.5 block">{direction === 'bullish' ? 'Mendukung emas' : direction === 'bearish' ? 'Menekan emas' : direction === 'neutral' ? 'Netral' : row.date ? 'Data lama atau kurang' : ''}</span>
            </dd>
            <dd className="col-span-2 text-white/70">{row.r === null ? `Korelasi belum tersedia (${row.samples} pasangan)` :
              `Korelasi XAU/USD ${decimal.format(row.r)} · ${row.samples} pasangan · s.d. ${row.through}`}</dd>
          </div>
        })}
      </dl>}
      <p className="mt-2 text-xs leading-relaxed text-white/65">Skor membaca arah perubahan dolar dan yield harian. Korelasi mengukur hubungan historis pada hingga 30 pasangan perubahan harga dan yield dengan tanggal yang sama. Entry tetap mengikuti struktur dan harga XAU/USD.</p>
    </section>
  )
}
