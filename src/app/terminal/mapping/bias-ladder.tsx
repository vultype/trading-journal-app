'use client'

// Hierarki keputusan dalam satu baris: 1 Arah (bias hari ini) → 2 Cara (M15) → 3 Timing (M5/M1).
// Dipakai di kartu Kesimpulan dan Panduan entry supaya keduanya membaca urutan yang sama.
import { ChevronRight } from 'lucide-react'
import type { Direction } from '@/lib/mapping/core'
import type { MappingModel } from '@/lib/mapping/model'
import { dirWord, regimeText, TONE } from './shared'

export function modeWord(model: MappingModel) {
  const { guide, regime } = model
  if (guide.mode === 'trend') return 'Ikut tren · tunggu pullback'
  if (guide.mode === 'range') return guide.side === 'wait' ? 'Main range · tunggu ke tepi' : `Main range · ${guide.side} di tepi ${guide.side === 'buy' ? 'bawah' : 'atas'}`
  if (guide.mode === 'breakout') {
    const done = regime?.breakout === (guide.side === 'buy' ? 'up' : 'down')
    return done ? `Breakout · ${guide.side} saat retest` : `Di ${guide.side === 'buy' ? 'atap' : 'dasar'} range · tunggu breakout`
  }
  return 'Tunggu'
}

const toneOf = (direction: Direction) => TONE[direction]

export function BiasLadder({ model, compact = false }: { model: MappingModel; compact?: boolean }) {
  const { dayBias, regime, guide, reads } = model
  const want: Direction = guide.side === 'buy' ? 'bullish' : guide.side === 'sell' ? 'bearish' : 'neutral'
  const tf = (name: 'M5' | 'M1') => reads.find(read => read.tf === name)?.direction ?? 'neutral'
  const m5 = tf('M5'), m1 = tf('M1')
  const timingOk = want !== 'neutral' && m5 === want && m1 === want
  const timingTone = want === 'neutral' ? TONE.neutral : timingOk ? toneOf(want) : TONE.neutral
  const m15Tone = guide.side === 'wait' ? (regime?.state === 'bullish' || regime?.state === 'bearish' ? TONE.warning : TONE.neutral) : toneOf(want)
  const steps = [
    {
      n: 1, title: 'Arah · bias hari ini', value: dirWord[dayBias.direction] + (dayBias.direction !== 'neutral' ? ` (${dayBias.strength})` : ''),
      tone: toneOf(dayBias.direction),
      sub: (
        <span className="mt-1 flex flex-wrap gap-1">
          {dayBias.parts.map(part => (
            <span key={part.key} title={part.key === 'pivot' ? 'Posisi harga terhadap Pivot harian' : `Arah ${part.label}`}
              className={`rounded px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset ${toneOf(part.direction).soft}`}>
              {part.label} {part.direction === 'bullish' ? '▲' : part.direction === 'bearish' ? '▼' : '–'}
            </span>
          ))}
        </span>
      ),
    },
    {
      n: 2, title: 'Cara · kondisi M15', value: modeWord(model), tone: m15Tone,
      sub: <span className="mt-1 block text-[11px] text-white/50">{regimeText(regime)}{regime?.box ? ` · range ${regime.box.low.toFixed(2)}–${regime.box.high.toFixed(2)}` : ''}</span>,
    },
    {
      n: 3, title: 'Timing · M5 & M1', value: want === 'neutral' ? 'Belum dipakai' : timingOk ? `Searah ${want} ✓` : `Tunggu ${want === 'bullish' ? 'naik' : 'turun'}`,
      tone: timingTone,
      sub: <span className="mt-1 block text-[11px] text-white/50">M5 {dirWord[m5].toLowerCase()} · M1 {dirWord[m1].toLowerCase()}</span>,
    },
  ]
  return (
    <ol aria-label="Urutan keputusan" className={`grid gap-2 ${compact ? 'sm:grid-cols-3' : 'md:grid-cols-3'}`}>
      {steps.map((step, index) => (
        <li key={step.n} className="relative flex min-w-0 items-stretch">
          <div className={`min-w-0 flex-1 rounded-xl px-3 py-2.5 ring-1 ring-inset ${step.tone.soft}`}>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{step.n} · {step.title.split(' · ')[1]} <span className="normal-case tracking-normal text-white/35">({step.title.split(' · ')[0]})</span></p>
            <p className="mt-0.5 text-[13px] font-semibold leading-snug">{step.value}</p>
            {step.sub}
          </div>
          {index < steps.length - 1 && <ChevronRight size={14} aria-hidden="true" className="absolute -right-2.5 top-1/2 z-10 hidden -translate-y-1/2 text-white/30 sm:block" />}
        </li>
      ))}
    </ol>
  )
}
