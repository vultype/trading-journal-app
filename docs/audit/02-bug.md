# Audit bug — engine Mapping, notifikasi, jurnal

Tanggal: 14 Desember 2026. Metode: pembacaan kode + tes unit yang ditulis untuk
membuktikan tiap temuan. **Belum ada backtest data historis**, jadi semua temuan
di sini bersifat kebenaran logika, bukan kebenaran statistik pasar.

Status bukti:
- **TERBUKTI** — ada tes yang gagal sebelum perbaikan dan lulus sesudahnya, atau
  kode membuktikannya tanpa ragu.
- **DUGAAN** — masuk akal dari pembacaan kode, belum dibuktikan dengan tes.
- **TIDAK BISA DIVERIFIKASI** — butuh Supabase / Telegram / login admin.

---

## A. Sudah diperbaiki

| ID | Tingkat | Bukti | Lokasi | Gejala | Dampak | Perbaikan |
|---|---|---|---|---|---|---|
| BUG-01 | **Tinggi** | TERBUKTI | `src/lib/mapping/guide.ts:355`, `src/lib/mapping/touch.ts:56` | `touch.ts` membandingkan `model.guide.touch.zone.id` dengan `MapZone.id`. Id panduan selalu diberi awalan mode (`trend:buy:M15:demand:123`), id zona tidak (`M15:demand:123`), jadi **tidak pernah cocok**. | Entry/SL/TP di **Telegram dan jurnal selalu memakai `zonePlan()` cadangan**, bukan rencana yang tampil di kartu Panduan Entry. Angka di notifikasi berbeda dari angka di layar — persis hal yang komentar di kode itu janjikan tidak terjadi. | `GuideTouch` dapat field `zoneId` berisi id `MapZone` asli (null untuk area tepi range / batas breakout). Perbandingan memakai field itu. Tes regresi: `scripts/mapping-engine.test.ts`. |
| BUG-02 | Sedang | TERBUKTI | `src/lib/mapping/touch.ts:16` | Buffer sentuhan zona dipatok $0,30 (3 pips) untuk semua zona. | Zona M5 bisa setipis 3 pips; buffer $0,30 di tiap sisi membuat area pemicu **3× lebih lebar dari zonanya**. Notifikasi menyala saat harga masih jelas di luar zona. Baru jadi masalah sejak zona M5 ditambahkan. | `touchBuffer()`: `min(0,30; max(0,10; 0,5 × lebar zona))`. Zona tebal tetap $0,30, zona tipis menyempit. |
| BUG-03 | Sedang | TERBUKTI | `src/lib/setup-journal.ts:84` | `const [tp1, tp2 = tp1] = targets` tanpa penjagaan. Bila `targets` kosong atau berisi `NaN`, semua perbandingan `best >= tp1` jadi `false`. | Setup diam-diam **tidak pernah dinilai**: tidak kena TP, tidak kena SL, hanya menggantung sampai kedaluwarsa 8 jam dan tercatat sebagai hasil `undefined`. Statistik win rate ikut salah. | Penjagaan `Number.isFinite` di awal; setup diberi catatan "Rencana tidak lengkap" daripada dinilai dengan NaN. |
| BUG-11 | **Tinggi** | TERBUKTI | `src/lib/setup-journal.ts:108` | Saat stop breakeven kena SESUDAH TP1, hasil dicatat `resultPips = \|tp1 − entry\|` (TP1 **penuh**) dan `exitPrice = tp1`. Padahal harga keluarnya adalah entry. | Setiap setup yang menyentuh TP1 lalu balik ke entry tercatat untung penuh 1R, bukan separuh. Di backtest ini terjadi pada 171 dari 843 trade dan menggelembungkan harapan dari +12,5 jadi +19,1 pip — **53% terlalu optimistis**. Statistik jurnal live kena hal yang sama. | Separuh posisi keluar di TP1, separuh di breakeven → hasil = setengah TP1, `exitPrice` = entry. Hal yang sama diperbaiki untuk kedaluwarsa sesudah TP1. Dua tes di `scripts/setup-journal.test.ts`. |
| BUG-04 | Rendah | DUGAAN | `src/lib/setup-journal-store.ts:35` | `updateOpenJournal` mengambil `settled=false` `limit(50)` **tanpa urutan**. Urutan baris Postgres tidak dijamin. | Bila setup terbuka lebih dari 50, sebagian bisa tidak pernah dievaluasi — statusnya macet di "Berjalan" selamanya. | Ditambah `order('created_at', ascending)` dan batas dinaikkan ke 100: yang tertua selalu diproses lebih dulu. |

---

## B. Belum diperbaiki — perlu keputusan kamu

| ID | Tingkat | Bukti | Lokasi | Gejala | Dampak | Usulan |
|---|---|---|---|---|---|---|
| BUG-05 | Sedang | DUGAAN | `src/lib/alert-state.ts` (`recordAlertLog`) | Log ditulis dengan baca–ubah–tulis **tanpa lock**, berbeda dari `withZoneTouchState` yang pakai lock optimistic. Cron (tiap 5 menit) dan halaman admin (tiap 60 detik) bisa bertabrakan. | Entri log hilang. Notifikasi tetap terkirim, jadi hanya catatan yang terdampak. | Pindahkan log ke dalam lock yang sama, atau terima dan tulis di UI bahwa log bisa tidak lengkap. Usaha: kecil. |
| BUG-06 | Sedang | DUGAAN | `src/lib/mapping-notify.ts` | Bila `sendTelegram` **berhasil** tetapi penyimpanan state sesudahnya gagal (`withZoneTouchState` melempar di blok `finally`), `touched[zoneId]` tidak tersimpan. | Zona yang sama bisa mengirim notifikasi lagi pada pengecekan berikutnya (duplikat), karena cooldown 1 jam tidak tercatat. | Simpan `touched` segera setelah tiap kiriman berhasil, bukan sekali di akhir. Usaha: sedang. |
| BUG-07 | Rendah | TERBUKTI | `src/lib/mapping/core.ts:113` | `swingPoints` memakai `>=` / `<=`, sehingga **dua high yang sama tinggi saling membatalkan**. Equal highs sangat umum di XAU/USD. | Kolom `structure` di Peta timeframe lebih sering berkata "Campur" daripada seharusnya. Tidak memengaruhi keputusan entry. | `structure.ts` yang baru sudah memakai aturan yang benar (kemunculan pertama menang). Pindahkan `trend.ts` ke `detectSwings` dari `structure.ts` agar satu definisi swing dipakai di seluruh aplikasi. Usaha: kecil. |
| BUG-08 | Rendah | TERBUKTI | `src/lib/mapping/regime.ts:110` | `boxOf(30 + k - (k === history.length - 1 ? 1 : 0))` — cabang `k === history.length - 1` tidak bisa tercapai, karena `history` terakhir selalu sama dengan `state` dan cabang ini hanya jalan saat `state === 'transition'`. | Tidak ada. Kode mati yang menyesatkan pembaca. | Hapus cabangnya. Usaha: sepele. |
| BUG-09 | Rendah | DUGAAN | `src/lib/setup-journal.ts` | `closedAt` diisi `bar.t`, yaitu waktu **buka** candle M5, bukan waktu sentuhan sebenarnya. | Jam di jurnal bisa meleset sampai 5 menit lebih awal. | Dokumentasikan, atau pakai `bar.t + 5 menit` sebagai batas atas. Usaha: sepele. |
| BUG-10 | Rendah | DUGAAN | `src/lib/mapping/touch.ts` (`zonePlan`) | `risk = max(|entry − stop|, 0.5)`. Bila jarak stop sebenarnya di bawah $0,50, TP1 dihitung dari risiko yang dinaikkan. | "TP1 = 1R" tidak benar-benar 1R untuk zona yang sangat tipis — RR yang dilaporkan lebih optimistis dari kenyataan. | Naikkan stop-nya, jangan risikonya, supaya rasio tetap jujur. Usaha: kecil. |

---

## C. Tidak bisa diverifikasi dari sini

Butuh akses produksi. Langkah yang perlu **kamu** lakukan:

1. **Tabel `terminal_setup_journal` sudah ada?** Buka `/terminal/jurnal` sebagai admin.
   Kalau muncul peringatan kuning "Tabel jurnal belum ada", jalankan ulang
   `supabase-terminal-alert-state.sql`.
2. **Notifikasi Telegram benar-benar terkirim?** Di kartu Notifikasi halaman Mapping,
   tekan "Tes kirim". Status harus hijau dan pesan masuk ke Telegram.
3. **Cron berjalan?** Kartu yang sama menampilkan "cek terakhir". Kalau umurnya lebih
   dari 10 menit padahal pasar buka, pemanggil cron (cron-job.org) tidak jalan.
4. **BUG-01 terasa bedanya?** Sesudah deploy ini, bandingkan Entry/SL/TP di pesan
   Telegram dengan yang tampil di kartu Panduan Entry saat harga sedang di zona.
   Sekarang seharusnya sama persis; sebelumnya hampir selalu berbeda.

---

## D. Sudah terjawab oleh backtest

Harness `scripts/backtest/` sudah dibangun dan dijalankan. Hasil lengkapnya ada di
[01-akurasi.md](01-akurasi.md). Ringkasnya: **zonanya memang bekerja** (+10,9 pip
per trade di atas kontrol arah-sama-waktu-acak), tapi **bias harian hampir tidak
berguna** dan **stop produksi terlalu rapat**.

Backtest itu juga yang menemukan BUG-11 — bug yang tidak terlihat dari membaca kode,
karena baru kelihatan salah saat angkanya dijumlahkan.
