// Harness backtest: memutar ulang buildMappingModel candle demi candle TANPA
// melihat masa depan, persis seperti cron produksi.
//
// Aturan yang dijaga agar hasilnya jujur:
//   • Pada waktu `now`, engine hanya menerima candle yang sudah DIBUKA (t <= now),
//     lalu `buildMappingModel` sendiri yang membuang candle belum tertutup —
//     sama seperti produksi.
//   • Jendela candle dibatasi 150 per timeframe, sama dengan yang dikirim API.
//   • Langkah = satu candle M5 (cron berjalan tiap 5 menit).
//   • Cooldown 1 jam per zona dan maksimal 3 notifikasi per cek, sama dengan
//     `mapping-notify.ts`.
//   • Hasil trade dinilai dengan `evaluateJournalEntry` — fungsi yang SAMA
//     dengan jurnal live, jadi backtest mengukur aturan yang benar-benar dipakai.
import { TF_MS, type Bar, type Direction, type MapTF } from '../../src/lib/mapping/core'
import { buildMappingModel, type MappingModel } from '../../src/lib/mapping/model'
import type { RegimeState } from '../../src/lib/mapping/regime'
import { zoneTouchSignals } from '../../src/lib/mapping/touch'
import type { RankedZone } from '../../src/lib/mapping/zones'
import { createJournalEntry, evaluateJournalEntry, SETUP_TTL, type JournalEntry } from '../../src/lib/setup-journal'
import type { Dataset } from './fetch-data'

const TFS: MapTF[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1']
const WINDOW = 150
const COOLDOWN = 3_600_000
const MAX_PER_CHECK = 3
const WIB = 7 * 3_600_000

export type Session = 'Asia' | 'London' | 'New York' | 'Luar sesi'

/** Sinyal sentuh zona yang AKAN dikirim produksi, lengkap dengan konteks saat itu. */
export type SimSignal = {
  at: number
  zoneId: string
  tf: MapTF
  direction: 'bullish' | 'bearish'
  strength: string
  zoneStatus: 'fresh' | 'tested' | 'broken'
  counter: boolean
  bias: Direction
  biasScore: number
  regime: RegimeState | null
  session: Session
  price: number
  atr: number
  zone: { id: string; label: string; low: number; high: number; distal: number; kind: 'demand' | 'supply' }
  /** Snapshot zona berperingkat saat itu — dipakai menghitung ulang varian rencana. */
  ranked: RankedZone[]
  plan: { entry: number; stop: number; targets: number[] }
}

export type RegimeSnapshot = { at: number; state: RegimeState; strength: number; close: number }
export type BiasSnapshot = { at: number; direction: Direction; score: number; close: number }

export type ReplayResult = {
  signals: SimSignal[]
  regime: RegimeSnapshot[]
  bias: BiasSnapshot[]
  steps: number
  from: number
  to: number
}

export function sessionOf(at: number): Session {
  const hour = Math.floor(((at + WIB) % 86_400_000) / 3_600_000)
  if (hour >= 6 && hour < 14) return 'Asia'
  if (hour >= 14 && hour < 19) return 'London'
  if (hour >= 19 && hour < 23) return 'New York'
  return 'Luar sesi'
}

/** Candle terakhir (maks `WINDOW`) yang sudah dibuka pada waktu `now`. */
function sliceTo(all: Bar[], now: number, cursor: number[]): Bar[] {
  let i = cursor[0]
  while (i < all.length && all[i].t <= now) i++
  cursor[0] = i
  return i > WINDOW ? all.slice(i - WINDOW, i) : all.slice(0, i)
}

export function replay(dataset: Dataset, options: { m5Zones?: boolean; cost?: number; warmup?: number } = {}): ReplayResult {
  const { m5Zones = false, cost = 0.35, warmup = 400 } = options
  const m5 = dataset.bars.M5
  const cursors = Object.fromEntries(TFS.map(tf => [tf, [0] as number[]])) as Record<MapTF, number[]>
  const signals: SimSignal[] = []
  const regime: RegimeSnapshot[] = []
  const bias: BiasSnapshot[] = []
  const touched = new Map<string, number>()
  let lastRegimeBar = 0
  let steps = 0

  for (let i = warmup; i < m5.length; i++) {
    const now = m5[i].t + TF_MS.M5
    const bars: Partial<Record<MapTF, Bar[]>> = {}
    for (const tf of TFS) bars[tf] = sliceTo(dataset.bars[tf], now, cursors[tf])
    if ((bars.M15?.length ?? 0) < 60 || (bars.D1?.length ?? 0) < 40) continue
    steps++

    const model: MappingModel = buildMappingModel(
      bars,
      { price: m5[i].c, timestamp: now - 1_000, marketState: 'open', spread: 0.2 },
      [], now, cost, { m5Zones },
    )
    if (model.price === null) continue

    // Catat regime sekali per candle M15 tertutup (bukan tiap langkah M5).
    if (model.regime && model.regime.closedAt !== lastRegimeBar) {
      lastRegimeBar = model.regime.closedAt
      regime.push({ at: model.regime.closedAt, state: model.regime.state, strength: model.regime.strength, close: m5[i].c })
      bias.push({ at: now, direction: model.dayBias.direction, score: model.dayBias.score, close: m5[i].c })
    }

    // Sentuhan zona: jendela 10 menit terakhir, sama dengan mapping-notify.
    const recent = m5.slice(Math.max(0, i - 1), i + 1)
    let sent = 0
    for (const signal of zoneTouchSignals(model, recent)) {
      if (sent >= MAX_PER_CHECK) break
      const last = touched.get(signal.zone.id)
      if (last !== undefined && now - last < COOLDOWN) continue
      const zone = model.ranked.find(z => z.id === signal.zone.id) ?? model.m5Zones.find(z => z.id === signal.zone.id)
      if (!zone) continue
      touched.set(signal.zone.id, now)
      sent++
      signals.push({
        at: now, zoneId: zone.id, tf: zone.tf, direction: signal.direction, strength: signal.strength,
        zoneStatus: zone.status, counter: signal.counter, bias: model.dayBias.direction, biasScore: model.dayBias.score,
        regime: model.regime?.state ?? null, session: sessionOf(now), price: model.price, atr: model.regime?.metrics.atr ?? 3,
        zone: { id: zone.id, label: zone.label, low: zone.low, high: zone.high, distal: zone.distal, kind: zone.kind },
        ranked: model.ranked.map(z => ({ ...z })),
        plan: signal.plan,
      })
    }
  }

  return { signals, regime, bias, steps, from: m5[warmup]?.t ?? 0, to: m5[m5.length - 1]?.t ?? 0 }
}

// ─────────────────────────── Penilaian hasil trade ───────────────────────────

export type PlanVariant = {
  name: string
  /** Pengganda ATR untuk jarak stop di luar distal. null = pakai rencana asli. */
  stopAtr?: number
  /** Kelipatan R untuk TP1 & TP2. null = pakai rencana asli (TP2 = zona lawan bila dekat). */
  targets?: [number, number]
}

/**
 * Hitung ulang rencana untuk varian parameter tertentu.
 * Varian kosong mengembalikan rencana asli apa adanya — itulah baseline
 * "apa yang produksi benar-benar kirim".
 */
export function planFor(signal: SimSignal, variant: PlanVariant) {
  if (variant.stopAtr === undefined && !variant.targets) return signal.plan
  const buy = signal.zone.kind === 'demand'
  const { entry } = signal.plan
  const pad = variant.stopAtr !== undefined
    ? Math.max(0.5, signal.atr * variant.stopAtr)
    : Math.abs(signal.plan.entry - signal.plan.stop)
  const stop = buy ? signal.zone.distal - pad : signal.zone.distal + pad
  const risk = Math.max(Math.abs(entry - stop), 0.5)
  const dir = buy ? 1 : -1
  const r = (v: number) => Math.round(v * 100) / 100
  const targets = variant.targets
    ? variant.targets.map(multiple => r(entry + dir * risk * multiple))
    : signal.plan.targets
  return { entry: r(entry), stop: r(stop), targets }
}

export type Outcome = {
  signal: SimSignal
  status: JournalEntry['status']
  /** Hasil kotor dalam pips (sebelum biaya). */
  pips: number
  rr: number
  mfe: number
  mae: number
  closedAt: number | null
}

/**
 * Nilai satu sinyal dengan aturan jurnal live (`evaluateJournalEntry`):
 * satu candle kena SL dan TP → SL; setelah TP1 stop pindah ke BE; kedaluwarsa 8 jam.
 */
export function outcomeOf(signal: SimSignal, m5: Bar[], variant: PlanVariant): Outcome | null {
  const plan = planFor(signal, variant)
  if (!plan.targets.length) return null
  const future = m5.filter(bar => bar.t >= signal.at - 36 * TF_MS.M5 && bar.t <= signal.at + SETUP_TTL + TF_MS.M5)
  const entry = createJournalEntry({
    at: signal.at, direction: signal.direction, counter: signal.counter, bias: signal.bias,
    strength: signal.strength, zone: { ...signal.zone }, plan,
  }, future)
  const done = evaluateJournalEntry(entry, future, signal.at + SETUP_TTL)
  if (done.resultPips === undefined) return null
  const risk = Math.abs(plan.entry - plan.stop) * 10
  return {
    signal, status: done.status, pips: done.resultPips, rr: risk > 0 ? done.resultPips / risk : 0,
    mfe: done.mfePips ?? 0, mae: done.maePips ?? 0, closedAt: done.closedAt ?? null,
  }
}

export type Stats = {
  n: number
  wins: number
  losses: number
  winRate: number | null
  /** Rata-rata pips SETELAH biaya. */
  expectancy: number | null
  totalPips: number
  profitFactor: number | null
  avgWin: number | null
  avgLoss: number | null
  maxDrawdown: number
}

/** Ringkas hasil, dengan biaya (spread + slippage) dipotong dari setiap trade. */
export function summarize(outcomes: Outcome[], costPips: number): Stats {
  const net = outcomes.map(o => o.pips - costPips)
  const wins = net.filter(p => p > 0)
  const losses = net.filter(p => p <= 0)
  const grossWin = wins.reduce((a, b) => a + b, 0)
  const grossLoss = -losses.reduce((a, b) => a + b, 0)
  let equity = 0, peak = 0, drawdown = 0
  for (const p of net) {
    equity += p
    peak = Math.max(peak, equity)
    drawdown = Math.min(drawdown, equity - peak)
  }
  const round = (v: number) => Math.round(v * 10) / 10
  return {
    n: net.length,
    wins: wins.length,
    losses: losses.length,
    winRate: net.length ? Math.round(wins.length / net.length * 100) : null,
    expectancy: net.length ? round(equity / net.length) : null,
    totalPips: round(equity),
    profitFactor: grossLoss > 0 ? Math.round(grossWin / grossLoss * 100) / 100 : null,
    avgWin: wins.length ? round(grossWin / wins.length) : null,
    avgLoss: losses.length ? round(-grossLoss / losses.length) : null,
    maxDrawdown: round(drawdown),
  }
}

/** Interval kepercayaan 95% untuk win rate (Wilson) — menjaga dari kesimpulan sampel kecil. */
export function wilson(wins: number, n: number): [number, number] | null {
  if (!n) return null
  const z = 1.96, p = wins / n
  const denom = 1 + z * z / n
  const centre = p + z * z / (2 * n)
  const spread = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
  return [Math.round((centre - spread) / denom * 100), Math.round((centre + spread) / denom * 100)]
}

export function groupBy<T, K extends string>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = out.get(k)
    if (list) list.push(item)
    else out.set(k, [item])
  }
  return out
}

// ──────────────────────────── Uji kontrol (null test) ────────────────────────
//
// Backtest yang untung belum tentu membuktikan apa pun: pasar yang sedang tren
// kuat membuat SETIAP sistem dengan TP 2R terlihat bagus. Kontrol di bawah
// menjawab "apakah ZONANYA yang bekerja, atau hanya bentuk risk:reward-nya?".

/** Pengacak deterministik supaya hasil kontrol bisa diulang persis. */
export function rng(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0
    return state / 4_294_967_296
  }
}

/**
 * Kontrol A — ENTRY ACAK.
 * Untuk setiap sinyal asli dibuat satu trade tiruan: waktu acak, arah acak,
 * tetapi jarak risiko dan struktur target PERSIS sama. Kalau hasilnya setara
 * dengan sinyal asli, berarti zona tidak menyumbang apa-apa.
 */
export function randomControl(signals: SimSignal[], m5: Bar[], seed = 42): SimSignal[] {
  const random = rng(seed)
  const out: SimSignal[] = []
  for (const signal of signals) {
    const risk = Math.abs(signal.plan.entry - signal.plan.stop)
    const reward = Math.abs(signal.plan.targets[signal.plan.targets.length - 1] - signal.plan.entry)
    const i = Math.floor(random() * (m5.length - 120)) + 60
    const buy = random() < 0.5
    const entry = m5[i].c
    const dir = buy ? 1 : -1
    const r = (v: number) => Math.round(v * 100) / 100
    out.push({
      ...signal,
      at: m5[i].t + TF_MS.M5,
      direction: buy ? 'bullish' : 'bearish',
      zone: { ...signal.zone, kind: buy ? 'demand' : 'supply', distal: r(entry - dir * risk) },
      plan: {
        entry: r(entry), stop: r(entry - dir * risk),
        targets: [r(entry + dir * risk), r(entry + dir * reward)],
      },
    })
  }
  return out
}

/**
 * Kontrol B — ARAH DIBALIK.
 * Sinyal, waktu dan geometri sama persis, hanya arahnya dibalik. Dua arah
 * berlawanan tidak mungkin sama-sama untung; kalau keduanya untung, ada
 * kebocoran di harness, bukan keunggulan di strategi.
 */
export function flipControl(signals: SimSignal[]): SimSignal[] {
  return signals.map(signal => {
    const buy = signal.direction === 'bearish'
    const { entry } = signal.plan
    const mirror = (v: number) => Math.round((2 * entry - v) * 100) / 100
    return {
      ...signal,
      direction: buy ? 'bullish' : 'bearish',
      zone: { ...signal.zone, kind: buy ? 'demand' : 'supply', distal: mirror(signal.zone.distal) },
      plan: { entry, stop: mirror(signal.plan.stop), targets: signal.plan.targets.map(mirror) },
    }
  })
}

/** Pasang ulang rencana di harga `entry` baru, mempertahankan jarak risiko & imbalan. */
function replant(signal: SimSignal, at: number, entry: number, buy: boolean): SimSignal {
  const risk = Math.abs(signal.plan.entry - signal.plan.stop)
  const reward = Math.abs(signal.plan.targets[signal.plan.targets.length - 1] - signal.plan.entry)
  const dir = buy ? 1 : -1
  const r = (v: number) => Math.round(v * 100) / 100
  return {
    ...signal, at,
    direction: buy ? 'bullish' : 'bearish',
    zone: { ...signal.zone, kind: buy ? 'demand' : 'supply', distal: r(entry - dir * risk) },
    plan: { entry: r(entry), stop: r(entry - dir * risk), targets: [r(entry + dir * risk), r(entry + dir * reward)] },
  }
}

/**
 * Kontrol C — ARAH SAMA, WAKTU ACAK. **Kontrol terpenting.**
 * Arah dan jarak risiko:imbalan dipertahankan persis; hanya KAPAN dan DI HARGA
 * BERAPA masuknya yang diacak. Ini memisahkan "zona/level-nya yang berguna"
 * dari "kebetulan arahnya pas dengan tren periode ini".
 */
export function sameDirectionControl(signals: SimSignal[], m5: Bar[], seed = 11): SimSignal[] {
  const random = rng(seed)
  return signals.map(signal => {
    const i = Math.floor(random() * (m5.length - 120)) + 60
    return replant(signal, m5[i].t + TF_MS.M5, m5[i].c, signal.direction === 'bullish')
  })
}

/**
 * Kontrol D — DITUNDA.
 * Arah sama, tetapi masuk `hours` jam SESUDAH sentuhan, di harga saat itu —
 * bukan di harga zona semula. Menguji seberapa cepat keunggulan sinyal luntur.
 *
 * Catatan: versi pertama kontrol ini hanya menggeser jamnya dan tetap memasang
 * order di harga zona lama. Itu bukan kontrol — sinyalnya tidak terbuang, dan
 * hasilnya jadi tampak sama baiknya dengan sinyal asli.
 */
export function delayControl(signals: SimSignal[], m5: Bar[], hours: number): SimSignal[] {
  const out: SimSignal[] = []
  for (const signal of signals) {
    const target = signal.at + hours * 3_600_000
    const i = m5.findIndex(bar => bar.t >= target)
    if (i === -1 || i >= m5.length - 60) continue
    out.push(replant(signal, m5[i].t + TF_MS.M5, m5[i].c, signal.direction === 'bullish'))
  }
  return out
}
