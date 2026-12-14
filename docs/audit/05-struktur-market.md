# Struktur Market — CHoCH, BOS, Trendline

Status: **terpasang**. Engine `src/lib/mapping/structure.ts`, overlay chart
`structure-primitive.ts`, kartu `structure-card.tsx`. 11 tes di
`scripts/mapping-structure.test.ts`.

## Keputusan penting: belum masuk ke keputusan entry

Fitur ini **hanya menampilkan informasi**. Struktur tidak ikut menentukan arah,
tidak mengubah Panduan Entry, dan tidak memicu notifikasi Telegram.

Alasannya ada di prompt audit itu sendiri: *"Ukur dulu lewat backtest apakah
faktor ini memperbaiki win rate/expectancy; jangan masukkan ke keputusan bila
tidak terbukti."* Backtest itu belum dijalankan. Memasukkan CHoCH ke dalam
checklist entry sekarang berarti menambah satu syarat yang terdengar canggih
tanpa bukti bahwa ia menambah uang — persis kesalahan yang ingin dihindari.

Yang perlu diukur sebelum diintegrasikan:
1. Setelah CHoCH di M5 **di dalam** zona M15/M30 searah bias — berapa win rate
   dan expectancy dibanding sentuhan zona biasa?
2. Berapa persen CHoCH yang langsung dibatalkan (CHoCH balik arah dalam ≤ 5 candle)?
3. Apakah BOS searah bias memperbaiki hasil, atau justru menandakan entry terlambat?

Kalau (1) jelas lebih baik, barulah tambahkan satu langkah di `entryGuide` dan
satu saklar notifikasi "CHoCH/BOS di zona".

## Algoritma

### 1. Swing (tanpa repaint)

Dua lapis penyaringan:

```
fraktal(side)      : candle i jadi calon swing high bila tak ada high LEBIH TINGGI
                     dalam `side` candle kiri/kanan.
                     Equal highs: kemunculan PERTAMA yang menang (penting di XAU).
zigzag(minAtr)     : swing harus bergantian high → low → high.
                     Dua fraktal sejenis berurutan → ambil yang paling ekstrem.
                     Ganti arah hanya bila |harga − swing lawan| ≥ minAtr × ATR.
```

Swing baru "ada" setelah candle ke-`side` di kanannya tertutup
(`confirmedAt = bars[index + side].t`). Inilah jaminan tanpa repaint, dan ada
tesnya: swing yang sudah terkonfirmasi di data pendek harus tetap sama persis
setelah candle baru masuk.

### 2. Label

Dibanding swing **sejenis** sebelumnya: HH, HL, LH, LL.

### 3. BOS dan CHoCH

Candle diputar ulang satu per satu. Pada setiap candle hanya swing yang sudah
terkonfirmasi pada saat itu yang dipakai.

```
close > swingHigh + tol  →  trend bearish ? CHoCH : BOS   → trend = bullish
close < swingLow  − tol  →  trend bullish ? CHoCH : BOS   → trend = bearish
```

- Dinilai dari **close**, bukan wick. Wick yang melewati level adalah sapuan
  likuiditas, dan ada tes khusus untuk ini.
- Level yang sudah ditembus langsung dibuang; event berikutnya menunggu swing baru.
- Tren awal `range`, jadi penembusan pertama selalu BOS, bukan CHoCH palsu.

### 4. Trendline otomatis

Pasangan swing sejenis (support dari swing low, resistance dari swing high),
hanya yang arahnya klasik: support menanjak, resistance menurun.

- **Batal** bila ada close menembus garis di antara kedua titik jangkar.
- **Patah** bila ada close menembus sesudahnya; disimpan sampai 12 candle lalu dibuang.
- **Sentuhan** = candle yang low/high-nya dalam toleransi garis; minimal 2.
- Dipilih yang sentuhannya terbanyak, seri → jangkar paling baru. Maksimal 1
  support + 1 resistance supaya chart tidak penuh.

### 5. Trendline manual

Klik "+ Garis manual", lalu klik dua titik di chart. Waktu klik **dipaskan ke
candle terdekat** supaya garis menempel ke candle dan selalu berada dalam
rentang data. Disimpan per timeframe di `localStorage` (`mapping-trendlines`).

## Parameter

| TF | side | minAtr | tolAtr | Alasan |
|---|---|---|---|---|
| M1 | 3 | 1,0 | 0,05 | paling berisik |
| M5 | 3 | 0,8 | 0,05 | berisik, butuh ayunan besar |
| M15 / M30 | 2 | 0,6 | 0,05 | timeframe zona |
| H1 | 2 | 0,5 | 0,05 | sudah bersih |
| H4 / D1 | 2 | 0,5 | 0,05 | sudah bersih |

Angka ini **belum dikalibrasi** dari data. Dipilih supaya hasilnya terbaca di
chart, bukan karena terbukti optimal. Ini kandidat pertama untuk backtest.

## Tampilan

- **Chart** — dua layer terpisah: "Struktur (BOS/CHoCH)" dan "Trendline".
  Dibatasi 10 swing + 5 event terakhir supaya chart tetap terbaca. Warna: hijau
  HH/HL, merah LH/LL, kuning CHoCH, ungu garis manual. Garis diperpanjang ke
  tepi kanan; yang patah digambar putus-putus.
- **Kartu "Struktur market · <TF>"** — mengikuti timeframe chart. Berisi tren
  struktur, event terakhir + artinya, dua level pemicu berikutnya beserta
  jaraknya dalam pips, 4 swing terakhir, ringkasan trendline otomatis, dan
  pengelolaan garis manual.

## Batasan yang diketahui

1. Hanya **satu tingkat struktur**. Struktur internal vs swing (dua tingkat)
   belum ada; untuk itu perlu dua pasang parameter per timeframe.
2. Parameter belum dikalibrasi (lihat di atas).
3. Trendline manual ada di `localStorage`, jadi **tidak ikut pindah antar
   perangkat**. Penyimpanan di server bisa ditambahkan dengan pola yang sama
   seperti saklar zona M5 bila diperlukan.
4. Trendline otomatis hanya mengenal garis lurus klasik, bukan channel.
5. `trend.ts` masih memakai `swingPoints` lama dari `core.ts` (lihat BUG-07),
   sehingga definisi swing di Peta timeframe berbeda dari kartu ini. Sebaiknya
   disatukan.
