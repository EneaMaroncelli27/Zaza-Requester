export interface Debounced {
  (): void
  /** Run a pending call right now (no-op if nothing is pending). */
  flush: () => void
}

/** Trailing-edge debounce for a no-argument callback; the callback reads fresh state itself. */
export function debounce(fn: () => void, ms: number): Debounced {
  let timer: ReturnType<typeof setTimeout> | null = null
  const run = (): void => {
    timer = null
    fn()
  }
  const d = (() => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(run, ms)
  }) as Debounced
  d.flush = () => {
    if (!timer) return
    clearTimeout(timer)
    run()
  }
  return d
}
