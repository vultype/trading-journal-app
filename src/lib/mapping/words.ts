// Bahasa tampilan: jarak harga ditulis dalam dolar + pips (bukan kelipatan ATR)
// supaya langsung terbaca. XAU/USD: $0,10 = 1 pip.
// Semua jarak harga ditampilkan dalam pips (XAU/USD: $0,10 = 1 pip), bukan dolar.
// Nama usd/move/signedUsd dipertahankan agar pemanggil lama tetap jalan.
export const usd = (value: number) => pipsText(value)
export const move = (value: number) => pipsText(value)
export const signedUsd = (value: number) => `${value >= 0 ? '+' : '−'}${pipsText(value)}`

/** Dolar → pips XAU/USD ($0,10 = 1 pip), dibulatkan. */
export const toPips = (value: number) => Math.round(Math.abs(value) * 10)
export const pipsText = (value: number) => `${new Intl.NumberFormat('id-ID').format(toPips(value))} pips`

export type VolLevel = 'Rendah' | 'Normal' | 'Tinggi'
/** Volatilitas = gerak candle terbaru (ATR 7) dibanding kebiasaannya (ATR 40). Ambang sama dengan dashboard utama. */
export const volLevel = (ratio: number): VolLevel => ratio < 0.75 ? 'Rendah' : ratio <= 1.4 ? 'Normal' : 'Tinggi'
