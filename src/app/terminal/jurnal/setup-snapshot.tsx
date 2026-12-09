'use client'

// "Screenshot" setup: candle M5 + kotak zona + Entry / SL / TP, digambar ulang
// dari snapshot yang disimpan di jurnal. SVG mandiri (warna & font inline)
// supaya bisa diunduh sebagai PNG.
import { forwardRef } from 'react'
import type { JournalEntry } from '@/lib/setup-journal'

const W = 720
const H = 320
const PAD = { top: 16, right: 92, bottom: 24, left: 8 }
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
const GREEN = '#34d399'
const RED = '#f87171'

export const SetupSnapshot = forwardRef<SVGSVGElement, { entry: JournalEntry }>(function SetupSnapshot({ entry }, ref) {
  const bars = entry.candles
  const { plan, zone } = entry
  const buy = entry.direction === 'bullish'
  const [tp1, tp2 = tp1] = plan.targets
  const prices = [...bars.flatMap(bar => [bar.h, bar.l]), plan.entry, plan.stop, tp1, tp2, zone.low, zone.high]
  let lo = Math.min(...prices)
  let hi = Math.max(...prices)
  const pad = (hi - lo) * 0.06 || 1
  lo -= pad; hi += pad
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const n = Math.max(bars.length, 1)
  const step = plotW / n
  const x = (i: number) => PAD.left + step * (i + 0.5)
  const y = (p: number) => PAD.top + ((hi - p) / (hi - lo)) * plotH
  const indexAt = (t: number) => {
    let idx = 0
    bars.forEach((bar, i) => { if (bar.t <= t) idx = i })
    return idx
  }
  const entryX = bars.length ? x(indexAt(entry.at)) : PAD.left
  const endX = entry.closedAt ? x(indexAt(entry.closedAt)) : W - PAD.right
  const right = W - PAD.right
  const bodyW = Math.max(1.5, step * 0.62)
  const zoneColor = buy ? GREEN : RED
  const lines = [
    { price: tp2, label: 'TP2', color: GREEN, opacity: 0.65 },
    { price: tp1, label: 'TP1', color: GREEN, opacity: 1 },
    { price: plan.entry, label: 'Entry', color: '#ffffff', opacity: 0.9 },
    { price: plan.stop, label: 'SL', color: RED, opacity: 1 },
  ].filter((line, i, all) => i !== 0 || Math.abs(line.price - all[1].price) > 0.01)
  // Label kanan tidak boleh bertumpuk: geser minimal 15px.
  const labelY = lines.map(line => y(line.price)).sort((a, b) => a - b)
  const placed = new Map<number, number>()
  let prev = -Infinity
  for (const ly of labelY) { const v = Math.max(ly, prev + 15); placed.set(ly, v); prev = v }
  const ticks = bars.length > 2 ? [0, Math.floor(bars.length / 2), bars.length - 1] : []
  const exitIdx = entry.closedAt ? indexAt(entry.closedAt) : -1

  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" xmlns="http://www.w3.org/2000/svg"
      aria-label={`Snapshot ${buy ? 'BUY' : 'SELL'} ${zone.label}: entry ${plan.entry}, SL ${plan.stop}, TP ${plan.targets.join(' / ')}`}
      className="block h-auto w-full" fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif">
      <rect width={W} height={H} fill="#0a100e" />
      {[0.25, 0.5, 0.75].map(f => <line key={f} x1={PAD.left} x2={right} y1={PAD.top + plotH * f} y2={PAD.top + plotH * f} stroke="#ffffff" strokeOpacity={0.04} />)}

      {/* Zona */}
      <rect x={PAD.left} width={right - PAD.left} y={y(zone.high)} height={Math.max(2, y(zone.low) - y(zone.high))} fill={zoneColor} fillOpacity={0.1} stroke={zoneColor} strokeOpacity={0.45} strokeDasharray="4 3" />
      <text x={PAD.left + 6} y={y(zone.high) - 5} fontSize={11} fontWeight={600} fill={zoneColor} fillOpacity={0.9}>{zone.label}</text>

      {/* Area risk / reward seperti alat posisi */}
      <rect x={entryX} width={Math.max(2, endX - entryX)} y={Math.min(y(tp2), y(plan.entry))} height={Math.abs(y(tp2) - y(plan.entry))} fill={GREEN} fillOpacity={0.09} />
      <rect x={entryX} width={Math.max(2, endX - entryX)} y={Math.min(y(plan.stop), y(plan.entry))} height={Math.abs(y(plan.stop) - y(plan.entry))} fill={RED} fillOpacity={0.1} />

      {/* Candle */}
      {bars.map((bar, i) => {
        const up = bar.c >= bar.o
        const color = up ? '#5eead4' : '#fb7185'
        const top = y(Math.max(bar.o, bar.c))
        return (
          <g key={bar.t} opacity={bar.t < entry.at ? 0.55 : 1}>
            <line x1={x(i)} x2={x(i)} y1={y(bar.h)} y2={y(bar.l)} stroke={color} strokeWidth={1} />
            <rect x={x(i) - bodyW / 2} width={bodyW} y={top} height={Math.max(1, y(Math.min(bar.o, bar.c)) - top)} fill={color} />
          </g>
        )
      })}

      {/* Garis rencana */}
      {lines.map(line => (
        <g key={line.label}>
          <line x1={entryX} x2={right} y1={y(line.price)} y2={y(line.price)} stroke={line.color} strokeOpacity={line.opacity} strokeWidth={line.label === 'Entry' ? 1.2 : 1.4} strokeDasharray={line.label === 'Entry' ? '5 3' : undefined} />
          <g transform={`translate(${right + 4} ${placed.get(y(line.price)) ?? y(line.price)})`}>
            <rect x={0} y={-8} width={84} height={16} rx={4} fill={line.color} fillOpacity={line.label === 'Entry' ? 0.16 : 0.2} />
            <text x={5} y={4} fontSize={10.5} fontWeight={700} fill={line.color}>{line.label}</text>
            <text x={80} y={4} fontSize={10.5} textAnchor="end" fill="#ffffff" fillOpacity={0.85}>{line.price.toFixed(2)}</text>
          </g>
        </g>
      ))}

      {/* Penanda entry & exit */}
      <line x1={entryX} x2={entryX} y1={PAD.top} y2={H - PAD.bottom} stroke="#fbbf24" strokeOpacity={0.6} strokeDasharray="3 3" />
      <path d={buy ? `M${entryX - 6} ${y(plan.entry) + 13} L${entryX + 6} ${y(plan.entry) + 13} L${entryX} ${y(plan.entry) + 4} Z` : `M${entryX - 6} ${y(plan.entry) - 13} L${entryX + 6} ${y(plan.entry) - 13} L${entryX} ${y(plan.entry) - 4} Z`} fill="#fbbf24" />
      {exitIdx >= 0 && entry.exitPrice !== undefined && (
        <circle cx={x(exitIdx)} cy={y(entry.exitPrice)} r={5} fill={entry.status === 'sl' ? RED : entry.status === 'expired' ? '#a3a3a3' : GREEN} stroke="#0a100e" strokeWidth={2} />
      )}

      {ticks.map(i => (
        <text key={i} x={x(i)} y={H - 7} fontSize={10} fill="#ffffff" fillOpacity={0.4} textAnchor={i === 0 ? 'start' : i === bars.length - 1 ? 'end' : 'middle'}>{clock.format(bars[i].t)}</text>
      ))}
      <text x={right} y={H - 7} fontSize={10} fill="#ffffff" fillOpacity={0.35} textAnchor="start" dx={6}>M5 · WIB</text>
    </svg>
  )
})

/** Unduh SVG snapshot sebagai PNG (2×). */
export async function downloadSnapshot(svg: SVGSVGElement, filename: string) {
  // Ukuran eksplisit supaya dirender tajam (tanpa ini browser memakai 300×150 lalu di-upscale).
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width', String(W * 2))
  clone.setAttribute('height', String(H * 2))
  const source = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Gagal membuat gambar')); img.src = url })
    const canvas = document.createElement('canvas')
    canvas.width = W * 2
    canvas.height = H * 2
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas tidak tersedia')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Gagal membuat PNG')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } finally {
    URL.revokeObjectURL(url)
  }
}
