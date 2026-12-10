// Engine zona supply/demand v2.
//
// Definisi (base → impuls):
//   • Base  = satu candle yang rangenya ≤ 1,5×ATR.
//   • Impuls = dalam ≤ 3 candle berikutnya, close menjauh ≥ 1×ATR dari ujung base
//     TANPA menembus ujung seberang base (base tetap titik ekstrem).
//   • Demand: distal = low base (wick), proksimal = puncak body base.
//     Supply : distal = high base (wick), proksimal = dasar body base.
//     Lebar dijaga 0,15–0,8×ATR supaya kotak tidak terlalu tipis / tebal.
// Siklus hidup dihitung dari candle tertutup:
//   • fresh  = belum disentuh lagi setelah impuls,
//   • tested = sudah disentuh (wick masuk proksimal) tapi tidak ditembus,
//   • broken = ada CLOSE di luar distal → zona tidak berlaku lagi.
//
// Catatan jujur (lihat scripts/mapping-replay.ts): pada data biquote XAU/USD,
// sentuhan pertama zona belum terbukti lebih baik dari entri acak untuk target
// 1R–2R. Karena itu zona dipakai sebagai PETA AREA REAKSI, bukan sinyal entry.
// Zona flip (RBS/SBR) tidak dipakai: versi lama menang ±8% (jauh di bawah acak).
import { atrSeries, TF_MS, type Bar, type MapTF } from './core'
import { usd } from './words'

export type ZoneKind = 'demand' | 'supply'
export type ZoneStatus = 'fresh' | 'tested' | 'broken'

export type MapZone = {
  id: string
  tf: MapTF
  kind: ZoneKind
  /** Tepi yang disentuh lebih dulu oleh harga (body base). */
  proximal: number
  /** Tepi pembatalan (wick base). */
  distal: number
  low: number
  high: number
  baseTime: number
  formedTime: number
  /** Jarak impuls dalam satuan ATR. */
  departureAtr: number
  widthAtr: number
  atr: number
  touches: number
  lastTouchTime: number | null
  status: ZoneStatus
  brokenTime: number | null
  /** Umur dalam jumlah candle TF asal sejak terbentuk. */
  ageBars: number
}

export const ZONE_PARAMS = { baseMaxAtr: 1.5, window: 3, departureAtr: 1, minWidthAtr: 0.15, maxWidthAtr: 0.8 }

/** Deteksi semua zona (termasuk yang sudah rusak) dari candle TERTUTUP berurutan. */
export function detectZones(bars: Bar[], tf: MapTF, params = ZONE_PARAMS): MapZone[] {
  if (bars.length < 25) return []
  const atr = atrSeries(bars)
  const zones: MapZone[] = []
  for (let i = 15; i < bars.length - 1; i++) {
    const base = bars[i]
    const a = atr[i]
    if (!(a > 0) || base.h - base.l > params.baseMaxAtr * a) continue
    for (const kind of ['demand', 'supply'] as const) {
      const up = kind === 'demand'
      let formed = -1, departure = 0
      for (let j = i + 1; j <= Math.min(bars.length - 1, i + params.window); j++) {
        if (up ? bars[j].l < base.l : bars[j].h > base.h) break
        const move = up ? bars[j].c - base.h : base.l - bars[j].c
        if (move >= params.departureAtr * a) { formed = j; departure = move; break }
      }
      if (formed < 0) continue
      const distal = up ? base.l : base.h
      let proximal = up ? Math.max(base.o, base.c) : Math.min(base.o, base.c)
      const width = Math.abs(proximal - distal)
      const minW = params.minWidthAtr * a, maxW = params.maxWidthAtr * a
      if (width < minW) proximal = up ? distal + minW : distal - minW
      else if (width > maxW) proximal = up ? distal + maxW : distal - maxW
      zones.push(lifecycle(bars, {
        id: `${tf}:${kind}:${base.t}`, tf, kind, proximal, distal,
        low: Math.min(proximal, distal), high: Math.max(proximal, distal),
        baseTime: base.t, formedTime: bars[formed].t, departureAtr: departure / a,
        widthAtr: Math.abs(proximal - distal) / a, atr: a,
        touches: 0, lastTouchTime: null, status: 'fresh', brokenTime: null, ageBars: bars.length - 1 - formed,
      }, formed))
    }
  }
  return zones
}

function lifecycle(bars: Bar[], zone: MapZone, formed: number): MapZone {
  const up = zone.kind === 'demand'
  let touches = 0, lastTouch: number | null = null, away = true
  for (let k = formed + 1; k < bars.length; k++) {
    const bar = bars[k]
    if (up ? bar.c < zone.distal : bar.c > zone.distal) {
      return { ...zone, touches, lastTouchTime: lastTouch, status: 'broken', brokenTime: bar.t }
    }
    const inside = up ? bar.l <= zone.proximal : bar.h >= zone.proximal
    if (inside && away) { touches++; lastTouch = bar.t }
    away = !inside
  }
  return { ...zone, touches, lastTouchTime: lastTouch, status: touches ? 'tested' : 'fresh' }
}

const TF_WEIGHT: Record<MapTF, number> = { M1: 0.4, M5: 0.6, M15: 0.8, M30: 0.9, H1: 1, H4: 1.15, D1: 1.25 }

/** Kekuatan deskriptif 0–100 (bukan probabilitas): impuls, kesegaran, ketebalan, TF, umur. */
export function zoneStrength(zone: MapZone) {
  const impulse = Math.min(1, (zone.departureAtr - 1) / 1.5 + 0.4)
  const fresh = zone.touches === 0 ? 1 : zone.touches === 1 ? 0.55 : zone.touches === 2 ? 0.25 : 0
  const tight = 1 - Math.min(1, Math.max(0, (zone.widthAtr - 0.15) / 0.65))
  const age = Math.max(0, 1 - zone.ageBars / 120)
  const raw = 0.35 * impulse + 0.3 * fresh + 0.15 * tight + 0.2 * age
  return Math.round(Math.min(100, raw * 100 * TF_WEIGHT[zone.tf]))
}

/** Alasan kekuatan zona dalam bahasa sederhana (untuk tooltip / daftar zona). */
export function strengthWhy(zone: MapZone): string[] {
  const out: string[] = []
  out.push(zone.touches === 0 ? 'Belum pernah disentuh lagi (segar)' : zone.touches === 1 ? 'Sudah disentuh 1× — masih layak' : `Sudah disentuh ${zone.touches}× — makin lemah`)
  out.push(zone.departureAtr >= 2 ? `Harga meninggalkan zona dengan kuat (${usd(zone.departureAtr * zone.atr)})` : `Harga meninggalkan zona biasa saja (${usd(zone.departureAtr * zone.atr)})`)
  out.push(zone.widthAtr <= 0.4 ? `Zona tipis ${usd(zone.high - zone.low)} — stop bisa ketat` : `Zona tebal ${usd(zone.high - zone.low)} — stop lebih lebar`)
  const hours = zone.ageBars * (zone.tf === 'M30' ? 0.5 : zone.tf === 'M15' ? 0.25 : zone.tf === 'H1' ? 1 : 4)
  out.push(hours < 6 ? 'Masih baru' : hours < 24 ? 'Umur kurang dari sehari' : 'Sudah tua (lebih dari sehari)')
  return out
}

export const STRENGTH_MEANING = {
  Kuat: 'Layak diprioritaskan: segar, ditinggalkan dengan cepat, dan masih baru.',
  Sedang: 'Boleh dipantau, tapi tunggu konfirmasi M1/M5 yang jelas.',
  Lemah: 'Sudah sering disentuh atau tua — mudah tembus, jangan diandalkan.',
} as const

export type RankedZone = MapZone & {
  strength: number
  strengthLabel: 'Kuat' | 'Sedang' | 'Lemah'
  /** Jarak harga ke tepi proksimal ($). 0 = harga di dalam zona. */
  distance: number
  distanceAtr: number
  confluence: MapTF[]
  label: string
}

/**
 * Gabungkan zona aktif lintas timeframe: buang yang rusak / berada di sisi
 * yang salah, gabungkan tumpang tindih (simpan yang terkuat, catat konfluensi),
 * lalu ambil yang paling relevan per sisi.
 */
export function rankZones(byTf: Partial<Record<MapTF, MapZone[]>>, price: number, refAtr: number, perSide = 3): RankedZone[] {
  if (!(price > 0)) return []
  const scale = refAtr > 0 ? refAtr : 1
  const candidates: RankedZone[] = []
  for (const [tf, zones] of Object.entries(byTf) as [MapTF, MapZone[]][]) {
    for (const zone of zones ?? []) {
      if (zone.status === 'broken') continue
      // Demand harus di bawah / memuat harga, supply di atas / memuat harga.
      if (zone.kind === 'demand' ? zone.low > price : zone.high < price) continue
      // Zona yang sudah lewat jauh (harga di sisi lain distal) dianggap tidak relevan.
      if (zone.kind === 'demand' ? price < zone.distal : price > zone.distal) continue
      const distance = zone.kind === 'demand' ? Math.max(0, price - zone.high) : Math.max(0, zone.low - price)
      const strength = zoneStrength(zone)
      candidates.push({
        ...zone, strength, distance, distanceAtr: distance / scale, confluence: [],
        strengthLabel: strength >= 60 ? 'Kuat' : strength >= 35 ? 'Sedang' : 'Lemah',
        label: `${zone.kind === 'demand' ? 'Demand' : 'Supply'} ${tf}`,
      })
    }
  }
  // Prioritas: kuat dan dekat. Jarak dihitung dalam ATR TF acuan.
  candidates.sort((a, b) => (b.strength - b.distanceAtr * 8) - (a.strength - a.distanceAtr * 8))
  const kept: RankedZone[] = []
  for (const zone of candidates) {
    const overlap = kept.find(other => other.kind === zone.kind && zone.low <= other.high && other.low <= zone.high)
    if (overlap) {
      if (!overlap.confluence.includes(zone.tf) && overlap.tf !== zone.tf) overlap.confluence.push(zone.tf)
      continue
    }
    if (kept.filter(other => other.kind === zone.kind).length >= perSide) continue
    kept.push(zone)
  }
  for (const zone of kept) {
    if (zone.confluence.length) {
      zone.strength = Math.min(100, zone.strength + 8 * zone.confluence.length)
      zone.strengthLabel = zone.strength >= 60 ? 'Kuat' : zone.strength >= 35 ? 'Sedang' : 'Lemah'
    }
  }
  return kept.sort((a, b) => a.distance - b.distance)
}

export type ZoneReaction = { samples: number; held: number; broke: number; pending: number }

/**
 * Statistik kalibrasi dari candle yang sama: pada sentuhan pertama setiap zona,
 * apakah harga memantul ≥ 1× lebar risiko (proksimal→distal + buffer + biaya)
 * sebelum close menembus distal. Dipakai untuk menampilkan angka jujur di UI.
 */
export function zoneReaction(bars: Bar[], zones: MapZone[], cost = 0.3, horizon = 40): ZoneReaction {
  const index = new Map(bars.map((bar, i) => [bar.t, i]))
  const result: ZoneReaction = { samples: 0, held: 0, broke: 0, pending: 0 }
  for (const zone of zones) {
    const start = index.get(zone.formedTime)
    if (start === undefined) continue
    const up = zone.kind === 'demand'
    const stop = up ? zone.distal - 0.1 * zone.atr : zone.distal + 0.1 * zone.atr
    const risk = Math.abs(zone.proximal - stop) + cost
    let touched = -1
    for (let k = start + 1; k < bars.length; k++) {
      if (up ? bars[k].c < zone.distal : bars[k].c > zone.distal) break
      if (up ? bars[k].l <= zone.proximal : bars[k].h >= zone.proximal) { touched = k; break }
    }
    if (touched < 0) continue
    result.samples++
    let outcome: 'held' | 'broke' | 'pending' = 'pending'
    for (let m = touched; m < Math.min(bars.length, touched + horizon); m++) {
      if (up ? bars[m].l <= stop : bars[m].h >= stop) { outcome = 'broke'; break }
      if (m > touched && (up ? bars[m].h >= zone.proximal + risk : bars[m].l <= zone.proximal - risk)) { outcome = 'held'; break }
    }
    result[outcome]++
  }
  return result
}

export const zoneDuration = (tf: MapTF) => TF_MS[tf]

/** Bonus kekuatan zona M5 yang berada di dalam / menempel zona M15/M30 searah. */
export const M5_NESTED_BONUS = 25
const NEST_BUFFER = 0.3

/**
 * Zona M5 (opsional): kekuatannya naik bila menumpuk dengan zona M15/M30 aktif
 * searah (konfluensi). Dipisah dari `rankZones` supaya tidak ditelan zona besar:
 * tujuannya entry yang presisi di dalam zona besar.
 */
export function rankM5Zones(m5: MapZone[], bigger: MapZone[], price: number, refAtr: number, perSide = 3): RankedZone[] {
  if (!(price > 0)) return []
  const scale = refAtr > 0 ? refAtr : 1
  const parents = bigger.filter(zone => zone.status !== 'broken')
  const list: RankedZone[] = []
  for (const zone of m5) {
    if (zone.status === 'broken') continue
    if (zone.kind === 'demand' ? zone.low > price : zone.high < price) continue
    if (zone.kind === 'demand' ? price < zone.distal : price > zone.distal) continue
    const confluence = [...new Set(parents.filter(big => big.kind === zone.kind && zone.low <= big.high + NEST_BUFFER && big.low <= zone.high + NEST_BUFFER).map(big => big.tf))]
    const distance = zone.kind === 'demand' ? Math.max(0, price - zone.high) : Math.max(0, zone.low - price)
    const strength = Math.min(100, zoneStrength(zone) + (confluence.length ? M5_NESTED_BONUS : 0))
    list.push({
      ...zone, strength, distance, distanceAtr: distance / scale, confluence,
      strengthLabel: strength >= 60 ? 'Kuat' : strength >= 35 ? 'Sedang' : 'Lemah',
      label: `${zone.kind === 'demand' ? 'Demand' : 'Supply'} M5${confluence.length ? ` dalam ${confluence.join('/')}` : ''}`,
    })
  }
  list.sort((a, b) => (b.strength - b.distanceAtr * 8) - (a.strength - a.distanceAtr * 8))
  const kept: RankedZone[] = []
  for (const zone of list) {
    if (kept.some(other => other.kind === zone.kind && zone.low <= other.high && other.low <= zone.high)) continue
    if (kept.filter(other => other.kind === zone.kind).length >= perSide) continue
    kept.push(zone)
  }
  return kept.sort((a, b) => a.distance - b.distance)
}
