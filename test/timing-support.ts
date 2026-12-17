/**
 * The cost of one large run over the cost of `factor` small runs, which do the same total work when the cost is
 * linear: about 1 for linear work and about `factor` for quadratic work. Both sides run for a similar time and
 * alternate, so a busy machine slows them alike; the fastest round of each counts.
 */
export function growth(small: () => void, large: () => void, factor: number, rounds = 9): number {
  const time = (run: () => void): number => {
    const start = performance.now()
    run()
    return performance.now() - start
  }
  large()
  let fastSmall = Infinity
  let fastLarge = Infinity
  for (let round = 0; round < rounds; round++) {
    fastSmall = Math.min(
      fastSmall,
      time(() => {
        for (let i = 0; i < factor; i++) small()
      }),
    )
    fastLarge = Math.min(fastLarge, time(large))
  }
  return fastLarge / Math.max(fastSmall, 0.05)
}
