'use client'

// Level kunci hari ini — grafik "diverging": harga di tengah, level di atas
// (resisten) melebar ke kanan, level di bawah (support) melebar ke kiri.
// Panjang batang = jarak dalam pips. Klik level untuk arti dan cara pakainya.
import { CalendarClock, Layers } from 'lucide-react'
import { useState } from 'react'
import type { MappingModel } from '@/lib/mapping/model'
import { pipsText, toPips } from '@/lib/mapping/words'
import { dayClock, fmt, PriceMarker, TONE, wib } from './shared'
import { Panel } from './sections'

type Level = { key: string; name: string; meaning: string; use: string; value: number; kind: 'res' | 'mid' | 'sup' }

export function LevelsCard({ model, now }: { model: MappingModel; now: number }) {
  const { levels, price, nextNews, news } = model
  const [selected, setSelected] = useState<string | null>(null)
  const d1 = model.reads.find(read => read.tf === 'D1')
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
  const maxDist = price ? Math.max(...sorted.map(row => Math.abs(row.value - price)), 0.01) : 1
  const abovePivot = levels && price ? price > levels.pivot : null
  const day = model.dayBias
  const dayTone = TONE[day.direction]
  const todayRange = levels && Number.isFinite(levels.todayHigh) && Number.isFinite(levels.todayLow) ? levels.todayHigh - levels.todayLow : null
  const used = todayRange !== null && d1 ? todayRange / d1.atr : null
  const rangePos = todayRange && todayRange > 0 && price ? Math.min(100, Math.max(0, (price - levels!.todayLow) / todayRange * 100)) : null
  const minutes = nextNews ? Math.round((nextNews.time - now) / 60_000) : null
  const pick = (row: Level) => setSelected(current => current === row.key ? null : row.key)

  const renderRow = (row: Level) => {
    const dist = price ? row.value - price : 0
    const width = Math.max(4, Math.abs(dist) / maxDist * 100)
    const res = dist > 0
    const color = row.kind === 'mid' ? 'bg-white/45' : res ? 'bg-red-400/70' : 'bg-emerald-400/70'
    const active = selected === row.key
    const near = row === nearUp || row === nearDown
    return (
      <li key={row.key}>
        <button type="button" aria-pressed={active} aria-expanded={active} onClick={() => pick(row)}
          className={`grid w-full grid-cols-[104px_minmax(0,1fr)_62px] items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${active ? 'bg-white/[0.08]' : near ? 'bg-white/[0.04] hover:bg-white/[0.07]' : 'hover:bg-white/[0.04]'}`}>
          <span className="min-w-0">
            <span className="block truncate text-[12px] text-white/80">{row.name}</span>
            <span className={`block text-[13px] font-semibold tabular-nums ${row.kind === 'mid' ? 'text-white/85' : res ? 'text-red-300' : 'text-emerald-300'}`}>{fmt(row.value)}</span>
          </span>
          <span className="relative h-2.5" aria-hidden="true">
            <span className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
            <span className={`absolute inset-y-0 rounded-sm transition-[width] duration-300 ${color}`}
              style={res ? { left: '50%', width: `${width / 2}%` } : { right: '50%', width: `${width / 2}%` }} />
          </span>
          <span className="text-right text-[11px] tabular-nums text-white/55">{res ? '+' : '−'}{toPips(dist)}<span className="text-white/30"> pips</span></span>
        </button>
        {active && (
          <div className="mx-2 mb-1 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px] leading-relaxed text-white/65">
            <p><b className="font-semibold text-white/85">{row.name}.</b> {row.meaning}</p>
            <p className="mt-1">{row.use}</p>
          </div>
        )}
      </li>
    )
  }

  return (
    <Panel title="Level kunci hari ini" icon={Layers}
      info="Level dihitung dari candle harian kemarin dan pergerakan hari ini. Level di atas harga = calon resisten (harga bisa tertahan), di bawah harga = calon support (harga bisa memantul). Panjang batang = jarak dari harga dalam pips ($0,10 = 1 pip). Klik level untuk arti dan cara pakainya.">
      {levels && price ? (
        <>
          <div className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed ring-1 ring-inset ${dayTone.soft}`}>
            <p className="text-[13px] font-semibold">Bias hari ini {day.direction === 'neutral' ? 'Netral' : day.direction === 'bullish' ? 'Bullish' : 'Bearish'}</p>
            <p className="mt-0.5 text-white/70">Harga {abovePivot ? 'di atas' : 'di bawah'} Pivot ({pipsText(price - levels.pivot)}) — hanya 1 dari 4 faktor. {day.summary}.</p>
            <p className="mt-1 text-white/70">
              {nearUp ? <>Resisten terdekat <b className="tabular-nums text-red-200">{nearUp.name} {fmt(nearUp.value)}</b> ({pipsText(nearUp.value - price)})</> : 'Harga di atas semua level'}
              {' · '}
              {nearDown ? <>support terdekat <b className="tabular-nums text-emerald-200">{nearDown.name} {fmt(nearDown.value)}</b> ({pipsText(price - nearDown.value)})</> : 'harga di bawah semua level'}
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-wider text-white/35">
            <span className="text-emerald-300/60">← Support (di bawah)</span><span className="text-red-300/60">Resisten (di atas) →</span>
          </div>
          <ul className="mt-1 space-y-0.5">
            {above.map(renderRow)}
            <li><PriceMarker price={price} /></li>
            {below.map(renderRow)}
          </ul>
        </>
      ) : <p className="text-sm text-white/50">Menunggu candle D1…</p>}
      {rangePos !== null && levels && todayRange !== null && (
        <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
          <p className="mb-1.5 text-[11px] font-semibold text-white/60">Gerakan hari ini</p>
          <div className="flex justify-between text-[11px] tabular-nums text-white/45"><span>Low {fmt(levels.todayLow)}</span><span>High {fmt(levels.todayHigh)}</span></div>
          <div className="relative mt-1.5 h-1.5 rounded-full bg-gradient-to-r from-emerald-500/40 via-white/10 to-red-500/40" role="meter" aria-label="Posisi harga di range hari ini" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rangePos)}>
            <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b100e] bg-white" style={{ left: `${rangePos}%` }} />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-white/55">
            Sudah bergerak <b className="text-white/80">{pipsText(todayRange)}</b>
            {used !== null && d1 ? <> — {Math.round(used * 100)}% dari rata-rata gerak harian (±{d1.avgMovePips} pips). {used >= 0.9 ? 'Ruang gerak hari ini hampir habis, hati-hati mengejar.' : used <= 0.4 ? 'Masih banyak ruang gerak.' : 'Ruang gerak tersisa sedang.'}</> : '.'}
          </p>
        </div>
      )}
      <div className={`mt-3 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${news ? 'border-amber-400/30 bg-amber-400/[0.07] text-amber-200' : 'border-white/[0.06] bg-white/[0.02] text-white/65'}`}>
        <CalendarClock size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        {news ? <p><b className="font-semibold">News Guard aktif.</b> {news.title} · {wib(news.time)}. Hindari entry baru ±30 menit.</p>
          : nextNews && minutes !== null ? <p>News USD berdampak tinggi berikutnya: <b className="font-semibold text-white/85">{nextNews.title}</b> · {dayClock.format(nextNews.time)} WIB ({minutes >= 60 ? `${Math.floor(minutes / 60)} j ${minutes % 60} m` : `${minutes} m`} lagi)</p>
          : <p>Tidak ada news USD berdampak tinggi dalam 24 jam.</p>}
      </div>
    </Panel>
  )
}
