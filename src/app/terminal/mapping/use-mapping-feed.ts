'use client'

// Satu-satunya sumber data halaman Mapping. Prinsip anti-lag:
//   • Setiap timeframe punya jadwal polling sendiri (M5 cepat, D1 lambat).
//   • State hanya diganti bila isi candle BENAR-BENAR berubah, sehingga polling
//     yang mengembalikan data sama tidak memicu render / setData chart.
//   • Ganti timeframe chart tidak me-reset polling timeframe lain.
import { useEffect, useRef, useState } from 'react'
import type { Bar, MapTF } from '@/lib/mapping/core'

export type Quote = {
  price: number
  timestamp: number | null
  marketState: string | null
  spread: number | null
  changePct: number | null
  dayHigh: number | null
  dayLow: number | null
  previousClose: number | null
  source: string | null
}
export type CalendarEvent = { title: string; time: number; impact: 'High' | 'Medium' }

const BASE_TFS: MapTF[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1']
const EVERY: Record<MapTF, number> = { M1: 10_000, M5: 8_000, M15: 20_000, M30: 60_000, H1: 60_000, H4: 300_000, D1: 600_000 }

function sameBars(a: Bar[] | undefined, b: Bar[]) {
  if (!a || a.length !== b.length) return false
  const x = a[a.length - 1], y = b[b.length - 1]
  return a[0].t === b[0].t && x.t === y.t && x.o === y.o && x.h === y.h && x.l === y.l && x.c === y.c
}

function parseBars(data: unknown): Bar[] {
  if (!Array.isArray(data)) return []
  const byTime = new Map<number, Bar>()
  for (const row of data) {
    if (!row || ![row.t, row.o, row.h, row.l, row.c].every(Number.isFinite)) continue
    if (row.l <= 0 || row.l > Math.min(row.o, row.c) || row.h < Math.max(row.o, row.c)) continue
    byTime.set(row.t, { t: row.t, o: row.o, h: row.h, l: row.l, c: row.c, ...(row.v > 0 ? { v: row.v } : {}) })
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t)
}

export function useMappingFeed(enabled: boolean) {
  const [bars, setBars] = useState<Partial<Record<MapTF, Bar[]>>>({})
  const [errors, setErrors] = useState<Partial<Record<MapTF, boolean>>>({})
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteError, setQuoteError] = useState(false)
  const [calendar, setCalendar] = useState<CalendarEvent[]>([])
  const pending = useRef(new Set<string>())
  const lastFetch = useRef<Partial<Record<MapTF, number>>>({})

  // Candle per timeframe. Satu interval 2 detik memeriksa jadwal tiap TF.
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const inFlight = pending.current
    async function refresh(tf: MapTF) {
      if (inFlight.has(tf)) return
      inFlight.add(tf)
      lastFetch.current[tf] = Date.now()
      try {
        const response = await fetch(`/api/terminal/candles?tf=${tf}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        })
        const rows = parseBars(await response.json())
        if (!response.ok || rows.length < 20) throw new Error('Candle belum cukup')
        setBars(previous => sameBars(previous[tf], rows) ? previous : { ...previous, [tf]: rows })
        setErrors(previous => previous[tf] ? { ...previous, [tf]: false } : previous)
      } catch {
        if (!controller.signal.aborted) setErrors(previous => previous[tf] ? previous : { ...previous, [tf]: true })
      } finally {
        inFlight.delete(tf)
      }
    }
    const tick = (force = false) => {
      if (document.hidden && !force) return
      const now = Date.now()
      for (const tf of BASE_TFS) {
        if (force || now - (lastFetch.current[tf] ?? 0) >= EVERY[tf]) void refresh(tf)
      }
    }
    tick()
    const id = setInterval(tick, 2_000)
    const onVisible = () => { if (!document.hidden) tick() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      controller.abort()
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      inFlight.clear()
    }
  }, [enabled])

  // Harga live + spread.
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    async function poll() {
      if (document.hidden) return
      try {
        const response = await fetch('/api/terminal/quote', { signal: AbortSignal.timeout(7_000) })
        const j = await response.json()
        if (!response.ok || !Number.isFinite(j.price) || j.price <= 0) throw new Error('Quote tidak tersedia')
        if (stopped) return
        const next: Quote = {
          price: j.price,
          timestamp: Number.isFinite(j.timestamp) ? j.timestamp : null,
          marketState: typeof j.marketState === 'string' ? j.marketState : null,
          spread: Number.isFinite(j.spread) ? j.spread : null,
          changePct: Number.isFinite(j.changePct) ? j.changePct : null,
          dayHigh: Number.isFinite(j.dayHigh) ? j.dayHigh : null,
          dayLow: Number.isFinite(j.dayLow) ? j.dayLow : null,
          previousClose: Number.isFinite(j.previousClose) ? j.previousClose : null,
          source: typeof j.source === 'string' ? j.source : null,
        }
        setQuote(previous => previous && previous.price === next.price && previous.timestamp === next.timestamp &&
          previous.spread === next.spread && previous.marketState === next.marketState ? previous : next)
        setQuoteError(false)
      } catch {
        if (!stopped) setQuoteError(true)
      }
    }
    void poll()
    const id = setInterval(poll, 5_000)
    return () => { stopped = true; clearInterval(id) }
  }, [enabled])

  // Kalender ekonomi USD untuk News Guard.
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    async function poll() {
      try {
        const j = await (await fetch('/api/terminal/calendar')).json()
        if (!stopped && Array.isArray(j)) setCalendar(j.filter(event => Number.isFinite(event?.time) && typeof event?.title === 'string'))
      } catch { /* dicoba lagi pada jadwal berikutnya */ }
    }
    void poll()
    const id = setInterval(poll, 900_000)
    return () => { stopped = true; clearInterval(id) }
  }, [enabled])

  return { bars, errors, quote, quoteError, calendar }
}
