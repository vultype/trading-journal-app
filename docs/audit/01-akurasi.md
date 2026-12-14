# Akurasi engine — hasil backtest

14 Desember 2026. Harness: `scripts/backtest/`. Jalankan dengan:

```
node --no-warnings --import ./scripts/lib/register-ts.mjs scripts/backtest/run.ts [--m5] [--refresh]
```

## Cara ukurnya, dan kenapa hasilnya boleh dipercaya

Replay memutar `buildMappingModel` satu candle M5 demi satu candle — 12.981 langkah,
sama dengan cron 5 menit. Pada setiap langkah engine hanya menerima candle yang sudah
dibuka saat itu, dibatasi 150 per timeframe seperti API produksi. Sinyal yang lolos
cooldown 1 jam dinilai dengan `evaluateJournalEntry` — **fungsi yang sama** dengan
jurnal live, jadi yang diukur adalah aturan yang benar-benar dipakai, bukan tiruan.

Biaya 3 pip (spread emas ~2–3 pip + slippage) dipotong dari **setiap** trade.

### Batasan data — baca ini sebelum percaya angkanya

| | |
|---|---|
| Sumber | Yahoo Finance **GC=F** (futures emas COMEX), bukan XAU/USD spot biquote |
| Periode | 4 Okt – 14 Des 2026 (71 hari, 13.381 candle M5) |
| Kenapa bukan biquote | biquote hanya menyimpan ~190 candle M15 (4 hari) dan tidak menerima rentang tanggal |

Konsekuensinya:
1. **Futures ≠ spot.** Bergerak hampir 1:1 dalam dolar dan hampir semua ukuran engine
   relatif terhadap ATR, jadi kalibrasi parameter tetap berarti. Tapi **level harian
   dan pivot tidak bisa dipercaya** dari sumber ini (batas sesi futures berbeda).
2. **71 hari itu pendek.** Satu musim pasar, bukan sampel semua kondisi.
3. **Periode ini emas turun 4.446 pip** — tren satu arah yang kuat. Inilah alasan
   uji kontrol di bawah jadi wajib.

## Uji kontrol — bagian terpenting

Harapan positif saja tidak membuktikan apa-apa: di pasar yang sedang tren, **setiap**
sistem dengan target 2R akan terlihat bagus. Jadi setiap kontrol memakai arah dan
risk:reward yang sama persis, lalu membuang satu bahan sinyal.

Setelan bawaan (zona M5 mati), 843 trade:

| Kontrol | Menang | Harapan | PF | Arti |
|---|---|---|---|---|
| **Sinyal asli** | 54% | **+12,5 pip** | 1,45 | — |
| Arah sama, waktu acak (3 seed) | 47–48% | **+0,9 … +2,0 pip** | 1,03–1,06 | level zonanya dibuang |
| Arah & waktu acak | 47% | +1,2 pip | 1,04 | semua dibuang |
| Arah dibalik | 40% | −7,1 pip | 0,80 | uji kebocoran harness |
| Ditunda 2 jam | 46% | −2,0 pip | 0,94 | masuk telat |
| Ditunda 6 jam | 49% | +2,2 pip | 1,07 | masuk jauh telat |
| Ditunda 24 jam | 50% | +2,0 pip | 1,07 | — |

**Kesimpulan: keunggulan nyata sinyal zona = +12,5 − 1,6 = +10,9 pip per trade.**

Tiga hal yang dibuktikan tabel ini:
1. **Zona benar-benar bekerja.** Arah dan bentuk target yang sama, waktu diacak →
   harapan runtuh ke nol. Jadi yang menghasilkan bukan arah atau bentuk R:R, tapi
   **level zonanya**.
2. **Bukan cuma ikut tren.** Campuran sinyal 51% SELL / 49% BUY — hampir seimbang,
   padahal periodenya turun kuat. Keunggulannya bukan "kebetulan lagi short".
3. **Tidak ada kebocoran masa depan.** Arah dibalik memberi −7,1 pip. Kalau harness
   bocor, kedua arah akan sama-sama untung.

Temuan keempat, yang paling berguna untuk cara kerjamu:
**keunggulan itu habis dalam 2 jam.** Masuk 2 jam setelah sentuhan justru −2,0 pip.
Sentuhan zona adalah sinyal berumur pendek — kalau ketinggalan, jangan dikejar.

> Catatan metode: versi pertama kontrol "ditunda" hanya menggeser jamnya tapi tetap
> memasang order di harga zona semula. Itu bukan kontrol — sinyalnya tidak terbuang,
> dan hasilnya terlihat sama baiknya dengan sinyal asli, yang sempat membuat saya
> menyimpulkan sebaliknya. Kontrol sekarang memindahkan harga masuknya juga.

## Hasil per kelompok

Semua angka sesudah biaya 3 pip, setelan bawaan.

### Kekuatan zona — skor kekuatannya berguna

| | n | Menang | Harapan | Paruh 1 | Paruh 2 |
|---|---|---|---|---|---|
| Kuat | 352 | 57% | **+16,9 pip** | +17,7 | +16,2 |
| Sedang | 429 | 53% | +9,9 pip | +9,7 | +10,2 |
| Lemah | 62 | 48% | +5,7 pip | −3,5 | +12,3 ← tidak konsisten |

Kuat > Sedang konsisten di kedua paruh periode. "Lemah" sampelnya terlalu kecil (62)
dan berlawanan arah antar paruh — jangan disimpulkan.

### Status zona — temuan paling stabil

| | n | Menang | Harapan | Paruh 1 | Paruh 2 |
|---|---|---|---|---|---|
| **Segar (belum diuji)** | 355 | 57% | **+18,9 pip** | +17,6 | +20,3 |
| Sudah diuji | 488 | 52% | +7,9 pip | +8,1 | +7,7 |

Selisihnya 11 pip, konsisten di kedua paruh. **Ini sinyal penyaring terkuat yang
ditemukan.** Zona yang sudah pernah disentuh jauh lebih lemah.

### Sesi (WIB)

| | n | Menang | Harapan | Paruh 1 | Paruh 2 |
|---|---|---|---|---|---|
| **London (14–19)** | 134 | 64% | **+22,5 pip** | +17,6 | +28,2 |
| New York (19–23) | 219 | 56% | +17,2 pip | +16,2 | +18,1 |
| Asia (06–14) | 342 | 52% | +9,6 pip | +7,9 | +11,8 |
| Luar sesi (23–06) | 148 | 47% | +3,4 pip | +12,0 | −6,6 ← tidak konsisten |

London paling bagus di kedua paruh. "Luar sesi" berbalik tanda antar paruh dan
drawdown-nya terburuk (−1.514 pip) — hindari, tapi bukan karena terbukti rugi,
melainkan karena tidak terbukti apa-apa.

### Bias harian — tidak berguna sebagai penyaring

| | n | Menang | Harapan |
|---|---|---|---|
| Searah bias | 559 | 55% | +13,4 pip |
| Lawan bias | 284 | 54% | +10,8 pip |

Selisih 2,6 pip, konsisten kecil di kedua paruh, dan CI-nya tumpang tindih lebar.
**Menyaring sinyal dengan bias harian hampir tidak menambah apa-apa**, padahal
sekarang label "lawan bias" dipakai menakut-nakuti di notifikasi.

Diuji langsung terhadap pergerakan harga ke depan, hasilnya lebih buruk lagi:

| \|skor\| | n | Benar 4 jam | Benar 8 jam | Gerak rata-rata 8 jam |
|---|---|---|---|---|
| 2 | 716 | **44%** | **41%** | **−49,0 pip** |
| 3 | 579 | 56% | 60% | +64,2 pip |
| 4 | 653 | 52% | 54% | +9,7 pip |
| 5 | 273 | 57% | 51% | −48,5 pip |
| 6+ | 909 | 60% | 58% | +84,8 pip |

**Skor 2 lebih buruk dari lemparan koin** — 41% benar, dan rata-rata harga bergerak
49 pip MELAWAN bias. Ambang arah sekarang `|skor| >= 2`, artinya sinyal arah yang
paling lemah justru menyesatkan. Polanya juga tidak monoton (5 lebih buruk dari 3),
jadi skornya bukan ukuran keyakinan yang bersih.

*(CI di tabel ini terlalu sempit: tiap candle M15 dihitung, jadi sampelnya tumpang tindih.)*

### Regime

| | n | Menang | Harapan |
|---|---|---|---|
| bullish | 114 | 56% | +19,9 pip |
| sideways | 416 | 57% | +13,9 pip |
| transition | 223 | 51% | +9,8 pip |
| bearish | 90 | 47% | +3,6 pip |

Ketahanan regime: 302 pergantian dalam 4.338 candle M15. Hanya 1% run yang lebih
pendek dari 30 menit — **labelnya tidak berkedip**, parameter `confirm: 3` bekerja.
Tapi `transition` adalah state tersering (138 run, rata-rata hanya 2,3 jam) dan
expectancy-nya paling rendah di antara state yang jelas.

## Zona M5 — fitur terbaikmu

Dengan `--m5` (1.401 sinyal):

| Timeframe zona | n | Menang | Harapan | PF |
|---|---|---|---|---|
| **M5 (bersarang di M15/M30)** | 789 | **69%** | **+25,9 pip** | 3,56 |
| M15 | 301 | 55% | +13,1 pip | 1,56 |
| M30 | 311 | 52% | +8,7 pip | 1,26 |

Keunggulan nyata di atas kontrol: **+17,8 pip per trade** (vs +10,9 tanpa zona M5).

Syarat konfluensi — zona M5 hanya memicu bila bersarang di dalam zona M15/M30 yang
searah — ternyata penyaring yang sangat kuat. Lebar zona M5 median 27,7 pip dengan
risiko stop median 31,7 pip, jadi geometrinya sehat, bukan scalping sempit.

**Tapi**: frekuensinya naik dari 12 ke 20 notifikasi per hari kalender. Dan
drawdown −186 pip yang tertulis di baris M5 itu menyesatkan — dihitung hanya dari
urutan trade M5, padahal kamu juga mengambil trade M15/M30 di antaranya.

**Rekomendasi: nyalakan zona M5.** Ini satu-satunya fitur yang keunggulannya naik
jelas di kedua ukuran.

## Sapuan parameter stop/target

Sinyal sama persis, hanya rencananya yang diubah:

| Varian | Menang | Harapan | PF |
|---|---|---|---|
| Produksi (SL 0,1·ATR, TP1 1R + TP2) | 54% | +12,5 pip | 1,45 |
| SL 0,25·ATR, TP 1R/2R | 54% | +15,1 pip | 1,46 |
| **SL 0,5·ATR, TP 1R/2R** | 54% | **+17,8 pip** | 1,41 |
| SL 1,0·ATR, TP 1R/2R | 50% | +15,6 pip | 1,24 |
| SL 0,1·ATR, TP 1R/1R | 52% | +2,4 pip | 1,05 |
| SL 0,5·ATR, TP 1,5R/3R | 44% | +18,9 pip | 1,36 |

Dua hal yang jelas:
1. **Stop produksi terlalu rapat.** Jarak `0,1·ATR` di luar distal menaikkan harapan
   5 pip bila dilonggarkan ke `0,5·ATR`. Dikuatkan data MAE: gerak melawan median
   −36 pip, dan 25% terburuk −80 pip — banyak trade benar yang kena stop dulu.
2. **Membuang TP2 menghancurkan sistemnya.** Varian 1R/1R jatuh ke +2,4 pip. Seluruh
   keunggulan ada di ekor — TP2 kena 282 kali dari 843.

PF tertinggi tetap di `0,25·ATR`; harapan tertinggi di `0,5·ATR` dengan PF sedikit
lebih rendah. Keduanya lebih baik dari sekarang.

## Rekomendasi, diurut dampaknya

| # | Tindakan | Dasar | Keyakinan |
|---|---|---|---|
| 1 | **Nyalakan zona M5** | +17,8 vs +10,9 pip keunggulan nyata | Tinggi |
| 2 | **Longgarkan stop ke 0,25–0,5·ATR** | +15,1 … +17,8 vs +12,5 pip | Tinggi |
| 3 | **Naikkan ambang bias dari \|skor\| 2 ke 3** | Skor 2 hanya 41% benar, −49 pip | Tinggi |
| 4 | **Tandai zona "segar" di notifikasi** | +18,9 vs +7,9 pip | Tinggi |
| 5 | Turunkan prioritas sinyal "Luar sesi" (23–06 WIB) | +3,4 pip, tidak konsisten | Sedang |
| 6 | Berhenti memakai "lawan bias" sebagai peringatan keras | selisihnya cuma 2,6 pip | Sedang |
| 7 | Pertahankan TP2 apa adanya | membuangnya → +2,4 pip | Tinggi |

Belum ada yang saya terapkan — semuanya mengubah perilaku notifikasi live, dan itu
keputusanmu.

## Yang masih belum terjawab

1. **71 hari, satu musim pasar.** Semua angka di atas bisa berbeda di pasar yang
   berbeda karakternya. Ulangi tiap beberapa bulan dengan data baru.
2. **Futures, bukan spot.** Level harian dan pivot belum teruji sama sekali.
3. **Struktur market (CHoCH/BOS) belum diuji.** Harness-nya sudah ada; mengukurnya
   tinggal menambah kolom "ada CHoCH searah dalam N candle terakhir" ke tiap sinyal.
4. **Panduan Entry (`entryGuide`) belum diuji** — backtest menilai sentuhan zona
   mentah, sementara checklist entry M1/M5 bisa menyaring lebih jauh.
5. **Sampelnya tumpang tindih sebagian.** Rata-rata 0,3 trade terbuka bersamaan
   (maksimum 6), jadi CI 95% di laporan agak terlalu optimis.
