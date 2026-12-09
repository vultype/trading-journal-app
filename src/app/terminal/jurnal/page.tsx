'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useSubscription } from '@/hooks/useSubscription'
import { JournalView } from './journal-view'

export default function JournalPage() {
  const { loading, userId, isAdmin } = useSubscription()
  const router = useRouter()
  useEffect(() => {
    if (!loading && !userId) router.replace('/login?next=%2Fterminal%2Fjurnal')
    else if (!loading && !isAdmin) router.replace('/terminal/mapping')
  }, [loading, router, userId, isAdmin])
  if (loading || !userId || !isAdmin) return <div className="grid min-h-dvh place-items-center bg-[#060a09] text-sm text-white/60">Memeriksa sesi…</div>
  return <JournalView />
}
