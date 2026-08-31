'use client'

// Pemilih akun untuk halaman jurnal.
//
// Satu trader bisa memegang beberapa akun broker dengan modal dan aturan yang
// berbeda. Menjumlahkan semuanya menghasilkan win rate dan kurva equity yang
// tidak menggambarkan akun mana pun.
//
// Sengaja TIDAK dipasang di TopBar: TopBar disembunyikan di layar kecil
// (`hidden md:flex`), sehingga pengguna HP tidak akan pernah melihatnya —
// padahal ini yang menentukan angka apa yang sedang mereka baca.
import { useMemo } from 'react'
import { useStore } from '@/lib/store'
import { calcStats, formatCurrency } from '@/lib/calculations'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Layers, Wallet } from 'lucide-react'

export function AccountScope() {
  const { accounts, trades, transfers, activeAccountId, setActiveAccount, settings } = useStore()

  // P&L tiap akun ditampilkan di dalam daftar pilihan, supaya berpindah akun
  // tidak perlu tebak-tebakan lebih dulu.
  const ringkas = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of accounts) {
      const t = trades.filter(x => x.account_id === a.id)
      m.set(a.id, calcStats(t, transfers.filter(x => x.account_id === a.id), [a]).total_pnl)
    }
    return m
  }, [accounts, trades, transfers])

  // Trade lama bisa saja tidak terhubung ke akun mana pun (dicatat sebelum
  // multi-akun, atau akunnya sudah dihapus). Trade seperti itu hilang dari
  // pandangan begitu satu akun dipilih — dan hilang tanpa penjelasan adalah cara
  // tercepat membuat orang mengira datanya rusak.
  const yatim = trades.filter(t => !accounts.some(a => a.id === t.account_id)).length

  // Tidak ada pilihan yang bisa diambil kalau akunnya cuma satu.
  if (accounts.length < 2) return null

  const aktif = accounts.find(a => a.id === activeAccountId) ?? null
  const jml = activeAccountId === 'ALL'
    ? trades.length
    : trades.filter(t => t.account_id === activeAccountId).length

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <Select value={activeAccountId} onValueChange={v => v && setActiveAccount(v)}>
        <SelectTrigger className="h-9 w-auto min-w-52 max-w-full gap-2 font-semibold">
          <SelectValue>
            <span className="flex items-center gap-2 truncate">
              {aktif
                ? <><Wallet size={13} className="text-primary shrink-0" /> <span className="truncate">{aktif.name}</span></>
                : <><Layers size={13} className="text-primary shrink-0" /> Semua akun</>}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">
            <span className="flex items-center gap-2">
              <Layers size={13} /> Semua akun
              <span className="text-muted-foreground">· {accounts.length} akun</span>
            </span>
          </SelectItem>
          {accounts.map(a => {
            const pnl = ringkas.get(a.id) ?? 0
            return (
              <SelectItem key={a.id} value={a.id}>
                <span className="flex items-center gap-2">
                  <Wallet size={13} /> {a.name}
                  <span className={pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                    {pnl >= 0 ? '+' : ''}{formatCurrency(pnl, settings.currency)}
                  </span>
                </span>
              </SelectItem>
            )
          })}
        </SelectContent>
      </Select>
      <span className="text-xs text-muted-foreground">
        {jml} trade{activeAccountId === 'ALL' ? ' · gabungan semua akun' : ' di akun ini'}
      </span>
      {yatim > 0 && activeAccountId !== 'ALL' && (
        <span className="text-xs text-amber-400">
          {yatim} trade tanpa akun tidak ikut ditampilkan
        </span>
      )}
    </div>
  )
}
