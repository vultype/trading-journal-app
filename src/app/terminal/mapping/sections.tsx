'use client'

// Kartu-kartu halaman Mapping. Gaya mengikuti panel Terminal Datalitiq:
// latar #0b100e, border putih 7%, sudut 2xl, aksen emerald; warna hanya untuk
// arti (hijau = bullish/demand, merah = bearish/supply, amber = peringatan).
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarClock, ChevronDown, Crosshair, Flame, Layers, Minus, Radio, Target, Waves } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { Bar, Direction, MapTF } from '@/lib/mapping/core'
import type { FomoSide } from '@/lib/mapping/fomo'
import type { MappingModel } from '@/lib/mapping/model'
import { regimeLabel, type RegimeState } from '@/lib/mapping/regime'
import type { RankedZone } from '@/lib/mapping/zones'
import { formatXauPips } from '@/lib/xau-pips'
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
      <p className={`mt-1 inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-[13px] font-semibold ring-1 ring-inset ${tone.soft}`}>{value}</p>
      {sub && <p className="mt-1 truncate text-[11px] tabular-nums text-white/45">{sub}</p>}
    </div>
  )
}

// ───────────────────────── Ringkasan ─────────────────────────
export function SummaryCard({ model, onFocusZone }: { model: MappingModel; onFocusZone: (id: string) => void }) {
  const { summary, bias, regime, fomo, align } = model
  const tone = TONE[summary.tone]
  const DirIcon = summary.tone === 'bullish' ? ArrowUpRight : summary.tone === 'bearish' ? ArrowDownRight : summary.tone === 'warning' ? AlertTriangle : Minus
  const side = regime?.state === 'bullish' || regime?.state === 'bearish' ? regime.state : bias.direction
  const fomoSide = side === 'bearish' ? fomo?.sell : fomo?.buy
  return (
    <section aria-label="Kesimpulan market" className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b100e] p-5 sm:p-6"
      style={{ backgroundImage: `radial-gradient(120% 90% at 0% 0%, ${tone.hex}1f, transparent 55%)`, boxShadow: `inset 0 1px 0 0 ${tone.hex}55` }}>
      <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-white/45">
        <Target size={12} aria-hidden="true" /> Kesimpulan
      </p>
      <h2 role="status" className={`mt-2 flex items-start gap-2 text-2xl font-semibold leading-tight tracking-tight sm:text-[28px] ${tone.text}`}>
        <DirIcon size={26} aria-hidden="true" className="mt-0.5 shrink-0" />{summary.headline}
      </h2>
      <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-white/80">{summary.action}</p>
      {summary.focusZone && (
        <button type="button" onClick={() => onFocusZone(summary.focusZone!.id)}
          className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-white/85 transition-colors hover:border-primary/40 hover:bg-primary/10">
          <Crosshair size={14} aria-hidden="true" className="text-primary" /> Lihat {summary.focusZone.label} di chart
        </button>
      )}
      <div className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Chip label="Konteks D1 + H4" value={`${dirWord[bias.direction]}${bias.direction !== 'neutral' ? ` · ${bias.strength}` : ''}`} tone={TONE[bias.direction]} sub={bias.basis.length ? `dasar ${bias.basis.join(' + ')}` : 'data tertunda'} />
        <Chip label="Regime M15" value={regime ? regimeLabel[regime.state] : 'Menunggu'} tone={regimeTone(regime?.state)} sub={regime ? `keyakinan ${regime.confidence}% · sejak ${wib(regime.since + 900_000)}` : undefined} />
        <Chip label={`Risiko FOMO ${side === 'bearish' ? 'jual' : 'beli'}`} value={fomoSide ? `${fomoSide.level} · ${fomoSide.score}` : '—'}
          tone={!fomoSide ? TONE.neutral : fomoSide.level === 'Tinggi' ? TONE.warning : fomoSide.level === 'Sedang' ? TONE.neutral : TONE.bullish}
          sub={fomoSide?.top ? fomoSide.top.label : undefined} />
        <Chip label="Keselarasan TF" value={`${align.score > 0 ? '+' : ''}${align.score} · ${align.label}`} tone={align.score >= 30 ? TONE.bullish : align.score <= -30 ? TONE.bearish : TONE.neutral}
          sub={align.conflicts.length ? `${align.conflicts.length} konflik` : 'tanpa konflik'} />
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
export function LevelsCard({ model, now }: { model: MappingModel; now: number }) {
  const { levels, price, nextNews, news } = model
  const rows: [string, number, string][] = levels ? [
    ['High kemarin (PDH)', levels.pdh, 'text-red-300'], ['Pivot R1', levels.r1, 'text-red-200/80'],
    ['Pivot', levels.pivot, 'text-white/80'], ['Close kemarin', levels.pdc, 'text-white/60'],
    ['Pivot S1', levels.s1, 'text-emerald-200/80'], ['Low kemarin (PDL)', levels.pdl, 'text-emerald-300'],
  ] : []
  const sorted = [...rows].sort((a, b) => b[1] - a[1])
  const insertAt = price ? sorted.findIndex(row => row[1] < price) : -1
  const rangeReady = levels && Number.isFinite(levels.todayHigh) && Number.isFinite(levels.todayLow) && levels.todayHigh > levels.todayLow && price
  const rangePos = rangeReady ? Math.min(100, Math.max(0, (price! - levels!.todayLow) / (levels!.todayHigh - levels!.todayLow) * 100)) : null
  const minutes = nextNews ? Math.round((nextNews.time - now) / 60_000) : null
  return (
    <Panel title="Level kunci hari ini" icon={Layers} info="Level dari candle D1 kemarin (bar Minggu sudah digabung ke Senin). Pivot klasik: P = (H+L+C)/3.">
      {levels ? (
        <ul className="space-y-1 text-[13px]">
          {sorted.map(([label, value, color], index) => (
            <li key={label}>
              {index === insertAt && price && <PriceMarker price={price} />}
              <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.03]">
                <span className="text-white/55">{label}</span>
                <span className="flex items-baseline gap-2 tabular-nums">
                  <span className={`font-semibold ${color}`}>{fmt(value)}</span>
                  {price && <span className="w-16 text-right text-[11px] text-white/35">{value > price ? '+' : '−'}{fmt(Math.abs(value - price))}</span>}
                </span>
              </div>
            </li>
          ))}
          {insertAt === -1 && price && <li><PriceMarker price={price} /></li>}
        </ul>
      ) : <p className="text-sm text-white/50">Menunggu candle D1…</p>}
      {rangePos !== null && levels && (
        <div className="mt-4">
          <div className="flex justify-between text-[11px] tabular-nums text-white/45"><span>Low hari ini {fmt(levels.todayLow)}</span><span>High {fmt(levels.todayHigh)}</span></div>
          <div className="relative mt-1.5 h-1.5 rounded-full bg-white/[0.08]" role="meter" aria-label="Posisi harga di range hari ini" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rangePos)}>
            <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b100e] bg-white" style={{ left: `${rangePos}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-white/45">Harga di {Math.round(rangePos)}% range hari ini ({formatXauPips(levels.todayHigh - levels.todayLow)}).</p>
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

function PriceMarker({ price }: { price: number }) {
  return (
    <div className="my-1 flex items-center gap-2 px-2 text-[11px] font-semibold text-primary">
      <span className="h-px flex-1 bg-primary/40" /> Harga {fmt(price)} <span className="h-px flex-1 bg-primary/40" />
    </div>
  )
}

// ───────────────────────── Daftar zona ─────────────────────────
const statusText = (zone: RankedZone) => zone.status === 'fresh' ? 'Segar' : `Diuji ${zone.touches}×`
function age(zone: RankedZone, now: number) {
  const minutes = Math.max(0, Math.round((now - zone.formedTime) / 60_000))
  return minutes < 60 ? `${minutes} m` : minutes < 1440 ? `${Math.round(minutes / 60)} j` : `${Math.round(minutes / 1440)} h`
}

export function ZoneList({ model, selectedId, onSelect, now }: { model: MappingModel; selectedId: string | null; onSelect: (id: string | null) => void; now: number }) {
  const supply = model.ranked.filter(zone => zone.kind === 'supply').sort((a, b) => b.low - a.low)
  const demand = model.ranked.filter(zone => zone.kind === 'demand').sort((a, b) => b.high - a.high)
  const { reaction } = model
  const decided = reaction.held + reaction.broke
  return (
    <Panel id="mapping-zones" title="Zona terdekat" icon={Layers} className="flex flex-col"
      info="Zona supply/demand aktif dari M15 & M30 (timeframe zona untuk scalping; entry dikonfirmasi di M1/M5). Kekuatan = impuls keluar zona, kesegaran, ketebalan, umur, timeframe, dan konfluensi. Ini deskripsi, bukan probabilitas.">
      <div className="space-y-1.5">
        {supply.length ? supply.map(zone => <ZoneRow key={zone.id} zone={zone} active={zone.id === selectedId} onSelect={onSelect} now={now} />)
          : <p className="rounded-lg border border-dashed border-white/10 px-3 py-2 text-xs text-white/45">Belum ada supply aktif di atas harga.</p>}
        {model.price && <PriceMarker price={model.price} />}
        {demand.length ? demand.map(zone => <ZoneRow key={zone.id} zone={zone} active={zone.id === selectedId} onSelect={onSelect} now={now} />)
          : <p className="rounded-lg border border-dashed border-white/10 px-3 py-2 text-xs text-white/45">Belum ada demand aktif di bawah harga.</p>}
      </div>
      <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] leading-relaxed text-white/55">
        <p className="font-semibold text-white/75">Seberapa bisa diandalkan?</p>
        <p className="mt-1">
          {decided >= 5
            ? <>Dari candle yang sedang dimuat, sentuhan pertama zona memantul ≥ 1R sebelum tembus pada <b className="text-white/80">{Math.round(reaction.held / decided * 100)}%</b> kasus (n={decided}). </>
            : 'Sampel sentuhan zona di data yang dimuat masih sedikit. '}
          Uji ulang data biquote belum menunjukkan keunggulan dibanding entri acak, jadi pakai zona sebagai <b className="text-white/80">area reaksi</b>, bukan sinyal entry.
        </p>
      </div>
    </Panel>
  )
}

function ZoneRow({ zone, active, onSelect, now }: { zone: RankedZone; active: boolean; onSelect: (id: string | null) => void; now: number }) {
  const demand = zone.kind === 'demand'
  return (
    <button type="button" aria-pressed={active} onClick={() => onSelect(active ? null : zone.id)}
      className={`group w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${active
        ? demand ? 'border-emerald-400/50 bg-emerald-400/[0.08]' : 'border-red-400/50 bg-red-400/[0.08]'
        : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'}`}>
      <span className="flex items-center justify-between gap-2">
        <span className={`flex items-center gap-1.5 text-xs font-semibold ${demand ? 'text-emerald-300' : 'text-red-300'}`}>
          <span aria-hidden="true" className={`size-2 rounded-sm ${demand ? 'bg-emerald-400' : 'bg-red-400'}`} />{zone.label}
          {zone.confluence.map(tf => <span key={tf} className="rounded bg-white/[0.07] px-1 text-[10px] font-medium text-white/60">+{tf}</span>)}
        </span>
        <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${zone.strengthLabel === 'Kuat' ? 'bg-primary/15 text-primary' : zone.strengthLabel === 'Sedang' ? 'bg-white/[0.07] text-white/70' : 'bg-white/[0.04] text-white/45'}`}>
          {zone.strengthLabel} {zone.strength}
        </span>
      </span>
      <span className="mt-1.5 flex items-baseline justify-between gap-2 tabular-nums">
        <span className="text-[15px] font-semibold text-white">{fmt(zone.low)} – {fmt(zone.high)}</span>
        <span className="text-[11px] text-white/55">{zone.distance === 0 ? 'Harga di dalam' : `${fmt(zone.distance)} · ${zone.distanceAtr.toFixed(1)}×ATR`}</span>
      </span>
      <span className="mt-1 block text-[11px] text-white/45">{statusText(zone)} · terbentuk {age(zone, now)} lalu · batal bila close {demand ? '<' : '>'} {fmt(zone.distal)}</span>
    </button>
  )
}

// ───────────────────────── Matriks lintas timeframe ─────────────────────────
export function TimeframeMatrix({ model }: { model: MappingModel }) {
  const { reads, align, price, ranked } = model
  const order: MapTF[] = ['D1', 'H4', 'H1', 'M30', 'M15', 'M5', 'M1']
  const role: Partial<Record<MapTF, string>> = { D1: 'Konteks', H4: 'Konteks', H1: 'Konteks', M30: 'Zona', M15: 'Zona + regime', M5: 'Entry', M1: 'Entry' }
  const position = (tf: MapTF) => {
    if (!price) return '—'
    const inside = ranked.find(zone => zone.tf === tf && zone.distance === 0)
    if (inside) return `Di ${inside.kind}`
    const read = reads.find(item => item.tf === tf)
    if (!read) return '—'
    const gap = (price - read.ema20) / read.atr
    return `${gap >= 0 ? '+' : ''}${gap.toFixed(1)}×ATR dari EMA20`
  }
  const scorePct = (align.score + 100) / 2
  return (
    <Panel title="Indikator lintas timeframe" icon={Radio}
      info="Arah = kemiringan EMA20 (5 candle) ≥ 0,3×ATR dan close di sisi yang sama. Uji ulang: D1/H4 searah dengan gerak berikutnya ±58–66%; M1–H1 tidak punya daya prediksi: M15/M30 dipakai untuk zona, M1/M5 untuk konfirmasi entry."
      right={<span className="text-[11px] tabular-nums text-white/50">Skor {align.score > 0 ? '+' : ''}{align.score}</span>}>
      <div className="mb-3">
        <div className="relative h-2 rounded-full bg-gradient-to-r from-red-500/50 via-white/10 to-emerald-500/50" role="meter" aria-label="Skor keselarasan" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={align.score}>
          <span className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow" style={{ left: `${scorePct}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-white/40"><span>Bearish selaras</span><span>{align.label}</span><span>Bullish selaras</span></div>
      </div>
      {align.conflicts.length > 0 && (
        <p className="mb-3 flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 text-xs text-amber-200">
          <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" /> Konflik: {align.conflicts.join(' · ')}
        </p>
      )}
      <div className="-mx-1 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead className="text-[11px] text-white/40">
            <tr><th className="px-2 py-1.5 font-medium">TF</th><th className="px-2 py-1.5 font-medium">Arah</th><th className="px-2 py-1.5 font-medium">EMA20</th><th className="px-2 py-1.5 font-medium">Struktur</th><th className="px-2 py-1.5 font-medium">Regime</th><th className="px-2 py-1.5 font-medium">Posisi harga</th></tr>
          </thead>
          <tbody>
            {order.map(tf => {
              const read = reads.find(item => item.tf === tf)
              return (
                <tr key={tf} className="border-t border-white/[0.05]">
                  <td className="px-2 py-2"><span className="font-semibold text-white/85">{tf}</span> <span className="text-[10px] text-white/35">{role[tf]}</span></td>
                  <td className="px-2 py-2">{read ? <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${TONE[read.direction].soft}`}>{dirWord[read.direction]}</span> : <span className="text-white/35">Tertunda</span>}</td>
                  <td className="px-2 py-2 tabular-nums text-white/65">{read ? `${read.slope >= 0 ? '+' : ''}${read.slope.toFixed(2)}×ATR` : '—'}</td>
                  <td className="px-2 py-2 text-white/65">{read?.structure ?? '—'}</td>
                  <td className="px-2 py-2"><span className={regimeTone(read?.regime).text}>{read?.regime ? regimeLabel[read.regime] : '—'}</span></td>
                  <td className="px-2 py-2 tabular-nums text-white/55">{position(tf)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

// ───────────────────────── Regime ─────────────────────────
const NO_ZONES: ZoneInput[] = []
const RANGE_LAYERS: ChartLayers = { zones: false, ema: true, vwap: false, levels: true }
const noop = () => {}

export function RegimeCard({ model, m15, onShowRange }: { model: MappingModel; m15: Bar[]; onShowRange?: () => void }) {
  const { regime, verdict, price } = model
  const tone = regimeTone(regime?.state)
  const history = regime?.history.slice(-48) ?? []
  const range = regime?.range ?? null
  const showRange = !!range && !!regime && (regime.state === 'sideways' || regime.potentialSideways || regime.previous === 'sideways')
  const rangeLevels = useMemo<ChartLevel[]>(() => range ? [
    { price: range.high, title: 'Range atas', color: 'rgba(125,211,252,0.9)', dashed: true },
    { price: (range.high + range.low) / 2, title: 'Tengah', color: 'rgba(255,255,255,0.3)' },
    { price: range.low, title: 'Range bawah', color: 'rgba(125,211,252,0.9)', dashed: true },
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
                <span className="text-sky-200">Range sideways M15 <b className="tabular-nums">{fmt(range.low)} – {fmt(range.high)}</b></span>
                {onShowRange && <button type="button" onClick={onShowRange} className="rounded-md px-2 py-1 font-semibold text-sky-200 hover:bg-sky-400/10">Buka di chart besar</button>}
              </div>
              <div className="grid grid-cols-2 gap-px border-y border-sky-400/10 bg-sky-400/10 text-xs sm:grid-cols-4">
                <RangeStat label="Batas atas" value={fmt(range.high)} sub={regime.rangeStats ? `disentuh ${regime.rangeStats.touchesTop}×` : undefined} />
                <RangeStat label="Batas bawah" value={fmt(range.low)} sub={regime.rangeStats ? `disentuh ${regime.rangeStats.touchesBottom}×` : undefined} />
                <RangeStat label="Lebar" value={`$${fmt(range.high - range.low)}`} sub={regime.rangeStats ? `${regime.rangeStats.widthAtr.toFixed(1)}×ATR · ${formatXauPips(range.high - range.low)}` : undefined} />
                <RangeStat label="Posisi harga" value={positionText} />
              </div>
              {m15.length > 0 && (
                <MappingChart compact tf="M15" bars={m15} zones={NO_ZONES} levels={rangeLevels} layers={RANGE_LAYERS} selectedId={null} onSelect={noop} />
              )}
              <p className="px-3 py-2 text-[11px] leading-relaxed text-white/45">Range = high/low 12 candle M15 terakhir. Sentuhan dihitung bila candle mendekati batas ≤0,2×ATR. Breakout baru sah bila close M15 di luar range lalu retest bertahan.</p>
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
    <Panel id="mapping-fomo" title="Risiko FOMO" icon={Flame}
      info="Seberapa jauh harga sudah lari. Uji ulang M5/M15: saat skor Tinggi, entry searah gerak hanya untung 12–30% dalam 8 candle (rata-rata rugi 0,8–1,4×ATR). Saat Rendah 54–57%.">
      {fomo ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <FomoColumn title="Beli (BUY)" side={fomo.buy} buy />
          <FomoColumn title="Jual (SELL)" side={fomo.sell} buy={false} />
        </div>
      ) : <p className="text-sm text-white/50">Menunggu harga dan candle M5/M15.</p>}
      {fomo && <p className="mt-3 text-[11px] text-white/40">ATR M15 {fmt(fomo.atr)} · EMA20 M15 {fmt(fomo.ema20)}{fomo.vwap !== null ? ` · VWAP sesi ${fmt(fomo.vwap)}` : ''}</p>}
    </Panel>
  )
}

function FomoColumn({ title, side, buy }: { title: string; side: FomoSide; buy: boolean }) {
  const tone = side.level === 'Tinggi' ? TONE.warning : side.level === 'Sedang' ? TONE.neutral : TONE.bullish
  return (
    <div className={`rounded-xl border p-3 ${side.level === 'Tinggi' ? 'border-amber-400/30 bg-amber-400/[0.05]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
      <div className="flex items-center justify-between">
        <span className={`text-xs font-bold ${buy ? 'text-emerald-300' : 'text-red-300'}`}>{title}</span>
        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tone.soft}`}>{side.level} · {side.score}</span>
      </div>
      <div className="relative mt-3 h-1.5 rounded-full bg-gradient-to-r from-emerald-500/50 via-white/15 to-amber-400/70" role="meter" aria-label={`Risiko FOMO ${title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={side.score}>
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b100e] bg-white transition-[left] duration-300" style={{ left: `${side.score}%` }} />
      </div>
      <p className="mt-2 min-h-8 text-[11px] leading-snug text-white/60">
        {side.level === 'Tinggi' ? 'Jangan kejar. ' : side.level === 'Sedang' ? 'Hati-hati mengejar. ' : 'Belum mengejar. '}
        {side.top ? `Pemicu utama: ${side.top.label.toLowerCase()} (${side.top.detail}).` : ''}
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
