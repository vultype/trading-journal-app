'use client'

// Indikator lintas timeframe — interaktif: pilih timeframe untuk melihat arah
// (bullish / bearish), rata-rata gerak per candle (pips) dan tingkat volatilitas.
import { ArrowDownRight, ArrowUpRight, Minus, Radio } from 'lucide-react'
import { useState } from 'react'
import type { Direction, MapTF } from '@/lib/mapping/core'
import type { MappingModel } from '@/lib/mapping/model'
import { regimeLabel } from '@/lib/mapping/regime'
import { structureWord, type TfRead } from '@/lib/mapping/trend'
import type { VolLevel } from '@/lib/mapping/words'
import { dirWord, regimeTone, tfCounts, TONE } from './shared'
import { Panel } from './sections'

type GroupKey = 'context' | 'zone' | 'entry'
const GROUPS: { key: GroupKey; title: string; hint: string; tfs: MapTF[] }[] = [
  { key: 'context', title: 'Arah besar', hint: 'konteks', tfs: ['D1', 'H4', 'H1'] },
  { key: 'zone', title: 'Zona', hint: 'cari supply / demand', tfs: ['M30', 'M15'] },
  { key: 'entry', title: 'Entry', hint: 'konfirmasi masuk', tfs: ['M5', 'M1'] },
]
const ROLE: Record<MapTF, { role: string; use: string }> = {
  D1: { role: 'Arah besar', use: 'Konteks hari-hari terakhir. Searah = boleh bertahan lebih lama; berlawanan = ambil target pendek.' },
  H4: { role: 'Arah besar', use: 'Konteks beberapa jam–hari. Bersama D1 membentuk arah besar (satu-satunya yang punya keunggulan statistik kecil).' },
  H1: { role: 'Konteks', use: 'Jembatan antara arah besar dan zona. Tidak untuk meramal arah, cukup untuk melihat konteks.' },
  M30: { role: 'Cari zona', use: 'Tempat mencari supply/demand yang lebih kuat. Zona M30 sering bertumpuk dengan M15 (konfluensi).' },
  M15: { role: 'Zona + kondisi', use: 'Timeframe utama: kondisi (trending / sideways) dan zona dibaca dari sini.' },
  M5: { role: 'Entry', use: 'Konfirmasi masuk. Tunggu M5 searah dengan arah yang Anda incar sebelum entry.' },
  M1: { role: 'Entry presisi', use: 'Timing entry & stop ketat. Sangat berisik: jangan dipakai sendirian untuk menentukan arah.' },
}
const ARROW = { bullish: ArrowUpRight, bearish: ArrowDownRight, neutral: Minus } as const
const VOL_COLOR: Record<VolLevel, string> = { Rendah: '#38bdf8', Normal: '#34d399', Tinggi: '#fbbf24' }
const POS: Record<VolLevel, number> = { Rendah: 1, Normal: 2, Tinggi: 3 }

function groupDirection(reads: TfRead[]): Direction {
  const score = reads.reduce((sum, read) => sum + (read.direction === 'bullish' ? 1 : read.direction === 'bearish' ? -1 : 0), 0)
  return score > 0 && score >= reads.length / 2 ? 'bullish' : score < 0 && -score >= reads.length / 2 ? 'bearish' : 'neutral'
}

/** Cara membaca tiga kelompok timeframe, selalu relatif terhadap bias hari ini (sama dengan panduan entry). */
function advice(bias: Direction, zone: Direction, entry: Direction) {
  const act = (d: Direction) => d === 'bullish' ? 'buy' : 'sell'
  if (bias === 'neutral') {
    return `Bias hari ini netral — M15/M30 ${zone === 'neutral' ? 'belum jelas' : zone}, M5/M1 ${entry === 'neutral' ? 'netral' : entry}. Tanpa arah besar: main di tepi range atau tunggu breakout terkonfirmasi, target pendek.`
  }
  if (zone === 'neutral') return `Bias hari ini ${bias}, M15/M30 belum jelas — ${act(bias)} hanya di tepi range atau setelah breakout searah bias.`
  if (zone !== bias) return `M15/M30 ${zone} melawan bias hari ini (${bias}) — anggap koreksi. Jangan ${act(zone)}; tunggu M15 kembali ${bias}.`
  if (entry === bias) return `Kompak ${bias} dari bias hari ini sampai M5/M1 — cari ${act(bias)} saat pullback ke zona, jangan kejar.`
  if (entry === 'neutral') return `Bias & M15/M30 ${bias}, M5/M1 masih netral — tunggu M5/M1 ikut ${bias} di area zona.`
  return `M5/M1 sedang ${entry} = pullback dalam arah ${bias}. Tunggu M5/M1 kembali ${bias} di area zona, lalu ${act(bias)}.`
}

function VolBar({ level }: { level: VolLevel }) {
  return (
    <span className="flex items-end gap-0.5" aria-hidden="true">
      {[1, 2, 3].map(i => <span key={i} className="w-1 rounded-sm" style={{ height: 4 + i * 3, background: i <= POS[level] ? VOL_COLOR[level] : 'rgba(255,255,255,0.12)' }} />)}
    </span>
  )
}

export function TimeframeMatrix({ model }: { model: MappingModel }) {
  const [selected, setSelected] = useState<MapTF>('M15')
  const [focus, setFocus] = useState<GroupKey | null>(null)
  const { reads, price, ranked } = model
  const byTf = (tf: MapTF) => reads.find(item => item.tf === tf) ?? null
  const groupDirs = GROUPS.map(group => groupDirection(group.tfs.map(byTf).filter((read): read is TfRead => !!read)))
  const counts = tfCounts(model)
  const read = byTf(selected)
  const inZone = ranked.find(zone => zone.tf === selected && zone.distance === 0) ?? null
  const total = Math.max(counts.total, 1)
  return (
    <Panel title="Indikator lintas timeframe" icon={Radio}
      info="Arah tiap timeframe dibaca dari rata-rata 20 candle (EMA20): bullish bila rata-rata menanjak dan harga di atasnya, bearish bila sebaliknya, netral bila belum jelas. Uji ulang: D1/H4 searah dengan gerak berikutnya ±58–66%; M1–H1 tidak bisa meramal arah, jadi dipakai untuk zona & timing entry. Klik timeframe untuk melihat detail."
      right={<span className="text-[11px] tabular-nums text-white/50">{counts.up.length} bullish · {counts.down.length} bearish · {counts.flat} netral</span>}>
      <div className="mb-3 flex h-2 overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label={`${counts.up.length} timeframe bullish, ${counts.down.length} bearish, ${counts.flat} netral`}>
        <span className="bg-emerald-400/80 transition-[width] duration-300" style={{ width: `${counts.up.length / total * 100}%` }} />
        <span className="bg-white/20 transition-[width] duration-300" style={{ width: `${counts.flat / total * 100}%` }} />
        <span className="bg-red-400/80 transition-[width] duration-300" style={{ width: `${counts.down.length / total * 100}%` }} />
      </div>
      <p className={`mb-4 rounded-xl px-3 py-2.5 text-[13px] leading-relaxed ring-1 ring-inset ${TONE[model.dayBias.direction].soft}`}>{advice(model.dayBias.direction, groupDirs[1], groupDirs[2])}</p>

      <div role="tablist" aria-label="Pilih timeframe" className="grid gap-3 lg:grid-cols-[3fr_2fr_2fr]">
        {GROUPS.map((group, index) => {
          const dimmed = focus !== null && focus !== group.key
          return (
            <div key={group.key} className={`rounded-xl border border-white/[0.06] bg-white/[0.015] p-2 transition-opacity ${dimmed ? 'opacity-35' : ''}`}>
              <button type="button" aria-pressed={focus === group.key} onClick={() => setFocus(current => current === group.key ? null : group.key)}
                className="mb-2 flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-white/[0.04]">
                <span><span className="text-xs font-semibold text-white/85">{group.title}</span> <span className="text-[10px] text-white/40">{group.hint}</span></span>
                <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${TONE[groupDirs[index]].soft}`}>{dirWord[groupDirs[index]]}</span>
              </button>
              <div className={`grid gap-2 ${group.tfs.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {group.tfs.map(tf => {
                  const item = byTf(tf)
                  const Arrow = ARROW[item?.direction ?? 'neutral']
                  const active = selected === tf
                  return (
                    <button key={tf} type="button" role="tab" aria-selected={active} onClick={() => setSelected(tf)}
                      className={`rounded-lg border p-2.5 text-left transition-all hover:-translate-y-px hover:border-white/25 ${active ? 'border-white/40 bg-white/[0.07] shadow-[0_0_0_1px_rgba(255,255,255,0.12)]' : 'border-white/[0.07] bg-[#0b100e]'}`}>
                      <span className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-white/90">{tf}</span>
                        {item && <VolBar level={item.volLevel} />}
                      </span>
                      <span className={`mt-1.5 flex items-center gap-0.5 text-xs font-semibold ${TONE[item?.direction ?? 'neutral'].text}`}>
                        <Arrow size={14} aria-hidden="true" />{item ? dirWord[item.direction] : '—'}
                      </span>
                      <span className="mt-1 block text-[10px] tabular-nums text-white/45">{item ? `±${item.avgMovePips} pips / candle` : 'menunggu data'}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <div role="tabpanel" aria-live="polite" className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
        {read ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-lg font-semibold text-white">
                {selected}<span className={`text-base ${TONE[read.direction].text}`}>· {dirWord[read.direction]}</span>
              </p>
              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-white/65">{ROLE[selected].role}</span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Rata-rata gerak / candle" value={`${read.avgMovePips} pips`} sub={`Satu candle ${selected} biasanya bergerak sekitar ini`} />
              <div>
                <p className="text-[11px] text-white/50">Tingkat volatilitas</p>
                <p className="mt-0.5 flex items-center gap-2 text-[15px] font-semibold" style={{ color: VOL_COLOR[read.volLevel] }}>{read.volLevel}<VolBar level={read.volLevel} /></p>
                <p className="text-[11px] leading-snug text-white/45">
                  {read.volLevel === 'Tinggi' ? 'Gerak sekarang lebih lincah dari biasanya — stop perlu lebih lebar.' : read.volLevel === 'Rendah' ? 'Gerak sekarang lebih tenang dari biasanya — rawan sepi / palsu.' : 'Gerak sekarang wajar.'}
                  {` (${read.volRatio.toFixed(1)}× biasanya)`}
                </p>
              </div>
              <Stat label="Posisi harga" value={price === null ? '—' : price >= read.ema20 ? 'Di atas rata-rata' : 'Di bawah rata-rata'}
                sub={`Terhadap rata-rata 20 candle ${selected}${inZone ? ` · di ${inZone.kind}` : ''}`} tone={price === null ? undefined : price >= read.ema20 ? 'text-emerald-300' : 'text-red-300'} />
              <Stat label="Kondisi & struktur" value={read.regime ? regimeLabel[read.regime] : '—'} sub={structureWord[read.structure]} tone={regimeTone(read.regime).text} />
            </div>
            <p className="mt-3 rounded-lg bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-white/65"><b className="font-semibold text-white/80">Cara pakai {selected}:</b> {ROLE[selected].use}</p>
          </>
        ) : <p className="text-sm text-white/50">Data {selected} belum tersedia.</p>}
      </div>
    </Panel>
  )
}

function Stat({ label, value, sub, tone = 'text-white' }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div>
      <p className="text-[11px] text-white/50">{label}</p>
      <p className={`mt-0.5 text-[15px] font-semibold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="text-[11px] leading-snug text-white/45">{sub}</p>}
    </div>
  )
}
