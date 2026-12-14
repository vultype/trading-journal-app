'use client'

import Link from 'next/link'
import { ArrowLeft, CandlestickChart } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MAP_TFS, TF_MS, type MapTF } from '@/lib/mapping/core'
import { mappingCost } from '@/lib/mapping/cost'
import { buildMappingModel, ZONE_TFS } from '@/lib/mapping/model'
import { zoneStrength, type MapZone } from '@/lib/mapping/zones'
import { usd } from '@/lib/mapping/words'
import { MappingChart, type ChartLayers, type ChartLevel, type ZoneInput } from './chart'
import { useMappingFeed } from './use-mapping-feed'
import { EntryGuideCard } from './guide-card'
import { DailyRangeCard } from './daily-range-card'
import { AlertCenter, authed } from './alert-center'
import { LevelsCard } from './levels-card'
import { FomoCard, fmt, Panel, RegimeCard, StatusDot, wib, ZoneList } from './sections'
import { SummaryCard, WatchZonesCard } from './summary-card'
import { TimeframeMatrix } from './tf-matrix'
import { TerminalTabs } from './terminal-tabs'
import { marketStructure, type Trendline } from '@/lib/mapping/structure'
import { StructureCard } from './structure-card'
import type { StructureLayer } from './structure-primitive'

type ZoneScope = 'relevant' | 'all'
const MANUAL_LINES_KEY = 'mapping-trendlines'
const statusLabel = { fresh: 'Segar', tested: 'Sudah diuji', broken: 'Rusak' } as const

function zoneDetail(zone: MapZone) {
  return `${statusLabel[zone.status]}${zone.touches ? ` (${zone.touches}× sentuh)` : ''} · harga meninggalkan zona ${usd(zone.departureAtr * zone.atr)} · tebal ${usd(zone.high - zone.low)} · batal bila close ${zone.kind === 'demand' ? 'di bawah' : 'di atas'} ${fmt(zone.distal)}`
}

export function MappingView({ isAdmin = false }: { isAdmin?: boolean }) {
  const [chartTf, setChartTf] = useState<MapTF>('M15')
  const [layers, setLayers] = useState<ChartLayers>({ zones: true, ema: true, vwap: false, levels: true, range: true, structure: true, trendline: true })
  const [scope, setScope] = useState<ZoneScope>('relevant')
  const [showBroken, setShowBroken] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [m5Zones, setM5Zones] = useState(false)
  const [manualLines, setManualLines] = useState<Record<string, Trendline[]>>({})
  const [drawing, setDrawing] = useState(false)
  const [draft, setDraft] = useState<{ t: number; price: number } | null>(null)
  const feed = useMappingFeed(true)

  // Jam halaman 10 detik: cukup untuk status "candle tertutup" tanpa render tiap detik.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setNow(Date.now()) }, 10_000)
    return () => clearInterval(id)
  }, [])

  // Saklar zona M5: tersimpan di browser; untuk admin juga di server supaya notifikasi cron mengikutinya.
  useEffect(() => {
    const first = setTimeout(() => {
      setM5Zones(localStorage.getItem('mapping-m5-zones') === '1')
      if (isAdmin) void authed('/api/admin/mapping-settings').then(r => r.json()).then(body => {
        if (body?.ok) { setM5Zones(!!body.m5Zones); localStorage.setItem('mapping-m5-zones', body.m5Zones ? '1' : '0') }
      }).catch(() => null)
    }, 0)
    return () => clearTimeout(first)
  }, [isAdmin])
  const toggleM5 = useCallback(() => {
    const next = !m5Zones
    setM5Zones(next)
    localStorage.setItem('mapping-m5-zones', next ? '1' : '0')
    if (isAdmin) void authed('/api/admin/mapping-settings', { method: 'POST', body: JSON.stringify({ m5Zones: next }) }).catch(() => null)
  }, [m5Zones, isAdmin])

  // Trendline manual disimpan per timeframe di browser (milik pengguna, bukan hasil hitungan).
  useEffect(() => {
    const first = setTimeout(() => {
      try {
        const raw = localStorage.getItem(MANUAL_LINES_KEY)
        if (raw) setManualLines(JSON.parse(raw) as Record<string, Trendline[]>)
      } catch { /* data rusak → abaikan */ }
    }, 0)
    return () => clearTimeout(first)
  }, [])
  // Ref supaya handler klik chart selalu memakai data terbaru tanpa dibuat ulang tiap render.
  const manualLinesRef = useRef(manualLines)
  const barTimesRef = useRef<number[]>([])
  const draftRef = useRef<{ t: number; price: number } | null>(null)
  useEffect(() => { manualLinesRef.current = manualLines }, [manualLines])

  const saveLines = useCallback((next: Record<string, Trendline[]>) => {
    setManualLines(next)
    try { localStorage.setItem(MANUAL_LINES_KEY, JSON.stringify(next)) } catch { /* penyimpanan penuh → abaikan */ }
  }, [])
  const addDrawPoint = useCallback((point: { t: number; price: number }) => {
    // Waktu klik dipaskan ke candle terdekat: garis menempel ke candle dan selalu
    // berada di dalam rentang data, sehingga chart bisa menggambarnya.
    const times = barTimesRef.current
    if (!times.length) return
    const snapped = times.reduce((best, t) => Math.abs(t - point.t) < Math.abs(best - point.t) ? t : best, times[0])
    const current = draftRef.current
    if (!current) {
      draftRef.current = { t: snapped, price: point.price }
      setDraft(draftRef.current)
      return
    }
    if (current.t === snapped) return // klik kedua di candle yang sama: garis tegak, tidak berguna
    const [from, to] = current.t < snapped ? [current, { t: snapped, price: point.price }] : [{ t: snapped, price: point.price }, current]
    const line: Trendline = {
      id: `manual:${Date.now()}`, kind: to.price >= from.price ? 'support' : 'resistance', source: 'manual',
      from, to, touches: 0, broken: false, brokenAt: null,
    }
    saveLines({ ...manualLinesRef.current, [chartTf]: [...(manualLinesRef.current[chartTf] ?? []), line] })
    draftRef.current = null
    setDraft(null)
    setDrawing(false)
  }, [chartTf, saveLines])
  const deleteLine = useCallback((id: string) => {
    saveLines({ ...manualLinesRef.current, [chartTf]: (manualLinesRef.current[chartTf] ?? []).filter(line => line.id !== id) })
  }, [chartTf, saveLines])
  const toggleDraw = useCallback(() => {
    draftRef.current = null
    setDraft(null)
    setDrawing(value => !value)
  }, [])

  const { bars, quote, calendar } = feed
  const model = useMemo(() => buildMappingModel(bars, quote, calendar, now, (quote?.spread ?? 0.2) + (mappingCost ?? 0), { m5Zones }),
    [bars, quote, calendar, now, m5Zones])

  // Zona untuk chart: "relevan" = hasil peringkat; "semua" = semua zona aktif (tanpa tumpang tindih).
  const chartZones = useMemo<ZoneInput[]>(() => {
    const toInput = (zone: MapZone & { label?: string }, strength: number): ZoneInput => ({
      id: zone.id, kind: zone.kind, low: zone.low, high: zone.high, status: zone.status, baseTime: zone.baseTime,
      label: `${zone.label ?? `${zone.kind === 'demand' ? 'Demand' : 'Supply'} ${zone.tf}`}${zone.status === 'broken' ? ' · rusak' : ` · ${strength >= 60 ? 'Kuat' : strength >= 35 ? 'Sedang' : 'Lemah'}`}`,
      detail: zoneDetail(zone),
    })
    let list: ZoneInput[]
    if (scope === 'relevant') list = [...model.ranked, ...model.m5Zones].map(zone => toInput(zone, zone.strength))
    else {
      const active = ZONE_TFS.flatMap(tf => model.zonesByTf[tf] ?? []).filter(zone => zone.status !== 'broken')
        .map(zone => ({ zone, strength: zoneStrength(zone) })).sort((a, b) => b.strength - a.strength)
      const kept: typeof active = []
      for (const item of active) {
        if (kept.some(other => other.zone.kind === item.zone.kind && item.zone.low <= other.zone.high && other.zone.low <= item.zone.high)) continue
        kept.push(item)
        if (kept.length >= 16) break
      }
      list = [...kept.map(item => toInput(item.zone, item.strength)), ...model.m5Zones.map(zone => toInput(zone, zone.strength))]
    }
    if (showBroken) {
      const broken = (model.zonesByTf[chartTf] ?? []).filter(zone => zone.status === 'broken').slice(-8)
      list = [...list, ...broken.map(zone => toInput(zone, 0))]
    }
    return list
  }, [model.ranked, model.m5Zones, model.zonesByTf, scope, showBroken, chartTf])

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
    return out
  }, [model.levels, regimeRange, chartTf])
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

  const chartBars = useMemo(() => bars[chartTf] ?? [], [bars, chartTf])
  const structure = useMemo(() => marketStructure(chartBars, chartTf), [chartBars, chartTf])
  useEffect(() => { barTimesRef.current = chartBars.map(bar => bar.t) }, [chartBars])
  const manual = useMemo(() => manualLines[chartTf] ?? [], [manualLines, chartTf])
  const chartStructure = useMemo<StructureLayer>(() => {
    const sec = (ms: number) => Math.floor(ms / 1000) as never
    return {
      // Dibatasi supaya chart tetap terbaca: hanya struktur terbaru yang digambar.
      swings: (structure?.swings ?? []).filter(swing => swing.label).slice(-10)
        .map(swing => ({ t: sec(swing.t), price: swing.price, type: swing.type, label: swing.label! })),
      breaks: (structure?.events ?? []).slice(-5).map(event => ({
        kind: event.kind, direction: event.direction, price: event.level, from: sec(event.swingAt), to: sec(event.at),
      })),
      lines: [...(structure?.trendlines ?? []), ...manual].map(line => ({
        id: line.id, kind: line.kind, source: line.source, broken: line.broken,
        from: { t: sec(line.from.t), price: line.from.price },
        to: { t: sec(line.to.t), price: line.to.price },
      })),
    }
  }, [structure, manual])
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
        <TerminalTabs active="mapping" isAdmin={isAdmin} />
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
                <button type="button" aria-pressed={m5Zones} onClick={toggleM5}
                  className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors ${m5Zones ? 'border-violet-400/40 bg-violet-400/10 text-violet-200' : 'border-white/10 text-white/45 hover:text-white/80'}`}>Zona M5 {m5Zones ? 'aktif' : 'mati'}</button>
                {([['zones', 'Zona'], ['structure', structure ? 'Struktur (BOS/CHoCH)' : 'Struktur (belum cukup data)'], ['trendline', 'Trendline'], ['range', regimeRange ? 'Range sideways' : 'Range sideways (tidak ada)'], ['ema', 'EMA20'], ['vwap', 'VWAP sesi'], ['levels', 'Level harian']] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={layers[key]} disabled={(key === 'range' && !regimeRange) || (key === 'structure' && !structure)} onClick={() => setLayers(current => ({ ...current, [key]: !current[key] }))}
                    className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${layers[key] ? key === 'range' ? 'border-sky-400/40 bg-sky-400/10 text-sky-200' : key === 'structure' || key === 'trendline' ? 'border-violet-400/40 bg-violet-400/10 text-violet-200' : 'border-primary/40 bg-primary/10 text-primary' : 'border-white/10 text-white/45 hover:text-white/80'}`}>{label}</button>
                ))}
                {(ZONE_TFS.includes(chartTf) || (m5Zones && chartTf === 'M5')) && (
                  <button type="button" aria-pressed={showBroken} onClick={() => setShowBroken(value => !value)}
                    className={`min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors ${showBroken ? 'border-white/30 bg-white/[0.08] text-white/85' : 'border-white/10 text-white/45 hover:text-white/80'}`}>Zona rusak {chartTf}</button>
                )}
              </div>
            </div>
            <div className="-mx-4 mt-3 border-t border-white/[0.05] sm:-mx-5">
              {chartBars.length ? (
                <MappingChart tf={chartTf} bars={chartBars} zones={chartZones} levels={levels} layers={layers} selectedId={selectedId} onSelect={setSelectedId} rangeBox={rangeBox}
                  structure={chartStructure} drawing={drawing} onDrawPoint={addDrawPoint} />
              ) : (
                <div role="status" className="grid h-[420px] place-items-center text-sm text-white/50 sm:h-[520px]">
                  {feed.errors[chartTf] ? `Candle ${chartTf} belum tersedia. Mencoba lagi…` : `Memuat candle ${chartTf}…`}
                </div>
              )}
            </div>
          </Panel>
          <WatchZonesCard model={model} onFocusZone={focusZone} />
          </div>
          <div className="space-y-4">
            <StructureCard tf={chartTf} structure={structure} price={model.price} manual={manual}
              drawing={drawing} draft={draft} onToggleDraw={toggleDraw} onDeleteLine={deleteLine} />
            <ZoneList model={model} selectedId={selectedId} onSelect={focusZone} now={now} />
          </div>
        </div>

        <EntryGuideCard model={model} />

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <RegimeCard model={model} onShowRange={() => {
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
