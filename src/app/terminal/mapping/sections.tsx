'use client'

// Kartu-kartu halaman Mapping. Gaya mengikuti panel Terminal Datalitiq:
// latar #0b100e, border putih 7%, sudut 2xl, aksen emerald; warna hanya untuk
// arti (hijau = bullish/demand, merah = bearish/supply, amber = peringatan).
import { BookOpen, ChevronDown, Flame, Layers, Waves } from 'lucide-react'
import { type ReactNode } from 'react'
import type { FomoSide } from '@/lib/mapping/fomo'
import type { MappingModel } from '@/lib/mapping/model'
import type { RegimeState } from '@/lib/mapping/regime'
import type { RankedZone } from '@/lib/mapping/zones'
import { usd } from '@/lib/mapping/words'
import { strengthWhy } from '@/lib/mapping/zones'
import { GUIDES, type GuideKey } from './card-guides'

import { fmt, PriceMarker, TONE, wib, zoneAway } from './shared'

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
  return (
    <Panel id="mapping-zones" title="Zona terdekat" icon={Layers} className="flex flex-col" guide="zones"
      info="Supply (merah) = area di atas harga tempat seller pernah mendorong turun → calon area sell. Demand (hijau) = area di bawah harga tempat buyer pernah mendorong naik → calon area buy. Dicari di M15 & M30; entry tetap dikonfirmasi di M1/M5.">
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-red-300/70">Supply · calon area sell</p>
        {supply.length ? supply.map(zone => <ZoneRow key={zone.id} zone={zone} active={zone.id === selectedId} onSelect={onSelect} now={now} />)
          : <p className="rounded-lg border border-dashed border-white/10 px-3 py-2 text-xs text-white/45">Belum ada supply aktif di atas harga.</p>}
        {model.price && <PriceMarker price={model.price} />}
        <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/70">Demand · calon area buy</p>
        {demand.length ? demand.map(zone => <ZoneRow key={zone.id} zone={zone} active={zone.id === selectedId} onSelect={onSelect} now={now} />)
          : <p className="rounded-lg border border-dashed border-white/10 px-3 py-2 text-xs text-white/45">Belum ada demand aktif di bawah harga.</p>}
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
export function RegimeCard({ model, onShowRange }: { model: MappingModel; onShowRange?: () => void }) {
  const { regime, price } = model
  const range = regime?.range ?? null
  const showRange = !!range && !!regime && (regime.state === 'sideways' || regime.potentialSideways || regime.previous === 'sideways')
  const position = range && price !== null ? Math.round(((price - range.low) / Math.max(range.high - range.low, 0.01)) * 100) : null
  return (
    <Panel id="mapping-regime" title="Regime M15" icon={Waves} guide="regime"
      right={regime && <span className="text-[11px] tabular-nums text-white/45">{wib(regime.closedAt)}</span>}>
      {regime ? (
        <>
          <RegimeMeter regime={regime} />
          {showRange && range && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-sky-400/20 bg-sky-400/[0.04] px-3 py-2.5 text-xs tabular-nums">
              <span className="text-sky-200">Range <b>{fmt(range.low)} – {fmt(range.high)}</b></span>
              <span className="text-white/55">{usd(range.high - range.low)}{position !== null ? ` · posisi ${Math.max(0, Math.min(100, position))}%` : ''}</span>
              {onShowRange && <button type="button" onClick={onShowRange} className="rounded-md px-2 py-1 font-semibold text-sky-200 hover:bg-sky-400/10">Lihat di chart</button>}
            </div>
          )}
        </>
      ) : <p className="text-sm text-white/50">Menunggu 40 candle M15.</p>}
    </Panel>
  )
}

// Meter regime: kiri = bullish, tengah = sideways, kanan = bearish. Jarak dari tengah = kekuatan tren.
type Lane = 'bullish' | 'trans-up' | 'sideways' | 'trans-down' | 'bearish'
const LANE_LABEL: Record<Lane, string> = { bullish: 'Bullish', 'trans-up': 'Transisi bullish', sideways: 'Sideways', 'trans-down': 'Transisi bearish', bearish: 'Bearish' }
const LANE_TEXT: Record<Lane, string> = { bullish: 'text-emerald-300', 'trans-up': 'text-emerald-200/80', sideways: 'text-amber-300', 'trans-down': 'text-red-200/80', bearish: 'text-red-300' }
const durText = (ms: number) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} m` : `${Math.floor(m / 60)} j${m % 60 ? ` ${m % 60} m` : ''}` }

/** Posisi 0–100 di meter. Pita: 0–20 bullish · 20–40 transisi · 40–60 sideways · 60–80 transisi · 80–100 bearish. */
function meterPos(state: RegimeState, strength: number, slope = 0) {
  let off = strength < 35 ? (strength / 35) * 10 : strength < 60 ? 10 + ((strength - 35) / 25) * 20 : 30 + (Math.min(strength, 100) - 60) / 40 * 20
  if (state === 'bullish' || state === 'bearish') off = Math.max(off, 31)
  else if (state === 'sideways') off = Math.min(off, 9)
  else off = Math.max(10.5, Math.min(off, 29.5))
  const up = state === 'bullish' || (state !== 'bearish' && slope >= 0)
  return 50 + (up ? -off : off)
}
const laneAt = (pos: number): Lane => pos < 20 ? 'bullish' : pos < 40 ? 'trans-up' : pos <= 60 ? 'sideways' : pos <= 80 ? 'trans-down' : 'bearish'

function RegimeMeter({ regime }: { regime: NonNullable<MappingModel['regime']> }) {
  const points = regime.history.slice(-12)
  const trail = points.map(p => meterPos(p.state, p.strength, p.slope))
  const pos = trail.at(-1) ?? 50
  const lane = laneAt(pos)
  const sinceIdx = (() => { let i = trail.length - 1; while (i > 0 && laneAt(trail[i - 1]) === lane) i--; return i })()
  const since = points[sinceIdx]?.t ?? regime.since
  const end = (points.at(-1)?.t ?? regime.closedAt) + 900_000
  const prev = trail.length > 4 ? trail[trail.length - 5] : pos
  const drift = pos - prev
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className={`text-2xl font-semibold ${LANE_TEXT[lane]}`}>{LANE_LABEL[lane]}</p>
          <p className="mt-0.5 text-xs tabular-nums text-white/50">sejak {wib(since)} · {durText(end - since)}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-white/45">Kekuatan</p>
          <p className="text-lg font-semibold tabular-nums text-white/85">{regime.strength}</p>
        </div>
      </div>
      <div className="relative mt-5 h-2.5 rounded-full bg-gradient-to-r from-emerald-500/80 via-amber-400/80 to-red-500/80" role="meter"
        aria-label={`Regime M15: ${LANE_LABEL[lane]}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pos)}>
        {[20, 40, 60, 80].map(x => <span key={x} aria-hidden="true" className="absolute inset-y-0 w-px bg-[#0b100e]/70" style={{ left: `${x}%` }} />)}
        {trail.slice(0, -1).map((x, i) => (
          <span key={points[i].t} aria-hidden="true" className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
            style={{ left: `${x}%`, opacity: 0.15 + (i / trail.length) * 0.45 }} />
        ))}
        <span className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#0b100e] bg-white shadow transition-[left] duration-500" style={{ left: `${pos}%` }} />
      </div>
      <div className="mt-2 grid grid-cols-5 text-center text-[10px] text-white/40">
        <span className="text-left">Bullish</span><span>Transisi</span><span>Sideways</span><span>Transisi</span><span className="text-right">Bearish</span>
      </div>
      <p className="mt-3 text-[11px] text-white/45">
        Titik samar = 3 jam terakhir · {Math.abs(drift) < 3 ? 'stabil' : drift < 0 ? 'bergeser ke bullish' : 'bergeser ke bearish'}
      </p>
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
