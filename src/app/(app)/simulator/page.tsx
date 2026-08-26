'use client'

import { useState, useMemo, useEffect } from 'react'
import { useCurrency } from '@/hooks/useCurrency'
import { useStore } from '@/lib/store'
import type { AppSettings } from '@/types'

// Tiga angka yang paling sering dipakai, tersedia sebagai pintasan — bukan
// sebagai batas. Risk boleh diketik bebas: aturan tiap prop firm berbeda, dan
// memaksa 0,5/1/2% membuat akun dengan batas 3% mustahil disimulasikan.
//
// Yang tetap dijaga: menaikkan risk SELALU membuat kurva terlihat lebih bagus,
// sampai satu rentetan rugi menghapusnya. Karena itu angka di atas 3% diberi
// peringatan drawdown, bukan dilarang diam-diam.
const RISK_OPTIONS = [0.5, 1, 2] as const
const RISK_MIN = 0.01
const RISK_MAX = 100

// Berapa kali rugi beruntun yang cukup untuk menghapus setengah akun.
// Dihitung, bukan ditakut-takuti: 0,5^(1/r) dalam basis (1 - risk).
const rugiBeruntunSetengah = (riskPct: number) =>
  Math.ceil(Math.log(0.5) / Math.log(1 - riskPct / 100))

// Skema bagi hasil prop firm yang umum. 80% standar di kebanyakan firm; 95%
// biasanya tingkat tertinggi setelah scaling atau untuk akun premium.
const PAYOUT_SHARES = [80, 95] as const
import { toast } from '@/lib/toast'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CurrencyInput } from '@/components/ui/currency-input'
import { Label } from '@/components/ui/label'
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, ReferenceLine, LineChart, Line, Legend,
} from 'recharts'
import {
  TrendingUp, TrendingDown, RotateCcw, Shuffle, FlaskConical,
  Activity, Target, Zap, BookMarked, Trophy, Plus, Trash2,
  CheckCircle2, ArrowRight, Landmark,
} from 'lucide-react'

const TooltipStyle = {
  backgroundColor: 'var(--popover)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  fontSize: 11,
}

// ─────────────────────────────────────────────
// Shared: Plan type + computation (used by both tabs)
// ─────────────────────────────────────────────
const PLAN_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6']

// Contoh nominal yang masuk akal per mata uang. "10.000.000" di akun USD
// membuat orang mengira harus mengetik sepuluh juta dolar.
export const equityHint = (c: AppSettings['currency']) => c === 'IDR' ? '10.000.000' : '10,000'

export type Plan = {
  id: string
  name: string
  equity: number
  winRate: number
  rrRatio: number
  riskPct: number
  tradesPerMonth: number
  compound: boolean
}

// Pintasan + ketikan bebas dalam satu kendali.
//
// Di level modul, bukan di dalam komponen pemanggilnya: komponen yang dibuat
// saat render adalah tipe baru setiap render, dan React akan membongkar-pasang
// input-nya — fokus hilang setiap satu karakter diketik.
function RiskPicker({ value, onChange, compact = false }: {
  value: number
  onChange: (v: number) => void
  compact?: boolean
}) {
  // Teks disimpan terpisah dari angkanya supaya "1." dan "0,5" bisa diketik.
  // Tanpa ini, setiap ketikan diformat ulang dan koma/titiknya hilang seketika.
  const [teks, setTeks] = useState<string | null>(null)
  const tampil = teks ?? String(value)

  const terapkan = (raw: string) => {
    setTeks(raw)
    const n = parseFloat(raw.replace(',', '.'))
    if (Number.isFinite(n) && n >= RISK_MIN && n <= RISK_MAX) onChange(n)
  }

  return (
    <div className="space-y-1.5">
      <div className={`grid grid-cols-4 ${compact ? 'gap-1' : 'gap-1.5'}`}>
        {RISK_OPTIONS.map(v => (
          <Button key={v} type="button" size="sm"
            variant={value === v ? 'default' : 'outline'}
            className={`${compact ? 'h-9 px-1 text-[11px]' : 'h-9 text-xs'} font-bold tabular-nums`}
            onClick={() => { setTeks(null); onChange(v) }}>{v}%</Button>
        ))}
        <div className="relative">
          <Input
            value={tampil}
            onChange={e => terapkan(e.target.value)}
            onBlur={() => {
              const n = parseFloat(tampil.replace(',', '.'))
              // Kosong atau bukan angka = batal mengetik, BUKAN "risk nol".
              // Mengubahnya jadi 0,01% berarti menghapus isi kolom untuk
              // mengetik ulang diam-diam mengganti angka yang sedang dipakai.
              if (Number.isFinite(n)) onChange(Math.min(RISK_MAX, Math.max(RISK_MIN, n)))
              setTeks(null)
            }}
            inputMode="decimal"
            aria-label="Risk per trade custom (%)"
            className={`${compact ? 'h-9 text-[11px]' : 'h-9 text-xs'} pr-5 text-center font-bold tabular-nums
              ${RISK_OPTIONS.some(v => v === value) ? '' : 'border-primary/60'}`} />
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground pointer-events-none">%</span>
        </div>
      </div>
      {value > 3 && (
        <p className="text-[11px] text-amber-400 leading-relaxed">
          Risk {value}%: {rugiBeruntunSetengah(value)}× rugi beruntun sudah memangkas separuh akun.
        </p>
      )}
    </div>
  )
}

function calcPlanStats(p: Plan) {
  const wr               = p.winRate / 100
  const expectancy       = wr * p.rrRatio - (1 - wr)
  const profitFactor     = (1 - wr) > 0 ? (wr * p.rrRatio) / (1 - wr) : Infinity
  const breakEvenWR      = 1 / (1 + p.rrRatio) * 100
  const isViable         = expectancy > 0
  const monthlyReturnPct = p.tradesPerMonth * expectancy * p.riskPct

  let eq = p.equity
  const curve: number[] = [eq]
  for (let m = 0; m < 12; m++) {
    const base   = p.compound ? eq : p.equity
    const risk   = base * p.riskPct / 100
    const netPnl = p.tradesPerMonth * (wr * risk * p.rrRatio - (1 - wr) * risk)
    eq += netPnl
    curve.push(eq)
  }

  return {
    expectancy, profitFactor, breakEvenWR, isViable,
    monthlyReturnPct,
    annualReturnPct:  monthlyReturnPct * 12,
    finalEquity12m:   eq,
    totalReturn12m:   p.equity > 0 ? (eq - p.equity) / p.equity * 100 : 0,
    curve,
  }
}
type PlanStats = ReturnType<typeof calcPlanStats>

// ─────────────────────────────────────────────
// Manual Simulator
// ─────────────────────────────────────────────
type SimTrade = {
  id: number; result: 'win' | 'loss'; rr: number
  // Risk yang DIPAKAI saat trade ini dicatat. Disimpan per trade, bukan diambil
  // dari setelan saat ini, karena risk boleh berubah di tengah sesi — itulah
  // yang membuat simulasinya menyerupai trading sungguhan.
  riskPct: number
  pnl: number; balance: number
}

// Hitung ulang SALDO BERJALAN saja; pnl tiap trade TIDAK disentuh.
//
// Riwayat adalah catatan apa yang sudah terjadi — mengubahnya surut saat setelan
// diganti berarti menulis ulang masa lalu. Yang perlu menyesuaikan hanyalah
// saldo, karena saldo bersifat kumulatif dari titik awal.
//
// Dipakai saat modal awal diubah dan saat sebuah trade dihapus.
function rebase(list: SimTrade[], eq: number): SimTrade[] {
  let bal = eq
  return list.map((t, i) => { bal += t.pnl; return { ...t, id: i + 1, balance: bal } })
}

type ManualProps = {
  fmt:      (n: number) => string
  plans:    Plan[]
  setPlans: React.Dispatch<React.SetStateAction<Plan[]>>
  onGoToCompare: () => void
}

function ManualSimulator({ fmt, plans, setPlans, onGoToCompare }: ManualProps) {
  const ccyHint = equityHint(useStore().settings.currency ?? 'IDR')
  const [initEquity, setInitEquity] = useState(10_000_000)
  const [riskPct,    setRiskPct]    = useState(1)
  const [rrFixed,    setRrFixed]    = useState(2)
  const [rrMode,     setRrMode]     = useState<'fixed' | 'random'>('fixed')
  const [rrMin,      setRrMin]      = useState(1)
  const [rrMax,      setRrMax]      = useState(3)
  const [compound,   setCompound]   = useState<'fixed' | 'compound'>('fixed')
  const [trades,     setTrades]     = useState<SimTrade[]>([])

  // Save-plan form
  const [saveName,   setSaveName]   = useState('')
  const [saveTrades, setSaveTrades] = useState(20)
  const [savedMsg,   setSavedMsg]   = useState(false)

  const currentEq = trades.length > 0 ? trades[trades.length - 1].balance : initEquity
  const isProfit  = currentEq >= initEquity
  const riskBase  = compound === 'compound' ? currentEq : initEquity
  const lossAmt   = riskBase * riskPct / 100
  const winAmt    = lossAmt * rrFixed
  // Actual average RR from session trades (more accurate than (min+max)/2 in random mode)
  const avgRR  = trades.length > 0
    ? +(trades.reduce((s, t) => s + t.rr, 0) / trades.length).toFixed(2)
    : rrMode === 'random' ? +((rrMin + rrMax) / 2).toFixed(1) : rrFixed
  const saveRR = avgRR
  // Risk RATA-RATA yang benar-benar dipakai sesi ini, bukan setelan saat menekan
  // Simpan. Dengan risk dinamis keduanya sering berbeda, dan menyimpan setelan
  // terakhir membuat plan mengklaim risk yang tidak pernah dijalankan.
  const avgRisk = trades.length > 0
    ? +(trades.reduce((s, t) => s + t.riskPct, 0) / trades.length).toFixed(2)
    : riskPct
  // Sesi memakai lebih dari satu tingkat risk?
  const riskCampur = trades.length > 0 && new Set(trades.map(t => t.riskPct)).size > 1

  const stats = useMemo(() => {
    if (trades.length === 0) return { wins: 0, losses: 0, winRate: 0, pf: 0, netProfit: 0, returnPct: 0, maxDD: 0, gProfit: 0, gLoss: 0 }
    const wins    = trades.filter(t => t.result === 'win')
    const losses  = trades.filter(t => t.result === 'loss')
    const gProfit = wins.reduce((s, t) => s + t.pnl, 0)
    const gLoss   = Math.abs(losses.reduce((s, t) => s + t.pnl, 0))
    const winRate = wins.length / trades.length * 100
    const pf      = gLoss > 0 ? gProfit / gLoss : gProfit > 0 ? Infinity : 0
    const net     = currentEq - initEquity
    let peak = initEquity, maxDD = 0
    for (const b of [initEquity, ...trades.map(t => t.balance)]) {
      if (b > peak) peak = b
      const dd = peak > 0 ? (b - peak) / peak * 100 : 0
      if (dd < maxDD) maxDD = dd
    }
    return { wins: wins.length, losses: losses.length, winRate, pf, netProfit: net, returnPct: net / initEquity * 100, maxDD, gProfit, gLoss }
  }, [trades, currentEq, initEquity])

  // Sync trades/month with session count as user runs trades
  useEffect(() => {
    if (trades.length > 0) setSaveTrades(trades.length)
  }, [trades.length])

  function getRR() {
    if (rrMode === 'fixed') return rrFixed
    return parseFloat((rrMin + Math.random() * (rrMax - rrMin)).toFixed(2))
  }

  function execute(result: 'win' | 'loss') {
    const rr   = getRR()
    const risk = (compound === 'compound' ? currentEq : initEquity) * riskPct / 100
    const pnl  = result === 'win' ? risk * rr : -risk
    setTrades(prev => [...prev, { id: prev.length + 1, result, rr, riskPct, pnl, balance: currentEq + pnl }])
    if (result === 'win') {
      toast.success(`WIN +${fmt(pnl)} · 1:${rr}`)
    } else {
      toast.error(`LOSE −${fmt(Math.abs(pnl))} · 1:${rr}`)
    }
  }

  function reset() { setTrades([]) }

  // Hapus satu trade dari histori. Balance tiap baris kumulatif dari initEquity, jadi
  // setelah hapus, balance & nomor urut baris SETELAHNYA harus dihitung ulang berantai.
  function deleteTrade(id: number) {
    setTrades(prev => rebase(prev.filter(t => t.id !== id), initEquity))
  }

  function handleSavePlan() {
    if (!saveName.trim() || plans.length >= 5 || trades.length === 0) return
    const newPlan: Plan = {
      id: Math.random().toString(36).slice(2),
      name: saveName.trim(),
      equity: initEquity,
      winRate: +stats.winRate.toFixed(1),   // from actual session
      rrRatio: saveRR,                        // actual avg RR from session trades
      riskPct: avgRisk,                       // rata-rata risk NYATA sesi ini
      tradesPerMonth: saveTrades,
      compound: compound === 'compound',
    }
    setPlans(prev => [...prev, newPlan])
    setSavedMsg(true)
    setSaveName('')
    setTimeout(() => setSavedMsg(false), 3500)
  }

  const chartData = useMemo(() => [
    { id: 0, balance: initEquity },
    ...trades.map(t => ({ id: t.id, balance: t.balance })),
  ], [trades, initEquity])

  // ── Estimasi payout prop firm ──
  //
  // Payout dihitung dari PROFIT saja, bukan dari saldo akhir. Kalau akun masih
  // di bawah modal awal, tidak ada yang dibagi — bukan payout negatif. Aturan itu
  // universal di prop firm dan gampang salah dihitung kalau dipukul rata dengan
  // net profit yang bisa minus.
  const profitBagiHasil = Math.max(0, stats.netProfit)
  const payout = (share: number) => profitBagiHasil * share / 100

  const statCards = [
    { label: 'Total Ekuitas', value: fmt(currentEq), sub: 'Saldo Akhir', color: isProfit ? 'text-emerald-400' : 'text-red-400' },
    { label: 'Net Profit',    value: (stats.netProfit >= 0 ? '+' : '') + fmt(stats.netProfit), sub: `${stats.returnPct.toFixed(1)}% Return`, color: stats.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400' },
    { label: 'Win Rate',      value: `${stats.winRate.toFixed(1)}%`, sub: `${stats.wins}W / ${stats.losses}L`, color: stats.winRate >= 50 ? 'text-emerald-400' : 'text-red-400' },
    { label: 'Profit Factor', value: stats.pf === Infinity ? '∞' : stats.pf.toFixed(2), sub: `${fmt(stats.gProfit)} / ${fmt(stats.gLoss)}`, color: stats.pf >= 1.5 ? 'text-emerald-400' : stats.pf >= 1 ? 'text-yellow-400' : 'text-red-400' },
    { label: 'Max Drawdown',  value: `${stats.maxDD.toFixed(2)}%`, sub: 'Penurunan Maks', color: 'text-red-400' },
  ]

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* ── Left: Settings + Execute + Save ── */}
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-2"><Activity size={13}/> Session Settings</span>
              <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={reset}>
                <RotateCcw size={11}/> Reset
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="text-xs">Starting Equity</Label>
              <CurrencyInput
                value={initEquity || ''}
                onChange={v => { const n = Number(v) || 0; setInitEquity(n); setTrades(t => rebase(t, n)) }}
                className="mt-1"
                placeholder={ccyHint}
              />
            </div>

            <div>
              <Label className="text-xs">Risk / Trade</Label>
              <div className="mt-1"><RiskPicker value={riskPct} onChange={setRiskPct} /></div>
              <p className="text-xs text-red-400 mt-1 font-medium">Loss: −{fmt(lossAmt)}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <Label className="text-xs">Reward Ratio (1 : X)</Label>
                <Button
                  variant={rrMode === 'random' ? 'default' : 'outline'}
                  size="sm" className="h-6 px-2 gap-1 text-xs"
                  onClick={() => setRrMode(m => m === 'fixed' ? 'random' : 'fixed')}
                >
                  <Shuffle size={10}/> Random
                </Button>
              </div>
              {rrMode === 'fixed' ? (
                <>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-sm text-muted-foreground font-medium shrink-0">1 :</span>
                    <Input type="number" step="0.1" min="0.1" value={rrFixed}
                      onChange={e => setRrFixed(+e.target.value || 1)}/>
                  </div>
                  <p className="text-xs text-emerald-400 mt-1 font-medium">Profit: +{fmt(winAmt)}</p>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <div>
                      <Label className="text-[10px] text-muted-foreground">Min RR</Label>
                      <Input type="number" step="0.1" min="0.1" value={rrMin}
                        onChange={e => setRrMin(+e.target.value || 0.5)} className="mt-0.5"/>
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">Max RR</Label>
                      <Input type="number" step="0.1" min="0.1" value={rrMax}
                        onChange={e => setRrMax(+e.target.value || 3)} className="mt-0.5"/>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Random {rrMin}–{rrMax} per trade</p>
                </>
              )}
            </div>

            <div>
              <Label className="text-xs">Risk Calculation</Label>
              <div className="flex gap-2 mt-1">
                <Button type="button" size="sm" className="flex-1 text-xs"
                  variant={compound === 'fixed' ? 'default' : 'outline'}
                  onClick={() => setCompound('fixed')}>Fixed</Button>
                <Button type="button" size="sm" className="flex-1 text-xs"
                  variant={compound === 'compound' ? 'default' : 'outline'}
                  onClick={() => setCompound('compound')}>Compound</Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Execute */}
        <Card className={isProfit ? 'border-emerald-500/25' : 'border-red-500/25'}>
          <CardContent className="pt-4 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Active Balance</p>
              <p className={`text-lg font-black ${isProfit ? 'text-emerald-400' : 'text-red-400'}`}>{fmt(currentEq)}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => execute('win')}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 active:scale-95 transition-all p-5 group"
              >
                <TrendingUp size={26} className="text-emerald-400 group-hover:scale-110 transition-transform"/>
                <span className="font-black text-emerald-400 text-sm tracking-widest">WIN</span>
              </button>
              <button
                onClick={() => execute('loss')}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-red-500/40 bg-red-500/10 hover:bg-red-500/20 active:scale-95 transition-all p-5 group"
              >
                <TrendingDown size={26} className="text-red-400 group-hover:scale-110 transition-transform"/>
                <span className="font-black text-red-400 text-sm tracking-widest">LOSE</span>
              </button>
            </div>
            {trades.length > 0 && (
              <p className="text-center text-xs text-muted-foreground">
                {trades.length} trades · {stats.wins}W {stats.losses}L
              </p>
            )}
          </CardContent>
        </Card>

        {/* ── Save Plan ── */}
        <Card className="border-primary/20">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <BookMarked size={13} className="text-primary"/> Save as Plan
              {plans.length >= 5 && <span className="ml-auto text-[10px] text-orange-400 font-normal">Max 5 reached</span>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">

            {trades.length === 0 ? (
              /* No trades yet */
              <div className="rounded-lg border border-dashed border-border/50 py-6 text-center text-xs text-muted-foreground space-y-1">
                <Zap size={18} className="mx-auto opacity-30 mb-2"/>
                <p>Run your backtest first.</p>
                <p>Click WIN / LOSE above to simulate trades,</p>
                <p>then save the results as a plan.</p>
              </div>
            ) : (
              <>
                {/* Backtest results → will be saved */}
                <div className="rounded-lg border border-border/40 overflow-hidden text-xs">
                  <div className="bg-muted/50 px-3 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Backtest results (auto-filled)
                  </div>
                  <div className="divide-y divide-border/30">
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Win Rate</span>
                      <span className={`font-bold ${stats.winRate >= 50 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {stats.winRate.toFixed(1)}%
                        <span className="text-muted-foreground font-normal ml-1">({stats.wins}W / {stats.losses}L)</span>
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Avg RR</span>
                      <span className="font-semibold">
                        1:{saveRR}
                        {rrMode === 'random' && <span className="text-muted-foreground font-normal ml-1">(avg of {trades.length} trades)</span>}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Risk / Trade</span>
                      <span className="font-semibold">{riskPct}%</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Capital</span>
                      <span className="font-semibold capitalize">{compound}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Starting Equity</span>
                      <span className="font-semibold">{fmt(initEquity)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Profit Factor</span>
                      <span className={`font-semibold ${stats.pf >= 1.5 ? 'text-emerald-400' : stats.pf >= 1 ? 'text-yellow-400' : 'text-red-400'}`}>
                        {stats.pf === Infinity ? '∞' : stats.pf.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Net P&L</span>
                      <span className={`font-semibold ${stats.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {stats.netProfit >= 0 ? '+' : ''}{fmt(stats.netProfit)}
                        <span className="text-muted-foreground font-normal ml-1">({stats.returnPct >= 0 ? '+' : ''}{stats.returnPct.toFixed(1)}%)</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Only editable fields */}
                <div className="space-y-2">
                  <div>
                    <Label className="text-xs">Plan Name</Label>
                    <Input
                      value={saveName}
                      onChange={e => setSaveName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleSavePlan()}
                      placeholder="e.g. Breakout 1:2"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">
                      Trades / Month
                      <span className="text-muted-foreground font-normal ml-1">(auto: {trades.length} from session)</span>
                    </Label>
                    <Input type="number" step="1" min="1" value={saveTrades}
                      onChange={e => setSaveTrades(+e.target.value || 1)}
                      className="mt-1"/>
                  </div>
                </div>
              </>
            )}

            {/* Dengan risk dinamis, satu angka risk pada plan adalah RATA-RATA —
                bukan setelan tetap. Tanpa catatan ini, membandingkan plan yang
                risknya campur dengan plan yang risknya tetap terlihat setara
                padahal tidak. */}
            {riskCampur && !savedMsg && (
              <p className="text-[11px] text-amber-400 leading-relaxed mb-2">
                Sesi ini memakai beberapa tingkat risk. Plan akan disimpan dengan rata-ratanya: <b>{avgRisk}%</b>.
              </p>
            )}

            {savedMsg ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-emerald-400 text-sm font-medium py-0.5">
                  <CheckCircle2 size={15}/> Plan saved!
                </div>
                <Button size="sm" variant="outline" className="w-full gap-2 text-xs" onClick={onGoToCompare}>
                  View in Plan Comparison <ArrowRight size={12}/>
                </Button>
              </div>
            ) : (
              <Button
                onClick={handleSavePlan}
                disabled={!saveName.trim() || plans.length >= 5 || trades.length === 0}
                className="w-full gap-2"
                size="sm"
              >
                <BookMarked size={13}/> Save to Plan Comparison
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── Right: Stats + Chart + History ── */}
      <div className="lg:col-span-2 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {statCards.map((s, i) => (
            <Card key={i} className="border-border/40">
              <CardContent className="pt-3 pb-3 px-3">
                <p className="text-[9px] text-muted-foreground font-medium uppercase tracking-wider mb-1 leading-tight">{s.label}</p>
                <p className={`text-sm font-black leading-tight ${s.color}`}>{s.value}</p>
                <p className="text-[9px] text-muted-foreground mt-0.5 leading-tight">{s.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* ── Estimasi payout (prop firm) ── */}
        <Card className="border-border/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between gap-2">
              <span className="flex items-center gap-2"><Landmark size={13}/> Estimasi Payout</span>
              <span className="text-[10px] font-normal text-muted-foreground">
                dari profit {fmt(profitBagiHasil)}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {stats.netProfit <= 0 ? (
              <p className="text-xs text-muted-foreground py-2">
                {trades.length === 0
                  ? 'Jalankan simulasi dulu untuk melihat estimasi payout.'
                  : 'Belum ada profit untuk dibagi — akun masih di bawah modal awal. Prop firm hanya membayar dari keuntungan di atas titik awal.'}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {PAYOUT_SHARES.map(share => (
                    <div key={share} className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Profit share {share}%</p>
                      <p className="text-base font-black text-emerald-400 leading-tight mt-0.5">{fmt(payout(share))}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        sisa ke firm {fmt(profitBagiHasil - payout(share))}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground leading-relaxed mt-2.5">
                  Estimasi kotor dari profit simulasi. Belum memperhitungkan syarat khusus tiap firm —
                  minimum hari trading, target profit, batas drawdown harian/total, atau potongan pajak &amp; biaya transfer.
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><Activity size={13}/> Equity Curve</CardTitle>
          </CardHeader>
          <CardContent>
            {chartData.length < 2 ? (
              <div className="h-44 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <Zap size={24} className="opacity-40"/>
                Click WIN or LOSE to start the simulation
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={chartData} margin={{top:4,right:4,bottom:0,left:0}}>
                  <defs>
                    <linearGradient id="simGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor={isProfit ? '#10b981' : '#ef4444'} stopOpacity={0.35}/>
                      <stop offset="95%" stopColor={isProfit ? '#10b981' : '#ef4444'} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.3}/>
                  <XAxis dataKey="id" tick={{fontSize:9}} tickLine={false} axisLine={false}/>
                  <YAxis tick={{fontSize:9}} tickLine={false} axisLine={false} width={65} tickFormatter={v=>fmt(v)}/>
                  <Tooltip contentStyle={TooltipStyle} formatter={(v)=>[fmt(Number(v)),'Equity']}/>
                  <ReferenceLine y={initEquity} stroke="var(--border)" strokeDasharray="4 4"
                    label={{value:'Start',position:'right',fontSize:9,fill:'var(--muted-foreground)'}}/>
                  <Area type="monotone" dataKey="balance"
                    stroke={isProfit ? '#10b981' : '#ef4444'} strokeWidth={2}
                    fill="url(#simGrad)"
                    dot={chartData.length <= 20 ? {r:3,fill:isProfit?'#10b981':'#ef4444'} : false}/>
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {trades.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Trade History</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="max-h-52 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card border-b border-border/50 z-10">
                    <tr>
                      <th className="text-left px-3 py-2 text-muted-foreground font-medium">#</th>
                      <th className="text-left px-3 py-2 text-muted-foreground font-medium">Result</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">Risk</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">RR</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">P&L</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">Balance</th>
                      <th className="w-8 px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/30">
                    {[...trades].reverse().map(t => (
                      <tr key={t.id} className="hover:bg-muted/20 group">
                        <td className="px-3 py-2 text-muted-foreground">#{t.id}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${t.result === 'win' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>
                            {t.result === 'win' ? 'WIN' : 'LOSE'}
                          </span>
                        </td>
                        {/* Risk per trade ditampilkan karena boleh berbeda-beda.
                            Tanpa kolom ini, dua trade dengan hasil sama tapi P&L
                            berbeda tampak seperti salah hitung. */}
                        <td className={`px-3 py-2 text-right tabular-nums ${t.riskPct === riskPct ? 'text-muted-foreground' : 'text-amber-400 font-semibold'}`}>{t.riskPct}%</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">1:{t.rr}</td>
                        <td className={`px-3 py-2 text-right font-bold ${t.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {t.pnl >= 0 ? '+' : ''}{fmt(t.pnl)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">{fmt(t.balance)}</td>
                        <td className="px-2 py-2 text-right">
                          <button onClick={() => deleteTrade(t.id)} title="Hapus trade ini" aria-label={`Hapus trade #${t.id}`}
                            className="text-muted-foreground/40 hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100">
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────
// KPI Projector
// ─────────────────────────────────────────────
type MonthRow = {
  month: number; openEq: number; wins: number; losses: number
  gProfit: number; gLoss: number; netPnl: number; retPct: number; closeEq: number
}

export function KpiProjector({ fmt }: { fmt: (n: number) => string }) {
  const ccyHint = equityHint(useStore().settings.currency ?? 'IDR')
  const [equity,   setEquity]   = useState(10_000_000)
  const [winRate,  setWinRate]  = useState(55)
  const [riskPct,  setRiskPct]  = useState(1)
  const [rrRatio,  setRrRatio]  = useState(2)
  const [tradesM,  setTradesM]  = useState(20)
  const [months,   setMonths]   = useState(12)
  const [compound, setCompound] = useState<'fixed' | 'compound'>('compound')

  const projection = useMemo<MonthRow[]>(() => {
    const rows: MonthRow[] = []
    let eq = equity
    for (let m = 1; m <= months; m++) {
      const openEq   = eq
      const riskBase = compound === 'compound' ? openEq : equity
      const riskAmt  = riskBase * riskPct / 100
      const wins     = tradesM * winRate / 100
      const losses   = tradesM - wins
      const gProfit  = wins * riskAmt * rrRatio
      const gLoss    = losses * riskAmt
      const netPnl   = gProfit - gLoss
      const retPct   = openEq > 0 ? netPnl / openEq * 100 : 0
      const closeEq  = openEq + netPnl
      rows.push({ month: m, openEq, wins: +wins.toFixed(1), losses: +losses.toFixed(1), gProfit, gLoss, netPnl, retPct, closeEq })
      eq = closeEq
    }
    return rows
  }, [equity, winRate, riskPct, rrRatio, tradesM, months, compound])

  const lastRow     = projection[projection.length - 1]
  const totalReturn = lastRow ? (lastRow.closeEq - equity) / equity * 100 : 0
  const avgMonthly  = projection.length > 0 ? projection.reduce((s, r) => s + r.retPct, 0) / projection.length : 0
  const avgMonthlyPnl = projection.length > 0 ? projection.reduce((s, r) => s + r.netPnl, 0) / projection.length : 0
  const bePct       = 1 / (1 + rrRatio) * 100
  const evUnit      = winRate / 100 * rrRatio - (1 - winRate / 100)
  const isViable    = evUnit > 0
  const bestMonth   = projection.length > 0 ? projection.reduce((a, b) => b.netPnl > a.netPnl ? b : a, projection[0]) : null
  const worstMonth  = projection.length > 0 ? projection.reduce((a, b) => b.netPnl < a.netPnl ? b : a, projection[0]) : null
  const chartData   = projection.map(r => ({ month: `M${r.month}`, equity: r.closeEq }))
  const isPositive  = totalReturn >= 0

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Target size={13}/> KPI Parameters</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label className="text-xs">Starting Equity</Label>
              <CurrencyInput
                value={equity || ''}
                onChange={v => setEquity(Number(v) || 0)}
                className="mt-1"
                placeholder={ccyHint}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Win Rate (%)</Label>
                <Input type="number" step="1" min="1" max="99" value={winRate}
                  onChange={e => setWinRate(Math.min(99, Math.max(1, +e.target.value || 50)))} className="mt-1"/>
              </div>
              <div>
                <Label className="text-xs">Risk / Trade</Label>
                <div className="mt-1"><RiskPicker value={riskPct} onChange={setRiskPct} compact /></div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">RR Ratio</Label>
                <Input type="number" step="0.1" min="0.1" value={rrRatio}
                  onChange={e => setRrRatio(+e.target.value || 1)} className="mt-1"/>
              </div>
              <div>
                <Label className="text-xs">Trades / Month</Label>
                <Input type="number" step="1" min="1" value={tradesM}
                  onChange={e => setTradesM(+e.target.value || 1)} className="mt-1"/>
              </div>
            </div>
            <div>
              <Label className="text-xs">Projection (Months)</Label>
              <Input type="number" step="1" min="1" max="120" value={months}
                onChange={e => setMonths(Math.min(120, Math.max(1, +e.target.value || 12)))} className="mt-1"/>
            </div>
            <div>
              <Label className="text-xs">Compounding</Label>
              <div className="flex gap-2 mt-1">
                <Button type="button" size="sm" className="flex-1 text-xs"
                  variant={compound === 'fixed' ? 'default' : 'outline'} onClick={() => setCompound('fixed')}>Fixed</Button>
                <Button type="button" size="sm" className="flex-1 text-xs"
                  variant={compound === 'compound' ? 'default' : 'outline'} onClick={() => setCompound('compound')}>Compound</Button>
              </div>
            </div>
            <div className={`rounded-xl p-3 text-xs border ${isViable ? 'bg-emerald-500/10 border-emerald-500/25' : 'bg-red-500/10 border-red-500/25'}`}>
              <p className={`font-bold mb-1.5 ${isViable ? 'text-emerald-400' : 'text-red-400'}`}>
                {isViable ? '✅ Viable strategy' : '❌ Losing strategy'}
              </p>
              <p className="text-muted-foreground">EV/trade: <span className={`font-semibold ${evUnit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{(evUnit * 100).toFixed(2)}% risk</span></p>
              <p className="text-muted-foreground mt-0.5">Break-even WR: <span className="font-semibold text-foreground">{bePct.toFixed(1)}%</span></p>
            </div>
          </CardContent>
        </Card>

        <div className="lg:col-span-3 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className={isPositive ? 'border-emerald-500/25' : 'border-red-500/25'}>
              <CardContent className="pt-3 pb-3 px-3">
                <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Total Return</p>
                <p className={`text-2xl font-black ${isPositive ? 'text-emerald-400' : 'text-red-400'}`}>
                  {totalReturn >= 0 ? '+' : ''}{totalReturn.toFixed(1)}%
                </p>
                <p className="text-[9px] text-muted-foreground">{months} months</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-3 pb-3 px-3">
                <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Final Equity</p>
                <p className={`text-base font-black ${lastRow && lastRow.closeEq >= equity ? 'text-emerald-400' : 'text-red-400'}`}>
                  {lastRow ? fmt(lastRow.closeEq) : fmt(equity)}
                </p>
                <p className={`text-[9px] ${isPositive ? 'text-emerald-400' : 'text-red-400'}`}>
                  {lastRow ? (lastRow.closeEq >= equity ? '+' : '') + fmt(lastRow.closeEq - equity) : '—'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-3 pb-3 px-3">
                <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Avg / Month</p>
                <p className={`text-2xl font-black ${avgMonthly >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {avgMonthly >= 0 ? '+' : ''}{avgMonthly.toFixed(2)}%
                </p>
                <p className="text-[9px] text-muted-foreground">{fmt(avgMonthlyPnl)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-3 pb-3 px-3">
                <p className="text-[9px] text-muted-foreground uppercase tracking-wider">Break-even WR</p>
                <p className={`text-2xl font-black ${winRate >= bePct ? 'text-emerald-400' : 'text-red-400'}`}>
                  {bePct.toFixed(1)}%
                </p>
                <p className="text-[9px] text-muted-foreground">Yours: <span className={winRate >= bePct ? 'text-emerald-400' : 'text-red-400'}>{winRate}%</span></p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-card border border-border/40 p-3 text-xs">
              <p className="text-muted-foreground mb-1">Best Month</p>
              <p className="text-emerald-400 font-bold text-sm">{bestMonth ? fmt(bestMonth.netPnl) : '—'}</p>
              {bestMonth && <p className="text-muted-foreground">{bestMonth.retPct.toFixed(2)}% · Month {bestMonth.month}</p>}
            </div>
            <div className="rounded-xl bg-card border border-border/40 p-3 text-xs">
              <p className="text-muted-foreground mb-1">Worst Month</p>
              <p className="text-red-400 font-bold text-sm">{worstMonth ? fmt(worstMonth.netPnl) : '—'}</p>
              {worstMonth && <p className="text-muted-foreground">{worstMonth.retPct.toFixed(2)}% · Month {worstMonth.month}</p>}
            </div>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Equity Projection — {months} Months ({compound === 'compound' ? 'Compound' : 'Fixed'})</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={chartData} margin={{top:4,right:4,bottom:0,left:0}}>
                  <defs>
                    <linearGradient id="kpiGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor={isPositive ? '#10b981' : '#ef4444'} stopOpacity={0.35}/>
                      <stop offset="95%" stopColor={isPositive ? '#10b981' : '#ef4444'} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.3}/>
                  <XAxis dataKey="month" tick={{fontSize:9}} tickLine={false} axisLine={false}
                    interval={Math.max(0, Math.floor(months / 8) - 1)}/>
                  <YAxis tick={{fontSize:9}} tickLine={false} axisLine={false} width={70} tickFormatter={v=>fmt(v)}/>
                  <Tooltip contentStyle={TooltipStyle} formatter={(v)=>[fmt(Number(v)),'Equity']}/>
                  <ReferenceLine y={equity} stroke="var(--border)" strokeDasharray="4 4"
                    label={{value:'Start',position:'right',fontSize:9,fill:'var(--muted-foreground)'}}/>
                  <Area type="monotone" dataKey="equity"
                    stroke={isPositive ? '#10b981' : '#ef4444'} strokeWidth={2}
                    fill="url(#kpiGrad)"
                    dot={months <= 24 ? {r:3,fill:isPositive?'#10b981':'#ef4444'} : false}/>
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Monthly Breakdown</CardTitle></CardHeader>
            <CardContent className="p-0">
              <div className="max-h-64 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card border-b border-border/50 z-10">
                    <tr>
                      <th className="text-left px-3 py-2 text-muted-foreground font-medium">Month</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">Open Eq.</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">W / L</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">Net P&L</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">Return</th>
                      <th className="text-right px-3 py-2 text-muted-foreground font-medium">Close Eq.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/30">
                    {projection.map(r => (
                      <tr key={r.month} className="hover:bg-muted/20">
                        <td className="px-3 py-2 font-medium">M{r.month}</td>
                        <td className="px-3 py-2 text-right text-muted-foreground">{fmt(r.openEq)}</td>
                        <td className="px-3 py-2 text-right">
                          <span className="text-emerald-400">{r.wins}</span>
                          <span className="text-muted-foreground/50"> / </span>
                          <span className="text-red-400">{r.losses}</span>
                        </td>
                        <td className={`px-3 py-2 text-right font-bold ${r.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {r.netPnl >= 0 ? '+' : ''}{fmt(r.netPnl)}
                        </td>
                        <td className={`px-3 py-2 text-right ${r.retPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {r.retPct >= 0 ? '+' : ''}{r.retPct.toFixed(2)}%
                        </td>
                        <td className="px-3 py-2 text-right font-bold">{fmt(r.closeEq)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-card border-t border-border/50">
                    <tr>
                      <td colSpan={3} className="px-3 py-2 font-bold text-xs">TOTAL</td>
                      <td className={`px-3 py-2 text-right font-bold ${totalReturn >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {totalReturn >= 0 ? '+' : ''}{fmt((lastRow?.closeEq ?? equity) - equity)}
                      </td>
                      <td className={`px-3 py-2 text-right font-bold ${totalReturn >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {totalReturn >= 0 ? '+' : ''}{totalReturn.toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right font-bold">{lastRow ? fmt(lastRow.closeEq) : fmt(equity)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────
// Plan Comparison
// ─────────────────────────────────────────────
type CompareProps = {
  fmt:      (n: number) => string
  plans:    Plan[]
  setPlans: React.Dispatch<React.SetStateAction<Plan[]>>
}

function PlanComparison({ fmt, plans, setPlans }: CompareProps) {
  // Form for adding plans directly in this tab
  const [fname,   setFname]   = useState('Plan A')
  const [fequity, setFequity] = useState(10_000_000)
  const [fwr,     setFwr]     = useState(55)
  const [frr,     setFrr]     = useState(2)
  const [frisk,   setFrisk]   = useState(1)
  const [ftrades, setFtrades] = useState(20)
  const [fcomp,   setFcomp]   = useState(true)

  function addPlan() {
    if (!fname.trim() || plans.length >= 5) return
    setPlans(prev => {
      const next = [...prev, {
        id: Math.random().toString(36).slice(2),
        name: fname.trim(), equity: fequity, winRate: fwr,
        rrRatio: frr, riskPct: frisk, tradesPerMonth: ftrades, compound: fcomp,
      }]
      setFname(`Plan ${String.fromCharCode(65 + next.length)}`)
      return next
    })
  }

  const allStats = useMemo(
    () => plans.map((p, i) => ({ plan: p, stats: calcPlanStats(p), color: PLAN_COLORS[i % PLAN_COLORS.length] })),
    [plans]
  )

  const chartData = useMemo(() =>
    Array.from({ length: 13 }, (_, i) => {
      const pt: Record<string, string | number> = { month: i === 0 ? 'Start' : `M${i}` }
      allStats.forEach(({ plan, stats }) => { pt[plan.id] = stats.curve[i] })
      return pt
    }), [allStats])

  type Row = {
    label: string
    val:  (p: Plan, s: PlanStats) => string
    num?: (p: Plan, s: PlanStats) => number
    best?: 'high' | 'low'
  }
  const rows: Row[] = [
    { label: 'Win Rate',             val: p     => `${p.winRate}%`,                                                           num: p     => p.winRate,                                             best: 'high' },
    { label: 'RR Ratio',             val: p     => `1 : ${p.rrRatio}`,                                                        num: p     => p.rrRatio,                                             best: 'high' },
    { label: 'Risk / Trade',         val: p     => `${p.riskPct}%`,                                                           num: p     => p.riskPct                                                           },
    { label: 'Trades / Month',       val: p     => `${p.tradesPerMonth}`,                                                     num: p     => p.tradesPerMonth                                                    },
    { label: 'Expectancy (R)',        val: (_,s) => `${s.expectancy >= 0 ? '+' : ''}${s.expectancy.toFixed(3)}R`,             num: (_,s) => s.expectancy,                                          best: 'high' },
    { label: 'Profit Factor',        val: (_,s) => s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2),            num: (_,s) => s.profitFactor === Infinity ? 9999 : s.profitFactor,   best: 'high' },
    { label: 'Break-even WR',        val: (_,s) => `${s.breakEvenWR.toFixed(1)}%`,                                           num: (_,s) => s.breakEvenWR,                                         best: 'low'  },
    { label: 'Monthly Return (est)', val: (_,s) => `${s.monthlyReturnPct >= 0 ? '+' : ''}${s.monthlyReturnPct.toFixed(2)}%`, num: (_,s) => s.monthlyReturnPct,                                    best: 'high' },
    { label: 'Annual Return (est)',  val: (_,s) => `${s.annualReturnPct >= 0 ? '+' : ''}${s.annualReturnPct.toFixed(1)}%`,   num: (_,s) => s.annualReturnPct,                                     best: 'high' },
    { label: '12M Total Return',     val: (_,s) => `${s.totalReturn12m >= 0 ? '+' : ''}${s.totalReturn12m.toFixed(1)}%`,     num: (_,s) => s.totalReturn12m,                                      best: 'high' },
    { label: '12M Final Equity',     val: (_,s) => fmt(s.finalEquity12m),                                                    num: (_,s) => s.finalEquity12m,                                      best: 'high' },
  ]

  function getBestIdx(row: Row): number | null {
    if (!row.best || !row.num || allStats.length < 2) return null
    const vals = allStats.map((x, i) => ({ i, v: row.num!(x.plan, x.stats) }))
    return (row.best === 'high'
      ? vals.reduce((a, b) => b.v > a.v ? b : a)
      : vals.reduce((a, b) => b.v < a.v ? b : a)
    ).i
  }

  const fwrN    = fwr / 100
  const fev     = fwrN * frr - (1 - fwrN)
  const fpf     = (1 - fwrN) > 0 ? fwrN * frr / (1 - fwrN) : Infinity
  const fviable = fev > 0
  const fmonth  = ftrades * fev * frisk

  const conclusion = useMemo(() => {
    if (allStats.length < 2) return null
    const viable    = allStats.filter(x => x.stats.isViable)
    const nonViable = allStats.filter(x => !x.stats.isViable)

    if (viable.length === 0) return {
      grade: 'danger' as const,
      insights: ['All plans have negative expected value. Increase win rate or RR ratio.'],
      recommendation: null,
    }

    const byEV  = [...viable].sort((a, b) => b.stats.expectancy - a.stats.expectancy)
    const byRet = [...viable].sort((a, b) => b.stats.totalReturn12m - a.stats.totalReturn12m)
    const byPF  = [...viable].sort((a, b) => {
      const av = a.stats.profitFactor === Infinity ? 9999 : a.stats.profitFactor
      const bv = b.stats.profitFactor === Infinity ? 9999 : b.stats.profitFactor
      return bv - av
    })

    const topEV  = byEV[0]
    const topRet = byRet[0]
    const topPF  = byPF[0]

    const insights: string[] = [
      `🏆 Best expectancy: ${topEV.plan.name} (+${topEV.stats.expectancy.toFixed(3)}R/trade) — highest average return per unit of risk.`,
      `📈 Best 12-month projection: ${topRet.plan.name} (+${topRet.stats.totalReturn12m.toFixed(1)}% → ${fmt(topRet.stats.finalEquity12m)}).`,
    ]
    if (topPF.plan.id !== topEV.plan.id) {
      insights.push(`🛡️ Strongest edge: ${topPF.plan.name} (PF ${topPF.stats.profitFactor === Infinity ? '∞' : topPF.stats.profitFactor.toFixed(2)}) — most consistent win/loss ratio.`)
    }
    if (nonViable.length > 0) {
      insights.push(`⚠️ Avoid: ${nonViable.map(x => x.plan.name).join(', ')} — negative EV, loses money long-term.`)
    }

    const winner = topEV
    const recommendation = `${winner.plan.name} is the recommended plan — ${winner.plan.winRate}% WR × 1:${winner.plan.rrRatio} RR gives +${winner.stats.monthlyReturnPct.toFixed(2)}%/month with +${winner.stats.expectancy.toFixed(3)}R expectancy per trade.`

    return {
      grade: nonViable.length === 0 ? 'success' as const : 'warning' as const,
      insights, recommendation,
    }
  }, [allStats, fmt])

  return (
    <div className="space-y-5">
      {/* ── Add Plan (for plans not from Manual Session) ── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <BookMarked size={13}/> Add Plan Manually
            <span className="ml-auto text-xs text-muted-foreground font-normal">{plans.length} / 5</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <Label className="text-xs">Plan Name</Label>
              <Input value={fname} onChange={e => setFname(e.target.value)} className="mt-1" placeholder="e.g. Scalping 1.5R"/>
            </div>
            <div>
              <Label className="text-xs">Starting Equity</Label>
              <Input type="number" step="any" value={fequity} onChange={e => setFequity(+e.target.value || 0)} className="mt-1"/>
            </div>
            <div>
              <Label className="text-xs">Win Rate (%)</Label>
              <Input type="number" step="1" min="1" max="99" value={fwr}
                onChange={e => setFwr(Math.min(99, Math.max(1, +e.target.value || 50)))} className="mt-1"/>
            </div>
            <div>
              <Label className="text-xs">RR Ratio (1:X)</Label>
              <Input type="number" step="0.1" min="0.1" value={frr}
                onChange={e => setFrr(+e.target.value || 1)} className="mt-1"/>
            </div>
            <div>
              <Label className="text-xs">Risk / Trade</Label>
              <div className="mt-1"><RiskPicker value={frisk} onChange={setFrisk} compact /></div>
            </div>
            <div>
              <Label className="text-xs">Trades / Month</Label>
              <Input type="number" step="1" min="1" value={ftrades}
                onChange={e => setFtrades(+e.target.value || 1)} className="mt-1"/>
            </div>
            <div>
              <Label className="text-xs">Compounding</Label>
              <div className="flex gap-2 mt-1">
                <Button type="button" size="sm" className="flex-1 text-xs"
                  variant={fcomp ? 'default' : 'outline'} onClick={() => setFcomp(true)}>Yes</Button>
                <Button type="button" size="sm" className="flex-1 text-xs"
                  variant={!fcomp ? 'default' : 'outline'} onClick={() => setFcomp(false)}>No</Button>
              </div>
            </div>
            <div className="flex items-end">
              <Button onClick={addPlan} disabled={!fname.trim() || plans.length >= 5} className="w-full gap-2">
                <Plus size={13}/> Add Plan
              </Button>
            </div>
          </div>
          <div className={`rounded-lg px-4 py-2.5 text-xs border flex flex-wrap items-center gap-x-4 gap-y-1 ${fviable ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-400' : 'bg-red-500/8 border-red-500/25 text-red-400'}`}>
            <span className="font-bold">{fviable ? '✅ Viable' : '❌ Not viable'}</span>
            <span className="text-muted-foreground">Expectancy: <strong className={fviable ? 'text-emerald-400' : 'text-red-400'}>{fev >= 0 ? '+' : ''}{fev.toFixed(3)}R</strong></span>
            <span className="text-muted-foreground">PF: <strong className={fviable ? 'text-emerald-400' : 'text-red-400'}>{fpf === Infinity ? '∞' : fpf.toFixed(2)}</strong></span>
            <span className="text-muted-foreground">Monthly est: <strong className={fviable ? 'text-emerald-400' : 'text-red-400'}>{fmonth >= 0 ? '+' : ''}{fmonth.toFixed(2)}%</strong></span>
          </div>
        </CardContent>
      </Card>

      {/* ── Saved plan chips ── */}
      {plans.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {allStats.map(({ plan, color }) => (
            <div key={plan.id} className="flex items-center gap-2 rounded-full px-3 py-1.5 border text-xs font-semibold"
              style={{ borderColor: color + '50', backgroundColor: color + '18', color }}>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }}/>
              {plan.name}
              <span className="text-muted-foreground font-normal">
                {plan.winRate}%WR · 1:{plan.rrRatio}RR · {plan.riskPct}%risk
              </span>
              <button onClick={() => setPlans(p => p.filter(x => x.id !== plan.id))}
                className="ml-1 opacity-50 hover:opacity-100 transition-opacity">
                <Trash2 size={11}/>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ── Empty state ── */}
      {plans.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="py-16 text-center">
            <BookMarked size={28} className="mx-auto mb-3 text-muted-foreground/40"/>
            <p className="font-medium text-muted-foreground">No plans saved yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              Save a plan from the <strong>Manual Session</strong> tab, or add one manually above
            </p>
          </CardContent>
        </Card>
      )}

      {/* ── Comparison Table ── */}
      {plans.length >= 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><Target size={13}/> Metric Comparison</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs min-w-[380px]">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left px-4 py-3 text-muted-foreground font-medium w-44 shrink-0">Metric</th>
                  {allStats.map(({ plan, color }) => (
                    <th key={plan.id} className="text-right px-4 py-3 font-bold whitespace-nowrap" style={{ color }}>
                      {plan.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/25">
                {rows.map((row, ri) => {
                  const bestIdx = getBestIdx(row)
                  return (
                    <tr key={ri} className="hover:bg-muted/10">
                      <td className="px-4 py-2.5 text-muted-foreground font-medium whitespace-nowrap">{row.label}</td>
                      {allStats.map(({ plan, stats, color }, pi) => (
                        <td key={plan.id} className="px-4 py-2.5 text-right font-semibold whitespace-nowrap"
                          style={pi === bestIdx ? { color } : undefined}>
                          {row.val(plan, stats)}
                          {pi === bestIdx && plans.length > 1 && <span className="ml-1 opacity-60">★</span>}
                        </td>
                      ))}
                    </tr>
                  )
                })}
                <tr className="hover:bg-muted/10">
                  <td className="px-4 py-2.5 text-muted-foreground font-medium">Viable?</td>
                  {allStats.map(({ plan, stats }) => (
                    <td key={plan.id} className="px-4 py-2.5 text-right">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${stats.isViable ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>
                        {stats.isViable ? 'YES ✓' : 'NO ✗'}
                      </span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* ── 12-Month Chart ── */}
      {plans.length >= 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Activity size={13}/> 12-Month Equity Projection
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={chartData} margin={{top:4,right:16,bottom:0,left:0}}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.3}/>
                <XAxis dataKey="month" tick={{fontSize:9}} tickLine={false} axisLine={false}/>
                <YAxis tick={{fontSize:9}} tickLine={false} axisLine={false} width={70} tickFormatter={v=>fmt(v)}/>
                <Tooltip
                  contentStyle={TooltipStyle}
                  formatter={(v, name) => [fmt(Number(v)), plans.find(p => p.id === String(name))?.name ?? String(name)]}
                />
                <Legend
                  wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
                  formatter={name => plans.find(p => p.id === String(name))?.name ?? String(name)}
                />
                {allStats.map(({ plan, color }) => (
                  <Line key={plan.id} type="monotone" dataKey={plan.id}
                    stroke={color} strokeWidth={2.5} dot={false} activeDot={{ r: 4, fill: color }}/>
                ))}
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* ── Conclusion ── */}
      {conclusion && (
        <Card className={
          conclusion.grade === 'success' ? 'border-emerald-500/30' :
          conclusion.grade === 'warning' ? 'border-yellow-500/30' : 'border-red-500/30'
        }>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Trophy size={13} className={
                conclusion.grade === 'success' ? 'text-emerald-400' :
                conclusion.grade === 'warning' ? 'text-yellow-400' : 'text-red-400'
              }/>
              Analysis & Recommendation
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              {conclusion.insights.map((line, i) => (
                <p key={i} className="text-sm text-foreground/80 leading-relaxed">{line}</p>
              ))}
            </div>
            {conclusion.recommendation && (
              <div className={`rounded-xl p-3.5 border text-sm font-medium leading-relaxed ${
                conclusion.grade === 'success'
                  ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-300'
                  : 'bg-yellow-500/8 border-yellow-500/25 text-yellow-300'
              }`}>
                ✅ {conclusion.recommendation}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────
// Page — holds shared plans state
// ─────────────────────────────────────────────
export default function SimulatorPage() {
  const fmt = useCurrency()
  const [tab, setTab] = useState<'manual' | 'compare'>('manual')
  // Mata uang menulis ke pengaturan akun, bukan state lokal halaman. Kalau lokal,
  // angka yang sama akan tampil beda di halaman berbeda tanpa alasan yang bisa
  // dijelaskan ke user.
  const { settings, saveSettings } = useStore()
  const ccy: AppSettings['currency'] = settings.currency ?? 'IDR'

  // Shared across Manual + Compare tabs
  const [plans, setPlans] = useState<Plan[]>(() => {
    try { return JSON.parse(localStorage.getItem('sim_plans') ?? '[]') } catch { return [] }
  })
  useEffect(() => {
    localStorage.setItem('sim_plans', JSON.stringify(plans))
  }, [plans])

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-primary/10">
            <FlaskConical size={20} className="text-primary"/>
          </div>
          <div>
            <h1 className="text-xl font-bold">Strategy Backtesting Tools</h1>
            <p className="text-sm text-muted-foreground">Uji, simulasikan & bandingkan rencana strategi trading kamu</p>
          </div>
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap items-center">
          <div className="flex gap-0.5 rounded-lg border border-border/60 p-0.5">
            {(['IDR', 'USD', 'USDT'] as const).map(c => (
              <button key={c} onClick={() => saveSettings({ currency: c })}
                className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${ccy === c ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{c}</button>
            ))}
          </div>
          <Button size="sm" variant={tab === 'manual'  ? 'default' : 'outline'} onClick={() => setTab('manual')}>
            Manual Session
          </Button>
          <Button size="sm" variant={tab === 'compare' ? 'default' : 'outline'} onClick={() => setTab('compare')}
            className="gap-1.5">
            <BookMarked size={13}/>
            Plan Comparison
            {plans.length > 0 && (
              <span className="ml-1 bg-primary/20 text-primary rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none">
                {plans.length}
              </span>
            )}
          </Button>
        </div>
      </div>

      {tab === 'manual'  && <ManualSimulator fmt={fmt} plans={plans} setPlans={setPlans} onGoToCompare={() => setTab('compare')}/>}
      {tab === 'compare' && <PlanComparison  fmt={fmt} plans={plans} setPlans={setPlans}/>}
    </div>
  )
}
