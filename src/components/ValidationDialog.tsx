// [impl->req~dat-420~1]
// [impl->req~ann-160~1]
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useStore } from '../state/store'
import type { IssueKind, ValidationIssue } from '../model/validate'
import { tp, rich, useT, type MessageKey } from '../i18n'
import { Modal } from './Modal'

// [impl->req~ann-140~1]
// [impl->req~dat-215~1]
const KIND_KEY: Record<IssueKind, MessageKey> = {
  required: 'validation.kind.required',
  type: 'validation.kind.type',
  enum: 'validation.kind.enum',
  cardinality: 'validation.kind.cardinality',
  duplicate: 'validation.kind.duplicate',
  screening: 'validation.kind.screening',
  strict: 'validation.kind.strict',
  orphaned: 'validation.kind.orphaned',
  'schema-version': 'validation.kind.schemaVersion',
  schema: 'validation.kind.schema',
}

function matchesQuery(title: string, query: string, caseSensitive: boolean) {
  const q = caseSensitive ? query.trim() : query.trim().toLowerCase()
  if (q === '') return true
  return (caseSensitive ? title : title.toLowerCase()).includes(q)
}

/** Browser-style back/forward history of papers jumped to from the validation dialog. */
function usePaperHistory(open: boolean, currentPaperId: string | null, selectPaper: (id: string) => void) {
  const [history, setHistory] = useState<{ list: string[]; index: number }>({ list: [], index: -1 })

  useEffect(() => {
    if (!open) return
    setHistory(currentPaperId ? { list: [currentPaperId], index: 0 } : { list: [], index: -1 })
    // Seeded once when the dialog opens — not kept in sync with `currentPaperId` afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const goToPaper = (paperId: string) => {
    selectPaper(paperId)
    if (history.list[history.index] === paperId) return
    const truncated = history.list.slice(0, history.index + 1)
    truncated.push(paperId)
    setHistory({ list: truncated, index: truncated.length - 1 })
  }

  const goBack = () => {
    if (history.index <= 0) return
    const index = history.index - 1
    selectPaper(history.list[index])
    setHistory({ ...history, index })
  }

  const goForward = () => {
    if (history.index >= history.list.length - 1) return
    const index = history.index + 1
    selectPaper(history.list[index])
    setHistory({ ...history, index })
  }

  return {
    goToPaper,
    goBack,
    goForward,
    canGoBack: history.index > 0,
    canGoForward: history.index < history.list.length - 1,
    backId: history.index > 0 ? history.list[history.index - 1] : undefined,
    forwardId: history.index < history.list.length - 1 ? history.list[history.index + 1] : undefined,
  }
}

/** Plain-lined crosshair — deliberately not a colorful emoji, so it reads as
 * a UI control rather than decoration and matches the rest of the toolbar. */
function TargetIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <line x1="12" y1="1" x2="12" y2="5" stroke="currentColor" strokeWidth="2" />
      <line x1="12" y1="19" x2="12" y2="23" stroke="currentColor" strokeWidth="2" />
      <line x1="1" y1="12" x2="5" y2="12" stroke="currentColor" strokeWidth="2" />
      <line x1="19" y1="12" x2="23" y2="12" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

/** Plain chevrons, like a browser's back/forward buttons. */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <polyline points="15 4 7 12 15 20" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}
function ForwardIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <polyline points="9 4 17 12 9 20" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

function JumpButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="validation-jump"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      <TargetIcon />
    </button>
  )
}

function PaperFilter({
  query,
  onQueryChange,
  caseSensitive,
  onCaseSensitiveChange,
  label,
}: {
  query: string
  onQueryChange: (q: string) => void
  caseSensitive: boolean
  onCaseSensitiveChange: (c: boolean) => void
  label: string
}) {
  const t = useT()
  return (
    <div className="validation-search">
      <input
        type="text"
        className="validation-search-input"
        placeholder={t('validation.filter.placeholder')}
        aria-label={label}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
      />
      {query && (
        <button
          type="button"
          className="validation-search-clear"
          title={t('validation.filter.clear')}
          aria-label={t('validation.filter.clear')}
          onClick={() => onQueryChange('')}
        >
          ×
        </button>
      )}
      <button
        type="button"
        className={`validation-search-case${caseSensitive ? ' active' : ''}`}
        title={caseSensitive ? t('validation.filter.caseOnTitle') : t('validation.filter.caseOffTitle')}
        aria-label={t('validation.filter.caseLabel')}
        aria-pressed={caseSensitive}
        onClick={() => onCaseSensitiveChange(!caseSensitive)}
      >
        Aa
      </button>
    </div>
  )
}

function CollapsibleFilteredSection<T>({
  className,
  title,
  countLabel,
  filterLabel,
  items,
  getTitle,
  renderItems,
}: {
  className?: string
  title: string
  countLabel: string
  filterLabel: string
  items: T[]
  getTitle: (item: T) => string
  renderItems: (filtered: T[]) => ReactNode
}) {
  const t = useT()
  const [sectionOpen, setSectionOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)

  const filtered = useMemo(
    () => items.filter((item) => matchesQuery(getTitle(item), query, caseSensitive)),
    [items, getTitle, query, caseSensitive],
  )

  return (
    <section className={className ? `validation-group validation-section ${className}` : 'validation-group validation-section'}>
      <button
        type="button"
        className="validation-section-header"
        title={sectionOpen ? t('validation.section.collapse') : t('validation.section.expand')}
        onClick={() => setSectionOpen((o) => !o)}
        aria-expanded={sectionOpen}
      >
        <span className="validation-caret">{sectionOpen ? '▾' : '▸'}</span>
        {title}
        <span className="count">{countLabel}</span>
      </button>
      {sectionOpen && (
        <div className="validation-section-body">
          <PaperFilter
            query={query}
            onQueryChange={setQuery}
            caseSensitive={caseSensitive}
            onCaseSensitiveChange={setCaseSensitive}
            label={filterLabel}
          />
          {filtered.length === 0 ? (
            <p className="validation-empty">{t('validation.empty.noMatch')}</p>
          ) : (
            renderItems(filtered)
          )}
        </div>
      )}
    </section>
  )
}

function IssueList({ issues, onIssueClick }: { issues: ValidationIssue[]; onIssueClick?: (issue: ValidationIssue) => void }) {
  const t = useT()
  return (
    <ul className="validation-issues">
      {issues.map((issue, i) => {
        const body = (
          <>
            <span className={`validation-kind kind-${issue.kind}`}>{t(KIND_KEY[issue.kind])}</span>
            <span className="validation-path">{issue.path}</span>
            <span className="validation-msg">{issue.message}</span>
          </>
        )
        return (
          <li key={i}>
            {onIssueClick ? (
              <button
                type="button"
                className="validation-issue"
                onClick={() => onIssueClick(issue)}
                title={issue.canonicalPath ? t('validation.issue.jumpField') : t('validation.issue.openPaper')}
              >
                {body}
              </button>
            ) : (
              <div className="validation-issue">{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Results of "Validate": what still has to be fixed. Schema problems come first,
 * in their own section, since they belong to the project and no paper.
 * The rest split into three sections. "Current paper" is always shown, since that's the one a reviewer
 * is actually looking at and the flat list this replaces made it hard to
 * find. "Other papers" and "Not started yet" default to collapsed — both
 * get their own paper-title filter, since either can span the whole project.
 *
 * A paper with no annotations at all is never validated — it would fail every
 * required field for the single reason that it hasn't been started, which
 * says nothing a reviewer doesn't already know. Those papers make up the
 * "Not started yet" section instead, as a plain checklist.
 */
export function ValidationDialog() {
  const t = useT()
  const open = useStore((s) => s.validationOpen)
  const issues = useStore((s) => s.validation)
  const unannotated = useStore((s) => s.validationUnannotated)
  const setOpen = useStore((s) => s.setValidationOpen)
  const selectPaper = useStore((s) => s.selectPaper)
  const setPendingFieldJump = useStore((s) => s.setPendingFieldJump)
  const currentPaperId = useStore((s) => s.currentPaperId)
  const project = useStore((s) => s.project)

  const schemaIssues = useMemo(() => (issues ?? []).filter((issue) => issue.kind === 'schema'), [issues])

  // Group by paper, preserving the paper order validateProject walked in.
  // Schema problems belong to the project, not a paper, so they stay out of here.
  const byPaper = useMemo(() => {
    const groups = new Map<string, { title: string; issues: ValidationIssue[] }>()
    for (const issue of issues ?? []) {
      if (issue.kind === 'schema') continue
      // [impl->req~ann-170~1]
      const group = groups.get(issue.paperId) ?? { title: issue.paperTitle, issues: [] }
      group.issues.push(issue)
      groups.set(issue.paperId, group)
    }
    return [...groups.entries()]
  }, [issues])

  const [expandedPapers, setExpandedPapers] = useState<Set<string>>(new Set())
  const history = usePaperHistory(open, currentPaperId, selectPaper)

  // A fresh run each time the dialog opens, so a stale expanded paper doesn't linger.
  useEffect(() => {
    if (open) setExpandedPapers(new Set())
  }, [open])

  if (!open || !issues || !unannotated) return null

  // Jumps to the paper AND, when the issue names one, scrolls the annotation
  // panel to that exact field and flashes it — `canonicalPath` is empty only
  // for a screening issue (no annotation-panel field to point at) or a
  // caught structural error, in which case this is the same as `goToPaper`.
  // [impl->req~ann-150~1]
  const goToIssue = (issue: ValidationIssue) => {
    selectPaper(issue.paperId)
    if (issue.canonicalPath) setPendingFieldJump(issue.canonicalPath)
    setOpen(false)
  }

  const toggleExpanded = (paperId: string) => {
    setExpandedPapers((prev) => {
      const next = new Set(prev)
      if (next.has(paperId)) next.delete(paperId)
      else next.add(paperId)
      return next
    })
  }

  const currentIssues = byPaper.find(([id]) => id === currentPaperId)?.[1]?.issues ?? []
  const otherGroups = byPaper.filter(([id]) => id !== currentPaperId)
  const otherIssueCount = otherGroups.reduce((n, [, g]) => n + g.issues.length, 0)
  const titleOf = (paperId: string | undefined) => (paperId ? project?.papers.find((p) => p.id === paperId)?.title : undefined)
  const backTitle = titleOf(history.backId)
  // [impl->req~ann-130~1]
  // [impl->req~dat-210~1]
  const forwardTitle = titleOf(history.forwardId)

  return (
    <Modal onClose={() => setOpen(false)} className="validation-dialog">
      <div className="modal-head">
        <strong>
          {t('validation.title')}{' '}
          <span className={issues.length === 0 ? 'help-mode ok' : 'help-mode bad'}>
            {issues.length === 0 ? t('validation.noProblems') : tp('validation.problems', issues.length)}
          </span>
        </strong>
        <div className="modal-head-actions">
          <button
            type="button"
            className={`icon-btn validation-nav${history.canGoBack ? '' : ' disabled'}`}
            // A native `disabled` button fires no mouseover in most browsers, so its
            // `title` tooltip never shows — `aria-disabled` keeps the button hoverable
            // (the click is still a no-op via `goBack`'s own guard) so the "why" is
            // visible right when a reviewer wonders why nothing happens.
            aria-disabled={!history.canGoBack}
            title={backTitle ? t('validation.nav.backTitle', { title: backTitle }) : t('validation.nav.noBack')}
            aria-label={backTitle ? t('validation.nav.backLabel', { title: backTitle }) : t('validation.nav.noBack')}
            onClick={history.goBack}
          >
            <BackIcon />
          </button>
          <button
            type="button"
            className={`icon-btn validation-nav${history.canGoForward ? '' : ' disabled'}`}
            aria-disabled={!history.canGoForward}
            title={forwardTitle ? t('validation.nav.forwardTitle', { title: forwardTitle }) : t('validation.nav.noForward')}
            aria-label={
              forwardTitle ? t('validation.nav.forwardLabel', { title: forwardTitle }) : t('validation.nav.noForward')
            }
            onClick={history.goForward}
          >
            <ForwardIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setOpen(false)}
            aria-label={t('common.close')}
            title={t('common.close')}
          >
            ×
          </button>
        </div>
      </div>

      <div className="modal-body">
        <p className="validation-intro">{rich('validation.intro')}</p>

        {schemaIssues.length > 0 && (
          <section className="validation-group validation-schema">
            <h3 className="validation-section-title-plain">{t('validation.section.schema')}</h3>
            <IssueList issues={schemaIssues} />
          </section>
        )}

        <section className="validation-group validation-current">
          <h3 className="validation-section-title-plain">{t('validation.section.current')}</h3>
          {!currentPaperId ? (
            <p className="validation-empty">{t('validation.empty.noPaper')}</p>
          ) : currentIssues.length === 0 ? (
            <p className="validation-empty">{t('validation.empty.noProblems')}</p>
          ) : (
            <IssueList issues={currentIssues} onIssueClick={goToIssue} />
          )}
        </section>

        <CollapsibleFilteredSection
          title={t('validation.section.other')}
          countLabel={tp('validation.problems', otherIssueCount)}
          filterLabel={t('validation.filter.other')}
          items={otherGroups}
          getTitle={([, g]) => g.title}
          renderItems={(filteredOtherGroups) =>
            filteredOtherGroups.map(([paperId, group]) => (
              <div key={paperId} className="validation-group">
                <div
                  className="validation-paper clickable"
                  role="button"
                  tabIndex={0}
                  title={expandedPapers.has(paperId) ? t('validation.section.collapse') : t('validation.paper.expand')}
                  onClick={() => toggleExpanded(paperId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      toggleExpanded(paperId)
                    }
                  }}
                  aria-expanded={expandedPapers.has(paperId)}
                >
                  <span className="validation-caret">{expandedPapers.has(paperId) ? '▾' : '▸'}</span>
                  <span className="validation-paper-title">{group.title}</span>
                  <span className="count">{tp('validation.problems', group.issues.length)}</span>
                  <JumpButton title={t('validation.jump.paper', { title: group.title })} onClick={() => history.goToPaper(paperId)} />
                </div>
                {expandedPapers.has(paperId) && <IssueList issues={group.issues} onIssueClick={goToIssue} />}
              </div>
            ))
          }
        />

        <CollapsibleFilteredSection
          className="validation-unannotated"
          title={t('validation.section.notStarted')}
          countLabel={tp('validation.papers', unannotated.length)}
          filterLabel={t('validation.filter.notStarted')}
          items={unannotated}
          getTitle={(p) => p.paperTitle}
          renderItems={(filteredUnannotated) => (
            <ul className="validation-unannotated-list">
              {filteredUnannotated.map((p) => (
                <li key={p.paperId}>
                  <div className="validation-paper">
                    <span className="validation-paper-title">{p.paperTitle}</span>
                    <JumpButton title={t('validation.jump.paper', { title: p.paperTitle })} onClick={() => history.goToPaper(p.paperId)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        />
      </div>
    </Modal>
  )
}
