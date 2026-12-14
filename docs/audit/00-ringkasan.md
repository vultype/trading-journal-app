# Ringkasan audit — Terminal Datalitiq

14 Desember 2026. Dikerjakan: audit kode + perbaikan bug + fitur Struktur Market.
**Tidak dikerjakan: backtest data historis.** Itu batas terpenting dari laporan ini.

## Kondisi akurasi saat ini

| Pertanyaan | Jawaban | Keyakinan |
|---|---|---|
| Apakah logika kode benar? | Sebagian. 4 bug ditemukan dan diperbaiki, 6 tersisa (semuanya kecil–sedang). | **Tinggi** — ada tes |
| Apakah angka di Telegram = angka di layar? | **Dulu tidak.** Sekarang ya (BUG-01). | **Tinggi** — ada tes regresi |
| Apakah zona punya daya prediksi? | **Tidak diketahui.** Kode sendiri mengakui uji sebelumnya tidak menemukan keunggulan (`zones.ts:15-18`). | — belum diukur |
| Apakah ambang regime 60/45/35 optimal? | **Tidak diketahui.** Belum pernah dikalibrasi. | — belum diukur |
| Apakah bobot bias D1×2/H4×2/H1×1/Pivot×1 punya dasar? | Sebagian. `trend.ts:3-8` mengutip uji ulang untuk D1/H4 (±64–69%), tapi bobot angkanya sendiri tidak dikalibrasi. | **Rendah** |
| Apakah SL `max(0,5; 0,1·ATR)` tepat untuk XAU? | **Tidak diketahui.** | — belum diukur |

## 10 temuan terpenting

1. **BUG-01 (Tinggi, diperbaiki).** Rencana Entry/SL/TP di Telegram dan jurnal
   tidak pernah memakai rencana dari Panduan Entry, karena id dibandingkan dengan
   format yang berbeda. Angka notifikasi berbeda dari angka di layar selama ini.
2. **BUG-02 (Sedang, diperbaiki).** Buffer sentuhan $0,30 membuat area pemicu zona
   M5 tipis jadi 3× lebih lebar dari zonanya.
3. **BUG-03 (Sedang, diperbaiki).** Rencana dengan target kosong/NaN membuat setup
   menggantung tanpa pernah dinilai TP/SL, dan merusak statistik win rate.
4. **BUG-04 (Rendah, diperbaiki).** Evaluasi jurnal tanpa urutan — setup lama bisa
   tertinggal bila yang terbuka lebih dari 50.
5. **BUG-06 (Sedang, belum).** Telegram terkirim tapi state gagal disimpan →
   notifikasi duplikat. Perlu keputusan kamu.
6. **BUG-05 (Sedang, belum).** Log notifikasi ditulis tanpa lock → entri bisa hilang.
7. **BUG-07 (Rendah, belum).** `swingPoints` lama membatalkan equal highs, yang
   sangat umum di emas. Peta timeframe terlalu sering bilang "Campur".
8. **Struktur Market terpasang** — CHoCH, BOS, swing HH/HL/LH/LL, trendline
   otomatis + manual. Sengaja **belum** dimasukkan ke keputusan entry sampai ada
   bukti backtest.
9. **Parameter struktur belum dikalibrasi.** Dipilih supaya terbaca di chart.
10. **Celah terbesar: tidak ada harness backtest.** Semua parameter engine masih
    tebakan yang rapi.

## Rekomendasi prioritas

**Sekarang (kamu, 15 menit).** Buka `/terminal/jurnal` sebagai admin, pastikan
tabel jurnal sudah ada, lalu tekan "Tes kirim" di kartu Notifikasi. Lihat
`02-bug.md` bagian C.

**Berikutnya (paling berdampak).** Bangun `scripts/backtest/` yang memutar ulang
`buildMappingModel` candle demi candle tanpa look-ahead dan melaporkan expectancy
dalam pips setelah spread, dipecah per sesi dan per kekuatan zona. Tanpa ini,
setiap fitur baru hanya menambah hal yang terlihat pintar tanpa bukti menambah
uang. Semua kalibrasi parameter dan integrasi struktur ke keputusan entry
bergantung pada langkah ini.

**Sesudahnya.** BUG-06 dan BUG-05 (keandalan notifikasi), lalu satukan definisi
swing (BUG-07) supaya `trend.ts` dan kartu Struktur memakai engine yang sama.

## Yang tidak bisa saya buktikan

- Bahwa notifikasi Telegram benar-benar sampai (butuh kredensial kamu).
- Bahwa tabel Supabase sudah dibuat.
- Bahwa perubahan apa pun di sini membuat trading lebih untung. Yang bisa saya
  klaim: angka yang ditampilkan sekarang konsisten satu sama lain, dan beberapa
  jalur yang sebelumnya diam-diam salah sekarang benar.
