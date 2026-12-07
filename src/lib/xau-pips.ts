// Datalitiq convention for XAU/USD: a $0.10 price move is one pip.
export const xauToPips = (distance: number) => distance * 10
export const xauFromPips = (pips: number) => pips / 10

const pipFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
export const formatXauPips = (distance: number) => `${pipFormat.format(xauToPips(distance))} pips`
