// Bahasa tampilan: jarak harga ditulis dalam dolar + pips (bukan kelipatan ATR)
// supaya langsung terbaca. XAU/USD: $0,10 = 1 pip.
import { formatXauPips } from '../xau-pips'

export const usd = (value: number) => `$${Math.abs(value).toFixed(2)}`
/** "$4.20 (42 pips)" */
export const move = (value: number) => `${usd(value)} (${formatXauPips(Math.abs(value))})`
/** "+$4.20" / "−$4.20" */
export const signedUsd = (value: number) => `${value >= 0 ? '+' : '−'}${usd(value)}`
