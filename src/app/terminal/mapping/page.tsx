'use client'

import Link from 'next/link'
import { Activity, ArrowLeft, CandlestickChart, ChevronDown, ChevronRight, ExternalLink, Flame, Layers, Radio, Send, Waves } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useSubscription } from '@/hooks/useSubscription'
import { computeTF, terminalVolatility } from '@/lib/terminal-signal'
import { m15MarketRegime, momentumDirection } from '@/lib/scalp-market-context'
import { formatXauPips } from '@/lib/xau-pips'
import { MappingOverallBias, type MappingMomentum } from '@/components/terminal/TradingTerminal'
import { MappingChart } from './chart'
import styles from './mapping.module.css'
import { rankedZones, type Candle } from './zones'

const emptyCandles: Candle[] = []
const price = (value: number) => value.toFixed(2)
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

const chartTimeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as const
type ChartTF = typeof chartTimeframes[number]
const contextTimeframes = ['M15', 'M30', 'H1'] as const

type Direction = 'bullish' | 'bearish' | 'neutral'
const directionLabel = { bullish: 'Bullish', bearish: 'Bearish', neutral: 'Netral' } as const

function summarize(candles: Candle[], duration: number) {
  const now = Date.now()
  const closed = candles.filter(bar => bar.t + duration <= now).map(bar => ({ ...bar, v: 1 }))
  if (closed.length < 35) return null
  const last = closed[closed.length - 1]
  if (now - last.t > 2 * duration + 60_000) return null
  const technical = computeTF(closed, duration, now)
  const { label: volatility } = terminalVolatility(closed)
  const structure: Direction = technical.structure.label === 'Uptrend' ? 'bullish' :
    technical.structure.label === 'Downtrend' ? 'bearish' : 'neutral'
  return {
    structure,
    momentum: technical.momentum, typicalMove: technical.atr,
    volatility,
  }
}

function topDownDirection(h1?: Direction, m30?: Direction, m15?: Direction, m5?: Direction) {
  if (!h1 || !m30 || !m15) return { tone: 'neutral', label: 'Menunggu data struktur', detail: 'Perlu candle tertutup H1, M30, dan M15 yang segar.' }
  if (h1 !== 'neutral') {
    if ([m30, m15].some(direction => direction !== 'neutral' && direction !== h1)) {
      return { tone: 'neutral', label: 'Arah campuran', detail: `H1 ${directionLabel[h1]} berlawanan dengan struktur M30 atau M15.` }
    }
    if (m30 !== h1 && m15 !== h1) {
      return { tone: 'neutral', label: 'Belum konfirmasi', detail: `H1 ${directionLabel[h1]}, sementara M30 dan M15 masih netral.` }
    }
  } else if (m30 === 'neutral' || m15 !== m30) {
    return { tone: 'neutral', label: 'Belum ada arah dominan', detail: 'H1 netral dan M30 serta M15 belum searah.' }
  }

  const tone = h1 === 'neutral' ? m30 : h1
  const execution = !m5 ? 'Data M5 belum segar.' : m5 === tone ? 'Momentum M5 searah.' :
    m5 === 'neutral' ? 'Momentum M5 netral.' : 'Momentum M5 berlawanan dengan arah struktur dominan.'
  return {
    tone,
    label: `${directionLabel[tone]} dominan`,
    detail: (h1 === 'neutral' ? 'H1 netral, M30 dan M15 searah. ' :
      `H1 searah dengan ${[m30 === tone ? 'M30' : '', m15 === tone ? 'M15' : ''].filter(Boolean).join(' dan ')}. `) + execution,
  }
}

export default function MappingPage() {
  const { loading, userId, isAdmin } = useSubscription()
  const router = useRouter()
  const [feeds, setFeeds] = useState<Partial<Record<ChartTF, Candle[]>>>({})
  const [showEma, setShowEma] = useState(true)
  const [showChannel, setShowChannel] = useState(false)
  const [chartTimeframe, setChartTimeframe] = useState<ChartTF>('M5')
  const [now, setNow] = useState(Date.now)
  const [dashboardM5, setDashboardM5] = useState<MappingMomentum | null>(null)
  const [activeTarget, setActiveTarget] = useState<number | null>(null)
  const [errors, setErrors] = useState<Partial<Record<ChartTF, boolean>>>({})
  const [filter, setFilter] = useState<'nearest' | 'all' | 'base' | 'flip'>('nearest')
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
    const pending = new Set<ChartTF>()
    async function refresh(tf: ChartTF) {
      if (pending.has(tf)) return
      pending.add(tf)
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
        const rows = [...byTime.values()].sort((a, b) => a.t - b.t)
        if (rows.length < 20) throw new Error('Candle belum cukup')
        if (!controller.signal.aborted) {
          setFeeds(previous => ({ ...previous, [tf]: rows }))
          setErrors(previous => previous[tf] ? { ...previous, [tf]: false } : previous)
        }
      } catch {
        if (!controller.signal.aborted) setErrors(previous => ({ ...previous, [tf]: true }))
      } finally {
        pending.delete(tf)
      }
    }
    const refreshContext = () => { void refresh('M30'); void refresh('H1') }
    const selectedNeedsFeed = chartTimeframe !== 'M5' && !contextTimeframes.some(tf => tf === chartTimeframe)
    const refreshFast = () => {
      void refresh('M5')
      if (selectedNeedsFeed && chartTimeframe === 'M1') void refresh('M1')
    }
    const refreshSlow = () => {
      refreshContext()
      if (selectedNeedsFeed && chartTimeframe !== 'M1') void refresh(chartTimeframe)
    }
    refreshFast()
    void refresh('M15')
    refreshSlow()
    const interval = setInterval(() => {
      if (document.hidden) return
      setNow(Date.now())
      refreshFast()
    }, 6_000)
    const regimeInterval = setInterval(() => { if (!document.hidden) void refresh('M15') }, 15_000)
    const resume = () => {
      if (document.hidden) return
      setNow(Date.now())
      refreshFast()
      void refresh('M15')
    }
    document.addEventListener('visibilitychange', resume)
    const contextInterval = setInterval(() => { if (!document.hidden) refreshSlow() }, 60_000)
    return () => {
      controller.abort()
      clearInterval(interval)
      clearInterval(regimeInterval)
      clearInterval(contextInterval)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [userId, chartTimeframe])

  const candles = feeds.M5 ?? emptyCandles
  const chartCandles = feeds[chartTimeframe] ?? emptyCandles
  const zones = useMemo(() => rankedZones(feeds, candles.at(-1)?.c ?? 0), [candles, feeds])
  const m5 = useMemo(() => summarize(candles, 300_000), [candles])
  const m15 = useMemo(() => summarize(feeds.M15 ?? emptyCandles, 900_000), [feeds.M15])
  const m30 = useMemo(() => summarize(feeds.M30 ?? emptyCandles, 1_800_000), [feeds.M30])
  const h1 = useMemo(() => summarize(feeds.H1 ?? emptyCandles, 3_600_000), [feeds.H1])
  const m5Direction = dashboardM5 ? momentumDirection(dashboardM5.score) : null
  const topDown = topDownDirection(h1?.structure, m30?.structure, m15?.structure,
    m5Direction === 'BULLISH' ? 'bullish' : m5Direction === 'BEARISH' ? 'bearish' : m5Direction === 'NETRAL' ? 'neutral' : undefined)
  const regimeCandles = feeds.M15 ?? emptyCandles
  const m15Close = now - now % 900_000
  const m15Frame = useMemo(() => computeTF(regimeCandles.map(bar => ({ ...bar, v: 1 })), 900_000, m15Close), [regimeCandles, m15Close])
  const marketRegime = useMemo(() => m15MarketRegime(m15Frame, now), [m15Frame, now])
  const sidewaysHold = marketRegime?.status === 'sideways'
  const marketTone = sidewaysHold || marketRegime?.status === 'transition' ? 'neutral' : topDown.tone
  const openM15Chart = () => {
    setChartTimeframe('M15')
    document.getElementById('mapping-chart')?.scrollIntoView({ block: 'start' })
  }
  if (loading || !userId) return <div className="p-6">Memeriksa sesi…</div>
  const last = candles.at(-1)
  const error = errors.M5

  const distance = (low: number, high: number) => last ? Math.max(low - last.c, last.c - high, 0) : 0
  const visible = filter === 'nearest' ? [...zones].sort((a, b) => distance(a.low, a.high) - distance(b.low, b.high))
    .filter((zone, index, ordered) => ordered.findIndex(item => item.kind === zone.kind) === index)
    : zones.filter(zone => filter === 'all' || (zone.flip ? filter === 'flip' : filter === 'base'))

  return (
    <main data-market-tone={marketTone} className={`min-h-dvh text-white motion-safe:scroll-smooth ${styles.shell}`}>
      <header className="sticky top-0 z-20 border-b border-emerald-200/10 bg-[#0a110e]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-4 px-4 py-3 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/terminal" aria-label="Kembali ke Terminal" className={`${styles.control} grid size-11 shrink-0 place-items-center rounded-xl border border-white/15 text-white/75 hover:bg-white/10 hover:text-white`}><ArrowLeft size={17} aria-hidden="true" /></Link>
            <div>
              <p className="text-xs font-medium text-emerald-200/75">Terminal Datalitiq</p>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Mapping</h1>
            </div>
          </div>
          {last && <div className="shrink-0 text-right">
            <p className="flex items-baseline justify-end gap-2"><span className="hidden text-xs font-medium text-white/65 sm:inline">XAU/USD</span><span className="text-xl font-semibold tabular-nums sm:text-2xl">{price(last.c)}</span></p>
            <p className={`text-xs tabular-nums ${error ? 'text-amber-200' : 'text-white/65'}`}>M5 · {time.format(last.t)} WIB{error ? ' · Data terakhir' : ''}</p>
          </div>}
        </div>
      </header>
      <div className="mx-auto max-w-[1500px] space-y-5 px-4 py-5 sm:px-7 sm:py-7">
        <nav aria-label="Navigasi Mapping" className="flex flex-wrap items-center gap-2">
          {([
            ['#mapping-setup', 'Setup', Activity],
            ['#mapping-regime', 'Regime', Waves],
            ['#mapping-fomo', 'FOMO', Flame],
            ['#mapping-chart', 'Chart', CandlestickChart],
            ['#mapping-zones', 'Zona', Layers],
          ] as const).map(([href, label, Icon]) => <a key={href} href={href}
            className={`${styles.control} inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-sm font-medium text-white/85 hover:border-emerald-300/35 hover:bg-emerald-300/10`}>
            <Icon size={15} aria-hidden="true" className="text-emerald-200" />{label}
          </a>)}
        </nav>
        {error && <p role="status" className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-300">{last ? 'Feed Datalitiq terputus. Level zona menampilkan data terakhir.' : 'Candle M5 belum tersedia. Mencoba lagi otomatis.'}</p>}
        {!last && !error && <p role="status" className="text-sm text-white/65">Mengambil candle M5…</p>}
        <div id="mapping-setup" className="scroll-mt-24"><MappingOverallBias zones={zones} onTarget={setActiveTarget} onMomentumM5={setDashboardM5} regimeCandles={regimeCandles} marketRegime={marketRegime} onOpenM15Chart={openM15Chart} onFocusZone={(key) => {
          setFilter('all')
          setSelected(key)
          const zone = zones.find(zone => zone.key === key)
          if (zone) setChartTimeframe(zone.tf)
          document.getElementById('mapping-chart')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'nearest' })
        }} /></div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button type="button" disabled={telegramTest === 'sending'} onClick={sendTelegramTest}
              className={`${styles.control} inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-50`}>
              <Send size={14} aria-hidden="true" />{telegramTest === 'sending' ? 'Mengirim…' : 'Tes Telegram'}
            </button>
            <span role="status">{telegramTest === 'sent' ? 'Pesan demo dikirim.' : telegramTest === 'failed' ? 'Pesan demo gagal dikirim.' : ''}</span>
          </div>
        )}
        {last && (
          <details className={`group rounded-2xl ${styles.panel} ${styles.disclosure}`}>
            <summary className={`${styles.control} flex min-h-12 items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden`}>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="flex items-center gap-2"><Radio size={15} aria-hidden="true" className={styles.marketAccent} /> Indikator lintas timeframe</span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${styles.marketBadge}`}>{sidewaysHold ? 'Sideways M15' : topDown.label}</span>
              </span>
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 motion-safe:transition-transform group-open:rotate-180" />
            </summary>
            <div className={`space-y-3 border-t border-white/10 p-4 ${styles.disclosureBody}`}>
            <div className={`rounded-xl border p-3 ${styles.marketBadge}`}>
              <h3 className="text-sm font-semibold">Struktur top-down · {topDown.label}</h3>
              <p className="mt-1 text-xs leading-relaxed text-white/80">{topDown.detail}{sidewaysHold ? ' Regime M15 saat ini sideways.' : ''}</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {([
                { tf: 'H1', role: 'Konteks utama', value: h1 },
                { tf: 'M30', role: 'Struktur menengah', value: m30 },
                { tf: 'M15', role: 'Struktur intraday', value: m15 },
                { tf: 'M5', role: 'Timing setup', value: m5 },
              ]).map(({ tf, role, value }) => {
                const score = tf === 'M5' ? dashboardM5?.score : value?.momentum
                const momentum = score === undefined ? null : momentumDirection(score)
                const momentumLabel = tf === 'M5' ? dashboardM5?.label :
                  momentum === 'BULLISH' ? 'Bullish' : momentum === 'BEARISH' ? 'Bearish' : momentum === 'NETRAL' ? 'Netral' : null
                const color = momentum === 'BULLISH' ? 'text-emerald-300' : momentum === 'BEARISH' ? 'text-red-300' : 'text-white/75'
                return (
                  <article key={tf} className="min-w-0 rounded-xl border border-white/10 bg-[#0b1110] p-4">
                    <h4 className="text-sm font-semibold">{tf} <span className="ml-1 text-xs font-normal text-white/65">{role}</span></h4>
                    <p className="mt-3 text-xs text-white/65">Momentum</p>
                    <p className={`text-base font-semibold ${color}`}>{momentumLabel ?? 'Data tertunda'}</p>
                    {score !== undefined && <p className="text-xs tabular-nums text-white/65">Skor {score > 0 ? '+' : ''}{score.toFixed(0)}{tf === 'M5' && dashboardM5 ? ` · Tutup ${time.format(dashboardM5.closedAt)} WIB` : ''}</p>}
                    <dl className="mt-3 grid gap-1.5 border-t border-white/10 pt-3 text-xs">
                      <div className="flex justify-between gap-2"><dt className="text-white/65">Struktur harga</dt><dd>{value ? directionLabel[value.structure] : 'Data tertunda'}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-white/65">Volatilitas</dt><dd>{value?.volatility ?? '—'}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-white/65">Rentang rata-rata (ATR)</dt><dd className="tabular-nums">{value ? formatXauPips(value.typicalMove) : '—'}</dd></div>
                    </dl>
                  </article>
                )
              })}
            </div>
            <p className="text-xs text-white/65">Arah dominan memakai struktur H1, M30, dan M15. Momentum M5 membaca dorongan harga pada candle tertutup. XAU/USD · 1 pip = $0,10.</p>
            </div>
          </details>
        )}
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_310px]">
          <section id="mapping-chart" aria-labelledby="mapping-chart-title" className={`min-w-0 scroll-mt-24 space-y-4 rounded-2xl p-3 sm:p-5 ${styles.panel}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="mapping-chart-title" className="flex items-center gap-2 text-base font-semibold"><CandlestickChart size={18} aria-hidden="true" className="text-emerald-200" />Chart Zona XAU/USD</h2>
              <div role="group" aria-label="Timeframe chart" className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-[#0a110e] p-1">
                {chartTimeframes.map(tf => (
                  <button key={tf} type="button" aria-pressed={chartTimeframe === tf} onClick={() => setChartTimeframe(tf)}
                    className={`${styles.control} min-h-11 rounded-lg px-2.5 text-xs font-semibold tabular-nums ${chartTimeframe === tf ? 'bg-emerald-300/15 text-emerald-200' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}>
                    {tf}
                  </button>
                ))}
              </div>
            </div>
            {chartCandles.length > 0 ? (
              <MappingChart overlays={{ showEma, showChannel, setShowEma, setShowChannel, direction: marketRegime?.status, now }} key={chartTimeframe} timeframe={chartTimeframe} target={activeTarget} range={chartTimeframe === 'M15' ? marketRegime?.range ?? null : null} candles={chartCandles} zones={visible} selectedKey={selected ?? undefined} />
            ) : <p role="status" className="grid min-h-[430px] place-items-center rounded-xl border border-white/10 text-sm text-white/65">
              {errors[chartTimeframe] ? `Candle ${chartTimeframe} belum tersedia. Mencoba lagi…` : `Memuat candle ${chartTimeframe}…`}
            </p>}
            {errors[chartTimeframe] && chartCandles.length > 0 && <p role="status" className="text-xs text-amber-300">Menampilkan candle terakhir {chartTimeframe}.</p>}
            <a href="https://www.tradingview.com/chart/?symbol=OANDA%3AXAUUSD" target="_blank" rel="noreferrer" className={`${styles.control} inline-flex min-h-11 items-center gap-2 rounded-md text-xs font-semibold text-emerald-200 hover:underline`}>Riwayat di TradingView <ExternalLink size={14} aria-hidden="true" /></a>
          </section>
          <aside id="mapping-zones" aria-labelledby="mapping-zones-title" className={`scroll-mt-24 space-y-4 rounded-2xl p-4 ${styles.panel}`}>
            <h2 id="mapping-zones-title" className="flex items-center gap-2 text-base font-semibold"><Layers size={17} aria-hidden="true" className="text-emerald-200" /> Zona harga</h2>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/25 p-1" role="group" aria-label="Filter zona">
              {(['nearest', 'all', 'base', 'flip'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value}
                className={`${styles.control} min-h-11 rounded-lg px-2 text-xs font-semibold ${filter === value ? 'bg-emerald-300/15 text-emerald-200' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
                onClick={() => { setFilter(value); setSelected(null) }}>{value === 'nearest' ? 'Terdekat' : value === 'all' ? 'Gabungan' : value === 'base' ? 'Demand / Supply' : 'RBS / SBR'}</button>)}
            </div>
            {visible.length ? (
              <ul className="space-y-2">
                {visible.map(zone => {
                  const gap = distance(zone.low, zone.high)
                  const active = selected === zone.key
                  return <li key={zone.key}><button type="button" aria-pressed={active}
                    onClick={() => {
                      setSelected(active ? null : zone.key)
                      if (!active) {
                      setChartTimeframe(zone.tf)
                      document.getElementById('mapping-chart')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'nearest' })
                    }
                    }}
                    className={`${styles.control} w-full rounded-xl border p-3 text-left ${active ? 'border-emerald-300/60 bg-emerald-300/10' : 'border-white/10 bg-white/[0.035] hover:border-white/25 hover:bg-white/[0.07]'}`}>
                    <span className={`block text-xs font-semibold ${zone.kind === 'supply' ? 'text-red-400' : 'text-emerald-400'}`}>{zone.label}{zone.priority && <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-primary">Prioritas tinggi</span>}</span>
                    <span className="mt-2 flex items-center justify-between gap-2 text-base font-semibold tabular-nums"><span>{price(zone.low)} – {price(zone.high)}</span><ChevronRight size={15} aria-hidden="true" className="shrink-0 text-white/60" /></span>
                    <span className="mt-1 block text-xs text-white/70">{zone.flip
                      ? `Break–retest terkonfirmasi · ${zone.retests ?? 0} uji tambahan`
                      : zone.retests ? `Sudah diuji · ${zone.retests} kali` : 'Fresh · belum diuji ulang'}</span>
                    <span className="mt-1 block text-xs text-white/55">{gap === 0 ? 'Di dalam zona' : `${formatXauPips(gap)} ke zona`}</span>
                  </button></li>
                })}
              </ul>
            ) : <p className="text-sm text-white/55">Belum ada zona untuk filter ini.</p>}
            <p className="text-xs leading-relaxed text-white/60">Pilih zona untuk menyorot kotaknya dan membuka timeframe asal.</p>
          </aside>
        </div>
      </div>
    </main>
  )
}
