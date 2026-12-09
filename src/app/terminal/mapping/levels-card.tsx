'use client'

// Level kunci hari ini — tangga harga vertikal sesuai skala (resisten di atas, support di bawah).
import { CalendarClock, Layers } from 'lucide-react'
import { useState } from 'react'
import type { MappingModel } from '@/lib/mapping/model'
import { pipsText, toPips } from '@/lib/mapping/words'
import { dayClock, fmt, TONE, wib } from './shared'
import { Panel } from './sections'

type Level = { key: string; name: string; meaning: string; use: string; value: number; kind: 'res' | 'mid' | 'sup' }

export function LevelsCard({ model, now }: { model: MappingModel; now: number }) {
  const { levels, price, nextNews, news } = model
  const [selected, setSelected] = useState<string | null>(null)
  const rows: Level[] = levels ? [
    { key: 'pdh', name: 'High kemarin', meaning: 'Puncak harga kemarin.', use: 'Sering menahan harga naik. Bullish yang kuat bisa menembusnya; ambil profit sebagian di sini bila sedang buy.', value: levels.pdh, kind: 'res' },
    { key: 'r1', name: 'R1', meaning: 'Resisten pivot pertama (target atas hari ini).', use: 'Target wajar saat harga di atas Pivot. Entry sell di sini butuh konfirmasi penolakan.', value: levels.r1, kind: 'res' },
    { key: 'pivot', name: 'Pivot', meaning: 'Titik seimbang hari ini = (High + Low + Close kemarin) / 3.', use: 'Di atas Pivot hari ini condong bullish, di bawahnya condong bearish. Sering jadi tempat harga berputar.', value: levels.pivot, kind: 'mid' },
    { key: 'pdc', name: 'Close kemarin', meaning: 'Harga penutupan kemarin.', use: 'Acuan perubahan harian. Harga sering kembali "menguji" level ini.', value: levels.pdc, kind: 'mid' },
    { key: 's1', name: 'S1', meaning: 'Support pivot pertama (target bawah hari ini).', use: 'Target wajar saat harga di bawah Pivot. Entry buy di sini butuh konfirmasi penolakan.', value: levels.s1, kind: 'sup' },
    { key: 'pdl', name: 'Low kemarin', meaning: 'Dasar harga kemarin.', use: 'Sering menahan harga turun. Bearish yang kuat bisa menembusnya; ambil profit sebagian di sini bila sedang sell.', value: levels.pdl, kind: 'sup' },
  ] : []
  if (levels && Number.isFinite(levels.todayHigh) && Number.isFinite(levels.todayLow)) {
    rows.push({ key: 'th', name: 'High hari ini', meaning: 'Puncak sejak pasar buka hari ini.', use: 'Break di atasnya = momentum bullish hari ini lanjut; gagal menembus = rawan berbalik.', value: levels.todayHigh, kind: 'res' })
    rows.push({ key: 'tl', name: 'Low hari ini', meaning: 'Dasar sejak pasar buka hari ini.', use: 'Break di bawahnya = momentum bearish hari ini lanjut; gagal menembus = rawan berbalik.', value: levels.todayLow, kind: 'sup' })
  }
  const sorted = [...rows].sort((a, b) => b.value - a.value)
  const above = price ? sorted.filter(row => row.value > price) : []
  const below = price ? sorted.filter(row => row.value <= price) : []
  const nearUp = above.at(-1) ?? null, nearDown = below[0] ?? null
  const abovePivot = levels && price ? price > levels.pivot : null
  const day = model.dayBias
  const dayTone = TONE[day.direction]
  const minutes = nextNews ? Math.round((nextNews.time - now) / 60_000) : null
  const active = sorted.find(row => row.key === selected) ?? null

  // Skala vertikal: posisi tiap level sesuai harga, label didorong agar tidak bertumpuk.
  const values = price ? [...rows.map(row => row.value), price] : []
  const hi = values.length ? Math.max(...values) : 1, lo = values.length ? Math.min(...values) : 0
  const pad = (hi - lo) * 0.04 || 1
  const yOf = (v: number) => ((hi + pad - v) / (hi - lo + 2 * pad)) * 100
  const GAP = 7.2
  const placed: { row: Level; y: number; label: number }[] = []
  for (const row of sorted) {
    const y = yOf(row.value)
    const prev = placed.at(-1)
    placed.push({ row, y, label: prev ? Math.max(y, prev.label + GAP) : y })
  }
  const overflow = (placed.at(-1)?.label ?? 0) - 97
  if (overflow > 0) placed.forEach((item, i) => { item.label -= overflow * (i / Math.max(placed.length - 1, 1)) })
  const priceY = price ? yOf(price) : 50
  const hasToday = levels && Number.isFinite(levels.todayHigh) && Number.isFinite(levels.todayLow)

  return (
    <Panel title="Level kunci hari ini" icon={Layers} guide="levels"
      info="Level dari candle harian kemarin (High, Low, Close, Pivot, R1, S1) dan high/low hari ini, diletakkan sesuai skala harga. Di atas harga = calon resisten, di bawah = calon support. Pita abu-abu = rentang hari ini. Klik level untuk arti dan cara pakainya. 1 pip = $0,10.">
      {levels && price ? (
        <>
          <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs ring-1 ring-inset ${dayTone.soft}`}>
            <span><b className="text-[13px] font-semibold">Bias hari ini {day.direction === 'neutral' ? 'Netral' : day.direction === 'bullish' ? 'Bullish' : 'Bearish'}</b>
              <span className="block text-[11px] text-white/60">{abovePivot ? 'Di atas' : 'Di bawah'} Pivot {pipsText(price - levels.pivot)} · 1 dari 4 faktor</span></span>
            <span className="flex gap-1" aria-label={day.summary}>
              {day.parts.map(part => <span key={part.key} className={`rounded px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset ${TONE[part.direction].soft}`}>{part.label}</span>)}
            </span>
          </div>

          <div className="relative mt-3 h-[330px] select-none" role="list" aria-label="Level kunci sesuai skala harga">
            <span className="absolute bottom-0 left-[46%] top-0 w-px bg-white/[0.08]" aria-hidden="true" />
            {hasToday && (
              <span className="absolute left-[44%] w-[4%] rounded-sm bg-white/[0.08]" aria-hidden="true" title="Rentang hari ini"
                style={{ top: `${yOf(levels.todayHigh)}%`, height: `${Math.max(0.8, yOf(levels.todayLow) - yOf(levels.todayHigh))}%` }} />
            )}
            {placed.map(({ row, y, label }) => {
              const dist = row.value - price
              const res = dist > 0
              const near = row === nearUp || row === nearDown
              const on = selected === row.key
              const color = row.kind === 'mid' ? 'bg-white/50' : res ? 'bg-red-400' : 'bg-emerald-400'
              const text = row.kind === 'mid' ? 'text-white/85' : res ? 'text-red-300' : 'text-emerald-300'
              return (
                <div key={row.key} role="listitem">
                  <span className={`absolute left-[40%] h-px w-[12%] ${color} ${near ? 'opacity-100' : 'opacity-50'}`} style={{ top: `${y}%` }} aria-hidden="true" />
                  {Math.abs(label - y) > 0.5 && <span className="absolute left-[37%] w-px bg-white/15" style={{ top: `${Math.min(y, label)}%`, height: `${Math.abs(label - y)}%` }} aria-hidden="true" />}
                  <button type="button" aria-pressed={on} onClick={() => setSelected(current => current === row.key ? null : row.key)}
                    className={`absolute left-0 flex w-[37%] -translate-y-1/2 items-center justify-end gap-1.5 rounded-md px-1.5 py-0.5 text-right text-[11px] transition-colors ${on ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'}`}
                    style={{ top: `${label}%` }}>
                    <span className={`truncate ${near ? 'font-semibold text-white' : 'text-white/65'}`}>{row.name}</span>
                    {near && <span className="size-1.5 shrink-0 rounded-full bg-white" title="Level terdekat" />}
                  </button>
                  <button type="button" tabIndex={-1} onClick={() => setSelected(current => current === row.key ? null : row.key)}
                    className="absolute left-[54%] right-0 flex -translate-y-1/2 items-baseline justify-between gap-2 px-1 text-[12px]" style={{ top: `${label}%` }}>
                    <b className={`font-semibold tabular-nums ${text}`}>{fmt(row.value)}</b>
                    <span className="tabular-nums text-[11px] text-white/45">{res ? '+' : '−'}{toPips(dist)} <span className="text-white/25">pips</span></span>
                  </button>
                </div>
              )
            })}
            <div className="pointer-events-none absolute inset-x-0 -translate-y-1/2" style={{ top: `${priceY}%` }}>
              <span className="block border-t border-dashed border-white/70" />
              <span className="absolute left-[46%] -translate-x-1/2 -translate-y-1/2 rounded-md bg-white px-1.5 py-px text-[10px] font-semibold tabular-nums text-black shadow">{fmt(price)}</span>
            </div>
          </div>

          <div className="mt-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-[11px] leading-relaxed text-white/65" aria-live="polite">
            {active ? <><p><b className="font-semibold text-white/85">{active.name} {fmt(active.value)}.</b> {active.meaning}</p><p className="mt-1">{active.use}</p></>
              : <p>{nearUp ? <>Resisten terdekat <b className="tabular-nums text-red-200">{nearUp.name} {fmt(nearUp.value)}</b> (+{toPips(nearUp.value - price)} pips)</> : 'Harga di atas semua level'} · {nearDown ? <>support terdekat <b className="tabular-nums text-emerald-200">{nearDown.name} {fmt(nearDown.value)}</b> (−{toPips(price - nearDown.value)} pips)</> : 'harga di bawah semua level'}. Klik level untuk penjelasan.</p>}
          </div>
        </>
      ) : <p className="text-sm text-white/50">Menunggu candle D1…</p>}
      <div className={`mt-3 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${news ? 'border-amber-400/30 bg-amber-400/[0.07] text-amber-200' : 'border-white/[0.06] bg-white/[0.02] text-white/65'}`}>
        <CalendarClock size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        {news ? <p><b className="font-semibold">News Guard aktif.</b> {news.title} · {wib(news.time)}. Hindari entry baru ±30 menit.</p>
          : nextNews && minutes !== null ? <p>News USD berdampak tinggi berikutnya: <b className="font-semibold text-white/85">{nextNews.title}</b> · {dayClock.format(nextNews.time)} WIB ({minutes >= 60 ? `${Math.floor(minutes / 60)} j ${minutes % 60} m` : `${minutes} m`} lagi)</p>
          : <p>Tidak ada news USD berdampak tinggi dalam 24 jam.</p>}
      </div>
    </Panel>
  )
}
