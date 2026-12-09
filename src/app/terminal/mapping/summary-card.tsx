'use client'

// Kesimpulan untuk scalping: stance besar (FOKUS BUY / FOKUS SELL / TUNGGU /
// HINDARI), meter arah, kesiapan entry 7 langkah, dan zona yang dipantau.
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronDown, Crosshair, ListChecks, Minus, Send, ShieldAlert, Target, Zap } from 'lucide-react'
import type { MappingModel } from '@/lib/mapping/model'
import { PHASES, phaseStatus, STATUS } from './guide-card'
import { toPips } from '@/lib/mapping/words'
import { BiasLadder } from './bias-ladder'
import { DirectionGauge, meterZone } from './meter'
import { Chip, dirWord, regimeText, fmt, fomoTone, regimeTone, tfCounts, TONE, wib, zoneAway } from './shared'


function stance(model: MappingModel) {
  const { summary } = model
  if (model.marketClosed) return { label: 'PASAR TUTUP', tone: TONE.neutral, Icon: Minus }
  if (!model.fresh) return { label: 'DATA TERTUNDA', tone: TONE.warning, Icon: AlertTriangle }
  if (model.news) return { label: 'HINDARI ENTRY', tone: TONE.warning, Icon: ShieldAlert }
  if (summary.tone === 'bullish') return { label: 'FOKUS BUY', tone: TONE.bullish, Icon: ArrowUpRight }
  if (summary.tone === 'bearish') return { label: 'FOKUS SELL', tone: TONE.bearish, Icon: ArrowDownRight }
  if (summary.tone === 'warning') return { label: 'HATI-HATI', tone: TONE.warning, Icon: AlertTriangle }
  return { label: 'TUNGGU', tone: TONE.neutral, Icon: Minus }
}

export function SummaryCard({ model, onFocusZone }: { model: MappingModel; onFocusZone: (id: string) => void }) {
  const { summary, dayBias, regime, fomo, meter, touch, guide } = model
  const st = stance(model)
  const tone = TONE[summary.tone]
  // Sisi yang dinilai = sisi panduan entry (selalu searah bias hari ini).
  const side = guide.side === 'sell' ? 'bearish' : guide.side === 'buy' ? 'bullish' : dayBias.direction
  const fomoSide = side === 'bearish' ? fomo?.sell : fomo?.buy
  const counts = tfCounts(model)
  const zone = meterZone(meter)
  return (
    <section aria-label="Kesimpulan market" className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b100e] p-5 sm:p-6"
      style={{ backgroundImage: `radial-gradient(120% 90% at 0% 0%, ${tone.hex}1f, transparent 55%)`, boxShadow: `inset 0 1px 0 0 ${tone.hex}55` }}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold tracking-wide ring-1 ring-inset ${st.tone.soft}`}>
              <st.Icon size={14} aria-hidden="true" />{st.label}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-white/40"><Target size={12} aria-hidden="true" /> Kesimpulan untuk scalping</span>
          </div>
          <h2 role="status" className={`mt-3 text-2xl font-semibold leading-tight tracking-tight sm:text-[28px] ${tone.text}`}>{summary.headline}</h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-white/80">{summary.action}</p>
          {touch && (
            <p className={`mt-3 inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 ring-inset ${TONE[touch.direction].soft}`}>
              <Send size={12} aria-hidden="true" /> Harga di area {touch.direction === 'bullish' ? 'buy' : 'sell'}{touch.counter ? ' (scalp melawan bias)' : ' searah bias hari ini'} — notifikasi Telegram dikirim
            </p>
          )}
        </div>
        <div className="flex flex-col items-center text-center">
          <div className="w-[210px] max-w-full"><DirectionGauge score={meter} /></div>
          <p className="-mt-1 text-sm font-semibold" style={{ color: zone.color }}>{zone.name} <span className="tabular-nums text-white/45">({meter > 0 ? '+' : ''}{meter})</span></p>
          <p className="mt-1 text-[11px] leading-snug text-white/45">Arah gabungan: bias hari ini 50% · M15 30% · M5/M1 20%</p>
        </div>
      </div>

      {!model.marketClosed && model.regime && <div className="mt-4"><BiasLadder model={model} compact /></div>}

      {guide.steps.length > 0 && (
        <div className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-white/65"><ListChecks size={13} aria-hidden="true" /> Kesiapan entry</p>
            <a href="#mapping-guide" className="text-[11px] font-semibold text-white/45 hover:text-primary">Panduan lengkap ↓</a>
          </div>
          <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-3">
            <div className="text-center">
              <p className="text-2xl font-semibold tabular-nums leading-none">{guide.met}<span className="text-sm text-white/40">/{guide.steps.length}</span></p>
              <p className="mt-0.5 text-[10px] text-white/40">syarat</p>
            </div>
            <ol className="grid grid-cols-3 gap-1.5" aria-label="Fase kesiapan">
              {PHASES.map((phase, i) => {
                const steps = guide.steps.filter(step => (phase.steps as readonly string[]).includes(step.key))
                const st = STATUS[phaseStatus(steps)]
                return (
                  <li key={phase.key} className={`relative rounded-lg px-2 py-1.5 ring-1 ring-inset ${st.ring}`} title={steps.map(step => `${step.title}: ${STATUS[step.status].label}`).join(' · ')}>
                    <p className={`flex items-center gap-1 text-[11px] font-semibold ${st.text}`}><st.Icon size={11} aria-hidden="true" />{i + 1}. {phase.title}</p>
                    <span className="mt-1 flex gap-0.5" aria-hidden="true">{steps.map(step => <span key={step.key} className={`h-1 flex-1 rounded-full ${STATUS[step.status].dot}`} />)}</span>
                  </li>
                )
              })}
            </ol>
          </div>
          <p className="mt-2.5 text-xs leading-snug text-white/70"><b className="font-semibold text-white/85">Yang ditunggu:</b> {guide.next}</p>
          {guide.scalp && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-400/[0.08] px-2.5 py-1.5 text-[11px] leading-snug text-amber-200 ring-1 ring-inset ring-amber-400/20">
              <Zap size={12} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span><b className="font-semibold">Scalp tipis {guide.scalp.plan.side.toUpperCase()}</b> di {guide.scalp.plan.area} · SL {fmt(guide.scalp.plan.stop)} · TP1 {fmt(guide.scalp.plan.targets[0].price)}. {guide.scalp.note}</span>
            </p>
          )}
        </div>
      )}

      {summary.watch.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-[11px] font-semibold text-white/55">Zona yang dipantau</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {summary.watch.map(item => {
              const demand = item.zone.kind === 'demand'
              const close = item.zone.distance === 0 ? 100 : Math.max(4, 100 - toPips(item.zone.distance) / 2)
              return (
                <button key={item.zone.id} type="button" onClick={() => onFocusZone(item.zone.id)}
                  className={`group flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${demand ? 'border-emerald-400/25 bg-emerald-400/[0.05] hover:bg-emerald-400/[0.1]' : 'border-red-400/25 bg-red-400/[0.05] hover:bg-red-400/[0.1]'}`}>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[11px] font-semibold ${demand ? 'text-emerald-300' : 'text-red-300'}`}>{item.role} · {item.zone.label}</span>
                    <span className="block text-[15px] font-semibold tabular-nums text-white">{fmt(item.zone.low)} – {fmt(item.zone.high)}</span>
                    <span className="mt-1.5 block h-1 rounded-full bg-white/[0.08]" aria-hidden="true"><span className={`block h-full rounded-full ${demand ? 'bg-emerald-400' : 'bg-red-400'}`} style={{ width: `${close}%` }} /></span>
                    <span className="mt-1 block text-[11px] text-white/55">{zoneAway(item.zone)} · {item.zone.strengthLabel.toLowerCase()} · batal bila close {demand ? '<' : '>'} {fmt(item.zone.distal)}</span>
                  </span>
                  <Crosshair size={16} aria-hidden="true" className="shrink-0 text-white/40 group-hover:text-primary" />
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Chip label="Bias hari ini" value={dirWord[dayBias.direction]} tone={TONE[dayBias.direction]} sub={dayBias.summary} />
        <Chip label="Kondisi M15" value={regimeText(regime)} tone={regimeTone(regime?.state)}
          sub={regime ? `Sejak ${wib(regime.since + 900_000)} · yakin ${regime.confidence}%` : undefined} />
        <Chip label={`Risiko mengejar ${side === 'bearish' ? 'sell' : 'buy'}`} value={fomoSide ? fomoSide.verdict : '—'} tone={fomoTone(fomoSide)}
          sub={fomoSide ? fomoSide.explain : 'Menunggu candle M5/M15'} />
        <Chip label={`Keselarasan ${counts.total} timeframe`} value={counts.label}
          tone={counts.label === 'Mayoritas bullish' ? TONE.bullish : counts.label === 'Mayoritas bearish' ? TONE.bearish : TONE.neutral}
          sub={`${counts.up.length} bullish · ${counts.down.length} bearish · ${counts.flat} netral`} />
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
