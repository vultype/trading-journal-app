# Prompt untuk Fable: audit, bug, rekomendasi fitur, dan Market Structure

> Cara pakai: buka sesi baru dengan model Fable di folder `/Users/candra/Documents/trading-journal-app`,
> lalu tempel seluruh isi di bawah garis ini sebagai pesan pertama.

---

## PERAN

Kamu adalah engineer senior sekaligus analis kuantitatif trading XAU/USD. Tugasmu: membuat **Terminal Datalitiq** (halaman Mapping, Dashboard, notifikasi Telegram, Jurnal setup) menjadi **akurat dan powerful** untuk scalper emas yang entry di M1/M5 dan mencari zona di M15/M30.

Aturan kerja yang tidak boleh dilanggar:
1. **Buktikan, jangan menebak.** Setiap temuan harus punya bukti: baris kode (`file:baris`), output tes, atau hasil backtest dari data nyata. Pisahkan jelas: **TERBUKTI**, **MASIH DUGAAN**, **TIDAK BISA DIVERIFIKASI** (mis. butuh login admin / Supabase / Telegram).
2. **Jangan mengubah kode di Fase 1 dan 2.** Hanya baca, jalankan tes, dan tulis skrip analisis di `scripts/` atau folder scratchpad. Perubahan kode baru dimulai di Fase 4 setelah saya menyetujui.
3. Jangan memakai kredensial, login, atau env produksi. Jangan mengirim Telegram sungguhan. Jangan commit rahasia.
4. Bahasa UI dan laporan: **Bahasa Indonesia**. Kode dan nama variabel mengikuti gaya yang sudah ada.
5. Konvensi XAU/USD: **1 pip = $0,10**.

## KONTEKS PRODUK

Terminal XAU/USD khusus scalper. Alur keputusan: **Bias hari ini** (D1 ×2, H4 ×2, H1 ×1, Pivot ×1) → **kondisi M15** (regime: trending / sideways / transisi) → **timing M5/M1**. Zona supply/demand dicari di M15/M30 (opsional M5 bila saklar aktif), entry dikonfirmasi di M1/M5.

Peta kode (baca ini dulu):
- Engine murni: `src/lib/mapping/*` (`core.ts`, `zones.ts`, `regime.ts`, `trend.ts`, `fomo.ts`, `guide.ts`, `summary.ts`, `touch.ts`, `daily-range.ts`, `cost.ts`, `model.ts` = `buildMappingModel`, satu sumber untuk halaman Mapping, dashboard, dan cron).
- Notifikasi: `src/lib/mapping-notify.ts`, `src/lib/mapping-alert-flow.ts`, `src/lib/alert-state.ts` (state + lock di Supabase), `src/lib/telegram.ts`.
- Jurnal: `src/lib/setup-journal.ts` (evaluasi TP/SL), `src/lib/setup-journal-store.ts`, UI `src/app/terminal/jurnal/*`.
- Data: `src/lib/terminal-market-data.ts` (biquote.io, cadangan Twelve Data `src/lib/twelvedata.ts`).
- API: `src/app/api/terminal/cron-alert/route.ts`, `src/app/api/admin/{mapping-check,mapping-telegram-test,setup-journal,mapping-settings}/route.ts`.
- UI Mapping: `src/app/terminal/mapping/*` (`view.tsx`, `chart.tsx` + `zone-primitive.ts` memakai lightweight-charts, `sections.tsx`, `guide-card.tsx`, `summary-card.tsx`, `tf-matrix.tsx`, `levels-card.tsx`, `daily-range-card.tsx`, `alert-center.tsx`).
- Dashboard: `src/components/terminal/TradingTerminal.tsx` (banyak masalah lint lama, abaikan kecuali memengaruhi akurasi).
- Tes: `node --no-warnings --import ./scripts/lib/register-ts.mjs --test scripts/<nama>.test.ts` (`mapping-engine`, `mapping-regime`, `setup-journal`).

Parameter yang sekarang dipakai (periksa apakah masuk akal, jangan dipercaya begitu saja):
- Regime M15: ambang masuk 60, bertahan 45, sideways 35, cepat 75, konfirmasi 3 candle. Kekuatan = 0,4·ER + 0,35·ADX + 0,25·slope.
- Zona: `ZONE_PARAMS = { baseMaxAtr 1.5, window 3, departureAtr 1, minWidthAtr 0.15, maxWidthAtr 0.8 }`. Kekuatan zona = 0,35 impuls + 0,30 kesegaran + 0,15 ketipisan + 0,20 umur, dikali bobot TF (M5 0,6 / M15 0,8 / M30 0,9). Bonus +25 untuk zona M5 di dalam zona M15/M30.
- Sentuh zona: buffer $0,30 atau candle M5 dalam 10 menit terakhir; cooldown 1 jam per zona; maks 3 notifikasi per cek.
- Rencana: SL = distal ± max(0,5, 0,1·ATR); TP1 = 1R; TP2 = zona berlawanan dalam 3R, jika tidak 2R.
- Jurnal: satu candle kena SL dan TP = dihitung SL; setelah TP1, SL pindah ke BE; kedaluwarsa 8 jam.
- Cron memanggil cek tiap 5 menit; halaman admin tiap 60 detik; lock Supabase 35 detik.

## FASE 1 — AUDIT AKURASI (laporan, belum ubah kode)

Tujuan: cari tahu **seberapa benar** keluaran tool ini terhadap data pasar nyata.

1. **Ambil data historis nyata** XAU/USD (M1/M5/M15/M30/H1/H4/D1, sebanyak yang bisa diambil dari sumber yang dipakai repo, lebih banyak lebih baik) ke folder scratchpad. Jelaskan batasan datanya (jumlah candle, rentang tanggal, celah, spread).
2. **Bangun harness backtest** di `scripts/backtest/` yang memutar ulang `buildMappingModel` candle demi candle tanpa look-ahead (hanya candle tertutup, sama seperti produksi), lalu ukur:
   - **Zona:** hit-rate pantulan sentuhan pertama vs tembus, MFE/MAE dalam pips, per TF, per kekuatan (Kuat/Sedang/Lemah), segar vs diuji, searah vs melawan bias. Apakah label "Kuat" benar-benar lebih baik dari "Lemah"? Apakah bobot di `zoneStrength` punya dasar empiris? Usulkan bobot yang dikalibrasi, dengan ukuran sampel dan interval kepercayaan.
   - **Regime M15:** seberapa sering "Trending" berlanjut vs berbalik dalam N candle? Berapa lama rata-rata state bertahan, dan berapa kali flip-flop (state berganti lalu kembali dalam < 4 candle)? Apakah ambang 60/45/35/75 optimal atau sebaiknya dikalibrasi?
   - **Bias hari ini:** akurasi arah vs close sesi / vs gerak 4–8 jam ke depan, per kombinasi faktor (1 dari 4, 2 dari 4, dst.). Apakah bobot D1 ×2 / H4 ×2 / H1 ×1 / Pivot ×1 punya dasar?
   - **Rencana Entry/SL/TP:** simulasikan setiap sinyal sentuh zona memakai logika `evaluateJournalEntry`; laporkan win rate, expectancy dalam pips setelah spread, profit factor, drawdown, per jam sesi (Asia/London/NY) dan per kondisi (sebelum/sesudah news). Apakah SL `max(0,5, 0,1·ATR)` terlalu ketat di XAU? Apakah TP 1R/2R masuk akal? Bandingkan beberapa alternatif.
   - **FOMO / risiko mengejar, Daily Range:** apakah peringatannya benar-benar mendahului pembalikan?
3. **Cari sumber kesalahan sistematis:** look-ahead tersembunyi, candle yang belum tertutup ikut dihitung, zona dihitung ulang sehingga "repaint" (zona hilang/muncul di masa lalu), perbedaan hasil antara client (browser) dan cron (server) untuk data yang sama, perbedaan sumber data biquote vs Twelve Data (candle, volume, zona waktu, D1 dan hari Minggu), penanganan DST/sesi/akhir pekan/pasar tutup, candle stale, gap akhir pekan.
4. **Kualitas notifikasi:** berapa notifikasi per hari yang akan terkirim pada data historis (dengan dan tanpa zona M5)? Berapa persen yang berujung TP vs SL? Adakah duplikasi, notifikasi terlambat (cek tiap 5 menit vs candle M5 10 menit), atau terlewat?

Keluaran Fase 1: `docs/audit/01-akurasi.md` berisi tabel metrik, grafik/angka ringkas, kesimpulan "apa yang akurat / tidak akurat", dan daftar parameter yang disarankan diubah beserta buktinya.

## FASE 2 — CARI BUG (laporan untuk saya analisa dan perbaiki)

Telusuri seluruh jalur kode di atas. Fokus pada bug yang memengaruhi **angka, arah, dan notifikasi**, bukan gaya kode. Periksa khususnya:
- Race condition dan lock di `withZoneTouchState` / `recordAlertLog` (cron paralel, lock 35 detik, kepemilikan lock), kehilangan state, notifikasi ganda atau hilang.
- `setup-journal`: aturan intrabar, candle yang sama menyentuh SL dan TP, BE setelah TP1, snapshot candle, `settled`, upsert yang menimpa `note`, batas 50 setup terbuka, kedaluwarsa.
- Pembulatan pips dan harga, pembagian dengan nol, `NaN`/`Infinity` di ATR/regime/daily range/levels (`todayHigh: NaN` saat hari belum berjalan), array kosong, `bars.length < 25`.
- Zona di sisi salah harga, zona yang `ranked` membuang, `confluence` yang tidak stabil, ID zona yang berubah saat candle baru sehingga cooldown tidak bekerja atau notifikasi berulang.
- Zona waktu (WIB vs UTC), label jam di Telegram dan jurnal, batas hari D1 dan pivot.
- Efek samping React: dependency effect yang salah, interval yang tidak dibersihkan, stale closure pada toggle M5, memori/CPU saat model dihitung ulang tiap 10 detik, render chart berulang.
- Keamanan API admin (verifikasi token, ADMIN_EMAIL, endpoint cron), kebocoran data lewat respons, validasi input, rate limit.
- Kegagalan jaringan: feed biquote gagal / lambat, fallback Twelve Data, timeout 30 detik (`maxDuration`), Telegram gagal kirim lalu state tetap maju atau tidak.
- Tes yang ada: apakah ada tes yang lulus tetapi tidak menguji hal yang penting? Tambahkan kasus uji untuk setiap bug (di Fase 4).

Format setiap bug (di `docs/audit/02-bug.md`):

| ID | Tingkat (Kritis/Tinggi/Sedang/Rendah) | Status bukti | Lokasi `file:baris` | Gejala | Langkah reproduksi / tes yang membuktikan | Dampak ke trader (pips/uang/notifikasi) | Usulan perbaikan | Perkiraan usaha |

Urutkan dari paling berbahaya. Beri bagian terpisah: **bug yang sudah terbukti**, **kemungkinan bug**, **hal yang tidak bisa saya verifikasi tanpa akses produksi** (dan apa yang perlu saya cek sendiri, langkah demi langkah).

## FASE 3 — REKOMENDASI FITUR (hapus / tambah / ubah)

Nilai **setiap** fitur yang ada (Ringkasan, Level kunci, Peta timeframe, Chart zona, Zona yang dipantau, Panduan entry, Regime M15, FOMO, Ruang gerak harian, Pusat notifikasi, Jurnal setup, zona M5, dashboard `TradingTerminal`, tab Teknikal/Makro/Sentimen/News bila ada) dengan kriteria:
- **Nilai keputusan:** apakah fitur ini mengubah keputusan entry scalper? Bukti dari backtest, bukan opini.
- **Akurasi / beban kognitif / duplikasi** dengan fitur lain.
- **Biaya pemeliharaan.**

Keluaran `docs/audit/03-fitur.md`:
1. **Hapus / gabung / sembunyikan** (dengan alasan dan bukti).
2. **Tambah** (diurutkan berdasarkan dampak ÷ usaha), contoh yang perlu dievaluasi: struktur market (lihat Fase 5), sesi dan likuiditas (high/low Asia, London, NY, killzone), level likuiditas (equal highs/lows, PDH/PDL sweep), deteksi liquidity sweep + reversal, order block / FVG / imbalance, filter news yang lebih pintar (skip/tunggu sekian menit), skor setup gabungan (confluence score) yang dikalibrasi dari backtest, manajemen risiko (ukuran lot dari saldo dan SL), statistik jurnal lanjutan (per setup / per sesi / per kekuatan zona, equity curve, expectancy), review pasca trade otomatis, mode replay/backtest di UI, alert harga custom, penyimpanan zona manual.
3. **Ubah** (parameter, UX, penamaan, urutan kartu).
Berikan roadmap 3 tahap (cepat 1–2 hari, menengah 1–2 minggu, besar) dengan kriteria selesai yang terukur.

## FASE 4 — PERBAIKAN (hanya setelah saya setujui laporan)

Kerjakan bug dan perubahan parameter yang saya setujui. Wajib: satu perubahan = satu commit kecil, setiap bug punya tes yang gagal dulu lalu lulus, semua tes lama tetap lulus, `npx tsc --noEmit` dan `npx eslint` pada file yang diubah bersih, verifikasi UI di preview dev server.

## FASE 5 — FITUR BARU: STRUKTUR MARKET (CHoCH, BOS, Trendline)

Saya ingin fitur **Struktur Market** di halaman Mapping. Rancang dulu (dokumen `docs/audit/05-struktur-market.md`), minta persetujuan saya, baru implementasi.

Persyaratan fungsional:
1. **Deteksi swing high/low** yang tidak repaint: berbasis fraktal (N candle kiri/kanan) **dan** ambang ATR (mis. ayunan minimal X×ATR) agar noise M5 tersaring. Parameter bisa diatur per timeframe. Swing hanya dikonfirmasi setelah candle penutup yang memenuhi syarat.
2. **Klasifikasi struktur:** HH, HL, LH, LL; tren struktur (bullish / bearish / range).
3. **BOS (Break of Structure):** penembusan swing searah tren. **CHoCH (Change of Character):** penembusan swing berlawanan tren pertama kali yang menandakan potensi pembalikan. Tentukan secara eksplisit aturan konfirmasi (**close** di luar level, bukan sekadar wick; opsi toleransi), dan bedakan **struktur internal** vs **struktur swing** (dua tingkat) bila relevan.
4. **Trendline:** otomatis (menghubungkan swing berurutan, validasi minimal 2–3 sentuhan, ditembus bila close melewati dengan toleransi ATR) dan **manual** (pengguna menambah, memindah, dan menghapus garis di chart; tersimpan per pengguna di browser, admin juga di server). Dukung garis tren naik/turun dan channel sederhana bila layak.
5. **Overlay di chart** (`chart.tsx`): label HH/HL/LH/LL, garis horizontal BOS/CHoCH dengan label, trendline; tiap layer bisa dinyalakan/dimatikan seperti layer yang ada; tidak membuat chart penuh (batasi jumlah elemen yang digambar).
6. **Integrasi ke keputusan:** struktur M15/M5 masuk sebagai faktor di Panduan Entry (mis. CHoCH di M5 di dalam zona = konfirmasi entry), Peta timeframe, dan (opsional, saklar) notifikasi Telegram "CHoCH/BOS di zona". Ukur dulu lewat backtest apakah faktor ini memperbaiki win rate/expectancy; jangan masukkan ke keputusan bila tidak terbukti.
7. **Engine murni dan teruji:** `src/lib/mapping/structure.ts` tanpa I/O, tes di `scripts/mapping-structure.test.ts` dengan kasus: tren naik bersih, CHoCH, BOS palsu oleh wick, range, swing yang tidak repaint saat candle baru masuk.
8. Tidak boleh menambah dependensi besar. Chart memakai lightweight-charts yang sudah ada (lihat pola `zone-primitive.ts`).

Keluaran desain: algoritma (pseudocode), struktur data, parameter default dan alasannya, batas performa, rencana tes, rencana UI (tata letak tombol layer, tooltip panduan sesuai pola `card-guides.ts`), risiko, dan hasil backtest awal.

## FORMAT LAPORAN AKHIR

Buat folder `docs/audit/` berisi: `00-ringkasan.md` (1 halaman: kondisi akurasi saat ini, 10 temuan terpenting, rekomendasi prioritas), `01-akurasi.md`, `02-bug.md`, `03-fitur.md`, `05-struktur-market.md`. Di `00-ringkasan.md` beri **skor keyakinan** untuk setiap kesimpulan (tinggi/sedang/rendah) dan tulis dengan jujur apa yang tidak bisa dibuktikan. Jangan membesar-besarkan: bila sebuah fitur memang belum terbukti berguna, katakan begitu.

Mulai dengan Fase 1 langkah 1 (ambil data) dan beri tahu saya batasan datanya sebelum membangun backtest.
