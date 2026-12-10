import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { ADMIN_EMAIL } from '@/lib/notify-admin'
import { getMappingSettings, setMappingSettings } from '@/lib/alert-state'

export const dynamic = 'force-dynamic'

async function isAdmin(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !key) return false
  const { data: { user } } = await createClient(url, key, { auth: { persistSession: false } }).auth.getUser(token)
  return user?.email === ADMIN_EMAIL
}

export async function GET(request: Request) {
  if (!(await isAdmin(request))) return NextResponse.json({ ok: false }, { status: 403 })
  return NextResponse.json({ ok: true, ...(await getMappingSettings()) })
}

/** Simpan saklar zona M5 supaya notifikasi cron mengikuti pilihan di halaman Mapping. */
export async function POST(request: Request) {
  if (!(await isAdmin(request))) return NextResponse.json({ ok: false }, { status: 403 })
  const body = await request.json().catch(() => null) as { m5Zones?: unknown } | null
  if (typeof body?.m5Zones !== 'boolean') return NextResponse.json({ ok: false, error: 'm5Zones harus boolean' }, { status: 400 })
  try {
    await setMappingSettings({ m5Zones: body.m5Zones })
    return NextResponse.json({ ok: true, m5Zones: body.m5Zones })
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'gagal' }, { status: 500 })
  }
}
