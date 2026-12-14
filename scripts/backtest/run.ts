// Jalankan backtest dan cetak laporan.
//
//   node --no-warnings --import ./scripts/lib/register-ts.mjs scripts/backtest/run.ts [--refresh] [--m5]
//
// --refresh  unduh ulang data (jangan pakai cache)
// --m5       nyalakan zona M5 (default: mati, sama seperti setelan bawaan)
import { TF_MS, type Bar, type Direction } from '../../src/lib/mapping/core'
import { loadDataset } from './fetch-data'
import {
  delayControl, flipControl, groupBy, outcomeOf, randomControl, replay, sameDirectionControl, summarize, wilson,
  type Outcome, type PlanVariant, type SimSignal, type Stats,
} from './replay'

const CACHE = process.env.BACKTEST_CACHE ?? '/private/tmp/claude-501/s/688360060485/scratchpad/gold-dataset.json'
const COST_PIPS = 3 // spread emas ~$0,20–0,30 ditambah slippage = 3 pips
const args = new Set(process.argv.slice(2))

const date = (t: number) => new Date(t).toISOString().slice(0, 10)
const pad = (s: string | number, n: number) => String(s).padEnd(n)
const num = (v: number | null, n: number, suffix = '') => (v === null ? '—' : `${v > 0 && suffix === ' pip' ? '+' : ''}${v}${suffix}`).padStart(n)

function table(title: string, rows: [string, Stats][], note?: string) {
  console.log(`\n${title}`)
  if (note) console.log(`  ${note}`)
  console.log(`  ${pad('kelompok', 22)}${pad('n', 5)}${pad('menang', 9)}${pad('CI 95%', 13)}${pad('harapan', 11)}${pad('PF', 7)}${pad('total', 10)}max DD`)
  for (const [label, s] of rows) {
    if (!s.n) continue
    const ci = wilson(s.wins, s.n)
    console.log(`  ${pad(label, 22)}${pad(s.n, 5)}${pad(`${s.winRate}%`, 9)}${pad(ci ? `${ci[0]}–${ci[1]}%` : '—', 13)}${num(s.expectancy, 8, ' pip')}   ${pad(s.profitFactor ?? '—', 7)}${num(s.totalPips, 7, ' pip')}  ${s.maxDrawdown} pip`)
  }
}

/** Ukur apakah regime bertahan: berapa lama satu state bertahan, dan seberapa sering bolak-balik. */
function regimeReport(points: { at: number; state: string }[]) {
  if (points.length < 10) return
  const runs: { state: string; length: number }[] = []
  for (const point of points) {
    const last = runs[runs.length - 1]
    if (last && last.state === point.state) last.length++
    else runs.push({ state: point.state, length: 1 })
  }
  console.log(`\nKetahanan regime (${points.length} candle M15, ${runs.length} pergantian)`)
  const byState = groupBy(runs, run => run.state)
  console.log(`  ${pad('state', 14)}${pad('jumlah run', 12)}${pad('rata-rata', 12)}terpanjang`)
  for (const [state, list] of [...byState].sort((a, b) => b[1].length - a[1].length)) {
    const avg = list.reduce((sum, r) => sum + r.length, 0) / list.length
    console.log(`  ${pad(state, 14)}${pad(list.length, 12)}${pad(`${(avg * 15 / 60).toFixed(1)} jam`, 12)}${(Math.max(...list.map(r => r.length)) * 15 / 60).toFixed(1)} jam`)
  }
  const flip = runs.filter(run => run.length <= 2).length
  console.log(`  Run sangat pendek (<= 30 menit): ${flip} dari ${runs.length} (${Math.round(flip / runs.length * 100)}%) — makin tinggi, makin sering label berkedip.`)
}

/** Ukur akurasi arah bias harian terhadap pergerakan harga ke depan. */
function biasReport(points: { at: number; direction: Direction; score: number; close: number }[], m5: Bar[], hours: number) {
  const ahead = hours * 3_600_000
  const closeAt = (t: number) => {
    const i = m5.findIndex(bar => bar.t >= t)
    return i === -1 ? null : m5[i].c
  }
  type Row = { hit: number; n: number; move: number }
  const buckets = new Map<string, Row>()
  for (const point of points) {
    if (point.direction === 'neutral') continue
    const future = closeAt(point.at + ahead)
    if (future === null) continue
    const move = future - point.close
    const hit = point.direction === 'bullish' ? move > 0 : move < 0
    const key = `|skor| ${Math.min(Math.abs(point.score), 6)}`
    const row = buckets.get(key) ?? { hit: 0, n: 0, move: 0 }
    row.n++
    if (hit) row.hit++
    row.move += (point.direction === 'bullish' ? move : -move) * 10
    buckets.set(key, row)
  }
  console.log(`\nAkurasi arah bias harian setelah ${hours} jam`)
  console.log(`  ${pad('kelompok', 14)}${pad('n', 7)}${pad('benar', 9)}${pad('CI 95%', 13)}rata-rata gerak searah bias`)
  for (const [key, row] of [...buckets].sort()) {
    const ci = wilson(row.hit, row.n)
    console.log(`  ${pad(key, 14)}${pad(row.n, 7)}${pad(`${Math.round(row.hit / row.n * 100)}%`, 9)}${pad(ci ? `${ci[0]}–${ci[1]}%` : '—', 13)}${(row.move / row.n).toFixed(1)} pip`)
  }
  console.log('  Catatan: sampel tumpang tindih (tiap candle M15 dihitung), jadi CI di sini terlalu sempit.')
}

async function main() {
  const dataset = await loadDataset(CACHE, args.has('--refresh'))
  const m5 = dataset.bars.M5
  const m5Zones = args.has('--m5')

  console.log('═'.repeat(96))
  console.log('BACKTEST MAPPING ENGINE')
  console.log('═'.repeat(96))
  console.log(`Sumber    : ${dataset.source}`)
  console.log(`Simbol    : ${dataset.symbol}`)
  console.log(`Periode   : ${date(m5[0].t)} .. ${date(m5[m5.length - 1].t)} (${m5.length} candle M5)`)
  console.log(`Zona M5   : ${m5Zones ? 'AKTIF' : 'mati (bawaan)'}`)
  console.log(`Biaya     : ${COST_PIPS} pip per trade (spread + slippage), dipotong dari setiap hasil`)

  const started = Date.now()
  const result = replay(dataset, { m5Zones })
  console.log(`Replay    : ${result.steps} langkah cek dalam ${((Date.now() - started) / 1000).toFixed(1)} detik`)
  console.log(`Sinyal    : ${result.signals.length} notifikasi sentuh zona (sesudah cooldown 1 jam/zona)`)

  const base: PlanVariant = { name: 'Rencana produksi' }
  const outcomes = result.signals
    .map(signal => outcomeOf(signal, m5, base))
    .filter((o): o is Outcome => o !== null)

  console.log(`Dinilai   : ${outcomes.length} trade selesai (sisanya kena ujung data)`)
  if (outcomes.length < 20) {
    console.log('\nSampel terlalu kecil untuk disimpulkan.')
    return
  }

  const all = summarize(outcomes, COST_PIPS)
  table('HASIL KESELURUHAN', [['semua sinyal', all]])
  const statusCount = groupBy(outcomes, o => o.status)
  console.log(`  Rincian penutupan: ${[...statusCount].map(([k, v]) => `${k} ${v.length}`).join(' · ')}`)
  console.log(`  Tanpa biaya: harapan ${summarize(outcomes, 0).expectancy} pip · dengan biaya 5 pip: ${summarize(outcomes, 5).expectancy} pip`)

  const by = (label: string, key: (o: Outcome) => string, note?: string) =>
    table(label, [...groupBy(outcomes, key)].sort((a, b) => b[1].length - a[1].length)
      .map(([k, list]) => [k, summarize(list, COST_PIPS)] as [string, Stats]), note)

  by('MENURUT KEKUATAN ZONA', o => o.signal.strength,
    'Kalau skor kekuatan berguna, "Kuat" harus unggul jelas atas "Lemah".')
  by('MENURUT TIMEFRAME ZONA', o => o.signal.tf)
  by('MENURUT STATUS ZONA', o => o.signal.zoneStatus === 'fresh' ? 'segar (belum diuji)' : 'sudah diuji')
  by('SEARAH vs LAWAN BIAS', o => o.signal.counter ? 'lawan bias' : 'searah bias',
    'Ini menguji apakah bias harian layak dipakai menyaring sinyal.')
  by('MENURUT SESI (WIB)', o => o.signal.session)
  by('MENURUT REGIME SAAT MASUK', o => o.signal.regime ?? 'tidak ada')

  // ── Sapuan parameter ──────────────────────────────────────────────────────
  const variants: PlanVariant[] = [
    { name: 'Produksi (SL 0,1·ATR, TP1 1R + TP2)' },
    { name: 'SL 0,25·ATR, TP 1R/2R', stopAtr: 0.25, targets: [1, 2] },
    { name: 'SL 0,5·ATR, TP 1R/2R', stopAtr: 0.5, targets: [1, 2] },
    { name: 'SL 1,0·ATR, TP 1R/2R', stopAtr: 1, targets: [1, 2] },
    { name: 'SL 0,1·ATR, TP 1R/1R', targets: [1, 1] },
    { name: 'SL 0,5·ATR, TP 1,5R/3R', stopAtr: 0.5, targets: [1.5, 3] },
  ]
  console.log('\nSAPUAN PARAMETER STOP/TARGET')
  console.log('  Semua memakai sinyal yang sama persis; hanya rencana yang berubah.')
  console.log(`  ${pad('varian', 36)}${pad('n', 5)}${pad('menang', 9)}${pad('harapan', 11)}${pad('PF', 7)}total`)
  for (const variant of variants) {
    const list = result.signals.map(s => outcomeOf(s, m5, variant)).filter((o): o is Outcome => o !== null)
    const stats = summarize(list, COST_PIPS)
    console.log(`  ${pad(variant.name, 36)}${pad(stats.n, 5)}${pad(`${stats.winRate}%`, 9)}${num(stats.expectancy, 8, ' pip')}   ${pad(stats.profitFactor ?? '—', 7)}${num(stats.totalPips, 7, ' pip')}`)
  }

  // ── Uji kontrol: apakah zonanya yang bekerja, atau cuma bentuk R:R? ───────
  const run = (signals: SimSignal[]) => summarize(
    signals.map(signal => outcomeOf(signal, m5, base)).filter((o): o is Outcome => o !== null),
    COST_PIPS,
  )
  console.log('\nUJI KONTROL — INI BAGIAN TERPENTING')
  console.log('  Pasar yang sedang tren membuat SETIAP sistem ber-TP 2R terlihat bagus,')
  console.log('  jadi harapan positif saja tidak membuktikan zonanya berguna.')
  console.log('  Setiap kontrol memakai arah dan risk:reward yang sama, tapi membuang satu bahan sinyal.')
  const sameDir = [11, 22, 33].map(seed => run(sameDirectionControl(result.signals, m5, seed)))
  const controls: [string, Stats][] = [
    ['sinyal asli', all],
    ...sameDir.map((s, i) => [`arah sama, waktu acak ${i + 1}`, s] as [string, Stats]),
    ['arah & waktu acak', run(randomControl(result.signals, m5, 42))],
    ['arah dibalik', run(flipControl(result.signals))],
    ['ditunda 2 jam', run(delayControl(result.signals, m5, 2))],
    ['ditunda 6 jam', run(delayControl(result.signals, m5, 6))],
    ['ditunda 24 jam', run(delayControl(result.signals, m5, 24))],
  ]
  table('', controls)
  const avgSame = sameDir.reduce((sum, s) => sum + (s.expectancy ?? 0), 0) / sameDir.length
  const edge = (all.expectancy ?? 0) - avgSame
  console.log(`\n  → KEUNGGULAN NYATA sinyal zona: ${edge > 0 ? '+' : ''}${edge.toFixed(1)} pip per trade`)
  console.log(`    (harapan ${all.expectancy} pip dikurangi ${avgSame.toFixed(1)} pip dari kontrol "arah sama, waktu acak").`)
  console.log('    Kontrol itu memakai arah dan risk:reward yang sama persis, hanya waktunya diacak —')
  console.log('    jadi selisihnya murni nilai dari LEVEL zonanya, bukan dari arah atau bentuk target.')

  // ── Stabilitas: apakah pola yang sama muncul di dua paruh periode? ───────
  const mid = (result.from + result.to) / 2
  console.log('\nSTABILITAS DUA PARUH PERIODE')
  console.log(`  Paruh 1: ${date(result.from)} .. ${date(mid)} · Paruh 2: ${date(mid)} .. ${date(result.to)}`)
  console.log('  Pola yang nyata harus muncul di KEDUA paruh. Yang hanya muncul di satu paruh = kebetulan.')
  const halves = (list: Outcome[]) => [
    summarize(list.filter(o => o.signal.at < mid), COST_PIPS),
    summarize(list.filter(o => o.signal.at >= mid), COST_PIPS),
  ]
  const stability = (title: string, key: (o: Outcome) => string) => {
    console.log(`\n  ${title}`)
    console.log(`    ${pad('kelompok', 22)}${pad('paruh 1', 26)}paruh 2`)
    for (const [label, list] of [...groupBy(outcomes, key)].sort((a, b) => b[1].length - a[1].length)) {
      const [a, b] = halves(list)
      const cell = (s: Stats) => s.n ? `n=${s.n} ${s.winRate}% ${s.expectancy! > 0 ? '+' : ''}${s.expectancy} pip` : 'n=0'
      const agree = a.n && b.n && Math.sign(a.expectancy!) === Math.sign(b.expectancy!) ? '' : '  ← tidak konsisten'
      console.log(`    ${pad(label, 22)}${pad(cell(a), 26)}${cell(b)}${agree}`)
    }
  }
  stability('Kekuatan zona', o => o.signal.strength)
  stability('Sesi (WIB)', o => o.signal.session)
  stability('Status zona', o => o.signal.zoneStatus === 'fresh' ? 'segar' : 'sudah diuji')
  stability('Searah / lawan bias', o => o.signal.counter ? 'lawan bias' : 'searah bias')

  regimeReport(result.regime)
  biasReport(result.bias, m5, 4)
  biasReport(result.bias, m5, 8)

  // Berapa jauh harga bergerak searah sesudah sentuhan, sebelum balik arah.
  const mfe = outcomes.map(o => o.mfe).sort((a, b) => a - b)
  const mae = outcomes.map(o => o.mae).sort((a, b) => a - b)
  const q = (list: number[], p: number) => list[Math.floor(list.length * p)]
  console.log('\nGERAK SESUDAH SENTUHAN ZONA (sebelum biaya)')
  console.log(`  Gerak searah terbaik (MFE)  — median ${q(mfe, 0.5)} pip · 25% teratas ${q(mfe, 0.75)} pip · 10% teratas ${q(mfe, 0.9)} pip`)
  console.log(`  Gerak melawan terburuk (MAE) — median ${q(mae, 0.5)} pip · 25% terburuk ${q(mae, 0.25)} pip · 10% terburuk ${q(mae, 0.1)} pip`)
  console.log('  Kalau median MAE mendekati jarak stop, stop terlalu rapat untuk zona ini.')

  const touches = result.signals.length
  const perDay = touches / ((result.to - result.from) / 86_400_000)
  const drift = (m5[m5.length - 1].c - m5[0].c) * 10
  console.log(`\nKONTEKS PERIODE: emas bergerak ${drift > 0 ? '+' : ''}${drift.toFixed(0)} pip dari awal ke akhir periode uji.`)
  console.log('  Periode satu arah membuat hasil backtest tampak lebih baik dari kenyataan jangka panjang.')
  console.log(`\nFREKUENSI: ${perDay.toFixed(1)} notifikasi per hari kalender (${(touches / (result.steps * TF_MS.M5 / 86_400_000)).toFixed(1)} per hari perdagangan).`)
  console.log('═'.repeat(96))
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
