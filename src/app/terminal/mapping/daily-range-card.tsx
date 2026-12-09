'use client'

// Ruang gerak harian: seberapa jauh harga sudah bergerak hari ini dibanding rata-rata
// (ADR), sisa ruang ke atas/bawah, riwayat 20 hari, dan rentang per sesi.
import { MoveVertical } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Bar } from '@/lib/mapping/core'
import { dailyRange } from '@/lib/mapping/daily-range'
import { toPips } from '@/lib/mapping/words'
import { fmt } from './shared'
import { Panel } from './sections'

const dateFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' })
const PERIODS = [5, 10, 20] as const

function verdict(used: number) {
  if (used >= 1) return { label: 'Melebihi rata-rata', tone: 'text-red-300', bar: 'bg-red-400', text: 'Gerak hari ini sudah melebihi rata-rata harian. Hindari mengejar breakout; lebih aman scalp tipis atau tunggu besok.' }
  if (used >= 0.8) return { label: 'Hampir habis', tone: 'text-amber-300', bar: 'bg-amber-400', text: 'Ruang gerak tersisa sedikit. Target jauh jarang tercapai — pakai target pendek, waspadai pembalikan di ujung range.' }
  if (used >= 0.5) return { label: 'Sedang', tone: 'text-white/85', bar: 'bg-sky-400', text: 'Sudah setengah jalan. Masih ada ruang, tapi pilih target realistis sesuai sisa ruang.' }
  return { label: 'Masih lebar', tone: 'text-emerald-300', bar: 'bg-emerald-400', text: 'Gerak hari ini masih kecil dibanding rata-rata — ruang untuk trend intraday masih terbuka.' }
}

export function DailyRangeCard({ d1, m15, price, now }: { d1: Bar[]; m15: Bar[]; price: number | null; now: number }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(10)
  const [hover, setHover] = useState<number | null>(null)
  const data = useMemo(() => price ? dailyRange(d1, m15, price, now, period) : null, [d1, m15, price, now, period])

  if (!data || !price) {
    return <Panel title="Ruang gerak harian" icon={MoveVertical}><p className="text-sm text-white/50">Menunggu candle harian…</p></Panel>
  }
  const v = verdict(data.used)
  // Lintasan proyeksi: dari proyeksi bawah sampai proyeksi atas (lebar = 2×ADR − rentang hari ini).
  const lo = Math.min(data.projLow, data.todayLow), hi = Math.max(data.projHigh, data.todayHigh)
  const x = (value: number) => ((value - lo) / (hi - lo || 1)) * 100
  const maxRange = Math.max(...data.history.map(day => day.range), data.adr) || 1
  const shown = hover !== null ? data.history[hover] : null

  return (
    <Panel title="Ruang gerak harian" icon={MoveVertical} guide="daily"
      info="ADR = rata-rata jarak High–Low harian beberapa hari terakhir. Proyeksi atas = Low hari ini + ADR, proyeksi bawah = High hari ini − ADR. Ini perkiraan statistik, bukan batas pasti: hari berita bisa bergerak jauh melebihi rata-rata."
      right={
        <div role="group" aria-label="Periode rata-rata" className="flex gap-0.5 rounded-lg border border-white/[0.07] bg-black/30 p-0.5">
          {PERIODS.map(p => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
              className={`min-h-7 rounded-md px-2 text-[11px] font-semibold tabular-nums transition-colors ${period === p ? 'bg-primary/15 text-primary' : 'text-white/50 hover:text-white'}`}>{p} hari</button>
          ))}
        </div>
      }>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <p className="text-[11px] text-white/45">Terpakai hari ini</p>
              <p className={`text-3xl font-semibold tabular-nums leading-none ${v.tone}`}>{Math.round(data.used * 100)}%</p>
              <p className={`mt-1 text-xs font-semibold ${v.tone}`}>{v.label}</p>
            </div>
            <dl className="grid grid-cols-3 gap-4 text-xs">
              <div><dt className="text-white/45">Gerak hari ini</dt><dd className="text-base font-semibold tabular-nums">{toPips(data.todayRange)} <span className="text-[11px] text-white/40">pips</span></dd></div>
              <div><dt className="text-white/45">ADR {data.period} hari</dt><dd className="text-base font-semibold tabular-nums">{toPips(data.adr)} <span className="text-[11px] text-white/40">pips</span></dd></div>
              <div><dt className="text-white/45" title="Persentase hari (periode terpilih) yang rentangnya lebih lebar dari gerak hari ini">Hari lebih lebar dari hari ini</dt><dd className="text-base font-semibold tabular-nums">{Math.round(data.exceedShare * 100)}%</dd></div>
            </dl>
          </div>

          <div className="mt-5">
            <div className="flex justify-between text-[11px] tabular-nums">
              <span className="text-emerald-300/90">Proyeksi bawah {fmt(data.projLow)}</span>
              <span className="text-red-300/90">Proyeksi atas {fmt(data.projHigh)}</span>
            </div>
            <div className="relative mt-2 h-10" role="img" aria-label={`Sisa ruang naik ${toPips(data.roomUp)} pips, turun ${toPips(data.roomDown)} pips`}>
              <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-gradient-to-r from-emerald-500/25 via-white/[0.05] to-red-500/25" />
              <span className={`absolute top-1/2 h-2 -translate-y-1/2 rounded-full ${v.bar} opacity-70`} style={{ left: `${x(data.todayLow)}%`, width: `${Math.max(0.5, x(data.todayHigh) - x(data.todayLow))}%` }} />
              <span className="absolute top-0 h-full w-px bg-white/30" style={{ left: `${x(data.todayOpen)}%` }} title={`Open hari ini ${fmt(data.todayOpen)}`} />
              <span className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b100e] bg-white shadow" style={{ left: `${x(price)}%` }} />
            </div>
            <div className="mt-1 flex justify-between text-[11px] tabular-nums text-white/50">
              <span>Low {fmt(data.todayLow)}</span><span>Open {fmt(data.todayOpen)}</span><span>High {fmt(data.todayHigh)}</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-emerald-400/[0.07] px-3 py-2 ring-1 ring-inset ring-emerald-400/20">
                <p className="text-[11px] text-emerald-200/80">Sisa ruang turun</p>
                <p className="text-lg font-semibold tabular-nums text-emerald-200">{toPips(data.roomDown)} <span className="text-xs font-normal">pips</span></p>
              </div>
              <div className="rounded-xl bg-red-400/[0.07] px-3 py-2 text-right ring-1 ring-inset ring-red-400/20">
                <p className="text-[11px] text-red-200/80">Sisa ruang naik</p>
                <p className="text-lg font-semibold tabular-nums text-red-200">{toPips(data.roomUp)} <span className="text-xs font-normal">pips</span></p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-white/65">{v.text}</p>
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          <div>
            <div className="flex items-baseline justify-between">
              <p className="text-[11px] font-semibold text-white/60">Rentang {data.history.length} hari terakhir</p>
              <p className="text-[11px] tabular-nums text-white/50" aria-live="polite">
                {shown ? <>{dateFmt.format(shown.t)} · <b className="text-white/85">{toPips(shown.range)} pips</b> · {shown.up ? 'naik' : 'turun'}</> : 'Arahkan ke batang'}
              </p>
            </div>
            <div className="relative mt-2 flex h-28 items-end gap-[3px]" onMouseLeave={() => setHover(null)}>
              <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/35" style={{ bottom: `${(data.adr / maxRange) * 100}%` }}>
                <span className="absolute -top-4 right-0 text-[10px] text-white/45">ADR</span>
              </span>
              {data.history.map((day, i) => (
                <button key={day.t} type="button" aria-label={`${dateFmt.format(day.t)}: ${toPips(day.range)} pips`}
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => setHover(i)}
                  className={`flex-1 rounded-t-sm transition-opacity ${day.today ? 'bg-primary' : day.up ? 'bg-emerald-400/55' : 'bg-red-400/55'} ${hover !== null && hover !== i ? 'opacity-40' : ''}`}
                  style={{ height: `${Math.max(3, (day.range / maxRange) * 100)}%` }} />
              ))}
            </div>
            <p className="mt-1 text-[10px] text-white/35">Hijau = hari naik, merah = hari turun, warna utama = hari ini.</p>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-white/60">Rentang per sesi hari ini (WIB)</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(['asia', 'london', 'ny'] as const).map(key => {
                const s = data.sessions.find(item => item.key === key)
                const names = { asia: ['Asia', '06–14'], london: ['London', '14–19'], ny: ['New York', '19–23'] }[key]
                return (
                  <div key={key} className={`rounded-xl px-2.5 py-2 ring-1 ring-inset ${s?.running ? 'bg-primary/[0.08] ring-primary/30' : 'bg-white/[0.03] ring-white/[0.07]'}`}>
                    <p className="flex items-center justify-between text-[11px] font-semibold text-white/75">{names[0]}{s?.running && <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-label="berjalan" />}</p>
                    <p className="text-[10px] text-white/40">{names[1]}</p>
                    {s ? (
                      <>
                        <p className="mt-1 text-base font-semibold tabular-nums">{toPips(s.range)} <span className="text-[10px] font-normal text-white/40">pips</span></p>
                        <p className={`text-[10px] font-semibold ${s.close >= s.open ? 'text-emerald-300' : 'text-red-300'}`}>{s.close >= s.open ? '▲' : '▼'} {toPips(s.close - s.open)} pips{s.running ? ' · berjalan' : ''}</p>
                      </>
                    ) : <p className="mt-1 text-[11px] text-white/35">Belum mulai</p>}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </Panel>
  )
}
