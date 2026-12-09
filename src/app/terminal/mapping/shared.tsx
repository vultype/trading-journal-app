// Helper & gaya yang dipakai bersama kartu-kartu Mapping.
import type { ReactNode } from 'react'
import type { Direction } from '@/lib/mapping/core'
import type { FomoSide } from '@/lib/mapping/fomo'
import type { MappingModel } from '@/lib/mapping/model'
import { regimeLabel, type RegimeState } from '@/lib/mapping/regime'
import type { RankedZone } from '@/lib/mapping/zones'
import { pipsText } from '@/lib/mapping/words'

export const fmt = (value: number) => value.toFixed(2)
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
export const dayClock = new Intl.DateTimeFormat('id-ID', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
export const wib = (t: number) => `${clock.format(t)} WIB`

export const TONE = {
  bullish: { text: 'text-emerald-300', soft: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/25', bar: 'bg-emerald-400', hex: '#34d399' },
  bearish: { text: 'text-red-300', soft: 'bg-red-400/10 text-red-300 ring-red-400/25', bar: 'bg-red-400', hex: '#f87171' },
  neutral: { text: 'text-white/75', soft: 'bg-white/[0.06] text-white/70 ring-white/10', bar: 'bg-white/40', hex: '#a3a3a3' },
  warning: { text: 'text-amber-300', soft: 'bg-amber-400/10 text-amber-300 ring-amber-400/25', bar: 'bg-amber-400', hex: '#fbbf24' },
} as const

export const dirWord: Record<Direction, string> = { bullish: 'Bullish', bearish: 'Bearish', neutral: 'Netral' }
export const regimeTone = (state: RegimeState | null | undefined) => state === 'bullish' ? TONE.bullish : state === 'bearish' ? TONE.bearish : state === 'sideways' ? TONE.warning : TONE.neutral
export const fomoTone = (side: FomoSide | null | undefined) => !side ? TONE.neutral : side.level === 'Tinggi' ? TONE.warning : side.level === 'Sedang' ? TONE.neutral : TONE.bullish
export const zoneAway = (zone: RankedZone) => zone.distance === 0 ? 'Harga di dalam zona' : `${pipsText(zone.distance)} dari harga`

/** Hitung timeframe bullish/bearish/netral untuk kalimat keselarasan. */
export function tfCounts(model: MappingModel) {
  const up = model.reads.filter(read => read.direction === 'bullish')
  const down = model.reads.filter(read => read.direction === 'bearish')
  const flat = model.reads.length - up.length - down.length
  const total = model.reads.length
  const label = !total ? 'Menunggu data' : up.length >= total * 0.6 ? 'Mayoritas bullish' : down.length >= total * 0.6 ? 'Mayoritas bearish' : 'Campur — belum kompak'
  return { up, down, flat, total, label }
}

export function Chip({ label, value, tone, sub }: { label: string; value: string; tone: { soft: string }; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5">
      <p className="text-[11px] text-white/50">{label}</p>
      <p className={`mt-1 inline-flex max-w-full items-center rounded-md px-1.5 py-0.5 text-[13px] font-semibold ring-1 ring-inset ${tone.soft}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] leading-snug text-white/55">{sub}</p>}
    </div>
  )
}

export function PriceMarker({ price }: { price: number }): ReactNode {
  return (
    <div className="my-1 flex items-center gap-2 px-2 text-[11px] font-semibold text-primary">
      <span className="h-px flex-1 bg-primary/40" /> Harga sekarang {fmt(price)} <span className="h-px flex-1 bg-primary/40" />
    </div>
  )
}

/** Label kondisi M15 + breakout yang belum terkonfirmasi state-nya (mis. "Sideways → breakout atas"). */
export function regimeText(regime: { state: RegimeState; breakout?: 'up' | 'down' | null } | null | undefined) {
  if (!regime) return 'Menunggu'
  return regimeLabel[regime.state] + (regime.breakout ? ` → breakout ${regime.breakout === 'up' ? 'atas' : 'bawah'}` : '')
}
