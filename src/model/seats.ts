import { t } from '../i18n'
import type { Project } from './projectTypes'

// [impl->req~llm-470~1]
// [impl->req~llm-650~1]
/**
 * The seat id the AI writes into, or `null` when there is none. Always the
 * last configured seat (`String(project.reviewers)`) — never a separately
 * stored id — so there is nothing to merge-conflict over which number it is.
 *
 * Effective only when AI is actually usable on this project: `aiEnabled` and
 * `aiSeat` both on and at least 2 reviewers configured. A screening project
 * qualifies too: the AI's include/exclude proposals go into that seat.
 */
export function aiSeatId(project: Pick<Project, 'aiSeat' | 'aiEnabled' | 'reviewers' | 'screening'>): string | null {
  if (!project.aiSeat || !project.aiEnabled || project.reviewers < 2) return null
  return String(project.reviewers)
}

// [impl->req~dat-40~1]
// [impl->req~llm-470~1]
/**
 * The display label for a reviewer seat: "Consolidation" for that seat, "AI
 * (Reviewer N)" for the seat `aiSeatId` names, else the plain "Reviewer N".
 * The one place every "Reviewer N" label in the UI goes through, so the AI
 * seat is never accidentally shown as an ordinary human reviewer.
 */
export function seatLabel(
  project: Pick<Project, 'aiSeat' | 'aiEnabled' | 'reviewers' | 'screening'>,
  seatId: string,
): string {
  if (seatId === 'consolidation') return t('store.seat.consolidation')
  return seatId === aiSeatId(project)
    ? t('store.seat.ai', { seat: seatId })
    : t('store.seat.reviewer', { seat: seatId })
}
