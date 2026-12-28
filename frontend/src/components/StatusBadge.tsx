import { FC, ReactNode } from 'react'
import type { StatusTone } from '../types'

interface StatusBadgeProps {
  /** The meaning, not the look: see the tone table in docs/DIZAJN-RENDSZER.md. */
  tone: StatusTone
  children: ReactNode
}

const StatusBadge: FC<StatusBadgeProps> = ({ tone, children }) => (
  <span className={`app-status app-tone--${tone}`}>{children}</span>
)

export default StatusBadge
