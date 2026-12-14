'use client'

// Kartu Struktur market: tren struktur, BOS/CHoCH terakhir, level pemicu
// berikutnya, dan pengelolaan trendline manual.
import { Spline, Trash2 } from 'lucide-react'
import type { MapTF } from '@/lib/mapping/core'
import { SWING_MEANING, TREND_LABEL, type StructureResult, type Trendline } from '@/lib/mapping/structure'
import { Panel } from './sections'
import { fmt, TONE } from './shared'

const tone = (trend: StructureResult['trend']) => trend === 'bullish' ? TONE.bullish : trend === 'bearish' ? TONE.bearish : TONE.neutral
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

export function StructureCard({
  tf, structure, price, manual, drawing, draft, onToggleDraw, onDeleteLine,
}: {
  tf: MapTF
  structure: StructureResult | null
  price: number | null
  manual: Trendline[]
  drawing: boolean
  draft: { t: number; price: number } | null
  onToggleDraw: () => void
  onDeleteLine: (id: string) => void
}) {
  const last = structure?.last ?? null
  const trend = structure?.trend ?? 'range'
  const t = tone(trend)
  const swings = (structure?.swings ?? []).filter(swing => swing.label).slice(-4).reverse()
  const pips = (value: number) => `${Math.round(Math.abs(value) * 10)} pips`

  return (
    <Panel title={`Struktur market · ${tf}`} icon={Spline} guide="structure"
      right={<span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${t.soft}`}>{TREND_LABEL[trend]}</span>}>
      {!structure ? (
        <p className="py-6 text-center text-sm text-white/45">Belum cukup candle {tf} untuk membaca struktur.</p>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl bg-black/25 px-3 py-2.5">
            <p className="text-[11px] text-white/45">Kejadian terakhir</p>
            {last ? (
              <>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className={`font-bold ${last.kind === 'CHoCH' ? 'text-amber-300' : last.direction === 'bullish' ? 'text-emerald-300' : 'text-red-300'}`}>{last.kind}</span>
                  <span className="text-white/80">{last.direction === 'bullish' ? 'ke atas' : 'ke bawah'}</span>
                  <span className="font-semibold tabular-nums text-white">{fmt(last.level)}</span>
                  <span className="text-[11px] tabular-nums text-white/40">{clock.format(last.at)} WIB</span>
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-white/55">
                  {last.kind === 'CHoCH'
                    ? 'Struktur berbalik arah. Ini peringatan, bukan izin masuk — tunggu zona + konfirmasi M1/M5.'
                    : 'Struktur lama berlanjut. Cari pullback ke zona searah, jangan kejar harga.'}
                </p>
              </>
            ) : <p className="mt-0.5 text-sm text-white/60">Belum ada penembusan struktur yang terkonfirmasi.</p>}
          </div>

          <dl className="grid grid-cols-2 gap-2">
            {([['up', 'Tembus ke atas'], ['down', 'Tembus ke bawah']] as const).map(([key, label]) => {
              const pending = structure.pending[key]
              return (
                <div key={key} className="rounded-xl bg-black/25 px-3 py-2">
                  <dt className="text-[11px] text-white/45">{label}</dt>
                  {pending ? (
                    <>
                      <dd className="text-sm font-semibold tabular-nums text-white">{fmt(pending.price)}</dd>
                      <dd className={`text-[11px] font-semibold ${pending.kind === 'CHoCH' ? 'text-amber-300' : 'text-white/50'}`}>
                        → {pending.kind}{price !== null ? ` · ${pips(pending.price - price)}` : ''}
                      </dd>
                    </>
                  ) : <dd className="text-sm text-white/40">—</dd>}
                </div>
              )
            })}
          </dl>

          {swings.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {swings.map(swing => (
                <li key={`${swing.t}-${swing.type}`} title={SWING_MEANING[swing.label!]}
                  className={`rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums ring-1 ${swing.label === 'HH' || swing.label === 'HL' ? TONE.bullish.soft : TONE.bearish.soft}`}>
                  {swing.label} {fmt(swing.price)}
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-white/[0.06] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-white/45">
                Trendline otomatis: {structure.trendlines.length ? structure.trendlines.map(line => `${line.kind === 'support' ? 'support' : 'resisten'}${line.broken ? ' (patah)' : ` ${line.touches}× sentuh`}`).join(' · ') : 'belum ada yang sah'}
              </p>
              <button type="button" onClick={onToggleDraw} aria-pressed={drawing}
                className={`min-h-8 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${drawing ? 'border-violet-400/50 bg-violet-400/15 text-violet-200' : 'border-white/10 text-white/60 hover:text-white'}`}>
                {drawing ? 'Batal menggambar' : '+ Garis manual'}
              </button>
            </div>
            {drawing && (
              <p role="status" className="mt-2 rounded-lg bg-violet-400/10 px-2.5 py-1.5 text-[11px] text-violet-200">
                {draft ? `Titik 1 terpasang di ${fmt(draft.price)} — klik titik kedua di chart.` : 'Klik titik pertama di chart.'}
              </p>
            )}
            {manual.length > 0 && (
              <ul className="mt-2 space-y-1">
                {manual.map(line => (
                  <li key={line.id} className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-[11px]">
                    <span className="tabular-nums text-white/70">
                      {line.kind === 'support' ? 'Support' : 'Resisten'} {fmt(line.from.price)} → {fmt(line.to.price)}
                    </span>
                    <button type="button" onClick={() => onDeleteLine(line.id)} aria-label={`Hapus garis ${fmt(line.from.price)} ke ${fmt(line.to.price)}`}
                      className="grid size-6 shrink-0 place-items-center rounded text-white/40 transition-colors hover:text-red-300">
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}
