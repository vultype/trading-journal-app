'use client'

import { useEffect, useState } from 'react'
import type { CompletedMappingSetup } from './setup-tracker'

type RecordRow = {
  id: string
  side: 'BUY' | 'SELL'
  result: 'TP' | 'SL'
  entry: number
  exit: number
  target: number
  stop: number
  openedAt: number
  closedAt: number
}

const formatTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Jakarta',
})
const formatPrice = (value: number) => value.toFixed(2)
const signed = (value: number) => `${value > 0 ? '+' : ''}${formatPrice(value)}`
const points = (row: RecordRow) => (row.exit - row.entry) * (row.side === 'BUY' ? 1 : -1)
const riskResult = (row: RecordRow) => points(row) / Math.abs(row.entry - row.stop)

function readRows(key: string): RecordRow[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(rows)) return []
    return rows.filter(row => typeof row?.id === 'string' && ['BUY', 'SELL'].includes(row.side) &&
      ['TP', 'SL'].includes(row.result) &&
      [row.entry, row.exit, row.target, row.stop, row.openedAt, row.closedAt].every(Number.isFinite) &&
      row.entry !== row.stop)
  } catch {
    return []
  }
}

function mergeRows(...groups: RecordRow[][]) {
  return [...new Map(groups.flat().map(row => [row.id, row])).values()]
    .sort((a, b) => b.closedAt - a.closedAt).slice(0, 2000)
}

function downloadCsv(rows: RecordRow[]) {
  const lines = ['Mulai WIB,Selesai WIB,Arah,Hasil,Entry,Exit,Target,SL,Poin,Hasil R']
  for (const row of rows) {
    lines.push([
      formatTime.format(row.openedAt), formatTime.format(row.closedAt), row.side, row.result,
      formatPrice(row.entry), formatPrice(row.exit), formatPrice(row.target), formatPrice(row.stop),
      formatPrice(points(row)), formatPrice(riskResult(row)),
    ].map(value => `"${value.replaceAll('"', '""')}"`).join(','))
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'datalitiq-mapping-log.csv'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function MappingSetupLog({ userId, completed }: {
  userId: string
  completed: CompletedMappingSetup | null
}) {
  const storageKey = `datalitiq:mapping-log:v1:${userId}`
  const [rows, setRows] = useState<RecordRow[]>([])
  const [filter, setFilter] = useState<'Semua' | 'TP' | 'SL'>('Semua')
  const [observation, setObservation] = useState('')
  const [draft, setDraft] = useState('')
  const noteKey = storageKey + ':observation'
  useEffect(() => {
    try { setObservation(localStorage.getItem(noteKey) ?? '') } catch { /* Storage unavailable */ }
  }, [noteKey])
  const [limit, setLimit] = useState(10)
  const [saveFailed, setSaveFailed] = useState(false)

  useEffect(() => {
    setRows(readRows(storageKey))
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setRows(readRows(storageKey))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [storageKey])

  useEffect(() => {
    if (!completed) return
    const row: RecordRow = {
      id: `${completed.zone.kind}:${completed.zone.time}:${completed.enteredAt}`,
      side: completed.zone.kind === 'demand' ? 'BUY' : 'SELL',
      result: completed.status === 'target' ? 'TP' : 'SL',
      entry: completed.entry, exit: completed.exit, target: completed.target, stop: completed.stop,
      openedAt: completed.enteredAt, closedAt: completed.endedAt,
    }
    const next = mergeRows(readRows(storageKey), rows, [row])
    if (rows.some(existing => existing.id === row.id)) return
    setRows(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setSaveFailed(false)
    } catch {
      setSaveFailed(true)
    }
  }, [completed, rows, storageKey])

  const visible = filter === 'Semua' ? rows : rows.filter(row => row.result === filter)
  const wins = rows.filter(row => row.result === 'TP').length
  const losses = rows.length - wins
  const net = rows.reduce((total, row) => total + riskResult(row), 0)
  const metrics = [
    ['Selesai', String(rows.length)], ['TP', String(wins)], ['SL', String(losses)],
    ['Win rate', rows.length ? `${(wins / rows.length * 100).toFixed(1)}%` : '—'],
    ['Total R', rows.length ? `${signed(net)} R` : '—'],
    ['R rata-rata', rows.length ? `${signed(net / rows.length)} R` : '—'],
  ]

  return (
    <section aria-labelledby="mapping-log-title" className="min-w-0 rounded-xl border border-white/10 bg-[#0b1110] p-4 lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="mapping-log-title" className="text-base font-bold text-white">Log setup simulasi</h2>
          <p className="mt-1 text-xs text-white/60">Tersimpan di browser ini · waktu WIB · hingga 2.000 hasil terakhir</p>
        </div>
        <button type="button" disabled={!visible.length} onClick={() => downloadCsv(visible)}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold hover:bg-white/10 disabled:opacity-40">Unduh CSV</button>
      </div>
      {saveFailed && <p role="status" className="mt-2 text-xs text-amber-300">Browser gagal menyimpan log. Unduh CSV sebelum menutup halaman.</p>}
      <details className="mt-3 rounded-lg border border-white/10 p-3 text-xs">
        <summary className="cursor-pointer font-semibold text-white/80">Catatan observasi manual</summary>
        {observation && <p className="my-2 whitespace-pre-line text-white/70">{observation}</p>}
        <form className="mt-2 flex gap-2" onSubmit={event => {
          event.preventDefault()
          if (!draft.trim()) return
          const next = [observation, draft.trim()].filter(Boolean).join('\n')
          try { localStorage.setItem(noteKey, next); setObservation(next); setDraft('') }
          catch { setSaveFailed(true) }
        }}>
          <input aria-label="Observasi setup" placeholder="Tambah observasi di luar statistik" value={draft} onChange={event => setDraft(event.target.value)} className="min-w-0 flex-1 rounded bg-white/5 p-2" />
          <button type="submit" disabled={!draft.trim()} className="px-2 text-primary">Simpan catatan</button>
        </form>
      </details>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {metrics.map(([label, value]) => <div key={label} className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
          <dt className="text-xs text-white/60">{label}</dt><dd className="mt-1 font-bold tabular-nums text-white">{value}</dd>
        </div>)}
      </dl>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Filter hasil setup" className="flex gap-1 rounded-lg bg-black/25 p-1">
          {(['Semua', 'TP', 'SL'] as const).map(value => <button key={value} type="button" aria-pressed={filter === value}
            onClick={() => { setFilter(value); setLimit(10) }}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${filter === value ? 'bg-primary/15 text-primary' : 'text-white/60 hover:bg-white/10'}`}>{value}</button>)}
        </div>
        <p className="text-xs text-white/55">1R = jarak entry ke SL. Hasil memakai harga yang terdeteksi, sebelum biaya.</p>
      </div>
      {visible.length ? <>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-xs tabular-nums">
            <thead className="text-white/55"><tr>
              {['Mulai', 'Selesai', 'Arah', 'Hasil', 'Entry', 'Exit', 'TP', 'SL', 'Poin', 'R'].map(label =>
                <th key={label} scope="col" className="px-2 py-2 font-medium">{label}</th>)}
            </tr></thead>
            <tbody>{visible.slice(0, limit).map(row => <tr key={row.id} className="border-t border-white/10 text-white/80">
              <td className="px-2 py-2">{formatTime.format(row.openedAt)}</td>
              <td className="px-2 py-2">{formatTime.format(row.closedAt)}</td>
              <td className="px-2 py-2">{row.side}</td>
              <td className={`px-2 py-2 font-bold ${row.result === 'TP' ? 'text-emerald-400' : 'text-red-400'}`}>{row.result}</td>
              {[formatPrice(row.entry), formatPrice(row.exit), formatPrice(row.target), formatPrice(row.stop),
                signed(points(row)), signed(riskResult(row))].map((value, index) => <td key={index} className="px-2 py-2">{value}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        {visible.length > limit && <button type="button" onClick={() => setLimit(limit + 10)}
          className="mt-3 text-xs font-semibold text-primary hover:underline">Tampilkan 10 hasil lagi</button>}
      </> : <p className="mt-4 text-sm text-white/55">{rows.length ? 'Belum ada hasil untuk filter ini.' : 'Hasil pertama muncul otomatis saat simulasi menyentuh TP atau SL.'}</p>}
    </section>
  )
}
