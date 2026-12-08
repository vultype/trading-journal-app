'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useSubscription } from '@/hooks/useSubscription'
import { MappingView } from './view'

export default function MappingPage() {
  const { loading, userId, isAdmin } = useSubscription()
  const router = useRouter()
  useEffect(() => {
    if (!loading && !userId) router.replace('/login?next=%2Fterminal%2Fmapping')
  }, [loading, router, userId])
  if (loading || !userId) return <div className="grid min-h-dvh place-items-center bg-[#060a09] text-sm text-white/60">Memeriksa sesi…</div>
  return <MappingView isAdmin={isAdmin} />
}
