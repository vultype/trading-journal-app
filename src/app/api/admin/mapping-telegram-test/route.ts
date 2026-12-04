import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { ADMIN_EMAIL } from '@/lib/notify-admin'
import { sendTelegram } from '@/lib/telegram'

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return NextResponse.json({ ok: false }, { status: 401 })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return NextResponse.json({ ok: false }, { status: 503 })
  const supabase = createClient(url, key, { auth: { persistSession: false } })
  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user?.email || user.email !== ADMIN_EMAIL) return NextResponse.json({ ok: false }, { status: 403 })

  const chat = process.env.MAPPING_TELEGRAM_CHAT_ID?.trim() || process.env.TELEGRAM_CHAT_ID?.trim()
  if (!chat || !process.env.TELEGRAM_BOT_TOKEN) return NextResponse.json({ ok: false }, { status: 503 })
  const result = await sendTelegram(
    '<b>DEMO · Datalitiq Mapping</b>\nTes notifikasi Telegram XAU/USD M5. Tidak ada sinyal pasar pada pesan ini.\n<a href="https://www.datalitiq.com/terminal/mapping">Buka Mapping</a>',
    chat,
  )
  return NextResponse.json({ ok: result.ok }, { status: result.ok ? 200 : 502 })
}
