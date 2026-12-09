// Panduan singkat per kartu: tampil sebagai tooltip dari ikon kecil di pojok kartu.
export type CardGuide = { what: string; read: string[]; use: string[] }

export const GUIDES = {
  summary: {
    what: 'Kesimpulan satu pandang untuk scalping: arah, cara, dan apa yang harus dilakukan sekarang.',
    read: [
      'Label kiri atas (FOKUS BUY / SELL / TUNGGU / HATI-HATI) = sikap utama saat ini.',
      'Judul + kalimat di bawahnya = tindakan konkret dan zona yang ditunggu.',
      'Jarum = arah gabungan: bias hari ini 50%, kondisi M15 30%, M5/M1 20%.',
      'Tangga 1-2-3 = Arah (bias hari ini) → Cara (M15) → Timing (M5/M1).',
    ],
    use: [
      'Ikuti sikap utama; jangan entry melawan bias hari ini kecuali scalp tipis.',
      'Saat TUNGGU / HATI-HATI: pasang alert di zona, jangan buka posisi.',
      'Buka "Kenapa kesimpulan ini?" untuk melihat alasan terukurnya.',
    ],
  },
  levels: {
    what: 'Level harga harian yang sering menahan atau memantulkan harga.',
    read: [
      'Posisi tiap level sesuai skala harga: di atas harga = resisten, di bawah = support.',
      'Titik putih = level terdekat. Pita abu-abu = rentang hari ini.',
      'Pivot hanya 1 dari 4 faktor bias hari ini — bukan arah sendirian.',
    ],
    use: [
      'Pakai resisten/support terdekat sebagai target (TP) atau area waspada.',
      'Jangan entry tepat di bawah resisten (buy) atau di atas support (sell).',
      'Klik level untuk arti dan cara memakainya.',
    ],
  },
  timeframes: {
    what: 'Peta arah 7 timeframe (D1 → M1) dibanding bias hari ini.',
    read: [
      'Rantai kotak atas: arah tiap TF. Garis pemisah = kelompok Arah / Zona / Timing.',
      'Grafik mini = 30 candle terakhir; putus-putus biru = rata-rata 20 candle.',
      'Batang kekuatan 1–4 = seberapa curam arahnya. "vs rata-rata" = jarak harga ke EMA20.',
      'Kolom kanan: Searah / Melawan bias hari ini.',
    ],
    use: [
      'Makin banyak "Searah", makin layak setup utama.',
      'M5/M1 melawan bias = pullback: tunggu berbalik di zona, jangan lawan arah besar.',
      'Klik baris untuk cara memakai timeframe itu.',
    ],
  },
  chart: {
    what: 'Chart dengan zona supply/demand, range sideways, level harian, dan garis rencana trade.',
    read: [
      'Kotak hijau = demand (calon buy), merah = supply (calon sell). Penuh = segar, putus-putus = sudah diuji.',
      'Biru putus-putus = range sideways M15.',
      'Garis Entry / SL / TP: tebal saat harga sudah di area, putus-putus bila masih rencana.',
    ],
    use: [
      'Cari zona M15/M30, lalu turun ke M5/M1 untuk timing.',
      'Matikan layer yang tidak perlu agar chart bersih.',
      'Klik kotak zona untuk melihat detailnya.',
    ],
  },
  watch: {
    what: 'Zona yang sedang dipantau oleh panduan entry beserta perannya.',
    read: [
      'Peran: zona buy/sell setup utama, atau hambatan/target di arah sebaliknya.',
      'Bar = seberapa dekat harga ke zona (penuh = harga di dalam zona).',
      '"Batal bila close…" = level yang membatalkan zona.',
    ],
    use: [
      'Pasang alert harga di batas zona lalu tunggu.',
      'Klik kartu zona untuk menyorotnya di chart.',
    ],
  },
  zones: {
    what: 'Daftar zona supply & demand terdekat dari M15 dan M30.',
    read: [
      'Supply di atas harga (calon sell), demand di bawah (calon buy).',
      'Kuat / Sedang / Lemah dari: belum disentuh, kencang ditinggalkan, tebal, umur.',
      '"+M30" = zona timeframe lain menumpuk (konfluensi).',
    ],
    use: [
      'Utamakan zona Kuat dan segar searah bias hari ini.',
      'Zona adalah area menunggu reaksi, bukan sinyal entry otomatis.',
    ],
  },
  guide: {
    what: 'Checklist 7 langkah + tiket trade (entry, SL, TP, lot).',
    read: [
      '3 fase: Konteks (boleh trading & arah) → Lokasi (harga di tempat benar) → Pemicu (timing).',
      'Hijau = terpenuhi, kuning = hati-hati, abu = menunggu, merah = berhenti.',
      'Tangga harga di tiket: TP, area entry, harga sekarang, SL sesuai skala.',
      'Tab Scalp tipis muncul saat harga di zona di luar setup utama (boleh melawan bias).',
    ],
    use: [
      'Entry hanya saat semua fase hijau/kuning.',
      'Klik nomor langkah untuk detail dan cara memeriksanya.',
      'Hitung lot dari kalkulator; scalp lawan bias pakai risiko lebih kecil.',
    ],
  },
  regime: {
    what: 'Kondisi market M15: bullish, bearish, sideways, atau transisi (condong naik / turun / netral).',
    read: [
      'Tiap baris = satu status. Bar horizontal = kapan dan berapa lama status itu terjadi; kanan = paling baru.',
      'Bar bergaris putih = status sekarang. Angka kanan = total lama status itu dalam 12 jam.',
      'Transisi bullish/bearish = belum trending, tapi rata-rata 20 candle condong naik/turun.',
      'Kekuatan tren: ≥ 60 masuk trending, < 45 tren melemah, < 35 sideways.',
    ],
    use: [
      'Bullish/Bearish → ikut tren saat pullback. Sideways → main di tepi range.',
      'Transisi bullish → utamakan buy di demand; transisi bearish → utamakan sell di supply. Jangan kejar.',
      'Bar sering pindah baris = market tidak stabil: kecilkan lot atau tunggu.',
    ],
  },
  fomo: {
    what: 'Seberapa jauh harga sudah lari — risiko masuk di ujung gerakan.',
    read: [
      'Jarum kiri = aman, kanan = jangan kejar. Dinilai terpisah untuk BUY dan SELL.',
      'Faktor: jarak dari rata-rata, posisi di range, kecepatan candle terakhir.',
    ],
    use: [
      '"Jangan kejar" → tunggu pullback ke zona, jangan masuk market.',
      '"Aman" → entry dekat zona masih wajar.',
    ],
  },
  daily: {
    what: 'Ruang gerak harian: sudah berapa jauh harga bergerak dibanding rata-rata (ADR).',
    read: [
      '% terpakai = gerak hari ini ÷ rata-rata gerak harian.',
      'Proyeksi atas/bawah = batas wajar bila hari ini bergerak sebesar rata-rata.',
      'Grafik batang = rentang tiap hari; garis putus-putus = ADR.',
    ],
    use: [
      '< 50%: target jauh masih realistis. > 80%: pakai target pendek, waspada pembalikan.',
      'Jangan pasang TP melewati proyeksi atas/bawah.',
      'Ganti periode 5/10/20 hari untuk melihat rata-rata pendek vs panjang.',
    ],
  },
  alerts: {
    what: 'Status dan log notifikasi Telegram, plus tombol kirim demo.',
    read: [
      'Status cron: hijau = cron memanggil dalam 12 menit terakhir.',
      'Log: centang = terkirim, silang = gagal (klik untuk isi pesan & error).',
    ],
    use: [
      'Klik tombol demo untuk mengecek format pesan di Telegram.',
      'Bila cron tidak terdeteksi, cek cron eksternal dan tabel Supabase.',
    ],
  },
} satisfies Record<string, CardGuide>

export type GuideKey = keyof typeof GUIDES
