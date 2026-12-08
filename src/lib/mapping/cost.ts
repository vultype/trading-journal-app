// Biaya tambahan per trade (komisi / slippage) dalam dolar harga XAU/USD,
// di luar spread live dari biquote. Diatur lewat NEXT_PUBLIC_MAPPING_COST_POINTS.
const configured = process.env.NEXT_PUBLIC_MAPPING_COST_POINTS
const parsed = Number(configured)
export const mappingCost = configured?.trim() && Number.isFinite(parsed) && parsed >= 0 ? parsed : null
