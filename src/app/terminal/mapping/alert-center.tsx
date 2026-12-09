'use client'

// Pusat notifikasi Telegram (admin): status cron terakhir, tombol kirim demo
// (format persis notifikasi asli), dan log semua notifikasi yang terkirim / gagal.
import { BellRing, CheckCircle2, ChevronDown, RefreshCw, Send, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Panel } from './sections'

type Entry = { at: number; kind: 'touch' | 'scalp' | 'regime' | 'demo'; title: string; text: string; ok: boolean; error?: string }
type LogResponse = { ok: boolean; entries: Entry[]; lastCheck?: { at: number; status: string; detail?: string }; configured?: boolean; telegram?: boolean; error?: string }
type DemoKind = 'buy' | 'sell' | 'scalp' | 'regime'

const time = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const KIND: Record<Entry['kind'], { label: string; cls: string }> = {
  touch: { label: 'Sentuh area', cls: 'bg-emerald-400/10 text-emerald-300' },
  scalp: { label: 'Scalp tipis', cls: 'bg-amber-400/10 text-amber-300' },
  regime: { label: 'Regime M15', cls: 'bg-sky-400/10 text-sky-300' },
  demo: { label: 'Demo', cls: 'bg-white/[0.08] text-white/70' },
}
const DEMOS: { kind: DemoKind; label: string }[] = [
  { kind: 'buy', label: 'Sentuh area BUY' },
  { kind: 'sell', label: 'Sentuh area SELL' },
  { kind: 'scalp', label: 'Scalp lawan bias' },
  { kind: 'regime', label: 'Regime berubah' },
]

async function authed(path: string, init?: RequestInit) {
  const { data } = await createClient().auth.getSession()
  if (!data.session) throw new Error('Sesi login tidak tersedia')
  return fetch(path, { ...init, headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' } })
}

export function AlertCenter({ now }: { now: number }) {
  const [log, setLog] = useState<LogResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState<DemoKind | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [open, setOpen] = useState<number | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const response = await authed('/api/admin/mapping-telegram-test')
      setLog(await response.json())
    } catch (error) {
      setLog({ ok: false, entries: [], error: error instanceof Error ? error.message : 'Gagal memuat log' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Muat pertama setelah mount, lalu tiap 60 detik selama tab terlihat.
    const first = setTimeout(() => void refresh(), 0)
    const id = setInterval(() => { if (!document.hidden) void refresh() }, 60_000)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [refresh])

  async function sendDemo(kind: DemoKind) {
    setSending(kind)
    setResult(null)
    try {
      const response = await authed('/api/admin/mapping-telegram-test', { method: 'POST', body: JSON.stringify({ kind }) })
      const body = await response.json().catch(() => ({}))
      setResult(response.ok ? { ok: true, text: 'Demo terkirim — cek Telegram.' } : { ok: false, text: body.error ?? `Gagal (HTTP ${response.status})` })
      void refresh()
    } catch (error) {
      setResult({ ok: false, text: error instanceof Error ? error.message : 'Gagal kirim' })
    } finally {
      setSending(null)
    }
  }

  const last = log?.lastCheck
  const lastAge = last ? Math.max(0, Math.round((now - last.at) / 60_000)) : null
  const cronHealthy = lastAge !== null && lastAge <= 12

  return (
    <Panel title="Notifikasi Telegram" icon={BellRing} guide="alerts"
      info="Notifikasi dikirim cron tiap ±5 menit saat harga menyentuh area entry (setup utama searah bias, atau scalp tipis melawan bias) dan saat regime M15 berubah jadi trending. Satu notif per area per 4 jam; ditahan saat news berdampak tinggi. Tombol demo mengirim contoh dengan format yang sama (ditandai DEMO)."
      right={
        <button type="button" onClick={() => void refresh()} disabled={loading} aria-label="Muat ulang log"
          className="grid size-8 place-items-center rounded-lg border border-white/10 text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-50">
          <RefreshCw size={13} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
        </button>
      }>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="space-y-3">
          <div className={`rounded-xl px-3 py-2.5 ring-1 ring-inset ${cronHealthy ? 'bg-emerald-400/[0.07] ring-emerald-400/20' : 'bg-amber-400/[0.07] ring-amber-400/20'}`}>
            <p className={`flex items-center gap-1.5 text-xs font-semibold ${cronHealthy ? 'text-emerald-300' : 'text-amber-300'}`}>
              <span className={`size-2 rounded-full ${cronHealthy ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'}`} aria-hidden="true" />
              {last ? cronHealthy ? 'Cron aktif' : 'Cron tidak terdeteksi baru-baru ini' : 'Belum ada cek cron tercatat'}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-white/60">
              {last ? <>Cek terakhir {time.format(last.at)} WIB ({lastAge} mnt lalu) · {last.status}{last.detail ? ` · ${last.detail}` : ''}</>
                : log?.error ? log.error : 'Pastikan cron eksternal memanggil /api/terminal/cron-alert dan tabel Supabase sudah dibuat (supabase-terminal-alert-state.sql).'}
            </p>
            {log && log.telegram === false && <p className="mt-1 text-[11px] text-red-300">TELEGRAM_BOT_TOKEN belum diset di server.</p>}
          </div>

          <div>
            <p className="text-[11px] font-semibold text-white/60">Kirim demo ke Telegram</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {DEMOS.map(demo => (
                <button key={demo.kind} type="button" disabled={sending !== null} onClick={() => void sendDemo(demo.kind)}
                  className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2 text-xs font-semibold text-white/80 transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-white disabled:opacity-50">
                  <Send size={12} aria-hidden="true" className={sending === demo.kind ? 'animate-pulse' : ''} />{sending === demo.kind ? 'Mengirim…' : demo.label}
                </button>
              ))}
            </div>
            {result && <p role="status" className={`mt-2 flex items-center gap-1.5 text-xs ${result.ok ? 'text-emerald-300' : 'text-red-300'}`}>{result.ok ? <CheckCircle2 size={13} aria-hidden="true" /> : <XCircle size={13} aria-hidden="true" />}{result.text}</p>}
          </div>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-white/60">Log notifikasi {log?.entries.length ? `(${log.entries.length} terakhir)` : ''}</p>
          {log?.entries.length ? (
            <ul className="mt-2 max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {log.entries.map((entry, i) => (
                <li key={`${entry.at}-${i}`}>
                  <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}
                    className="flex w-full items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-left transition-colors hover:bg-white/[0.05]">
                    {entry.ok ? <CheckCircle2 size={14} aria-label="Terkirim" className="shrink-0 text-emerald-400" /> : <XCircle size={14} aria-label="Gagal" className="shrink-0 text-red-400" />}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className={`rounded px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide ${KIND[entry.kind].cls}`}>{KIND[entry.kind].label}</span>
                        <span className="text-[10px] tabular-nums text-white/40">{time.format(entry.at)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-white/80">{entry.title}</span>
                      {!entry.ok && entry.error && <span className="block truncate text-[11px] text-red-300/80">{entry.error}</span>}
                    </span>
                    <ChevronDown size={13} aria-hidden="true" className={`shrink-0 text-white/30 transition-transform ${open === i ? 'rotate-180' : ''}`} />
                  </button>
                  {open === i && <pre className="mx-1 mt-1 whitespace-pre-wrap rounded-lg bg-black/30 px-3 py-2 font-sans text-[11px] leading-relaxed text-white/70">{entry.text}</pre>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-xl border border-dashed border-white/10 px-3 py-6 text-center text-xs text-white/45">{loading ? 'Memuat…' : 'Belum ada notifikasi tercatat. Coba kirim demo.'}</p>
          )}
        </div>
      </div>
    </Panel>
  )
}
