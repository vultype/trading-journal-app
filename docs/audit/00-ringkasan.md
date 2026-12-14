# Ringkasan audit — Terminal Datalitiq

14 Desember 2026. Dikerjakan: audit kode, perbaikan 5 bug, fitur Struktur Market,
dan **backtest 843 trade** dengan uji kontrol.

## Kondisi akurasi saat ini

| Pertanyaan | Jawaban | Keyakinan |
|---|---|---|
| Apakah logika kode benar? | Sebagian. 5 bug ditemukan dan diperbaiki, 6 tersisa (kecil–sedang). | **Tinggi** — ada tes |
| Apakah angka di Telegram = angka di layar? | **Dulu tidak.** Sekarang ya (BUG-01). | **Tinggi** — ada tes regresi |
| Apakah zona punya daya prediksi? | **Ya.** +10,9 pip/trade di atas kontrol arah-sama-waktu-acak; +17,8 dengan zona M5. | **Sedang** — 843 trade, 71 hari, data futures |
| Apakah skor kekuatan zona berguna? | **Ya.** Kuat +16,9 vs Sedang +9,9 pip, konsisten di kedua paruh periode. | **Sedang** |
| Apakah bias harian layak jadi penyaring? | **Hampir tidak.** Searah vs lawan bias beda 2,6 pip. Skor 2 malah 41% benar — lebih buruk dari lemparan koin. | **Sedang** |
| Apakah SL `max(0,5; 0,1·ATR)` tepat untuk XAU? | **Terlalu rapat.** Dilonggarkan ke 0,5·ATR → +17,8 vs +12,5 pip. | **Sedang** |
| Apakah label regime berkedip? | **Tidak.** Hanya 1% run lebih pendek dari 30 menit. | **Tinggi** |
| Apakah ambang regime 60/45/35 optimal? | **Masih belum diukur.** | — |
| Apakah level harian / pivot berguna? | **Tidak bisa diuji** dengan data yang tersedia. | — |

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
5. **BUG-11 (Tinggi, diperbaiki).** Setup yang menyentuh TP1 lalu balik ke entry
   dicatat untung 1R **penuh**, padahal keluarnya di breakeven. Menggelembungkan
   harapan 53% (+19,1 vs +12,5 pip sebenarnya). Jurnal live kena hal yang sama.
   Ditemukan oleh backtest, bukan oleh membaca kode.
6. **BUG-05 (Sedang, belum).** Log notifikasi ditulis tanpa lock → entri bisa hilang.
7. **BUG-07 (Rendah, belum).** `swingPoints` lama membatalkan equal highs, yang
   sangat umum di emas. Peta timeframe terlalu sering bilang "Campur".
8. **Zona segar jauh lebih baik dari zona yang sudah diuji** (+18,9 vs +7,9 pip),
   konsisten di kedua paruh periode. Penyaring terkuat yang ditemukan.
9. **Zona M5 adalah fitur terbaik** (69% menang, +25,9 pip) — tapi masih mati
   secara bawaan.
10. **Struktur Market terpasang** tapi belum diuji; sengaja belum masuk ke
    keputusan entry.

## Rekomendasi prioritas

Empat perubahan yang didukung data, belum diterapkan karena mengubah perilaku
notifikasi live (lihat [01-akurasi.md](01-akurasi.md) untuk angkanya):

1. **Nyalakan zona M5** — keunggulan naik dari +10,9 ke +17,8 pip per trade.
2. **Longgarkan stop dari 0,1·ATR ke 0,25–0,5·ATR** — +15,1 … +17,8 vs +12,5 pip.
3. **Naikkan ambang arah bias dari \|skor\| 2 ke 3** — skor 2 hanya 41% benar.
4. **Tandai zona "segar" di notifikasi** — +18,9 vs +7,9 pip.

**Sesudahnya.** BUG-06 dan BUG-05 (keandalan notifikasi), lalu satukan definisi
swing (BUG-07), lalu ukur apakah CHoCH/BOS menambah keunggulan sebelum
memasukkannya ke keputusan entry.

## Yang tidak bisa saya buktikan

- Bahwa notifikasi Telegram benar-benar sampai (butuh kredensial kamu).
- Bahwa tabel Supabase sudah dibuat.
- Bahwa hasilnya bertahan di luar 71 hari yang diuji, atau di data spot XAU/USD
  (backtest memakai futures GC=F — satu-satunya sumber gratis dengan riwayat
  intraday cukup panjang).
- Bahwa level harian dan pivot berguna — sumber datanya tidak cocok untuk menguji itu.
