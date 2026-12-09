'use client'

import Link from 'next/link'
import { ArrowLeft, CandlestickChart } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MAP_TFS, TF_MS, type MapTF } from '@/lib/mapping/core'
import { mappingCost } from '@/lib/mapping/cost'
import { buildMappingModel, ZONE_TFS } from '@/lib/mapping/model'
import { zoneStrength, type MapZone } from '@/lib/mapping/zones'
import { usd } from '@/lib/mapping/words'
import { MappingChart, type ChartLayers, type ChartLevel, type ZoneInput } from './chart'
import { useMappingFeed } from './use-mapping-feed'
import { EntryGuideCard } from './guide-card'
import { DailyRangeCard } from './daily-range-card'
import { AlertCenter } from './alert-center'
import { LevelsCard } from './levels-card'
import { FomoCard, fmt, Panel, RegimeCard, StatusDot, wib, ZoneList } from './sections'
import { SummaryCard, WatchZonesCard } from './summary-card'
import { TimeframeMatrix } from './tf-matrix'

type ZoneScope = 'relevant' | 'all'
const statusLabel = { fresh: 'Segar', tested: 'Sudah diuji', broken: 'Rusak' } as const

function zoneDetail(zone: MapZone) {
  return `${statusLabel[zone.status]}${zone.touches ? ` (${zone.touches}× sentuh)` : ''} · harga meninggalkan zona ${usd(zone.departureAtr * zone.atr)} · tebal ${usd(zone.high - zone.low)} · batal bila close ${zone.kind === 'demand' ? 'di bawah' : 'di atas'} ${fmt(zone.distal)}`
}

export function MappingView({ isAdmin = false }: { isAdmin?: boolean }) {
  const [chartTf, setChartTf] = useState<MapTF>('M15')
  const [layers, setLayers] = useState<ChartLayers>({ zones: true, ema: true, vwap: false, levels: true, range: true, plan: true })
  const [scope, setScope] = useState<ZoneScope>('relevant')
  const [showBroken, setShowBroken] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [rangeExpanded, setRangeExpanded] = useState(false)
  const feed = useMappingFeed(true)

  // Jam halaman 10 detik: cukup untuk status "candle tertutup" tanpa render tiap detik.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setNow(Date.now()) }, 10_000)
    return () => clearInterval(id)
  }, [])

  const { bars, quote, calendar } = feed
  const model = useMemo(() => buildMappingModel(bars, quote, calendar, now, (quote?.spread ?? 0.2) + (mappingCost ?? 0)),
    [bars, quote, calendar, now])

  // Zona untuk chart: "relevan" = hasil peringkat; "semua" = semua zona aktif (tanpa tumpang tindih).
  const chartZones = useMemo<ZoneInput[]>(() => {
    const toInput = (zone: MapZone, strength: number): ZoneInput => ({
      id: zone.id, kind: zone.kind, low: zone.low, high: zone.high, status: zone.status, baseTime: zone.baseTime,
      label: `${zone.kind === 'demand' ? 'Demand' : 'Supply'} ${zone.tf}${zone.status === 'broken' ? ' · rusak' : ` · ${strength >= 60 ? 'Kuat' : strength >= 35 ? 'Sedang' : 'Lemah'}`}`,
      detail: zoneDetail(zone),
    })
    let list: ZoneInput[]
    if (scope === 'relevant') list = model.ranked.map(zone => toInput(zone, zone.strength))
    else {
      const active = ZONE_TFS.flatMap(tf => model.zonesByTf[tf] ?? []).filter(zone => zone.status !== 'broken')
        .map(zone => ({ zone, strength: zoneStrength(zone) })).sort((a, b) => b.strength - a.strength)
      const kept: typeof active = []
      for (const item of active) {
        if (kept.some(other => other.zone.kind === item.zone.kind && item.zone.low <= other.zone.high && other.zone.low <= item.zone.high)) continue
        kept.push(item)
        if (kept.length >= 16) break
      }
      list = kept.map(item => toInput(item.zone, item.strength))
    }
    if (showBroken) {
      const broken = (model.zonesByTf[chartTf] ?? []).filter(zone => zone.status === 'broken').slice(-8)
      list = [...list, ...broken.map(zone => toInput(zone, 0))]
    }
    return list
  }, [model.ranked, model.zonesByTf, scope, showBroken, chartTf])

  const regimeRange = model.regime?.range ?? null
  const levels = useMemo<ChartLevel[]>(() => {
    const lv = model.levels
    const out: ChartLevel[] = lv ? [
      { price: lv.pdh, title: 'PDH', color: 'rgba(252,165,165,0.7)' },
      { price: lv.pdl, title: 'PDL', color: 'rgba(110,231,183,0.7)' },
      { price: lv.pivot, title: 'Pivot', color: 'rgba(255,255,255,0.45)', dashed: true },
    ] : []
    if (regimeRange && TF_MS[chartTf] <= TF_MS.H1) {
      out.push({ price: regimeRange.high, title: 'Range atas', color: 'rgba(125,211,252,0.85)', dashed: true, group: 'range' })
      out.push({ price: regimeRange.low, title: 'Range bawah', color: 'rgba(125,211,252,0.85)', dashed: true, group: 'range' })
    }
    // Rencana trade: garis Entry / SL / TP. Tebal & penuh saat harga sudah di area, putus-putus bila masih rencana.
    const live = model.touch
    const plan = live?.counter || (live && !model.guide.touch) ? model.guide.scalp?.plan : model.guide.plan ?? model.guide.scalp?.plan
    if (plan) {
      const inArea = !!live
      const tag = plan.counter ? ' scalp' : ''
      out.push({ price: plan.entry, title: `Entry ${plan.side.toUpperCase()}${tag}`, color: 'rgba(255,255,255,0.85)', dashed: !inArea, solid: inArea, group: 'plan' })
      out.push({ price: plan.stop, title: `SL −${plan.stopPips}p`, color: 'rgba(248,113,113,0.95)', dashed: !inArea, solid: inArea, group: 'plan' })
      plan.targets.forEach((target, i) => out.push({ price: target.price, title: `TP${i + 1} +${target.pips}p`, color: i === 0 ? 'rgba(52,211,153,0.95)' : 'rgba(52,211,153,0.6)', dashed: !inArea, solid: inArea, group: 'plan' }))
    }
    return out
  }, [model.levels, model.touch, model.guide, regimeRange, chartTf])
  const rangeBox = useMemo(() => regimeRange && model.regime && TF_MS[chartTf] <= TF_MS.H1
    ? { low: regimeRange.low, high: regimeRange.high, start: model.regime.closedAt - 12 * TF_MS.M15 } : null, [regimeRange, model.regime, chartTf])

  const ranked = model.ranked
  const focusZone = useCallback((id: string | null) => {
    setSelectedId(id)
    if (!id) return
    if (!ranked.some(zone => zone.id === id)) setScope('all')
    document.getElementById('mapping-chart')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start',
    })
  }, [ranked])

  const chartBars = bars[chartTf] ?? []
  const feedState = model.marketClosed ? 'closed' : feed.quoteError && !model.quoteFresh ? 'error' : model.fresh ? 'live' : 'delayed'
  const change = quote?.changePct ?? null

  return (
    <main className="min-h-dvh bg-[#060a09] text-white">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#060a09]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/terminal" aria-label="Kembali ke Terminal" className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white">
              <ArrowLeft size={16} aria-hidden="true" />
            </Link>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-white/45">Terminal Datalitiq</p>
              <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Mapping XAU/USD</h1>
            </div>
          </div>
          <div className="flex items-center gap-4 text-right">
            <div className="hidden sm:block"><StatusDot state={feedState} /></div>
            {model.price !== null && (
              <div>
                <p className="flex items-baseline justify-end gap-2">
                  {change !== null && <span className={`text-xs font-semibold tabular-nums ${change >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>}
                  <span className="text-xl font-semibold tabular-nums sm:text-2xl">{fmt(model.price)}</span>
                </p>
                <p className="text-[11px] tabular-nums text-white/45">
                  {quote?.spread !== null && quote?.spread !== undefined ? `Spread ${fmt(quote.spread)} · ` : ''}
                  {quote?.timestamp ? wib(quote.timestamp) : model.priceSource === 'candle' ? 'dari candle M5' : ''}
                </p>
                <div className="mt-0.5 sm:hidden"><StatusDot state={feedState} /></div>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 sm:py-6">
        {feedState === 'error' && <p role="status" className="rounded-xl border border-red-400/25 bg-red-400/[0.06] px-4 py-3 text-sm text-red-200">Feed harga terputus. Angka di bawah memakai data terakhir dan dicoba ulang otomatis.</p>}
        {model.staleTfs.length > 0 && feedState !== 'closed' && <p role="status" className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3 text-sm text-amber-200">Candle {model.staleTfs.join(', ')} belum segar. Kesimpulan ditahan sampai data pulih.</p>}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <SummaryCard model={model} />
          <LevelsCard model={model} now={now} />
        </div>

        <TimeframeMatrix model={model} bars={bars} />

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
          <Panel id="mapping-chart" title="Chart zona" icon={CandlestickChart} className="min-w-0" guide="chart"
            right={<span className="text-[11px] text-white/40">Arahkan / klik kotak zona untuk detail</span>}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div role="group" aria-label="Timeframe chart" className="flex flex-wrap gap-0.5 rounded-xl border border-white/[0.07] bg-black/30 p-0.5">
                  {MAP_TFS.map(tf => (
                    <button key={tf} type="button" aria-pressed={chartTf === tf} onClick={() => setChartTf(tf)}
                      className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold tabular-nums transition-colors ${chartTf === tf ? 'bg-primary/15 text-primary' : 'text-white/55 hover:bg-white/[0.06] hover:text-white'}`}>{tf}</button>
                  ))}
                </div>
                <div role="group" aria-label="Lingkup zona" className="flex gap-0.5 rounded-xl border border-white/[0.07] bg-black/30 p-0.5">
                  {([['relevant', 'Zona relevan'], ['all', 'Semua aktif']] as const).map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)}
                      className={`min-h-9 rounded-lg px-2.5 text-xs font-semibold transition-colors ${scope === value ? 'bg-white/[0.1] text-white' : 'text-white/55 hover:text-white'}`}>{label}</button>
                  ))}
                </div>
              </div>
              <div role="group" aria-label="Layer chart" className="flex flex-wrap gap-1.5">
                {([['zones', 'Zona'], ['plan', model.guide.plan || model.guide.scalp ? 'Entry · SL · TP' : 'Entry · SL · TP (belum ada)'], ['range', regimeRange ? 'Range sideways' : 'Range sideways (tidak ada)'], ['ema', 'EMA20'], ['vwap', 'VWAP sesi'], ['levels', 'Level harian']] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={layers[key]} disabled={(key === 'range' && !regimeRange) || (key === 'plan' && !model.guide.plan && !model.guide.scalp)} onClick={() => setLayers(current => ({ ...current, [key]: !current[key] }))}
                    className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${layers[key] ? key === 'range' ? 'border-sky-400/40 bg-sky-400/10 text-sky-200' : key === 'plan' ? 'border-amber-400/40 bg-amber-400/10 text-amber-200' : 'border-primary/40 bg-primary/10 text-primary' : 'border-white/10 text-white/45 hover:text-white/80'}`}>{label}</button>
                ))}
                {ZONE_TFS.includes(chartTf) && (
                  <button type="button" aria-pressed={showBroken} onClick={() => setShowBroken(value => !value)}
                    className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors ${showBroken ? 'border-white/30 bg-white/[0.08] text-white/85' : 'border-white/10 text-white/45 hover:text-white/80'}`}>Zona rusak {chartTf}</button>
                )}
              </div>
            </div>
            <div className="-mx-4 mt-3 border-t border-white/[0.05] sm:-mx-5">
              {chartBars.length ? (
                <MappingChart tf={chartTf} bars={chartBars} zones={chartZones} levels={levels} layers={layers} selectedId={selectedId} onSelect={setSelectedId} rangeBox={rangeBox} />
              ) : (
                <div role="status" className="grid h-[420px] place-items-center text-sm text-white/50 sm:h-[520px]">
                  {feed.errors[chartTf] ? `Candle ${chartTf} belum tersedia. Mencoba lagi…` : `Memuat candle ${chartTf}…`}
                </div>
              )}
            </div>
            <p className="mt-2 text-[11px] text-white/40">
              Hijau = demand (calon buy), merah = supply (calon sell), biru putus-putus = range sideways. Garis Entry/SL/TP: tebal saat harga sudah di area, putus-putus bila masih rencana.
              {feed.errors[chartTf] && chartBars.length > 0 ? ' · Menampilkan candle terakhir.' : ''}
            </p>
          </Panel>
          <WatchZonesCard model={model} onFocusZone={focusZone} />
          </div>
          <ZoneList model={model} selectedId={selectedId} onSelect={focusZone} now={now} />
        </div>

        <EntryGuideCard model={model} />

        <div className={`grid items-start gap-4 ${rangeExpanded ? '' : 'lg:grid-cols-2'}`}>
          <RegimeCard model={model} m15={bars.M15 ?? []} expanded={rangeExpanded} onToggleExpand={() => setRangeExpanded(value => !value)} onShowRange={() => {
            setChartTf('M15')
            setLayers(current => ({ ...current, range: true }))
            document.getElementById('mapping-chart')?.scrollIntoView({ block: 'start' })
          }} />
          <FomoCard model={model} />
        </div>

        <DailyRangeCard d1={bars.D1 ?? []} m15={bars.M15 ?? []} price={model.price} now={now} />

        {isAdmin && <AlertCenter now={now} />}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4 text-[11px] text-white/40">
          <p>
            Sumber harga: {quote?.source === 'Twelve Data' ? 'Twelve Data (cadangan)' : 'biquote.io'} · candle {MAP_TFS.filter(tf => bars[tf]).map(tf => `${tf} ${bars[tf]!.length}`).join(', ')} · XAU/USD 1 pip = $0,10
          </p>
        </footer>
      </div>
    </main>
  )
}
