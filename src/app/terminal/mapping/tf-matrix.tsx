'use client'

// Peta timeframe: satu baris per timeframe (D1 → M1) dengan grafik mini 30 candle,
// arah & kekuatan, jarak harga ke rata-rata 20 candle, gerak per candle, volatilitas,
// dan apakah searah dengan bias hari ini. Klik baris untuk cara memakainya.
import { ArrowDownRight, ArrowUpRight, Check, ChevronDown, Minus, Radio, X } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import type { Bar, Direction, MapTF } from '@/lib/mapping/core'
import type { MappingModel } from '@/lib/mapping/model'
import { regimeLabel } from '@/lib/mapping/regime'
import { structureWord, type TfRead } from '@/lib/mapping/trend'
import { toPips, type VolLevel } from '@/lib/mapping/words'
import { dirWord, TONE } from './shared'
import { Panel } from './sections'

const ORDER: MapTF[] = ['D1', 'H4', 'H1', 'M30', 'M15', 'M5', 'M1']
const ROLE: Record<MapTF, { tag: string; group: 'Arah' | 'Zona' | 'Timing'; use: string }> = {
  D1: { tag: 'Arah besar', group: 'Arah', use: 'Konteks beberapa hari. Ikut menentukan bias hari ini (bobot 2). Searah = boleh bertahan lebih lama; berlawanan = target pendek.' },
  H4: { tag: 'Arah besar', group: 'Arah', use: 'Konteks beberapa jam–hari. Ikut menentukan bias hari ini (bobot 2). Bersama D1 satu-satunya yang punya keunggulan statistik kecil.' },
  H1: { tag: 'Konteks', group: 'Arah', use: 'Jembatan arah besar ke zona. Ikut bias hari ini (bobot 1). Tidak untuk meramal arah sendirian.' },
  M30: { tag: 'Zona', group: 'Zona', use: 'Tempat mencari supply/demand yang lebih kuat. Sering bertumpuk dengan zona M15 (konfluensi).' },
  M15: { tag: 'Zona + kondisi', group: 'Zona', use: 'Timeframe utama: kondisi (trending / sideways / range) dan zona dibaca dari sini.' },
  M5: { tag: 'Konfirmasi', group: 'Timing', use: 'Tunggu M5 searah dengan arah yang diincar sebelum entry.' },
  M1: { tag: 'Presisi', group: 'Timing', use: 'Timing entry & stop ketat. Sangat berisik — jangan dipakai sendirian menentukan arah.' },
}
const ARROW = { bullish: ArrowUpRight, bearish: ArrowDownRight, neutral: Minus } as const
const VOL: Record<VolLevel, { color: string; n: number }> = { Rendah: { color: '#38bdf8', n: 1 }, Normal: { color: '#34d399', n: 2 }, Tinggi: { color: '#fbbf24', n: 3 } }

function Spark({ bars, direction }: { bars: Bar[]; direction: Direction }) {
  const { line, ema, last } = useMemo(() => {
    const closes = bars.slice(-50).map(bar => bar.c)
    const k = 2 / 21
    const emaAll: number[] = []
    closes.forEach((c, i) => emaAll.push(i === 0 ? c : c * k + emaAll[i - 1] * (1 - k)))
    const tail = closes.slice(-30), emaTail = emaAll.slice(-30)
    const all = [...tail, ...emaTail]
    const hi = Math.max(...all), lo = Math.min(...all)
    const pt = (v: number, i: number) => `${(i / Math.max(tail.length - 1, 1)) * 100},${28 - ((v - lo) / (hi - lo || 1)) * 26}`
    return { line: tail.map(pt).join(' '), ema: emaTail.map(pt).join(' '), last: tail.length ? pt(tail[tail.length - 1], tail.length - 1).split(',') : null }
  }, [bars])
  if (!last) return <span className="block h-[30px] w-full rounded bg-white/[0.03]" />
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-[30px] w-full overflow-visible" aria-hidden="true">
      <polyline points={ema} fill="none" stroke="rgba(147,197,253,0.55)" strokeWidth="1" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
      <polyline points={line} fill="none" stroke={TONE[direction].hex} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="1.8" fill={TONE[direction].hex} />
    </svg>
  )
}

function Strength({ slope, direction }: { slope: number; direction: Direction }) {
  const n = Math.min(4, Math.max(direction === 'neutral' ? 0 : 1, Math.round(Math.abs(slope) / 0.3)))
  return (
    <span className="flex gap-0.5" aria-label={`Kekuatan ${n} dari 4`}>
      {[1, 2, 3, 4].map(i => <span key={i} className="h-2.5 w-1 rounded-sm" style={{ background: i <= n ? TONE[direction].hex : 'rgba(255,255,255,0.1)' }} />)}
    </span>
  )
}

export function TimeframeMatrix({ model, bars }: { model: MappingModel; bars: Partial<Record<MapTF, Bar[]>> }) {
  const [open, setOpen] = useState<MapTF | null>(null)
  const { reads, price, dayBias, ranked } = model
  const bias = dayBias.direction
  const rows = ORDER.map(tf => ({ tf, read: reads.find(read => read.tf === tf) ?? null }))
  const agree = (read: TfRead | null) => !read || bias === 'neutral' || read.direction === 'neutral' ? null : read.direction === bias
  const aligned = rows.filter(row => agree(row.read) === true).length
  const against = rows.filter(row => agree(row.read) === false).length
  const timing = (['M5', 'M1'] as const).map(tf => reads.find(read => read.tf === tf)?.direction ?? 'neutral')
  const zoneDir = (['M30', 'M15'] as const).map(tf => reads.find(read => read.tf === tf)?.direction ?? 'neutral')

  const reading = bias === 'neutral'
    ? `Bias hari ini netral. M15/M30 ${zoneDir[1] === zoneDir[0] ? dirWord[zoneDir[1]].toLowerCase() : 'campur'}, M5/M1 ${timing[0] === timing[1] ? dirWord[timing[0]].toLowerCase() : 'campur'} — tanpa arah besar, ambil target pendek.`
    : zoneDir.every(d => d === bias) && timing.every(d => d === bias) ? `Kompak ${bias} dari arah besar sampai timing — cari ${bias === 'bullish' ? 'buy' : 'sell'} saat pullback ke zona, jangan kejar.`
      : zoneDir.some(d => d !== 'neutral' && d !== bias) ? `Zona (M15/M30) sedang melawan bias ${bias} — anggap koreksi. Setup utama menunggu; scalp tipis lawan arah boleh dengan target pendek.`
        : timing.some(d => d !== 'neutral' && d !== bias) ? `M5/M1 sedang melawan bias ${bias} = pullback. Tunggu M5/M1 kembali ${bias} di area zona.`
          : `Bias ${bias}, timeframe kecil belum tegas — tunggu M5/M1 ikut ${bias}.`

  return (
    <Panel title="Peta timeframe" icon={Radio} guide="timeframes"
      info="Tiap baris = satu timeframe. Garis mini = 30 candle terakhir (putus-putus biru = rata-rata 20 candle). Arah: bullish bila rata-rata menanjak dan harga di atasnya, bearish bila sebaliknya. Kolom terakhir membandingkan dengan bias hari ini. Klik baris untuk cara memakai timeframe itu.">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div>
          <p className="text-[11px] text-white/45">{bias === 'neutral' ? 'Bias hari ini' : `Searah bias hari ini (${dirWord[bias].toLowerCase()})`}</p>
          <p className="text-2xl font-semibold tabular-nums leading-none">{bias === 'neutral' ? 'Netral' : aligned}<span className="text-sm text-white/40">{bias === 'neutral' ? '' : ' / 7'}</span>
            {against > 0 && <span className="ml-2 text-xs font-semibold text-amber-300">{against} melawan</span>}</p>
        </div>
        <ol className="flex min-w-[260px] flex-1 items-center gap-1" aria-label="Rantai arah D1 sampai M1">
          {rows.map(({ tf, read }, i) => {
            const d = read?.direction ?? 'neutral'
            const Arrow = ARROW[d]
            return (
              <Fragment key={tf}>
                {i > 0 && ROLE[tf].group !== ROLE[rows[i - 1].tf].group && <span className="mx-0.5 h-6 w-px bg-white/15" aria-hidden="true" />}
                <li className={`flex min-w-0 flex-1 flex-col items-center rounded-lg py-1 ring-1 ring-inset ${TONE[d].soft}`} title={`${tf}: ${dirWord[d]}`}>
                  <Arrow size={13} aria-hidden="true" />
                  <span className="text-[10px] font-semibold tabular-nums">{tf}</span>
                </li>
              </Fragment>
            )
          })}
        </ol>
      </div>
      <p className={`mt-3 rounded-xl px-3 py-2.5 text-[13px] leading-relaxed ring-1 ring-inset ${TONE[bias].soft}`}>{reading}</p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-white/40">
              <th className="py-2 pl-2 font-semibold">TF</th>
              <th className="w-[26%] py-2 font-semibold">30 candle</th>
              <th className="py-2 font-semibold">Arah</th>
              <th className="py-2 font-semibold">vs rata-rata</th>
              <th className="py-2 font-semibold">Gerak / candle</th>
              <th className="py-2 font-semibold">Volatilitas</th>
              <th className="py-2 pr-2 text-right font-semibold">Bias hari ini</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ tf, read }, i) => {
              const ag = agree(read)
              const expanded = open === tf
              const newGroup = i > 0 && ROLE[tf].group !== ROLE[rows[i - 1].tf].group
              const inZone = ranked.find(zone => zone.tf === tf && zone.distance === 0)
              const Arrow = read ? ARROW[read.direction] : Minus
              return (
                <Fragment key={tf}>
                  <tr onClick={() => setOpen(expanded ? null : tf)}
                    className={`cursor-pointer transition-colors hover:bg-white/[0.04] ${expanded ? 'bg-white/[0.05]' : ''} ${newGroup ? 'border-t border-white/[0.1]' : 'border-t border-white/[0.03]'}`}>
                    <td className="py-2 pl-2">
                      <button type="button" aria-expanded={expanded} aria-label={`Detail ${tf}`} className="flex items-center gap-1.5 text-left" onClick={event => { event.stopPropagation(); setOpen(expanded ? null : tf) }}>
                        <ChevronDown size={12} aria-hidden="true" className={`text-white/30 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        <span><b className="block text-[13px] font-semibold tabular-nums">{tf}</b><span className="text-[10px] text-white/40">{ROLE[tf].tag}</span></span>
                      </button>
                    </td>
                    <td className="py-2 pr-3">{read ? <Spark bars={bars[tf] ?? []} direction={read.direction} /> : <span className="text-white/30">—</span>}</td>
                    <td className="py-2">
                      {read ? (
                        <span className={`flex items-center gap-1.5 font-semibold ${TONE[read.direction].text}`}>
                          <Arrow size={14} aria-hidden="true" />{dirWord[read.direction]}<Strength slope={read.slope} direction={read.direction} />
                        </span>
                      ) : <span className="text-white/30">Menunggu</span>}
                    </td>
                    <td className="py-2 tabular-nums">
                      {read && price !== null ? <span className={price >= read.ema20 ? 'text-emerald-300' : 'text-red-300'}>{price >= read.ema20 ? '+' : '−'}{toPips(price - read.ema20)} <span className="text-white/35">pips</span></span> : '—'}
                    </td>
                    <td className="py-2 tabular-nums">{read ? <>±{read.avgMovePips} <span className="text-white/35">pips</span></> : '—'}</td>
                    <td className="py-2">
                      {read ? (
                        <span className="flex items-center gap-1.5" style={{ color: VOL[read.volLevel].color }}>
                          <span className="flex items-end gap-0.5" aria-hidden="true">{[1, 2, 3].map(n => <span key={n} className="w-1 rounded-sm" style={{ height: 3 + n * 3, background: n <= VOL[read.volLevel].n ? VOL[read.volLevel].color : 'rgba(255,255,255,0.12)' }} />)}</span>
                          <span className="text-[11px] font-semibold">{read.volLevel}</span>
                        </span>
                      ) : '—'}
                    </td>
                    <td className="py-2 pr-2 text-right">
                      {ag === true ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300"><Check size={11} aria-hidden="true" />Searah</span>
                        : ag === false ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300"><X size={11} aria-hidden="true" />Melawan</span>
                          : <span className="text-[10px] text-white/35">—</span>}
                    </td>
                  </tr>
                  {expanded && read && (
                    <tr className="bg-white/[0.03]">
                      <td colSpan={7} className="px-3 pb-3 pt-1">
                        <div className="grid gap-3 text-xs leading-relaxed text-white/65 sm:grid-cols-[1.4fr_1fr]">
                          <p><b className="font-semibold text-white/85">Cara pakai {tf}:</b> {ROLE[tf].use}</p>
                          <p>Struktur: <b className="text-white/80">{structureWord[read.structure]}</b>
                            {read.regime ? <> · Kondisi: <b className="text-white/80">{regimeLabel[read.regime]}</b></> : null}
                            {` · Volatilitas ${read.volRatio.toFixed(1)}× biasanya`}{inZone ? ` · harga di ${inZone.label}` : ''}.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
