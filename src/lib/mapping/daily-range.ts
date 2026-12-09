// Ruang gerak harian: seberapa jauh harga sudah bergerak hari ini dibanding
// rata-rata gerak harian (ADR), dan sisa ruang ke atas / ke bawah.
import { TF_MS, type Bar } from './core'

export type SessionRange = { key: 'asia' | 'london' | 'ny'; name: string; hours: string; high: number; low: number; range: number; open: number; close: number; running: boolean }
export type DayRangeBar = { t: number; high: number; low: number; range: number; up: boolean; today: boolean }
export type DailyRange = {
  adr: number
  period: number
  todayHigh: number
  todayLow: number
  todayOpen: number
  todayRange: number
  /** 0..∞: gerak hari ini dibanding ADR. */
  used: number
  /** Proyeksi batas atas/bawah bila hari ini bergerak sebesar ADR. */
  projHigh: number
  projLow: number
  roomUp: number
  roomDown: number
  history: DayRangeBar[]
  sessions: SessionRange[]
  /** Berapa hari (dari history) yang rangenya ≥ range hari ini. */
  exceedShare: number
}

const WIB = 7 * 3_600_000
const SESSIONS = [
  { key: 'asia', name: 'Asia', hours: '06–14', from: 6, to: 14 },
  { key: 'london', name: 'London', hours: '14–19', from: 14, to: 19 },
  { key: 'ny', name: 'New York', hours: '19–23', from: 19, to: 23 },
] as const

export function dailyRange(d1: Bar[], m15: Bar[], price: number, now: number, period = 14): DailyRange | null {
  if (d1.length < 3 || !(price > 0)) return null
  const today = d1[d1.length - 1]
  const running = today.t + TF_MS.D1 > now
  const past = (running ? d1.slice(0, -1) : d1).slice(-Math.max(period, 30))
  const window = past.slice(-period)
  if (!window.length) return null
  const adr = window.reduce((sum, bar) => sum + (bar.h - bar.l), 0) / window.length
  const todayHigh = running ? Math.max(today.h, price) : price
  const todayLow = running ? Math.min(today.l, price) : price
  const todayOpen = running ? today.o : price
  const todayRange = todayHigh - todayLow
  const projHigh = todayLow + adr
  const projLow = todayHigh - adr
  const history: DayRangeBar[] = past.slice(-20).map(bar => ({ t: bar.t, high: bar.h, low: bar.l, range: bar.h - bar.l, up: bar.c >= bar.o, today: false }))
  if (running) history.push({ t: today.t, high: todayHigh, low: todayLow, range: todayRange, up: price >= today.o, today: true })

  // Sesi hari ini (WIB) dari candle M15.
  const startWib = Math.floor((now + WIB) / TF_MS.D1) * TF_MS.D1 - WIB
  const sessions: SessionRange[] = []
  for (const s of SESSIONS) {
    const from = startWib + s.from * 3_600_000, to = startWib + s.to * 3_600_000
    const bars = m15.filter(bar => bar.t >= from && bar.t < to)
    if (!bars.length) continue
    sessions.push({
      key: s.key, name: s.name, hours: s.hours,
      high: Math.max(...bars.map(b => b.h)), low: Math.min(...bars.map(b => b.l)),
      range: Math.max(...bars.map(b => b.h)) - Math.min(...bars.map(b => b.l)),
      open: bars[0].o, close: bars[bars.length - 1].c, running: now < to,
    })
  }
  const exceedShare = window.filter(bar => bar.h - bar.l >= todayRange).length / window.length
  return {
    adr, period: window.length, todayHigh, todayLow, todayOpen, todayRange, used: adr > 0 ? todayRange / adr : 0,
    projHigh, projLow, roomUp: Math.max(0, projHigh - price), roomDown: Math.max(0, price - projLow), history, sessions, exceedShare,
  }
}
