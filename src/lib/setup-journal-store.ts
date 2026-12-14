// Penyimpanan jurnal setup (server-only) di tabel terminal_setup_journal.
// Semua operasi tulis dari cron GAGAL-DIAM: jurnal tidak boleh menggagalkan notifikasi.
import { createClient } from '@supabase/supabase-js'
import type { Bar } from './mapping/core'
import { evaluateJournalEntry, journalSettled, type JournalEntry } from './setup-journal'

const TABLE = 'terminal_setup_journal'

function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}


const toRow = (entry: JournalEntry, now: number) => ({
  id: entry.id,
  created_at: new Date(entry.at).toISOString(),
  status: entry.status,
  settled: journalSettled(entry, now),
  data: { ...entry, note: undefined },
  updated_at: new Date().toISOString(),
})

export async function insertJournalEntries(entries: JournalEntry[]) {
  const c = client(); if (!c || !entries.length) return
  try { await c.from(TABLE).upsert(entries.map(entry => toRow(entry, entry.at)), { onConflict: 'id', ignoreDuplicates: true }) } catch { /* tabel belum ada */ }
}

/** Evaluasi ulang setup yang belum selesai dengan candle M5 terbaru. */
export async function updateOpenJournal(m5: Bar[], now: number) {
  const c = client(); if (!c || !m5.length) return 0
  try {
    // Urut dari yang paling lama: kalau setup terbuka melebihi batas, yang tertua
    // tetap dievaluasi sampai selesai, bukan tertinggal selamanya.
    const { data, error } = await c.from(TABLE).select('id,data').eq('settled', false).order('created_at', { ascending: true }).limit(100)
    if (error || !data) return 0
    const rows = (data as { data: JournalEntry }[]).map(row => evaluateJournalEntry(row.data, m5, now))
    if (rows.length) await c.from(TABLE).upsert(rows.map(entry => toRow(entry, now)), { onConflict: 'id' })
    return rows.length
  } catch { return 0 }
}

export type JournalList = { ok: true; entries: JournalEntry[] } | { ok: false; error: string; missingTable?: boolean }

export async function listJournal(limit = 100): Promise<JournalList> {
  const c = client(); if (!c) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY belum diset' }
  const { data, error } = await c.from(TABLE).select('data,note').order('created_at', { ascending: false }).limit(limit)
  if (error) return { ok: false, error: error.message, missingTable: error.code === '42P01' || /does not exist|schema cache/i.test(error.message) }
  return { ok: true, entries: (data as { data: JournalEntry; note: string | null }[]).map(row => ({ ...row.data, ...(row.note ? { note: row.note } : {}) })) }
}

export async function saveJournalNote(id: string, note: string) {
  const c = client(); if (!c) throw new Error('SUPABASE_SERVICE_ROLE_KEY belum diset')
  // Catatan di kolom sendiri supaya tidak tertimpa evaluasi cron.
  const { data, error } = await c.from(TABLE).update({ note: note.slice(0, 2000) }).eq('id', id).select('id').maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error('Setup tidak ditemukan')
}

export async function deleteJournalEntry(id: string) {
  const c = client(); if (!c) throw new Error('SUPABASE_SERVICE_ROLE_KEY belum diset')
  const { error } = await c.from(TABLE).delete().eq('id', id)
  if (error) throw new Error(error.message)
}
