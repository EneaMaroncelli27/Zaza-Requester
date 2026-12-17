import { useCallback, useEffect, useState } from 'react'

const STORAGE_KEY = 'zr:sidebar-width'
const DEFAULT = 256
const MIN = 200

// Upper bound: up to the window's center, so it can be widened "towards the middle".
const maxWidth = (): number => Math.max(MIN, Math.floor(window.innerWidth / 2))
const clamp = (n: number): number => Math.min(maxWidth(), Math.max(MIN, n))

function load(): number {
  const n = Number(localStorage.getItem(STORAGE_KEY))
  return Number.isFinite(n) && n > 0 ? clamp(n) : DEFAULT
}

/** Horizontal drag-to-resize for the sidebar. Persists to localStorage. */
export function useResizableSidebar() {
  const [width, setWidth] = useState<number>(load)
  const [dragging, setDragging] = useState(false)

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setDragging(true)
  }, [])

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => setWidth(clamp(e.clientX))
    const onUp = () => {
      setDragging(false)
      setWidth((w) => {
        localStorage.setItem(STORAGE_KEY, String(w))
        return w
      })
    }
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [dragging])

  // Keep within bounds if the window shrinks.
  useEffect(() => {
    const onResize = () => setWidth((w) => clamp(w))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return { width, dragging, onMouseDown }
}
