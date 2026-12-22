/**
 * Animation building blocks (motion library). Everything honours the operating system's "reduce motion" setting
 * through the MotionConfig in App.tsx, and stays short (under half a second) so the site feels quick, not busy.
 *
 * - PageTransition: fade-and-rise when the route changes.
 * - Reveal / RevealList + RevealItem: content slides in, list items one after another.
 * - AnimatedNumber: counts up to a new value (dashboard tiles, totals).
 * - Pop: a small bounce when a value changes (calculator figures).
 * - ProgressBar: bar that grows to its value (payment stages, cost split).
 * - BrickLoader: three courses of bricks laid one by one, the app's loading animation.
 */
import { animate, motion, useInView, useMotionValue, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

const EASE = [0.22, 1, 0.36, 1] as const

/** Fade and rise when `routeKey` changes. */
export function PageTransition({ routeKey, children }: { routeKey: string; children: ReactNode }) {
  return (
    <motion.div key={routeKey} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE }}
                className="min-h-full">
      {children}
    </motion.div>
  )
}

/** Content that slides in once, `delay` seconds after mounting. */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay, ease: EASE }}>
      {children}
    </motion.div>
  )
}

const listVariants = { hidden: {}, shown: { transition: { staggerChildren: 0.045 } } }
const itemVariants = { hidden: { opacity: 0, y: 10 }, shown: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } } }

/** Container whose RevealItem children slide in one after another. */
export function RevealList({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={className} variants={listVariants} initial="hidden" animate="shown">{children}</motion.div>
}

/** One staggered item of a RevealList. */
export function RevealItem({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={className} variants={itemVariants}>{children}</motion.div>
}

/** Number that counts from its previous value to `value`, formatted by `format`. */
export function AnimatedNumber({ value, format, duration = 0.8 }: { value: number; format: (value: number) => string; duration?: number }) {
  const reduce = useReducedMotion()
  const motionValue = useMotionValue(0)
  const [text, setText] = useState(() => format(reduce ? value : 0))
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })

  // Count to the new value (once on screen); unsubscribes on change.
  useEffect(() => {
    if (!inView) return
    if (reduce) { setText(format(value)); return }
    const controls = animate(motionValue, value, { duration, ease: EASE, onUpdate: (latest) => setText(format(latest)) })
    return () => controls.stop()
  }, [value, inView, reduce, duration, format, motionValue])
  return <span ref={ref} className="tabular-nums">{text}</span>
}

/** Small bounce whenever `watch` changes (wrap calculator figures in it). */
export function Pop({ watch, children }: { watch: unknown; children: ReactNode }) {
  return (
    <motion.span key={String(watch)} className="inline-block" initial={{ opacity: 0.35, scale: 0.94, y: 3 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                 transition={{ type: 'spring', stiffness: 420, damping: 26 }}>
      {children}
    </motion.span>
  )
}

/** Horizontal bar that grows to `percent` (0-100). */
export function ProgressBar({ percent, color = 'var(--color-brick)', height = 8, delay = 0 }: { percent: number; color?: string; height?: number; delay?: number }) {
  return (
    <div className="w-full overflow-hidden rounded-full bg-black/[.07]" style={{ height }}>
      <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }}
                  animate={{ width: `${Math.max(0, Math.min(100, percent))}%` }} transition={{ duration: 0.7, delay, ease: EASE }} />
    </div>
  )
}

/** Bricks laid course by course, on a loop: the app's loading animation. */
export function BrickLoader({ label = 'Loading…', size = 64 }: { label?: string; size?: number }) {
  const reduce = useReducedMotion()
  const bricks = [
    [2, 22], [17, 22], [-5.5, 14], [9.5, 14], [24.5, 14], [2, 6], [17, 6],
  ] as const
  return (
    <div className="flex flex-col items-center gap-2" role="status" aria-label={label}>
      <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
        <defs><clipPath id="brick-loader-clip"><rect x="0" y="0" width="32" height="32" rx="4" /></clipPath></defs>
        <g clipPath="url(#brick-loader-clip)">
          <rect width="32" height="32" fill="var(--color-mortar)" opacity="0.55" />
          {bricks.map(([x, y], index) => (
            <motion.rect key={index} x={x} y={y} width="13" height="6.5" rx="0.6" fill="var(--color-brick)"
                         initial={reduce ? false : { opacity: 0, y: y - 8 }}
                         animate={reduce ? undefined : { opacity: [0, 1, 1, 0], y: [y - 8, y, y, y] }}
                         transition={reduce ? undefined : { duration: 2.4, times: [0, 0.12, 0.85, 1], delay: index * 0.16, repeat: Infinity, repeatDelay: 0.2 }} />
          ))}
        </g>
      </svg>
      <span className="text-xs opacity-60">{label}</span>
    </div>
  )
}
