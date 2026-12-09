'use client'

// Kartu-kartu halaman Mapping. Gaya mengikuti panel Terminal Datalitiq:
// latar #0b100e, border putih 7%, sudut 2xl, aksen emerald; warna hanya untuk
// arti (hijau = bullish/demand, merah = bearish/supply, amber = peringatan).
import { BookOpen, ChevronDown, Flame, Layers, Maximize2, Minimize2, Waves } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { Bar } from '@/lib/mapping/core'
import type { FomoSide } from '@/lib/mapping/fomo'
import type { MappingModel } from '@/lib/mapping/model'
import { regimeLabel, type RegimeState } from '@/lib/mapping/regime'
import type { RankedZone } from '@/lib/mapping/zones'
import { usd } from '@/lib/mapping/words'
import { STRENGTH_MEANING, strengthWhy } from '@/lib/mapping/zones'
import { MappingChart, type ChartLayers, type ChartLevel, type ZoneInput } from './chart'
import { GUIDES, type GuideKey } from './card-guides'

import { fmt, PriceMarker, regimeTone, TONE, wib, zoneAway } from './shared'

export { fmt, wib, TONE } from './shared'

/** Ikon kecil di pojok kartu; hover / fokus menampilkan cara membaca & memakai kartu. */
export function GuideTip({ guide, note, className = '' }: { guide: GuideKey; note?: string; className?: string }) {
  const g = GUIDES[guide]
  return (
    <span tabIndex={0} aria-label="Cara membaca kartu ini"
      className={`group/tip relative inline-grid size-7 shrink-0 cursor-help place-items-center rounded-lg border border-white/10 text-white/45 outline-none transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/60 ${className}`}>
      <BookOpen size={13} aria-hidden="true" />
      <span role="tooltip"
        className="pointer-events-none invisible absolute right-0 top-full z-50 mt-2 w-[min(330px,85vw)] rounded-xl border border-white/10 bg-[#0d1311]/[0.98] p-3.5 text-left text-[11px] font-normal leading-relaxed text-white/75 opacity-0 shadow-2xl shadow-black/60 transition-opacity group-hover/tip:visible group-hover/tip:opacity-100 group-focus/tip:visible group-focus/tip:opacity-100">
        <span className="block text-[12px] font-semibold text-white/90">{g.what}</span>
        <span className="mt-2.5 block text-[10px] font-semibold uppercase tracking-wider text-primary/80">Cara membaca</span>
        {g.read.map(item => <span key={item} className="mt-1 flex gap-1.5"><span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-white/40" />{item}</span>)}
        <span className="mt-2.5 block text-[10px] font-semibold uppercase tracking-wider text-primary/80">Cara memakai</span>
        {g.use.map(item => <span key={item} className="mt-1 flex gap-1.5"><span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-primary/60" />{item}</span>)}
        {note && <span className="mt-2.5 block border-t border-white/[0.08] pt-2 text-[10px] text-white/50">{note}</span>}
      </span>
    </span>
  )
}

export function Panel({ title, icon: Icon, right, children, className = '', id, info, guide }: { title: string; icon: React.ElementType; right?: ReactNode; children: ReactNode; className?: string; id?: string; info?: string; guide?: GuideKey }) {
  return (
    <section id={id} aria-label={title}
      className={`scroll-mt-24 rounded-2xl border border-white/[0.07] bg-[#0b100e] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-5 ${className}`}
      style={{ backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.025), transparent 120px)' }}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-white/85">
          <Icon size={14} aria-hidden="true" className="text-primary/80" /> {title}
          {info && !guide && <Hint text={info} />}
        </h2>
        <span className="flex items-center gap-2">
          {right}
          {guide && <GuideTip guide={guide} note={info} />}
        </span>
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
    <Panel id="mapping-zones" title="Zona terdekat" icon={Layers} className="flex flex-col" guide="zones"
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

// ───────────────────────── Regime ─────────────────────────
const NO_ZONES: ZoneInput[] = []
const RANGE_LAYERS: ChartLayers = { zones: false, ema: true, vwap: false, levels: false, range: true, plan: false }
const noop = () => {}

export function RegimeCard({ model, m15, onShowRange, expanded = false, onToggleExpand }: { model: MappingModel; m15: Bar[]; onShowRange?: () => void; expanded?: boolean; onToggleExpand?: () => void }) {
  const { regime, verdict, price } = model
  const tone = regimeTone(regime?.state)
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
    <Panel id="mapping-regime" title="Regime market M15" icon={Waves} guide="regime"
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
          <RegimeTimeline regime={regime} />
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
                <RangeStat label="Lebar range" value={usd(range.high - range.low)} sub="tinggi – rendah range" />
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
    <Panel id="mapping-fomo" title="Risiko mengejar harga (FOMO)" icon={Flame} guide="fomo"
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

// ───────────────────────── Riwayat regime: bar horizontal per jalur status ─────────────────────────
type Lane = 'bullish' | 'trans-up' | 'trans-flat' | 'sideways' | 'trans-down' | 'bearish'
const LANES: { key: Lane; label: string; bar: string; text: string }[] = [
  { key: 'bullish', label: 'Bullish', bar: 'bg-emerald-400', text: 'text-emerald-300' },
  { key: 'trans-up', label: 'Transisi bullish', bar: 'bg-emerald-400/40', text: 'text-emerald-200/80' },
  { key: 'trans-flat', label: 'Transisi netral', bar: 'bg-white/30', text: 'text-white/60' },
  { key: 'sideways', label: 'Sideways', bar: 'bg-amber-400', text: 'text-amber-300' },
  { key: 'trans-down', label: 'Transisi bearish', bar: 'bg-red-400/40', text: 'text-red-200/80' },
  { key: 'bearish', label: 'Bearish', bar: 'bg-red-400', text: 'text-red-300' },
]
const LANE_META = Object.fromEntries(LANES.map(lane => [lane.key, lane])) as Record<Lane, (typeof LANES)[number]>
const STEP = 900_000
const durText = (ms: number) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} m` : `${Math.floor(m / 60)} j${m % 60 ? ` ${m % 60} m` : ''}` }

function laneOf(state: RegimeState, slope = 0): Lane {
  if (state !== 'transition') return state
  return slope >= 0.15 ? 'trans-up' : slope <= -0.15 ? 'trans-down' : 'trans-flat'
}

function RegimeTimeline({ regime }: { regime: NonNullable<MappingModel['regime']> }) {
  const points = regime.history.slice(-48)
  if (points.length < 2) return null
  const n = points.length
  const start = points[0].t
  const end = points[n - 1].t + STEP
  const span = end - start
  // Segmen = candle berurutan di jalur yang sama; segmen transisi 1 candle digabung ke sebelumnya agar tidak berkedip.
  const segs: { lane: Lane; start: number; end: number; strength: number[] }[] = []
  for (const p of points) {
    const lane = laneOf(p.state, p.slope)
    const last = segs.at(-1)
    if (last && last.lane === lane) { last.end = p.t + STEP; last.strength.push(p.strength) }
    else segs.push({ lane, start: p.t, end: p.t + STEP, strength: [p.strength] })
  }
  for (let i = segs.length - 2; i >= 1; i--) {
    const seg = segs[i]
    if (seg.end - seg.start <= STEP && seg.lane.startsWith('trans') && segs[i - 1].lane.startsWith('trans')) {
      segs[i - 1].end = seg.end; segs[i - 1].strength.push(...seg.strength); segs.splice(i, 1)
    }
  }
  for (let i = segs.length - 1; i >= 1; i--) if (segs[i].lane === segs[i - 1].lane) { segs[i - 1].end = segs[i].end; segs[i - 1].strength.push(...segs[i].strength); segs.splice(i, 1) }

  const totals = Object.fromEntries(LANES.map(l => [l.key, 0])) as Record<Lane, number>
  segs.forEach(seg => { totals[seg.lane] += seg.end - seg.start })
  const current = segs[segs.length - 1]
  const cur = LANE_META[current.lane]
  const now = points[n - 1].strength
  const trend = now - points[Math.max(0, n - 5)].strength
  const ticks = [0, 0.5, 1].map(f => start + f * span)
  const read = current.lane === 'bullish' || current.lane === 'bearish'
    ? now >= 60 ? 'Tren kuat — ikut arah saat pullback ke zona.' : now >= 45 ? 'Tren masih berlaku tapi melemah — target lebih pendek.' : 'Tren hampir habis — waspada berubah jadi transisi.'
    : current.lane === 'sideways' ? 'Main di tepi range: buy dekat batas bawah, sell dekat batas atas.'
      : current.lane === 'trans-up' ? `Condong naik tapi belum trending (perlu kekuatan ≥ 60, sekarang ${now}). Utamakan buy di demand, jangan kejar.`
        : current.lane === 'trans-down' ? `Condong turun tapi belum trending (perlu kekuatan ≥ 60, sekarang ${now}). Utamakan sell di supply, jangan kejar.`
          : 'Tanpa arah jelas — tunggu, atau scalp tipis di tepi zona.'
  return (
    <div className="mt-4">
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5`}>
        <div>
          <p className="text-[11px] text-white/45">Sekarang</p>
          <p className={`text-sm font-semibold ${cur.text}`}>{cur.label} <span className="font-normal text-white/50">· sejak {wib(current.start)} ({durText(current.end - current.start)})</span></p>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-white/45">Kekuatan tren</p>
          <p className="text-sm font-semibold tabular-nums text-white/85">{now}<span className={`ml-1.5 text-[11px] ${trend > 3 ? 'text-emerald-300' : trend < -3 ? 'text-red-300' : 'text-white/45'}`}>{trend > 3 ? '▲' : trend < -3 ? '▼' : '→'} {trend >= 0 ? '+' : ''}{trend}/1 j</span></p>
        </div>
        <p className="w-full text-xs leading-relaxed text-white/65">{read}</p>
      </div>

      <p className="mt-3 text-[11px] font-semibold text-white/60">Riwayat status · 12 jam terakhir (48 candle M15)</p>
      <div className="mt-2 space-y-1" role="img" aria-label={`Riwayat regime M15. Sekarang ${cur.label}.`}>
        {LANES.map(lane => (
          <div key={lane.key} className="grid grid-cols-[96px_minmax(0,1fr)_52px] items-center gap-2">
            <span className={`truncate text-[11px] font-medium ${totals[lane.key] ? lane.text : 'text-white/25'}`}>{lane.label}</span>
            <div className="relative h-5 rounded bg-white/[0.035]">
              {[0.25, 0.5, 0.75].map(f => <span key={f} aria-hidden="true" className="absolute inset-y-0 w-px bg-white/[0.05]" style={{ left: `${f * 100}%` }} />)}
              {segs.filter(seg => seg.lane === lane.key).map(seg => {
                const avg = Math.round(seg.strength.reduce((a, b) => a + b, 0) / seg.strength.length)
                const isCur = seg === current
                return (
                  <span key={seg.start} title={`${lane.label} · ${wib(seg.start)}–${wib(seg.end)} (${durText(seg.end - seg.start)}) · kekuatan rata-rata ${avg}`}
                    className={`absolute inset-y-0.5 rounded-[3px] ${lane.bar} ${isCur ? 'ring-2 ring-white/70' : ''}`}
                    style={{ left: `${((seg.start - start) / span) * 100}%`, width: `max(3px, ${((seg.end - seg.start) / span) * 100}%)` }} />
                )
              })}
            </div>
            <span className="whitespace-nowrap text-right text-[10px] tabular-nums text-white/45">{totals[lane.key] ? durText(totals[lane.key]) : '—'}</span>
          </div>
        ))}
        <div className="grid grid-cols-[96px_minmax(0,1fr)_52px] gap-2">
          <span />
          <div className="relative h-4 text-[10px] tabular-nums text-white/35">
            {ticks.map((t, i) => <span key={t} className={`absolute top-0.5 whitespace-nowrap ${i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: `${(i / (ticks.length - 1)) * 100}%` }}>{wib(t)}</span>)}
          </div>
          <span className="text-right text-[10px] text-white/30">total</span>
        </div>
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-white/40">Bar = lamanya tiap status (geser ke kanan = makin baru, garis putih = sekarang). Transisi bullish/bearish = belum trending tapi rata-rata 20 candle condong naik/turun. Arahkan kursor ke bar untuk jam & kekuatan.</p>
    </div>
  )
}
