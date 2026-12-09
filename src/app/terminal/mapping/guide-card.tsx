'use client'

// Panduan entry: 3 fase (Konteks → Lokasi → Pemicu) yang bisa diklik per langkah,
// tiket trade dengan tangga harga (TP / entry / harga / SL), setup utama vs scalp tipis,
// kalkulator lot, rutinitas, dan larangan.
import { AlertTriangle, Calculator, Check, ChevronDown, Clock, Compass, Crosshair, ShieldBan, Zap, XCircle } from 'lucide-react'
import { useState } from 'react'
import type { MappingModel } from '@/lib/mapping/model'
import type { EntryPlan, GuideStep, StepStatus } from '@/lib/mapping/guide'
import { BiasLadder } from './bias-ladder'
import { fmt, TONE } from './shared'
import { Panel } from './sections'

export const STATUS: Record<StepStatus, { label: string; text: string; ring: string; dot: string; Icon: React.ElementType }> = {
  ok: { label: 'Terpenuhi', text: 'text-emerald-300', ring: 'bg-emerald-400/15 ring-emerald-400/35', dot: 'bg-emerald-400', Icon: Check },
  warn: { label: 'Hati-hati', text: 'text-amber-300', ring: 'bg-amber-400/15 ring-amber-400/35', dot: 'bg-amber-400', Icon: AlertTriangle },
  wait: { label: 'Menunggu', text: 'text-white/55', ring: 'bg-white/[0.05] ring-white/12', dot: 'bg-white/20', Icon: Clock },
  stop: { label: 'Berhenti', text: 'text-red-300', ring: 'bg-red-400/15 ring-red-400/35', dot: 'bg-red-400', Icon: XCircle },
}

/** Pengelompokan 7 langkah jadi 3 fase — dipakai juga di kartu Kesimpulan. */
export const PHASES = [
  { key: 'context', title: 'Konteks', hint: 'boleh trading & arah', steps: ['safe', 'bias', 'regime'] },
  { key: 'location', title: 'Lokasi', hint: 'harga di tempat yang benar', steps: ['zone', 'chase'] },
  { key: 'trigger', title: 'Pemicu', hint: 'timing masuk', steps: ['entry-tf', 'candle'] },
] as const

export function phaseStatus(steps: GuideStep[]): StepStatus {
  if (steps.some(step => step.status === 'stop')) return 'stop'
  if (steps.some(step => step.status === 'wait')) return 'wait'
  if (steps.some(step => step.status === 'warn')) return 'warn'
  return 'ok'
}

const ROUTINE = [
  'Pasang alert harga di area entry, lalu tunggu — jangan menatap chart terus.',
  'Saat harga masuk area, turun ke M5 lalu M1. Biarkan pullback selesai.',
  'Tunggu candle penolakan (sumbu panjang, close menjauhi area) dan M5/M1 searah.',
  'Entry di candle berikutnya. Stop di balik area sesuai rencana — tidak digeser menjauh.',
  'Hitung lot dari kalkulator agar risiko tetap sama tiap trade.',
  'Di TP1 ambil sebagian dan geser stop ke titik entry. Sisanya menuju TP2.',
  'Batalkan setup bila candle M15 close menembus area — jangan berharap.',
]
const AVOID = [
  'Ada news USD berdampak tinggi ±30 menit.',
  'Harga di tengah range atau jauh dari zona (mengejar).',
  'Buy di atap range / sell di dasar range sebelum breakout terkonfirmasi.',
  'M5 & M1 masih melawan arah yang Anda incar.',
  'Scalp melawan bias dengan lot besar atau target jauh.',
  'Sudah rugi beruntun hari ini — berhenti, jangan balas dendam.',
]

function ProgressRing({ met, total, color }: { met: number; total: number; color: string }) {
  const pct = total ? met / total : 0
  return (
    <div className="relative size-[68px] shrink-0">
      <svg viewBox="0 0 36 36" className="size-[68px] -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
        <circle cx="18" cy="18" r="15.5" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${pct * 97.4} 97.4`} className="transition-[stroke-dasharray] duration-500" />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-semibold tabular-nums leading-none">{met}/{total}</span>
        <span className="mt-0.5 text-[8px] uppercase tracking-wider text-white/40">syarat</span>
      </span>
    </div>
  )
}

/** Tangga harga vertikal: posisi TP, area entry, harga sekarang, dan SL sesuai skala harga. */
function PriceLadder({ plan, price }: { plan: EntryPlan; price: number }) {
  const buy = plan.side === 'buy'
  const values = [plan.stop, plan.entryLow, plan.entryHigh, price, ...plan.targets.map(t => t.price)]
  const hi = Math.max(...values), lo = Math.min(...values)
  const pad = (hi - lo) * 0.13 || 1
  const top = hi + pad, span = top - (lo - pad)
  const y = (v: number) => ((top - v) / span) * 100
  const marks = [
    ...plan.targets.map((t, i) => ({ key: `tp${i}`, v: t.price, label: `TP${i + 1}`, sub: `${t.label} · +${t.pips} pips · 1:${t.rr}`, color: 'bg-emerald-400', text: 'text-emerald-300' })),
    { key: 'sl', v: plan.stop, label: 'SL', sub: `−${plan.stopPips} pips`, color: 'bg-red-400', text: 'text-red-300' },
  ]
  const entryTop = y(plan.entryHigh), entryBottom = y(plan.entryLow)
  return (
    <div className="relative h-56 rounded-xl border border-white/[0.06] bg-black/20" role="img"
      aria-label={`Tangga harga: SL ${fmt(plan.stop)}, area entry ${fmt(plan.entryLow)}–${fmt(plan.entryHigh)}, ${plan.targets.map((t, i) => `TP${i + 1} ${fmt(t.price)}`).join(', ')}`}>
      {/* zona untung / rugi */}
      <span className="absolute inset-x-0 bg-emerald-400/[0.05]" style={buy ? { top: `${y(Math.max(...plan.targets.map(t => t.price)))}%`, bottom: `${100 - entryTop}%` } : { top: `${entryBottom}%`, bottom: `${100 - y(Math.min(...plan.targets.map(t => t.price)))}%` }} />
      <span className="absolute inset-x-0 bg-red-400/[0.06]" style={buy ? { top: `${entryBottom}%`, bottom: `${100 - y(plan.stop)}%` } : { top: `${y(plan.stop)}%`, bottom: `${100 - entryTop}%` }} />
      {/* area entry */}
      <span className={`absolute inset-x-0 border-y ${buy ? 'border-emerald-400/50 bg-emerald-400/15' : 'border-red-400/50 bg-red-400/15'}`} style={{ top: `${entryTop}%`, height: `${Math.max(1.5, entryBottom - entryTop)}%` }} />
      <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-black/40 px-1 text-[10px] font-semibold text-white/75" style={{ top: `${(entryTop + entryBottom) / 2}%` }}>Entry {fmt(plan.entryLow)}–{fmt(plan.entryHigh)}</span>
      {marks.map(mark => (
        <div key={mark.key} className="absolute inset-x-0 -translate-y-1/2" style={{ top: `${y(mark.v)}%` }}>
          <span className={`block h-px w-full ${mark.color} opacity-70`} />
          <span className="absolute right-2 -translate-y-1/2 text-right text-[10px] leading-tight">
            <b className={`font-semibold ${mark.text}`}>{mark.label} {fmt(mark.v)}</b>
            <span className="block text-white/45">{mark.sub}</span>
          </span>
        </div>
      ))}
      <div className="absolute inset-x-0 -translate-y-1/2" style={{ top: `${y(price)}%` }}>
        <span className="block h-0 w-full border-t border-dashed border-white/70" />
        <span className="absolute left-2 -translate-y-1/2 rounded bg-white px-1.5 py-px text-[10px] font-semibold tabular-nums text-black">Harga {fmt(price)}</span>
      </div>
    </div>
  )
}

function LotCalculator({ plan }: { plan: EntryPlan }) {
  const [balance, setBalance] = useState('1000')
  const [riskPct, setRiskPct] = useState(plan.counter || plan.mode === 'scalp' ? '0.5' : '1')
  const bal = Number(balance), pct = Number(riskPct)
  const riskUsd = Number.isFinite(bal) && Number.isFinite(pct) ? bal * pct / 100 : 0
  const lot = plan.stopPips > 0 ? Math.floor(riskUsd / (plan.stopPips * 10) * 100) / 100 : 0
  return (
    <details className="group rounded-xl border border-white/[0.07] bg-white/[0.02]">
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-white/75 hover:text-white [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5"><Calculator size={13} aria-hidden="true" /> Kalkulator lot</span>
        <span className="flex items-center gap-2 tabular-nums text-primary">{lot.toFixed(2)} lot<ChevronDown size={14} aria-hidden="true" className="text-white/40 transition-transform group-open:rotate-180" /></span>
      </summary>
      <div className="border-t border-white/[0.06] p-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] text-white/50">Modal ($)
            <input inputMode="decimal" value={balance} onChange={event => setBalance(event.target.value)}
              className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-sm tabular-nums text-white outline-none focus:border-primary/50" />
          </label>
          <label className="text-[11px] text-white/50">Risiko per trade (%)
            <input inputMode="decimal" value={riskPct} onChange={event => setRiskPct(event.target.value)}
              className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-sm tabular-nums text-white outline-none focus:border-primary/50" />
          </label>
        </div>
        <p className="mt-2 text-sm text-white/80">Risiko <b className="tabular-nums">${riskUsd.toFixed(2)}</b> → lot maksimum <b className="tabular-nums text-primary">{lot.toFixed(2)}</b></p>
        {lot === 0 && riskUsd > 0 && <p className="mt-0.5 text-[11px] text-amber-300/80">Risiko terlalu kecil untuk stop {plan.stopPips} pips (min. 0,01 lot = ${(plan.stopPips * 0.1).toFixed(2)}).</p>}
        {lot > 0 && <p className="mt-0.5 text-[11px] text-white/50">Di TP1 ≈ <b className="tabular-nums text-emerald-300">+${(plan.targets[0].pips * 10 * lot).toFixed(2)}</b> · bila SL kena ≈ <b className="tabular-nums text-red-300">−${(plan.stopPips * 10 * lot).toFixed(2)}</b></p>}
        <p className="mt-1.5 text-[10px] leading-snug text-white/35">Asumsi 1 lot = 100 oz ($10 per pip). Cek ukuran kontrak broker Anda; spread belum termasuk.</p>
      </div>
    </details>
  )
}

const MODE_LABEL: Record<EntryPlan['mode'], string> = { trend: 'Ikut tren', range: 'Main range', breakout: 'Breakout + retest', scalp: 'Scalp tipis' }

function TradeTicket({ model }: { model: MappingModel }) {
  const { guide, price } = model
  const options = [
    ...(guide.plan ? [{ key: 'main' as const, label: 'Setup utama', plan: guide.plan, note: guide.state === 'ready' ? 'Semua syarat terpenuhi.' : 'Belum aktif — tunggu syarat di kiri terpenuhi.', active: guide.state === 'ready' }] : []),
    ...(guide.scalp ? [{ key: 'scalp' as const, label: guide.scalp.plan.counter ? 'Scalp lawan bias' : 'Scalp tipis', plan: guide.scalp.plan, note: guide.scalp.note, active: true }] : []),
  ]
  const [pick, setPick] = useState<'main' | 'scalp'>('main')
  const current = options.find(option => option.key === pick) ?? options[0]
  if (!current || !price) {
    return (
      <div className="grid h-full min-h-56 place-items-center rounded-xl border border-dashed border-white/10 p-4 text-center text-sm leading-relaxed text-white/50">
        <span><Crosshair size={18} aria-hidden="true" className="mx-auto mb-2 text-white/30" />Tiket trade (entry, SL, TP, lot) muncul saat ada setup searah bias — atau saat harga menyentuh zona untuk scalp tipis.</span>
      </div>
    )
  }
  const { plan } = current
  const buy = plan.side === 'buy'
  const tone = plan.counter ? TONE.warning : buy ? TONE.bullish : TONE.bearish
  return (
    <div className="space-y-3">
      {options.length > 1 && (
        <div role="tablist" aria-label="Pilih setup" className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-1">
          {options.map(option => (
            <button key={option.key} role="tab" type="button" aria-selected={current.key === option.key} onClick={() => setPick(option.key)}
              className={`min-h-9 rounded-lg text-xs font-semibold transition-colors ${current.key === option.key ? 'bg-white/[0.1] text-white' : 'text-white/50 hover:text-white'}`}>{option.label}</button>
          ))}
        </div>
      )}
      <div className={`flex items-start justify-between gap-3 rounded-xl px-3 py-2.5 ring-1 ring-inset ${tone.soft}`}>
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider opacity-85">
            {plan.counter ? <Zap size={12} aria-hidden="true" /> : null}{buy ? 'BUY' : 'SELL'} · {MODE_LABEL[plan.mode]}{current.active ? '' : ' · belum aktif'}
          </p>
          <p className="mt-0.5 text-sm font-semibold">{plan.area}</p>
          <p className="mt-0.5 text-[11px] leading-snug opacity-80">{current.note}</p>
        </div>
        <span className="shrink-0 text-right text-[11px] tabular-nums">
          <span className="block text-white/50">R:R</span>
          <b className="text-base">1:{plan.targets[0]?.rr ?? '—'}</b>
        </span>
      </div>
      <PriceLadder plan={plan} price={price} />
      <dl className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg bg-white/[0.03] px-2 py-1.5"><dt className="text-[10px] text-white/45">Entry</dt><dd className="font-semibold tabular-nums">{fmt(plan.entry)}</dd></div>
        <div className="rounded-lg bg-red-400/[0.06] px-2 py-1.5"><dt className="text-[10px] text-white/45">SL</dt><dd className="font-semibold tabular-nums text-red-300">{fmt(plan.stop)}</dd></div>
        <div className="rounded-lg bg-emerald-400/[0.06] px-2 py-1.5"><dt className="text-[10px] text-white/45">TP1</dt><dd className="font-semibold tabular-nums text-emerald-300">{fmt(plan.targets[0].price)}</dd></div>
      </dl>
      <LotCalculator key={`${current.key}-${plan.stopPips}`} plan={plan} />
    </div>
  )
}

export function EntryGuideCard({ model }: { model: MappingModel }) {
  const { guide } = model
  const firstOpen = guide.steps.find(step => step.status === 'wait' || step.status === 'stop')?.key ?? guide.steps[0]?.key ?? null
  const [picked, setPicked] = useState<string | null>(null)
  const [tab, setTab] = useState<'routine' | 'avoid'>('routine')
  const selected = guide.steps.find(step => step.key === (picked ?? firstOpen)) ?? null
  const color = guide.state === 'ready' ? (guide.side === 'buy' ? TONE.bullish.hex : TONE.bearish.hex) : guide.state === 'blocked' ? TONE.warning.hex : 'rgba(255,255,255,0.55)'
  const sideTone = guide.side === 'buy' ? TONE.bullish : guide.side === 'sell' ? TONE.bearish : TONE.neutral
  const stepIndex = (key: string) => guide.steps.findIndex(step => step.key === key) + 1

  return (
    <Panel id="mapping-guide" title="Panduan entry" icon={Compass} guide="guide"
      info="Urutan: 1) bias hari ini (D1, H4, H1, posisi vs Pivot) menentukan ARAH setup utama; 2) kondisi M15 menentukan CARA (ikut tren, main range, atau breakout + retest); 3) M5/M1 menentukan TIMING. Bila harga menyentuh zona di luar setup utama (mis. melawan bias), muncul tab Scalp tipis dengan target pendek. Ini alat disiplin, bukan sinyal: eksekusi dan manajemen risiko tetap di tangan Anda.">
      {guide.steps.length > 0 && <div className="mb-4"><BiasLadder model={model} /></div>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <div className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4"
            style={{ backgroundImage: `radial-gradient(120% 120% at 0% 0%, ${color}22, transparent 60%)` }}>
            <ProgressRing met={guide.met} total={guide.steps.length || 7} color={color} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {guide.side !== 'wait' && <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold tracking-wide ring-1 ring-inset ${sideTone.soft}`}>{guide.side.toUpperCase()}</span>}
                {guide.mode !== 'none' && <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-white/65">{MODE_LABEL[guide.mode]}</span>}
                {guide.scalp && <span className="rounded-md bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/25">Scalp tipis tersedia</span>}
              </div>
              <p role="status" className="mt-1 text-lg font-semibold leading-snug">{guide.headline}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-white/70"><b className="font-semibold text-white/85">Yang ditunggu:</b> {guide.next}</p>
            </div>
          </div>

          {guide.steps.length > 0 && (
            <>
              <ol className="grid grid-cols-3 gap-2" aria-label="Fase panduan entry">
                {PHASES.map(phase => {
                  const steps = guide.steps.filter(step => (phase.steps as readonly string[]).includes(step.key))
                  const st = STATUS[phaseStatus(steps)]
                  return (
                    <li key={phase.key} className={`rounded-xl p-2.5 ring-1 ring-inset ${st.ring}`}>
                      <p className={`flex items-center gap-1 text-[11px] font-semibold ${st.text}`}><st.Icon size={12} aria-hidden="true" />{phase.title}</p>
                      <p className="text-[10px] text-white/40">{phase.hint}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {steps.map(step => {
                          const meta = STATUS[step.status]
                          const active = selected?.key === step.key
                          return (
                            <button key={step.key} type="button" onClick={() => setPicked(step.key)} aria-pressed={active} title={step.title}
                              className={`grid size-8 place-items-center rounded-lg text-[11px] font-semibold tabular-nums ring-1 ring-inset transition-all ${meta.ring} ${meta.text} ${active ? 'scale-110 ring-2 ring-white/60' : 'hover:ring-white/40'}`}>
                              {stepIndex(step.key)}
                            </button>
                          )
                        })}
                      </div>
                    </li>
                  )
                })}
              </ol>
              {selected && (() => {
                const meta = STATUS[selected.status]
                const index = stepIndex(selected.key)
                return (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5" aria-live="polite">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-sm font-semibold"><span className={`grid size-6 place-items-center rounded-full ring-1 ring-inset ${meta.ring} ${meta.text}`}><meta.Icon size={13} aria-hidden="true" /></span>{index}. {selected.title}</p>
                      <span className={`text-[11px] font-semibold ${meta.text}`}>{meta.label}</span>
                    </div>
                    <p className="mt-2 text-[13px] leading-relaxed text-white/80">{selected.detail}</p>
                    <p className="mt-2 rounded-lg bg-black/25 px-3 py-2 text-xs leading-relaxed text-white/60"><b className="font-semibold text-white/75">Cara memeriksa:</b> {selected.howto}</p>
                    <div className="mt-3 flex justify-between">
                      <button type="button" disabled={index <= 1} onClick={() => setPicked(guide.steps[index - 2]?.key ?? null)} className="min-h-8 rounded-lg px-2.5 text-xs font-semibold text-white/55 hover:bg-white/[0.06] hover:text-white disabled:opacity-30">← Sebelumnya</button>
                      <button type="button" disabled={index >= guide.steps.length} onClick={() => setPicked(guide.steps[index]?.key ?? null)} className="min-h-8 rounded-lg px-2.5 text-xs font-semibold text-white/55 hover:bg-white/[0.06] hover:text-white disabled:opacity-30">Berikutnya →</button>
                    </div>
                  </div>
                )
              })()}
            </>
          )}
        </div>
        <TradeTicket model={model} />
      </div>

      <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02]">
        <div role="tablist" aria-label="Kebiasaan eksekusi" className="flex gap-1 border-b border-white/[0.06] p-1">
          {([['routine', 'Rutinitas eksekusi', Check], ['avoid', 'Jangan entry bila…', ShieldBan]] as const).map(([key, label, Icon]) => (
            <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${tab === key ? key === 'avoid' ? 'bg-red-400/10 text-red-200' : 'bg-white/[0.08] text-white' : 'text-white/50 hover:text-white'}`}>
              <Icon size={13} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        {tab === 'routine'
          ? <ol className="grid gap-x-6 gap-y-1.5 p-3 text-xs leading-relaxed text-white/65 md:grid-cols-2">{ROUTINE.map((item, i) => <li key={item} className="flex gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[10px] font-semibold tabular-nums text-white/60">{i + 1}</span>{item}</li>)}</ol>
          : <ul className="grid gap-x-6 gap-y-1.5 p-3 text-xs leading-relaxed text-white/65 md:grid-cols-2">{AVOID.map(item => <li key={item} className="flex gap-2"><XCircle size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-red-300/70" />{item}</li>)}</ul>}
      </div>
      <p className="mt-3 text-[11px] text-white/40">Eksekusi tetap di tangan Anda. Ini bukan jaminan profit dan bukan saran investasi.</p>
    </Panel>
  )
}
