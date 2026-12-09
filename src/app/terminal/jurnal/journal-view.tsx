'use client'

// Jurnal setup otomatis: tiap notif sentuh zona tercatat dengan snapshot chart
// (zona + Entry/SL/TP) dan dipantau sampai TP / SL.
import Link from 'next/link'
import { ArrowLeft, Download, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { journalStats, type JournalEntry } from '@/lib/setup-journal'
import { authed } from '../mapping/alert-center'
import { TerminalTabs } from '../mapping/terminal-tabs'
import { downloadSnapshot, SetupSnapshot } from './setup-snapshot'

type Load = { ok: true; entries: JournalEntry[]; price: number | null } | { ok: false; error: string; missingTable?: boolean }
type Filter = 'all' | 'open' | 'win' | 'loss'

const dateTime = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const pipsOf = (a: number, b: number) => Math.round(Math.abs(a - b) * 10)
const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toLocaleString('id-ID', { maximumFractionDigits: 1 })}`

function statusOf(entry: JournalEntry) {
  if (!entry.closedAt) return entry.status === 'tp1'
    ? { label: 'TP1 ✓ · berjalan', cls: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/25' }
    : { label: 'Berjalan', cls: 'bg-sky-400/10 text-sky-300 ring-sky-400/25' }
  switch (entry.status) {
    case 'tp2': return { label: 'TP2', cls: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/30' }
    case 'tp1': return { label: 'TP1', cls: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/25' }
    case 'sl': return { label: 'SL', cls: 'bg-red-400/10 text-red-300 ring-red-400/25' }
    default: return { label: 'Kedaluwarsa', cls: 'bg-white/[0.06] text-white/60 ring-white/10' }
  }
}

const FILTERS: { id: Filter; label: string; test: (e: JournalEntry) => boolean }[] = [
  { id: 'all', label: 'Semua', test: () => true },
  { id: 'open', label: 'Berjalan', test: e => !e.closedAt },
  { id: 'win', label: 'Profit', test: e => !!e.closedAt && (e.status === 'tp1' || e.status === 'tp2') },
  { id: 'loss', label: 'SL', test: e => e.status === 'sl' },
]

export function JournalView() {
  const [data, setData] = useState<Load | null>(null)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await authed('/api/admin/setup-journal')
      setData(await response.json())
    } catch (error) {
      setData({ ok: false, error: error instanceof Error ? error.message : 'Gagal memuat jurnal' })
    } finally {
      setLoading(false)
    }
  }, [])

  // Muat saat dibuka, lalu tiap 60 detik selama tab terlihat (status TP/SL diperbarui di server).
  useEffect(() => {
    const first = setTimeout(() => void load(), 0)
    const id = setInterval(() => { if (!document.hidden) void load() }, 60_000)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [load])

  const entries = useMemo(() => (data?.ok ? data.entries : []), [data])
  const stats = useMemo(() => journalStats(entries), [entries])
  const shown = entries.filter(FILTERS.find(f => f.id === filter)!.test)

  const remove = useCallback(async (id: string) => {
    if (!window.confirm('Hapus setup ini dari jurnal? Tidak bisa dibatalkan.')) return
    const response = await authed(`/api/admin/setup-journal?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null)
    if (response?.ok) setData(current => current?.ok ? { ...current, entries: current.entries.filter(e => e.id !== id) } : current)
  }, [])

  return (
    <main className="min-h-dvh bg-[#060a09] text-white">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#060a09]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/terminal" aria-label="Kembali ke Terminal" className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white">
              <ArrowLeft size={16} aria-hidden="true" />
            </Link>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-white/45">Terminal Datalitiq</p>
              <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Jurnal setup XAU/USD</h1>
            </div>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading}
            className="flex min-h-10 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-semibold text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-50">
            <RefreshCw size={13} aria-hidden="true" className={loading ? 'animate-spin' : ''} /> Muat ulang
          </button>
        </div>
        <TerminalTabs active="jurnal" isAdmin />
      </header>

      <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 sm:py-6">
        {data && !data.ok && (
          <div role="alert" className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3 text-sm text-amber-200">
            {data.missingTable
              ? <>Tabel jurnal belum ada. Jalankan ulang <code className="rounded bg-black/30 px-1">supabase-terminal-alert-state.sql</code> di Supabase SQL Editor.</>
              : data.error}
          </div>
        )}

        <section aria-label="Ringkasan" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Setup tercatat" value={String(stats.total)} />
          <Stat label="Berjalan" value={String(stats.running)} tone={stats.running ? 'text-sky-300' : undefined} />
          <Stat label="Win rate" value={stats.winRate === null ? '—' : `${stats.winRate}%`} sub={`${stats.wins} TP · ${stats.losses} SL`} />
          <Stat label="Total pips selesai" value={signed(stats.pips)} tone={stats.pips > 0 ? 'text-emerald-300' : stats.pips < 0 ? 'text-red-300' : undefined} />
        </section>

        <div role="group" aria-label="Filter setup" className="flex w-fit gap-0.5 rounded-xl border border-white/[0.07] bg-black/30 p-0.5">
          {FILTERS.map(f => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
              className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${filter === f.id ? 'bg-white/[0.1] text-white' : 'text-white/55 hover:text-white'}`}>
              {f.label} <span className="tabular-nums text-white/40">{entries.filter(f.test).length}</span>
            </button>
          ))}
        </div>

        {!data ? (
          <p role="status" className="py-16 text-center text-sm text-white/50">Memuat jurnal…</p>
        ) : data.ok && !shown.length ? (
          <div className="rounded-2xl border border-dashed border-white/10 py-16 text-center text-sm text-white/50">
            {entries.length ? 'Tidak ada setup di filter ini.' : 'Belum ada setup. Setiap kali harga menyentuh zona, setup tercatat otomatis di sini.'}
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {shown.map(entry => <SetupCard key={entry.id} entry={entry} onDelete={remove} />)}
          </div>
        )}
      </div>
    </main>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
      <p className="text-[11px] text-white/45">{label}</p>
      <p className={`mt-0.5 text-xl font-semibold tabular-nums ${tone ?? 'text-white'}`}>{value}</p>
      {sub && <p className="text-[11px] tabular-nums text-white/40">{sub}</p>}
    </div>
  )
}

function SetupCard({ entry, onDelete }: { entry: JournalEntry; onDelete: (id: string) => void }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [note, setNote] = useState(entry.note ?? '')
  const [saved, setSaved] = useState<'idle' | 'saving' | 'ok' | 'error'>('idle')
  const buy = entry.direction === 'bullish'
  const status = statusOf(entry)
  const { plan } = entry
  const result = entry.resultPips
  const bias = !entry.bias || entry.bias === 'neutral' ? 'Bias netral' : entry.counter ? 'Melawan bias' : 'Searah bias'

  async function saveNote() {
    if (note === (entry.note ?? '')) return
    setSaved('saving')
    const response = await authed('/api/admin/setup-journal', { method: 'PATCH', body: JSON.stringify({ id: entry.id, note }) }).catch(() => null)
    setSaved(response?.ok ? 'ok' : 'error')
  }

  const cells = [
    { label: 'Entry', price: plan.entry, sub: entry.strength ?? '', cls: 'text-white' },
    { label: 'SL', price: plan.stop, sub: `−${pipsOf(plan.entry, plan.stop)} pips`, cls: 'text-red-300' },
    ...plan.targets.map((t, i) => ({ label: `TP${i + 1}`, price: t, sub: `+${pipsOf(t, plan.entry)} pips`, cls: 'text-emerald-300' })),
  ]

  return (
    <article className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02]">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${buy ? 'bg-emerald-400/15 text-emerald-300' : 'bg-red-400/15 text-red-300'}`}>{buy ? 'BUY' : 'SELL'}</span>
          <h2 className="text-sm font-semibold">{entry.zone.label}</h2>
          {entry.counter && <span className="rounded-md bg-amber-400/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">⚡ scalp</span>}
          <span className="text-xs tabular-nums text-white/45">{dateTime.format(entry.at)} WIB</span>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${status.cls}`}>{status.label}</span>
      </header>

      <div className="border-y border-white/[0.05]">
        {entry.candles.length ? <SetupSnapshot ref={svgRef} entry={entry} />
          : <p className="grid h-40 place-items-center text-xs text-white/40">Snapshot candle tidak tersedia</p>}
      </div>

      <div className="space-y-3 px-4 py-3">
        <dl className="grid grid-cols-4 gap-2">
          {cells.map(cell => (
            <div key={cell.label} className="rounded-xl bg-black/25 px-2.5 py-2">
              <dt className="text-[11px] text-white/45">{cell.label}</dt>
              <dd className={`text-sm font-semibold tabular-nums ${cell.cls}`}>{cell.price.toFixed(2)}</dd>
              <dd className="truncate text-[11px] tabular-nums text-white/40">{cell.sub}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs">
          <p className="text-white/55">
            {entry.closedAt ? 'Hasil' : 'Floating'}{' '}
            <span className={`text-base font-semibold tabular-nums ${result === undefined ? 'text-white/60' : result > 0 ? 'text-emerald-300' : result < 0 ? 'text-red-300' : 'text-white/80'}`}>
              {result === undefined ? '—' : `${signed(result)} pips`}
            </span>
          </p>
          <p className="tabular-nums text-white/45">
            Terbaik {signed(entry.mfePips ?? 0)} · Terburuk {signed(entry.maePips ?? 0)} pips · {bias}
          </p>
        </div>

        <label className="block">
          <span className="sr-only">Catatan setup</span>
          <textarea value={note} onChange={e => { setNote(e.target.value); setSaved('idle') }} onBlur={() => void saveNote()} rows={2} maxLength={2000}
            placeholder="Catatan: alasan masuk / tidak, emosi, pelajaran…"
            className="w-full resize-y rounded-xl border border-white/[0.08] bg-black/25 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-primary/50 focus:outline-none" />
        </label>

        <div className="flex items-center justify-between gap-2">
          <span aria-live="polite" className="text-[11px] text-white/40">
            {saved === 'saving' ? 'Menyimpan…' : saved === 'ok' ? 'Catatan tersimpan' : saved === 'error' ? 'Gagal menyimpan catatan' : ''}
          </span>
          <div className="flex gap-1.5">
            <button type="button" disabled={!entry.candles.length}
              onClick={() => svgRef.current && void downloadSnapshot(svgRef.current, `setup-${buy ? 'buy' : 'sell'}-${new Date(entry.at).toISOString().slice(0, 16).replace(/[:T]/g, '')}.png`)}
              className="flex min-h-9 items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs font-semibold text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-40">
              <Download size={13} aria-hidden="true" /> Unduh PNG
            </button>
            <button type="button" onClick={() => onDelete(entry.id)} aria-label="Hapus setup"
              className="grid size-9 place-items-center rounded-lg border border-white/10 text-white/50 transition-colors hover:border-red-400/40 hover:text-red-300">
              <Trash2 size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </article>
  )
}
