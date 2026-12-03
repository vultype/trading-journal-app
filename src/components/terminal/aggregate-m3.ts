type Bar = { t: number; o: number; h: number; l: number; c: number }

export function aggregateM3(rows: Bar[], now = Date.now()): Bar[] {
  const minutes = new Map<number, Bar>()
  for (const bar of rows) {
    if (bar && [bar.t, bar.o, bar.h, bar.l, bar.c].every(Number.isFinite) &&
        bar.t % 60_000 === 0 && bar.l > 0 &&
        bar.l <= Math.min(bar.o, bar.c) && bar.h >= Math.max(bar.o, bar.c)) {
      minutes.set(bar.t, bar)
    }
  }
  const result: Bar[] = []
  for (const t of [...minutes.keys()].sort((a, b) => a - b)) {
    if (t % 180_000 !== 0 || t + 180_000 > now) continue
    const first = minutes.get(t)!
    const second = minutes.get(t + 60_000)
    const third = minutes.get(t + 120_000)
    if (!second || !third) continue
    result.push({
      t, o: first.o, h: Math.max(first.h, second.h, third.h),
      l: Math.min(first.l, second.l, third.l), c: third.c,
    })
  }
  return result
}
