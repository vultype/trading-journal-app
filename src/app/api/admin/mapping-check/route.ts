import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { ADMIN_EMAIL } from '@/lib/notify-admin'
import { alertStateConfigured } from '@/lib/alert-state'
import { runMappingCheck } from '@/lib/mapping-notify'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** Dipanggil halaman Mapping admin tiap menit selama terbuka: cek sentuh zona & kirim Telegram tanpa menunggu cron. */
export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !key) return NextResponse.json({ ok: false }, { status: 401 })
  const { data: { user } } = await createClient(url, key, { auth: { persistSession: false } }).auth.getUser(token)
  if (user?.email !== ADMIN_EMAIL) return NextResponse.json({ ok: false }, { status: 403 })
  const chat = process.env.MAPPING_TELEGRAM_CHAT_ID?.trim() || process.env.TELEGRAM_CHAT_ID?.trim()
  if (!chat || !process.env.TELEGRAM_BOT_TOKEN) return NextResponse.json({ ok: false, error: 'Telegram belum diset' }, { status: 503 })
  if (!alertStateConfigured()) return NextResponse.json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY belum diset' }, { status: 503 })
  try {
    return NextResponse.json({ ok: true, ...(await runMappingCheck(chat)) })
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'gagal' }, { status: 502 })
  }
}
