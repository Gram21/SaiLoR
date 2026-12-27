import { currentFinished, currentTree } from '../state/store'
import { hasAnnotations } from './annotations'
import { completeness, type Completeness } from './completeness'
import { annotationStateFor, completenessApplies, type AnnotationState } from './annotationState'
import { readyToConsolidate } from '../consolidate/readiness'
import { screeningStatus, type ScreeningStatus } from '../screening/status'
import type { Paper, Project } from './project'

/**
 * The completeness numbers behind a paper's dot fill, or `null` where it does
 * not apply — see `completenessApplies`. Exported standalone so it is
 * unit-testable without rendering the list.
 */
export function paperCompleteness(
  project: Project,
  paper: Paper,
  currentReviewer: string | null,
): Completeness | null {
  if (!completenessApplies(project)) return null
  return completeness(project.schema, currentTree(project, currentReviewer, paper))
}

// [impl->req~lst-30~1]
/**
 * A paper's annotation state for the active seat — the dot's color, what the
 * filter dropdown matches, and what the counter counts. `null` where
 * completeness does not apply (a screening project).
 *
 * Always derived, never stored: only the reviewer's tick is persisted, so
 * emptying a field on a finished paper re-evaluates the mark by itself
 * (becomes `flagged`), and refilling it restores `finished`.
 */
export function paperAnnotationState(
  project: Project,
  paper: Paper,
  currentReviewer: string | null,
): AnnotationState | null {
  return annotationStateFor(
    project.schema,
    currentTree(project, currentReviewer, paper),
    currentFinished(project, currentReviewer, paper) === true,
    completenessApplies(project),
    project.finishCheckbox,
  )
}

/** Shorthand for "green in the list": declared finished *and* still complete
 *  — a sign-off does not survive the data it was about going away. */
export function paperIsFinished(
  project: Project,
  paper: Paper,
  currentReviewer: string | null,
): boolean {
  return paperAnnotationState(project, paper, currentReviewer) === 'finished'
}

/**
 * Whether a paper reads as "done" for a seat:
 *  - single/numbered reviewer or multi-reviewer-nobody-picked: `hasAnnotations`
 *    over the seat's own tree.
 *  - Consolidation: `readyToConsolidate` (every reviewer has recorded
 *    something), not "has the consolidated tree got content" — that tree gets
 *    auto-filled by `adoptUnanimousValues` just from opening the paper, so it
 *    can't answer readiness. Same rule `Field.tsx` uses to gate the compare
 *    popup, so list and popup can't disagree on which papers are ready.
 */
export function paperIsMarkedDone(
  project: Project,
  paper: Paper,
  currentReviewer: string | null,
): boolean {
  if (project.reviewers > 1 && currentReviewer === 'consolidation') {
    return readyToConsolidate(project.schema, paper, project.reviewers)
  }
  const tree = currentTree(project, currentReviewer, paper)
  return !!tree && hasAnnotations(project.schema, tree)
}

/**
 * The screening marker's state for a paper: a numbered reviewer's own
 * decision, or Consolidation's shipped result. Deliberately not
 * `paperIsMarkedDone`'s readiness meaning here — with one decision per paper,
 * "the final decision so far" is more useful; readiness still shows up in the
 * marker's tooltip below.
 */
export function paperScreeningStatus(
  project: Project,
  paper: Paper,
  currentReviewer: string | null,
): ScreeningStatus {
  return screeningStatus(currentTree(project, currentReviewer, paper))
}

/**
 * The text a metadata-mode query word is matched against: title, authors,
 * DOI, abstract, PDF path and id. The PDF path is indexed whole, not just its
 * basename — a substring query like "smith-2021.pdf" already hits the full
 * path. `id`/`pdf` are non-optional on `Paper`, unlike `doi`/`abstract`, so
 * they need no empty-string fallback.
 */
export function paperMetadataRaw(paper: Paper): string {
  return `${paper.title} ${paper.authors.join(' ')} ${paper.doi ?? ''} ${paper.abstract ?? ''} ${paper.pdf} ${paper.id}`
}

// [impl->req~lst-20~1]
// [impl->req~lst-25~1]
export function paperMetadataHaystack(paper: Paper): string {
  return paperMetadataRaw(paper).toLowerCase()
}
