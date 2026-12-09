import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { ADMIN_EMAIL } from '@/lib/notify-admin'
import { fetchCandles } from '@/lib/terminal-market-data'
import { deleteJournalEntry, listJournal, saveJournalNote, updateOpenJournal } from '@/lib/setup-journal-store'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

async function isAdmin(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !key) return false
  const { data: { user } } = await createClient(url, key, { auth: { persistSession: false } }).auth.getUser(token)
  return user?.email === ADMIN_EMAIL
}

const denied = () => NextResponse.json({ ok: false, error: 'Khusus admin' }, { status: 403 })
const fail = (error: unknown, status = 500) => NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'gagal' }, { status })

/** Daftar jurnal setup. Setup yang masih berjalan dievaluasi dulu dengan candle M5 terbaru. */
export async function GET(request: Request) {
  if (!(await isAdmin(request))) return denied()
  const m5 = await fetchCandles('M5').catch(() => [])
  await updateOpenJournal(m5, Date.now())
  const list = await listJournal()
  if (!list.ok) return NextResponse.json(list, { status: list.missingTable ? 424 : 500 })
  return NextResponse.json({ ...list, price: m5.at(-1)?.c ?? null })
}

/** Simpan catatan jurnal. */
export async function PATCH(request: Request) {
  if (!(await isAdmin(request))) return denied()
  const body = await request.json().catch(() => null) as { id?: unknown; note?: unknown } | null
  if (typeof body?.id !== 'string' || typeof body.note !== 'string') return fail(new Error('id / note tidak valid'), 400)
  try {
    await saveJournalNote(body.id, body.note)
    return NextResponse.json({ ok: true })
  } catch (error) { return fail(error) }
}

export async function DELETE(request: Request) {
  if (!(await isAdmin(request))) return denied()
  const id = new URL(request.url).searchParams.get('id')
  if (!id) return fail(new Error('id kosong'), 400)
  try {
    await deleteJournalEntry(id)
    return NextResponse.json({ ok: true })
  } catch (error) { return fail(error) }
}
