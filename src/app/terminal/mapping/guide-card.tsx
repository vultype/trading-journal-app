'use client'

// Panduan entry lengkap: checklist 7 langkah dari data live terminal,
// rencana entry / stop / target, kalkulator lot, dan rutinitas eksekusi.
import { AlertTriangle, Calculator, Check, ChevronDown, Clock, Compass, XCircle } from 'lucide-react'
import { useState } from 'react'
import type { MappingModel } from '@/lib/mapping/model'
import type { EntryPlan, StepStatus } from '@/lib/mapping/guide'
import { BiasLadder } from './bias-ladder'
import { fmt, TONE } from './shared'
import { Panel } from './sections'

const STATUS: Record<StepStatus, { label: string; text: string; ring: string; Icon: React.ElementType }> = {
  ok: { label: 'Terpenuhi', text: 'text-emerald-300', ring: 'bg-emerald-400/15 ring-emerald-400/30', Icon: Check },
  warn: { label: 'Hati-hati', text: 'text-amber-300', ring: 'bg-amber-400/15 ring-amber-400/30', Icon: AlertTriangle },
  wait: { label: 'Menunggu', text: 'text-white/55', ring: 'bg-white/[0.06] ring-white/10', Icon: Clock },
  stop: { label: 'Berhenti', text: 'text-red-300', ring: 'bg-red-400/15 ring-red-400/30', Icon: XCircle },
}
const STEP_BAR: Record<StepStatus, string> = { ok: 'bg-emerald-400', warn: 'bg-amber-400', wait: 'bg-white/15', stop: 'bg-red-400' }

const ROUTINE = [
  'Pasang alert harga di area entry, lalu tunggu — jangan duduk menatap chart.',
  'Saat harga masuk area, turun ke M5 lalu M1. Biarkan pullback selesai.',
  'Tunggu candle penolakan (sumbu panjang, close menjauhi area) dan M5/M1 searah.',
  'Entry di candle berikutnya. Stop di balik area sesuai rencana — tidak digeser menjauh.',
  'Hitung lot dari kalkulator di atas agar risiko tetap sama tiap trade.',
  'Di target 1, ambil sebagian dan geser stop ke titik entry. Sisanya menuju target 2.',
  'Batalkan setup bila candle M15 close menembus area (zona rusak) — jangan berharap.',
]
const AVOID = [
  'Ada news USD berdampak tinggi ±30 menit.',
  'Harga di tengah range atau jauh dari zona (mengejar).',
  'Arah melawan bias hari ini (mis. sell saat bias bullish).',
  'Buy di atap range / sell di dasar range sebelum breakout terkonfirmasi.',
  'M15 transisi tanpa range / tren melemah / market sepi.',
  'M5 & M1 masih melawan arah yang Anda incar.',
  'Sudah rugi beruntun hari ini — berhenti, jangan balas dendam.',
]

function PlanView({ plan, active }: { plan: EntryPlan; active: boolean }) {
  const buy = plan.side === 'buy'
  const maxReward = Math.max(...plan.targets.map(target => target.pips), 1)
  const total = plan.stopPips + maxReward
  const [balance, setBalance] = useState('1000')
  const [riskPct, setRiskPct] = useState('1')
  const bal = Number(balance), pct = Number(riskPct)
  const riskUsd = Number.isFinite(bal) && Number.isFinite(pct) ? bal * pct / 100 : 0
  const lot = plan.stopPips > 0 ? Math.floor(riskUsd / (plan.stopPips * 10) * 100) / 100 : 0
  const tone = buy ? TONE.bullish : TONE.bearish
  return (
    <div className={`space-y-3 ${active ? '' : 'opacity-75'}`}>
      <div className={`rounded-xl px-3 py-2.5 ring-1 ring-inset ${tone.soft}`}>
        <p className="text-[11px] font-semibold uppercase tracking-wider opacity-80">{active ? 'Rencana' : 'Rencana (belum aktif)'} {buy ? 'BUY' : 'SELL'} · {plan.mode === 'range' ? 'main range' : plan.mode === 'breakout' ? 'breakout + retest' : 'ikut tren'}</p>
        <p className="mt-0.5 text-sm font-semibold">{plan.area} {fmt(plan.entryLow)} – {fmt(plan.entryHigh)}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <Cell label="Entry acuan" value={fmt(plan.entry)} />
        <Cell label="Stop (batal)" value={fmt(plan.stop)} sub={`${plan.stopPips} pips risiko`} tone="text-red-300" />
        {plan.targets.map(target => <Cell key={target.label} label={target.label} value={fmt(target.price)} sub={`+${target.pips} pips · R:R 1:${target.rr}`} tone="text-emerald-300" />)}
      </dl>
      <div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label="Perbandingan risiko dan target">
          <span className="bg-red-400/80" style={{ width: `${plan.stopPips / total * 100}%` }} />
          {plan.targets.map((target, index) => <span key={target.label} className={index === 0 ? 'bg-emerald-400/80' : 'bg-emerald-400/40'} style={{ width: `${(index === 0 ? target.pips : target.pips - plan.targets[0].pips) / total * 100}%` }} />)}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-white/40"><span>Risiko</span><span>Target 1 → 2</span></div>
      </div>
      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-white/75"><Calculator size={13} aria-hidden="true" /> Kalkulator lot</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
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
        {lot > 0 && <p className="mt-0.5 text-[11px] text-white/50">Di target 1 ≈ <b className="tabular-nums text-emerald-300">+${(plan.targets[0].pips * 10 * lot).toFixed(2)}</b> · bila stop kena ≈ <b className="tabular-nums text-red-300">−${(plan.stopPips * 10 * lot).toFixed(2)}</b></p>}
        <p className="mt-1.5 text-[10px] leading-snug text-white/35">Asumsi 1 lot = 100 oz ($10 per pip). Cek ukuran kontrak broker Anda; spread belum termasuk.</p>
      </div>
    </div>
  )
}

function Cell({ label, value, sub, tone = 'text-white' }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
      <dt className="text-[10px] text-white/45">{label}</dt>
      <dd className={`text-sm font-semibold tabular-nums ${tone}`}>{value}</dd>
      {sub && <dd className="text-[10px] tabular-nums text-white/45">{sub}</dd>}
    </div>
  )
}

export function EntryGuideCard({ model }: { model: MappingModel }) {
  const { guide } = model
  const [open, setOpen] = useState<string | null>(null)
  const tone = guide.state === 'ready' ? (guide.side === 'buy' ? TONE.bullish : TONE.bearish)
    : guide.state === 'blocked' ? TONE.warning : TONE.neutral
  return (
    <Panel id="mapping-guide" title="Panduan entry" icon={Compass}
      info="Urutan: 1) bias hari ini (D1, H4, H1, posisi vs Pivot) menentukan ARAH — panduan tidak pernah menyarankan entry melawannya; 2) kondisi M15 menentukan CARA (ikut tren, main range, atau breakout + retest); 3) M5/M1 menentukan TIMING. Checklist 7 langkah dari data live terminal. Entry baru layak bila semua langkah terpenuhi (kuning = boleh tapi hati-hati). Ini alat disiplin, bukan sinyal: uji ulang data belum menunjukkan zona punya keunggulan entry, jadi eksekusi dan manajemen risiko tetap di tangan Anda.">
      {guide.steps.length > 0 && <div className="mb-3"><BiasLadder model={model} /></div>}
      <div className={`rounded-xl px-4 py-3 ring-1 ring-inset ${tone.soft}`}>
        <p role="status" className="text-xl font-semibold">{guide.headline}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-white/75"><b className="font-semibold text-white/90">Yang ditunggu:</b> {guide.next}</p>
      </div>
      {guide.steps.length > 0 && (
        <div className="mt-3 flex items-center gap-3">
          <div className="flex flex-1 gap-1" aria-hidden="true">{guide.steps.map(step => <span key={step.key} className={`h-1.5 flex-1 rounded-full ${STEP_BAR[step.status]}`} />)}</div>
          <span className="text-[11px] tabular-nums text-white/55">{guide.met}/{guide.steps.length} syarat</span>
        </div>
      )}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <ol className="space-y-1.5">
          {guide.steps.map((step, index) => {
            const meta = STATUS[step.status]
            const expanded = open === step.key
            return (
              <li key={step.key}>
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : step.key)}
                  className="flex w-full items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-left transition-colors hover:border-white/20 hover:bg-white/[0.045]">
                  <span className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full ring-1 ring-inset ${meta.ring} ${meta.text}`}><meta.Icon size={13} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-white/90">{index + 1}. {step.title}</span>
                      <span className={`text-[10px] font-semibold ${meta.text}`}>{meta.label}</span>
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-white/60">{step.detail}</span>
                    {expanded && <span className="mt-2 block rounded-lg bg-white/[0.04] px-2.5 py-2 text-[11px] leading-relaxed text-white/65"><b className="font-semibold text-white/80">Cara memeriksa:</b> {step.howto}</span>}
                  </span>
                  <ChevronDown size={14} aria-hidden="true" className={`mt-1 shrink-0 text-white/35 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </button>
              </li>
            )
          })}
          {guide.steps.length === 0 && <li className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-sm text-white/50">{guide.next}</li>}
        </ol>
        <div>
          {guide.plan ? <PlanView plan={guide.plan} active={guide.state === 'ready'} /> : (
            <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-sm leading-relaxed text-white/50">Rencana entry (area, stop, target, rasio risiko:reward, kalkulator lot) muncul begitu ada setup searah bias hari ini — M15 trending searah, harga di tepi range, atau breakout searah bias.</p>
          )}
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <details className="group rounded-xl border border-white/[0.06] bg-white/[0.02]">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-white/75 hover:text-white [&::-webkit-details-marker]:hidden">
            Rutinitas eksekusi (7 langkah) <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </summary>
          <ol className="list-decimal space-y-1.5 border-t border-white/[0.06] py-3 pl-8 pr-3 text-xs leading-relaxed text-white/65">{ROUTINE.map(item => <li key={item}>{item}</li>)}</ol>
        </details>
        <details className="group rounded-xl border border-red-400/15 bg-red-400/[0.03]">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-red-200/90 hover:text-red-100 [&::-webkit-details-marker]:hidden">
            Jangan entry bila… <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </summary>
          <ul className="space-y-1.5 border-t border-red-400/10 px-3 py-3 text-xs leading-relaxed text-white/65">{AVOID.map(item => <li key={item} className="flex gap-2"><span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-red-300/60" />{item}</li>)}</ul>
        </details>
      </div>
      <p className="mt-3 text-[11px] text-white/40">Eksekusi tetap di tangan Anda. Ini bukan jaminan profit dan bukan saran investasi.</p>
    </Panel>
  )
}
