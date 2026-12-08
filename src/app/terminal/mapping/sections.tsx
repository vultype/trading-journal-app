'use client'

// Kartu-kartu halaman Mapping. Gaya mengikuti panel Terminal Datalitiq:
// latar #0b100e, border putih 7%, sudut 2xl, aksen emerald; warna hanya untuk
// arti (hijau = bullish/demand, merah = bearish/supply, amber = peringatan).
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarClock, ChevronDown, Crosshair, Flame, Layers, Maximize2, Minimize2, Minus, Radio, Send, Target, Waves } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { Bar, Direction, MapTF } from '@/lib/mapping/core'
import type { FomoSide } from '@/lib/mapping/fomo'
import type { MappingModel } from '@/lib/mapping/model'
import { regimeLabel, type RegimeState } from '@/lib/mapping/regime'
import type { RankedZone } from '@/lib/mapping/zones'
import { formatXauPips } from '@/lib/xau-pips'
import { move, signedUsd, usd } from '@/lib/mapping/words'
import { STRENGTH_MEANING, strengthWhy } from '@/lib/mapping/zones'
import type { TfRead } from '@/lib/mapping/trend'
import { structureWord } from '@/lib/mapping/trend'
import { DirectionGauge, meterZone } from './meter'
import { MappingChart, type ChartLayers, type ChartLevel, type ZoneInput } from './chart'

export const fmt = (value: number) => value.toFixed(2)
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const dayClock = new Intl.DateTimeFormat('id-ID', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
export const wib = (t: number) => `${clock.format(t)} WIB`

export const TONE = {
  bullish: { text: 'text-emerald-300', soft: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/25', bar: 'bg-emerald-400', hex: '#34d399' },
  bearish: { text: 'text-red-300', soft: 'bg-red-400/10 text-red-300 ring-red-400/25', bar: 'bg-red-400', hex: '#f87171' },
  neutral: { text: 'text-white/75', soft: 'bg-white/[0.06] text-white/70 ring-white/10', bar: 'bg-white/40', hex: '#a3a3a3' },
  warning: { text: 'text-amber-300', soft: 'bg-amber-400/10 text-amber-300 ring-amber-400/25', bar: 'bg-amber-400', hex: '#fbbf24' },
} as const
const dirWord: Record<Direction, string> = { bullish: 'Bullish', bearish: 'Bearish', neutral: 'Netral' }
const regimeTone = (state: RegimeState | null | undefined) => state === 'bullish' ? TONE.bullish : state === 'bearish' ? TONE.bearish : state === 'sideways' ? TONE.warning : TONE.neutral

export function Panel({ title, icon: Icon, right, children, className = '', id, info }: { title: string; icon: React.ElementType; right?: ReactNode; children: ReactNode; className?: string; id?: string; info?: string }) {
  return (
    <section id={id} aria-label={title}
      className={`scroll-mt-24 rounded-2xl border border-white/[0.07] bg-[#0b100e] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-5 ${className}`}
      style={{ backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.025), transparent 120px)' }}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-white/85">
          <Icon size={14} aria-hidden="true" className="text-primary/80" /> {title}
          {info && <Hint text={info} />}
        </h2>
        {right}
      </header>
      {children}
    </section>
  )
}

export function Hint({ text }: { text: string }) {
  return (
    <span tabIndex={0} className="group relative inline-flex size-4 cursor-help items-center justify-center rounded-full bg-white/10 text-[10px] font-semibold text-white/60 outline-none hover:bg-primary/25 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/60">
      ?
      <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-30 mt-1.5 w-60 -translate-x-1/2 rounded-lg border border-white/10 bg-black/95 p-2.5 text-[11px] font-normal leading-relaxed text-white/80 opacity-0 shadow-xl transition-opacity group-hover:opacity-100 group-focus:opacity-100">
        {text}
      </span>
    </span>
  )
}

function Chip({ label, value, tone, sub }: { label: string; value: string; tone: { soft: string }; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
      <p className="text-[11px] text-white/50">{label}</p>
      <p className={`mt-1 inline-flex max-w-full items-center rounded-md px-1.5 py-0.5 text-[13px] font-semibold ring-1 ring-inset ${tone.soft}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] leading-snug text-white/55">{sub}</p>}
    </div>
  )
}

const fomoTone = (side: FomoSide | null | undefined) => !side ? TONE.neutral : side.level === 'Tinggi' ? TONE.warning : side.level === 'Sedang' ? TONE.neutral : TONE.bullish
const zoneAway = (zone: RankedZone) => zone.distance === 0 ? 'Harga di dalam zona' : `${move(zone.distance)} dari harga`

/** Hitung TF naik/turun/datar untuk kalimat keselarasan yang mudah dibaca. */
function tfCounts(model: MappingModel) {
  const up = model.reads.filter(read => read.direction === 'bullish')
  const down = model.reads.filter(read => read.direction === 'bearish')
  const flat = model.reads.length - up.length - down.length
  const total = model.reads.length
  const label = !total ? 'Menunggu data' : up.length >= total * 0.6 ? 'Mayoritas naik' : down.length >= total * 0.6 ? 'Mayoritas turun' : 'Campur — belum kompak'
  return { up, down, flat, total, label }
}

// ───────────────────────── Ringkasan ─────────────────────────
export function SummaryCard({ model, onFocusZone }: { model: MappingModel; onFocusZone: (id: string) => void }) {
  const { summary, bias, regime, fomo, meter, touch } = model
  const tone = TONE[summary.tone]
  const DirIcon = summary.tone === 'bullish' ? ArrowUpRight : summary.tone === 'bearish' ? ArrowDownRight : summary.tone === 'warning' ? AlertTriangle : Minus
  const side = regime?.state === 'bullish' || regime?.state === 'bearish' ? regime.state : bias.direction
  const fomoSide = side === 'bearish' ? fomo?.sell : fomo?.buy
  const counts = tfCounts(model)
  const zone = meterZone(meter)
  const regimeDir = regime?.state === 'bullish' || regime?.state === 'bearish' ? regime.state : null
  const contextSub = bias.direction === 'neutral' ? 'Belum ada arah besar yang jelas'
    : !regimeDir ? `Arah besar ${bias.direction === 'bullish' ? 'naik' : 'turun'}; M15 belum trending`
      : regimeDir === bias.direction ? 'Searah dengan M15 ✓' : 'Berlawanan dengan M15 — target pendek'
  return (
    <section aria-label="Kesimpulan market" className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b100e] p-5 sm:p-6"
      style={{ backgroundImage: `radial-gradient(120% 90% at 0% 0%, ${tone.hex}1f, transparent 55%)`, boxShadow: `inset 0 1px 0 0 ${tone.hex}55` }}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-white/45">
            <Target size={12} aria-hidden="true" /> Kesimpulan untuk scalping
          </p>
          <h2 role="status" className={`mt-2 flex items-start gap-2 text-2xl font-semibold leading-tight tracking-tight sm:text-[28px] ${tone.text}`}>
            <DirIcon size={26} aria-hidden="true" className="mt-0.5 shrink-0" />{summary.headline}
          </h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-white/80">{summary.action}</p>
          {touch && (
            <p className={`mt-3 inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 ring-inset ${TONE[touch.direction].soft}`}>
              <Send size={12} aria-hidden="true" /> Harga menyentuh zona {touch.direction === 'bullish' ? 'buy' : 'sell'} searah — notifikasi Telegram dikirim
            </p>
          )}
        </div>
        <div className="flex flex-col items-center text-center">
          <div className="w-[210px] max-w-full"><DirectionGauge score={meter} /></div>
          <p className="-mt-1 text-sm font-semibold" style={{ color: zone.color }}>{zone.name} <span className="tabular-nums text-white/45">({meter > 0 ? '+' : ''}{meter})</span></p>
          <p className="mt-1 text-[11px] leading-snug text-white/45">Arah gabungan: kondisi M15 (60%) + {counts.total} timeframe (40%)</p>
        </div>
      </div>

      {summary.watch.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-[11px] font-semibold text-white/55">Zona yang dipantau</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {summary.watch.map(item => {
              const demand = item.zone.kind === 'demand'
              return (
                <button key={item.zone.id} type="button" onClick={() => onFocusZone(item.zone.id)}
                  className={`group flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${demand ? 'border-emerald-400/25 bg-emerald-400/[0.05] hover:bg-emerald-400/[0.1]' : 'border-red-400/25 bg-red-400/[0.05] hover:bg-red-400/[0.1]'}`}>
                  <span className="min-w-0">
                    <span className={`block text-[11px] font-semibold ${demand ? 'text-emerald-300' : 'text-red-300'}`}>{item.role} · {item.zone.label}</span>
                    <span className="block text-[15px] font-semibold tabular-nums text-white">{fmt(item.zone.low)} – {fmt(item.zone.high)}</span>
                    <span className="block text-[11px] text-white/55">{zoneAway(item.zone)} · {item.zone.strengthLabel.toLowerCase()} · batal bila close {demand ? '<' : '>'} {fmt(item.zone.distal)}</span>
                  </span>
                  <Crosshair size={16} aria-hidden="true" className="shrink-0 text-white/40 group-hover:text-primary" />
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Chip label="Arah besar (D1 + H4)" value={dirWord[bias.direction]} tone={TONE[bias.direction]} sub={contextSub} />
        <Chip label="Kondisi M15" value={regime ? regimeLabel[regime.state] : 'Menunggu'} tone={regimeTone(regime?.state)}
          sub={regime ? `Sejak ${wib(regime.since + 900_000)} · yakin ${regime.confidence}%` : undefined} />
        <Chip label={`Risiko mengejar ${side === 'bearish' ? 'sell' : 'buy'}`} value={fomoSide ? fomoSide.verdict : '—'} tone={fomoTone(fomoSide)}
          sub={fomoSide ? fomoSide.explain : 'Menunggu candle M5/M15'} />
        <Chip label={`Keselarasan ${counts.total} timeframe`} value={counts.label}
          tone={counts.label === 'Mayoritas naik' ? TONE.bullish : counts.label === 'Mayoritas turun' ? TONE.bearish : TONE.neutral}
          sub={`${counts.up.length} naik · ${counts.down.length} turun · ${counts.flat} datar`} />
      </div>
      {summary.reasons.length > 0 && (
        <details className="group mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02]">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-white/70 hover:text-white [&::-webkit-details-marker]:hidden">
            Kenapa kesimpulan ini? <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </summary>
          <ul className="space-y-1.5 border-t border-white/[0.06] px-3 py-3 text-xs leading-relaxed text-white/70">
            {summary.reasons.map(reason => <li key={reason} className="flex gap-2"><span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-white/40" />{reason}</li>)}
          </ul>
        </details>
      )}
    </section>
  )
}

// ───────────────────────── Level kunci & news ─────────────────────────
type LevelRow = { key: string; name: string; meaning: string; value: number; kind: 'res' | 'mid' | 'sup' }

export function LevelsCard({ model, now }: { model: MappingModel; now: number }) {
  const { levels, price, nextNews, news } = model
  const rows: LevelRow[] = levels ? [
    { key: 'pdh', name: 'High kemarin', meaning: 'Puncak kemarin — sering jadi resisten', value: levels.pdh, kind: 'res' },
    { key: 'r1', name: 'R1', meaning: 'Resisten / target atas hari ini', value: levels.r1, kind: 'res' },
    { key: 'pivot', name: 'Pivot', meaning: 'Garis tengah hari ini', value: levels.pivot, kind: 'mid' },
    { key: 'pdc', name: 'Close kemarin', meaning: 'Harga penutupan kemarin', value: levels.pdc, kind: 'mid' },
    { key: 's1', name: 'S1', meaning: 'Support / target bawah hari ini', value: levels.s1, kind: 'sup' },
    { key: 'pdl', name: 'Low kemarin', meaning: 'Dasar kemarin — sering jadi support', value: levels.pdl, kind: 'sup' },
  ] : []
  const sorted = [...rows].sort((a, b) => b.value - a.value)
  const above = price ? sorted.filter(row => row.value > price) : []
  const below = price ? sorted.filter(row => row.value <= price) : []
  const nearUp = above.at(-1) ?? null, nearDown = below[0] ?? null
  const rangeReady = levels && Number.isFinite(levels.todayHigh) && Number.isFinite(levels.todayLow) && levels.todayHigh > levels.todayLow && price
  const rangePos = rangeReady ? Math.min(100, Math.max(0, (price! - levels!.todayLow) / (levels!.todayHigh - levels!.todayLow) * 100)) : null
  const minutes = nextNews ? Math.round((nextNews.time - now) / 60_000) : null
  const lean = levels && price ? (price > levels.pivot ? 'bullish' : 'bearish') : null
  const color = (kind: LevelRow['kind']) => kind === 'res' ? 'text-red-300' : kind === 'sup' ? 'text-emerald-300' : 'text-white/80'
  return (
    <Panel title="Level kunci hari ini" icon={Layers}
      info="Dihitung dari candle harian kemarin. Level di atas harga = calon resisten (tempat harga bisa tertahan turun), di bawah harga = calon support (tempat harga bisa memantul). Pivot = (High + Low + Close kemarin) / 3.">
      {levels && price ? (
        <>
          <div className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed ring-1 ring-inset ${lean === 'bullish' ? TONE.bullish.soft : TONE.bearish.soft}`}>
            <p className="font-semibold">Harga {lean === 'bullish' ? 'di atas' : 'di bawah'} Pivot → hari ini condong {lean === 'bullish' ? 'naik (buyer unggul)' : 'turun (seller unggul)'}</p>
            <p className="mt-0.5 text-white/70">
              {nearUp ? <>Resisten terdekat <b className="tabular-nums text-red-200">{nearUp.name} {fmt(nearUp.value)}</b> ({usd(nearUp.value - price)} lagi)</> : 'Harga di atas semua level kemarin'}
              {' · '}
              {nearDown ? <>support terdekat <b className="tabular-nums text-emerald-200">{nearDown.name} {fmt(nearDown.value)}</b> ({usd(price - nearDown.value)} di bawah)</> : 'harga di bawah semua level kemarin'}
            </p>
          </div>
          <ul className="mt-3 space-y-0.5 text-[13px]">
            {above.map(row => <LevelLine key={row.key} row={row} price={price} color={color(row.kind)} near={row === nearUp} />)}
            <li><PriceMarker price={price} /></li>
            {below.map(row => <LevelLine key={row.key} row={row} price={price} color={color(row.kind)} near={row === nearDown} />)}
          </ul>
        </>
      ) : <p className="text-sm text-white/50">Menunggu candle D1…</p>}
      {rangePos !== null && levels && (
        <div className="mt-4">
          <p className="mb-1 text-[11px] font-semibold text-white/55">Posisi harga di gerakan hari ini</p>
          <div className="flex justify-between text-[11px] tabular-nums text-white/45"><span>Low {fmt(levels.todayLow)}</span><span>High {fmt(levels.todayHigh)}</span></div>
          <div className="relative mt-1.5 h-1.5 rounded-full bg-gradient-to-r from-emerald-500/40 via-white/10 to-red-500/40" role="meter" aria-label="Posisi harga di range hari ini" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rangePos)}>
            <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b100e] bg-white" style={{ left: `${rangePos}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-white/45">
            Hari ini sudah bergerak {move(levels.todayHigh - levels.todayLow)}. Harga {rangePos >= 80 ? 'dekat puncak hari ini — hati-hati buy' : rangePos <= 20 ? 'dekat dasar hari ini — hati-hati sell' : `di ${Math.round(rangePos)}% gerakan hari ini`}.
          </p>
        </div>
      )}
      <div className={`mt-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${news ? 'border-amber-400/30 bg-amber-400/[0.07] text-amber-200' : 'border-white/[0.06] bg-white/[0.02] text-white/65'}`}>
        <CalendarClock size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        {news ? <p><b className="font-semibold">News Guard aktif.</b> {news.title} · {wib(news.time)}. Hindari entry baru ±30 menit.</p>
          : nextNews && minutes !== null ? <p>News USD berdampak tinggi berikutnya: <b className="font-semibold text-white/85">{nextNews.title}</b> · {dayClock.format(nextNews.time)} WIB ({minutes >= 60 ? `${Math.floor(minutes / 60)} j ${minutes % 60} m` : `${minutes} m`} lagi)</p>
          : <p>Tidak ada news USD berdampak tinggi dalam 24 jam.</p>}
      </div>
    </Panel>
  )
}

function LevelLine({ row, price, color, near }: { row: LevelRow; price: number; color: string; near: boolean }) {
  return (
    <li className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 ${near ? 'bg-white/[0.05]' : 'hover:bg-white/[0.03]'}`}>
      <span className="min-w-0">
        <span className="block text-white/80">{row.name}{near && <span className="ml-1.5 rounded bg-white/10 px-1 text-[10px] font-semibold text-white/70">terdekat</span>}</span>
        <span className="block text-[10px] text-white/40">{row.meaning}</span>
      </span>
      <span className="text-right tabular-nums">
        <span className={`block font-semibold ${color}`}>{fmt(row.value)}</span>
        <span className="block text-[10px] text-white/40">{signedUsd(row.value - price)}</span>
      </span>
    </li>
  )
}

function PriceMarker({ price }: { price: number }) {
  return (
    <div className="my-1 flex items-center gap-2 px-2 text-[11px] font-semibold text-primary">
      <span className="h-px flex-1 bg-primary/40" /> Harga sekarang {fmt(price)} <span className="h-px flex-1 bg-primary/40" />
    </div>
  )
}

// ───────────────────────── Daftar zona ─────────────────────────
const statusText = (zone: RankedZone) => zone.status === 'fresh' ? 'Segar' : `Diuji ${zone.touches}×`
function age(zone: RankedZone, now: number) {
  const minutes = Math.max(0, Math.round((now - zone.formedTime) / 60_000))
  return minutes < 60 ? `${minutes} m` : minutes < 1440 ? `${Math.round(minutes / 60)} j` : `${Math.round(minutes / 1440)} h`
}
const STRENGTH_DOTS = { Kuat: 3, Sedang: 2, Lemah: 1 } as const

function StrengthDots({ label }: { label: RankedZone['strengthLabel'] }) {
  const n = STRENGTH_DOTS[label]
  return (
    <span className="inline-flex items-center gap-1.5" aria-label={`Kekuatan ${label}`}>
      <span className="flex gap-0.5" aria-hidden="true">
        {[1, 2, 3].map(i => <span key={i} className={`h-2.5 w-1.5 rounded-sm ${i <= n ? (label === 'Kuat' ? 'bg-primary' : label === 'Sedang' ? 'bg-white/70' : 'bg-white/40') : 'bg-white/10'}`} />)}
      </span>
      <span className={`text-[11px] font-semibold ${label === 'Kuat' ? 'text-primary' : label === 'Sedang' ? 'text-white/75' : 'text-white/50'}`}>{label}</span>
    </span>
  )
}

export function ZoneList({ model, selectedId, onSelect, now }: { model: MappingModel; selectedId: string | null; onSelect: (id: string | null) => void; now: number }) {
  const supply = model.ranked.filter(zone => zone.kind === 'supply').sort((a, b) => b.low - a.low)
  const demand = model.ranked.filter(zone => zone.kind === 'demand').sort((a, b) => b.high - a.high)
  const { reaction } = model
  const decided = reaction.held + reaction.broke
  return (
    <Panel id="mapping-zones" title="Zona terdekat" icon={Layers} className="flex flex-col"
      info="Supply (merah) = area di atas harga tempat seller pernah mendorong turun → calon area sell. Demand (hijau) = area di bawah harga tempat buyer pernah mendorong naik → calon area buy. Dicari di M15 & M30; entry tetap dikonfirmasi di M1/M5.">
      <details className="group mb-3 rounded-xl border border-white/[0.06] bg-white/[0.02] text-[11px]">
        <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 px-3 font-semibold text-white/65 hover:text-white [&::-webkit-details-marker]:hidden">
          Cara baca Kuat / Sedang / Lemah <ChevronDown size={13} aria-hidden="true" className="transition-transform group-open:rotate-180" />
        </summary>
        <ul className="space-y-1.5 border-t border-white/[0.06] px-3 py-2.5 text-white/60">
          {(['Kuat', 'Sedang', 'Lemah'] as const).map(label => <li key={label} className="flex items-start gap-2"><span className="w-20 shrink-0"><StrengthDots label={label} /></span>{STRENGTH_MEANING[label]}</li>)}
          <li className="pt-1 text-white/45">Dinilai dari: belum/sudah disentuh, seberapa kencang harga meninggalkan zona, tebal zona, dan umur.</li>
        </ul>
      </details>
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-red-300/70">Supply · calon area sell</p>
        {supply.length ? supply.map(zone => <ZoneRow key={zone.id} zone={zone} active={zone.id === selectedId} onSelect={onSelect} now={now} />)
          : <p className="rounded-lg border border-dashed border-white/10 px-3 py-2 text-xs text-white/45">Belum ada supply aktif di atas harga.</p>}
        {model.price && <PriceMarker price={model.price} />}
        <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/70">Demand · calon area buy</p>
        {demand.length ? demand.map(zone => <ZoneRow key={zone.id} zone={zone} active={zone.id === selectedId} onSelect={onSelect} now={now} />)
          : <p className="rounded-lg border border-dashed border-white/10 px-3 py-2 text-xs text-white/45">Belum ada demand aktif di bawah harga.</p>}
      </div>
      <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] leading-relaxed text-white/55">
        <p className="font-semibold text-white/75">Seberapa bisa diandalkan?</p>
        <p className="mt-1">
          {decided >= 5
            ? <>Dari data yang dimuat, sentuhan pertama zona memantul cukup jauh sebelum tembus pada <b className="text-white/80">{Math.round(reaction.held / decided * 100)}%</b> kasus ({decided} sampel). </>
            : 'Sampel sentuhan zona di data yang dimuat masih sedikit. '}
          Zona adalah <b className="text-white/80">area untuk menunggu reaksi</b>, bukan sinyal entry otomatis.
        </p>
      </div>
    </Panel>
  )
}

function ZoneRow({ zone, active, onSelect, now }: { zone: RankedZone; active: boolean; onSelect: (id: string | null) => void; now: number }) {
  const demand = zone.kind === 'demand'
  const why = strengthWhy(zone)
  return (
    <button type="button" aria-pressed={active} onClick={() => onSelect(active ? null : zone.id)} title={why.join(' · ')}
      className={`group w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${active
        ? demand ? 'border-emerald-400/50 bg-emerald-400/[0.08]' : 'border-red-400/50 bg-red-400/[0.08]'
        : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'}`}>
      <span className="flex items-center justify-between gap-2">
        <span className={`flex items-center gap-1.5 text-xs font-semibold ${demand ? 'text-emerald-300' : 'text-red-300'}`}>
          <span aria-hidden="true" className={`size-2 rounded-sm ${demand ? 'bg-emerald-400' : 'bg-red-400'}`} />{zone.label}
          {zone.confluence.map(tf => <span key={tf} className="rounded bg-white/[0.07] px-1 text-[10px] font-medium text-white/60" title="Zona timeframe lain menumpuk di area ini">+{tf}</span>)}
        </span>
        <StrengthDots label={zone.strengthLabel} />
      </span>
      <span className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
        <span className="text-[15px] font-semibold text-white">{fmt(zone.low)} – {fmt(zone.high)}</span>
        <span className="text-[11px] text-white/60">{zoneAway(zone)}</span>
      </span>
      <span className="mt-1 block text-[11px] text-white/45">{statusText(zone)} · {age(zone, now)} lalu · batal bila close {demand ? '<' : '>'} {fmt(zone.distal)}</span>
      {active && <span className="mt-1.5 block space-y-0.5 border-t border-white/[0.06] pt-1.5 text-[11px] text-white/60">{why.map(item => <span key={item} className="block">• {item}</span>)}</span>}
    </button>
  )
}

// ───────────────────────── Matriks lintas timeframe ─────────────────────────
const GROUPS: { key: string; title: string; hint: string; tfs: MapTF[] }[] = [
  { key: 'context', title: 'Arah besar', hint: 'Konteks — searah atau berlawanan', tfs: ['D1', 'H4', 'H1'] },
  { key: 'zone', title: 'Zona', hint: 'Tempat mencari supply / demand', tfs: ['M30', 'M15'] },
  { key: 'entry', title: 'Entry', hint: 'Konfirmasi masuk', tfs: ['M5', 'M1'] },
]
const dirArrow = { bullish: ArrowUpRight, bearish: ArrowDownRight, neutral: Minus } as const
const dirPlain: Record<Direction, string> = { bullish: 'Naik', bearish: 'Turun', neutral: 'Datar' }

function groupDirection(reads: TfRead[]): Direction {
  const score = reads.reduce((sum, read) => sum + (read.direction === 'bullish' ? 1 : read.direction === 'bearish' ? -1 : 0), 0)
  return score > 0 && score >= reads.length / 2 ? 'bullish' : score < 0 && -score >= reads.length / 2 ? 'bearish' : 'neutral'
}

/** Satu kalimat cara bertindak dari tiga kelompok timeframe. */
function matrixAdvice(context: Direction, zone: Direction, entry: Direction) {
  const w = (d: Direction) => d === 'bullish' ? 'naik' : 'turun'
  if (zone === 'neutral') return 'Timeframe zona (M15/M30) datar — market belum punya arah intraday, lebih baik main range atau tunggu.'
  if (entry === zone && (context === zone || context === 'neutral')) return `Kompak ${w(zone)} dari zona sampai entry — cari ${zone === 'bullish' ? 'buy' : 'sell'} di pullback, jangan kejar.`
  if (entry === zone) return `Zona & entry ${w(zone)}, tapi arah besar ${w(context)} — boleh ${zone === 'bullish' ? 'buy' : 'sell'} dengan target pendek.`
  if (entry === 'neutral') return `Zona ${w(zone)}, entry (M5/M1) masih datar — tunggu M5/M1 ikut ${w(zone)} sebelum masuk.`
  return `Zona ${w(zone)} tapi entry (M5/M1) sedang ${w(entry)} — ini pullback. Tunggu M5/M1 berbalik ${w(zone)} di area zona.`
}

export function TimeframeMatrix({ model }: { model: MappingModel }) {
  const { reads, price, ranked } = model
  const byTf = (tf: MapTF) => reads.find(item => item.tf === tf) ?? null
  const groupDirs = GROUPS.map(group => groupDirection(group.tfs.map(byTf).filter((read): read is TfRead => !!read)))
  const counts = tfCounts(model)
  return (
    <Panel title="Indikator lintas timeframe" icon={Radio}
      info="Arah tiap timeframe dibaca dari rata-rata 20 candle (EMA20): naik bila rata-rata menanjak dan harga di atasnya, turun bila sebaliknya, datar bila belum jelas. Uji ulang: D1/H4 searah dengan gerak berikutnya ±58–66%; M1–H1 tidak bisa meramal arah, jadi dipakai untuk zona & timing entry."
      right={<span className="text-[11px] tabular-nums text-white/50">{counts.up.length} naik · {counts.down.length} turun · {counts.flat} datar</span>}>
      <p className={`mb-3 rounded-xl px-3 py-2.5 text-[13px] leading-relaxed ring-1 ring-inset ${TONE[groupDirs[1]].soft}`}>{matrixAdvice(groupDirs[0], groupDirs[1], groupDirs[2])}</p>
      <div className="grid gap-3 lg:grid-cols-[3fr_2fr_2fr]">
        {GROUPS.map((group, index) => (
          <div key={group.key} className="rounded-xl border border-white/[0.06] bg-white/[0.015] p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <span><span className="text-xs font-semibold text-white/85">{group.title}</span> <span className="text-[10px] text-white/40">{group.hint}</span></span>
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${TONE[groupDirs[index]].soft}`}>{dirPlain[groupDirs[index]]}</span>
            </div>
            <div className={`grid gap-2 ${group.tfs.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
              {group.tfs.map(tf => <TfTile key={tf} read={byTf(tf)} tf={tf} price={price} inZone={ranked.find(zone => zone.tf === tf && zone.distance === 0) ?? null} />)}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function TfTile({ read, tf, price, inZone }: { read: TfRead | null; tf: MapTF; price: number | null; inZone: RankedZone | null }) {
  if (!read) return <div className="rounded-lg border border-dashed border-white/10 p-2.5 text-[11px] text-white/40"><b className="text-white/70">{tf}</b> · menunggu data</div>
  const Arrow = dirArrow[read.direction]
  const gap = price !== null ? price - read.ema20 : null
  return (
    <div className="rounded-lg border border-white/[0.06] bg-[#0b100e] p-2.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-white/90">{tf}</span>
        <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${TONE[read.direction].text}`}><Arrow size={14} aria-hidden="true" />{dirPlain[read.direction]}</span>
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-white/60">{gap === null ? '—' : `Harga ${usd(gap)} ${gap >= 0 ? 'di atas' : 'di bawah'} rata-rata`}</p>
      <p className="text-[11px] leading-snug text-white/45">{structureWord[read.structure]}</p>
      <p className={`mt-1 text-[10px] ${regimeTone(read.regime).text}`}>{read.regime ? regimeLabel[read.regime] : '—'}{inZone ? ` · di ${inZone.kind}` : ''}</p>
    </div>
  )
}

// ───────────────────────── Regime ─────────────────────────
const NO_ZONES: ZoneInput[] = []
const RANGE_LAYERS: ChartLayers = { zones: false, ema: true, vwap: false, levels: false, range: true }
const noop = () => {}

export function RegimeCard({ model, m15, onShowRange, expanded = false, onToggleExpand }: { model: MappingModel; m15: Bar[]; onShowRange?: () => void; expanded?: boolean; onToggleExpand?: () => void }) {
  const { regime, verdict, price } = model
  const tone = regimeTone(regime?.state)
  const history = regime?.history.slice(-48) ?? []
  const range = regime?.range ?? null
  const showRange = !!range && !!regime && (regime.state === 'sideways' || regime.potentialSideways || regime.previous === 'sideways')
  const rangeLevels = useMemo<ChartLevel[]>(() => range ? [
    { price: range.high, title: 'Range atas', color: 'rgba(125,211,252,0.9)', dashed: true, group: 'range' },
    { price: (range.high + range.low) / 2, title: 'Tengah', color: 'rgba(255,255,255,0.3)', group: 'range' },
    { price: range.low, title: 'Range bawah', color: 'rgba(125,211,252,0.9)', dashed: true, group: 'range' },
  ] : [], [range])
  const position = range && price !== null ? Math.round(((price - range.low) / Math.max(range.high - range.low, 0.01)) * 100) : null
  const positionText = position === null ? '—' : position > 100 ? 'Di atas range' : position < 0 ? 'Di bawah range' : position >= 75 ? `Dekat atas (${position}%)` : position <= 25 ? `Dekat bawah (${position}%)` : `Tengah range (${position}%)`
  const verdictTone = verdict ? TONE[verdict.tone] : TONE.neutral
  return (
    <Panel id="mapping-regime" title="Regime market M15" icon={Waves}
      info="Replay candle M15 tertutup dengan histeresis: status baru butuh 3 candle berturut-turut. Uji ulang: rata-rata 1–4 perubahan per hari. Regime menggambarkan kondisi sekarang, bukan ramalan arah berikutnya — pakai untuk memilih cara trading (ikut tren / main range / tunggu)."
      right={regime && <span className="text-[11px] tabular-nums text-white/45">Tutup {wib(regime.closedAt)}</span>}>
      {regime ? (
        <>
          {verdict && (
            <div className={`mb-4 rounded-xl px-3.5 py-3 ring-1 ring-inset ${verdictTone.soft}`}>
              <p role="status" className="text-[15px] font-semibold leading-snug">{verdict.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-white/70">{verdict.advice}</p>
            </div>
          )}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className={`text-2xl font-semibold ${tone.text}`}>{regimeLabel[regime.state]}{regime.potentialSideways ? <span className="ml-2 align-middle text-xs font-medium text-sky-300">→ potensi sideways</span> : null}</p>
              <p className="mt-0.5 text-xs text-white/50">Sejak {wib(regime.since + 900_000)}{regime.previous ? ` · sebelumnya ${regimeLabel[regime.previous].toLowerCase()}` : ''} · kekuatan tren {regime.strength}</p>
            </div>
            <div className="w-36">
              <div className="flex justify-between text-[11px] text-white/45"><span>Keyakinan</span><span className="tabular-nums text-white/70">{regime.confidence}%</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-white/[0.08]"><div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${regime.confidence}%` }} /></div>
              <div className="mt-2 flex justify-between text-[11px] text-white/45"><span>Aktivitas</span><span className={`tabular-nums ${regime.activity < 0.7 ? 'text-amber-300' : 'text-white/70'}`}>{Math.round(regime.activity * 100)}%</span></div>
            </div>
          </div>
          <div className="mt-4">
            <p className="mb-1 text-[11px] text-white/40">48 candle terakhir</p>
            <div className="flex h-5 gap-px overflow-hidden rounded-md" aria-label="Riwayat regime M15">
              {history.map(point => <span key={point.t} title={`${wib(point.t + 900_000)} · ${regimeLabel[point.state]}`} className={`flex-1 ${regimeTone(point.state).bar} ${point.state === 'transition' ? 'opacity-30' : 'opacity-80'}`} />)}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-3 text-[10px] text-white/45">
              {(['bullish', 'bearish', 'sideways', 'transition'] as RegimeState[]).map(state => <span key={state} className="flex items-center gap-1"><span className={`size-2 rounded-sm ${regimeTone(state).bar} ${state === 'transition' ? 'opacity-30' : ''}`} />{regimeLabel[state]}</span>)}
            </div>
          </div>
          {showRange && range && (
            <div className="mt-4 overflow-hidden rounded-xl border border-sky-400/20 bg-sky-400/[0.04]">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                <span className="text-sky-200">Range sideways 3 jam terakhir <b className="tabular-nums">{fmt(range.low)} – {fmt(range.high)}</b></span>
                <span className="flex gap-1">
                  {onToggleExpand && (
                    <button type="button" onClick={onToggleExpand} aria-pressed={expanded}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-sky-200 hover:bg-sky-400/10">
                      {expanded ? <Minimize2 size={12} aria-hidden="true" /> : <Maximize2 size={12} aria-hidden="true" />}{expanded ? 'Perkecil' : 'Perbesar'}
                    </button>
                  )}
                  {onShowRange && <button type="button" onClick={onShowRange} className="rounded-md px-2 py-1 font-semibold text-sky-200 hover:bg-sky-400/10">Tampilkan di chart zona</button>}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-px border-y border-sky-400/10 bg-sky-400/10 text-xs sm:grid-cols-4">
                <RangeStat label="Batas atas" value={fmt(range.high)} sub={regime.rangeStats ? `disentuh ${regime.rangeStats.touchesTop}×` : undefined} />
                <RangeStat label="Batas bawah" value={fmt(range.low)} sub={regime.rangeStats ? `disentuh ${regime.rangeStats.touchesBottom}×` : undefined} />
                <RangeStat label="Lebar range" value={usd(range.high - range.low)} sub={formatXauPips(range.high - range.low)} />
                <RangeStat label="Posisi harga" value={positionText} />
              </div>
              {m15.length > 0 && (
                <MappingChart size={expanded ? 'wide' : 'compact'} tf="M15" bars={m15} zones={NO_ZONES} levels={rangeLevels} layers={RANGE_LAYERS} selectedId={null} onSelect={noop}
                  rangeBox={{ low: range.low, high: range.high, start: regime.closedAt - 12 * 900_000 }} />
              )}
              <p className="px-3 py-2 text-[11px] leading-relaxed text-white/45">Range = harga tertinggi & terendah 3 jam terakhir (12 candle M15). “Disentuh” = jumlah candle yang mendekati batas. Breakout baru sah bila candle M15 close di luar range lalu retest bertahan.</p>
            </div>
          )}
          <ul className="mt-4 grid gap-1.5 text-xs text-white/60 sm:grid-cols-2">
            {regime.reasons.map(reason => <li key={reason} className="rounded-lg bg-white/[0.025] px-2.5 py-1.5">{reason}</li>)}
          </ul>
        </>
      ) : <p className="text-sm text-white/50">Butuh minimal 40 candle M15 tertutup.</p>}
    </Panel>
  )
}

function RangeStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-[#0b100e] px-3 py-2">
      <p className="text-[10px] text-white/45">{label}</p>
      <p className="mt-0.5 font-semibold tabular-nums text-white/90">{value}</p>
      {sub && <p className="text-[10px] tabular-nums text-white/45">{sub}</p>}
    </div>
  )
}

// ───────────────────────── FOMO ─────────────────────────
export function FomoCard({ model }: { model: MappingModel }) {
  const { fomo } = model
  return (
    <Panel id="mapping-fomo" title="Risiko mengejar harga (FOMO)" icon={Flame}
      info="Risiko mengejar = seberapa jauh harga sudah lari sebelum Anda masuk. Uji ulang M5/M15: saat “Jangan kejar”, entry searah gerak hanya untung 12–30% dalam 8 candle. Saat “Aman” 54–57%.">
      {fomo ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <FomoColumn title="Kalau BUY sekarang" side={fomo.buy} buy />
          <FomoColumn title="Kalau SELL sekarang" side={fomo.sell} buy={false} />
        </div>
      ) : <p className="text-sm text-white/50">Menunggu harga dan candle M5/M15.</p>}
      {fomo && <p className="mt-3 text-[11px] text-white/40">Rata-rata 20 candle M15 {fmt(fomo.ema20)}{fomo.vwap !== null ? ` · harga rata-rata hari ini (VWAP) ${fmt(fomo.vwap)}` : ''} · gerak normal 1 candle M15 ≈ {usd(fomo.atr)}</p>}
    </Panel>
  )
}

function FomoColumn({ title, side, buy }: { title: string; side: FomoSide; buy: boolean }) {
  const tone = side.level === 'Tinggi' ? TONE.warning : side.level === 'Sedang' ? TONE.neutral : TONE.bullish
  return (
    <div className={`rounded-xl border p-3 ${side.level === 'Tinggi' ? 'border-amber-400/30 bg-amber-400/[0.05]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
      <div className="flex items-center justify-between">
        <span className={`text-xs font-bold ${buy ? 'text-emerald-300' : 'text-red-300'}`}>{title}</span>
        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tone.soft}`}>{side.verdict}</span>
      </div>
      <div className="relative mt-3 h-1.5 rounded-full bg-gradient-to-r from-emerald-500/50 via-white/15 to-amber-400/70" role="meter" aria-label={`Risiko mengejar ${title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={side.score}>
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b100e] bg-white transition-[left] duration-300" style={{ left: `${side.score}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-white/35"><span>Aman</span><span>Hati-hati</span><span>Jangan kejar</span></div>
      <p className="mt-2 min-h-8 text-[11px] leading-snug text-white/65">
        {side.explain}{side.top ? ` Pemicu utama: ${side.top.label.toLowerCase()} (${side.top.detail}).` : ''}
      </p>
      <details className="group mt-1">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-semibold text-white/50 hover:text-white/80 [&::-webkit-details-marker]:hidden">
          Rincian faktor <ChevronDown size={12} aria-hidden="true" className="transition-transform group-open:rotate-180" />
        </summary>
        <ul className="mt-2 space-y-1.5">
          {side.factors.map(factor => (
            <li key={factor.key} className="text-[11px]">
              <div className="flex justify-between gap-2 text-white/55"><span>{factor.label}</span><span className="tabular-nums text-white/70">{factor.detail}</span></div>
              <div className="mt-0.5 h-1 rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-amber-400/70" style={{ width: `${Math.round(factor.value * 100)}%` }} /></div>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

export function StatusDot({ state }: { state: 'live' | 'delayed' | 'closed' | 'error' }) {
  const map = {
    live: ['bg-emerald-400', 'Live'], delayed: ['bg-amber-400', 'Tertunda'], closed: ['bg-white/40', 'Pasar tutup'], error: ['bg-red-400', 'Feed terputus'],
  } as const
  const [color, label] = map[state]
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/65">
      <span className="relative flex size-2">
        {state === 'live' && <span className={`absolute inline-flex size-full animate-ping rounded-full ${color} opacity-50 motion-reduce:animate-none`} />}
        <span className={`relative inline-flex size-2 rounded-full ${color}`} />
      </span>
      {label}
    </span>
  )
}
