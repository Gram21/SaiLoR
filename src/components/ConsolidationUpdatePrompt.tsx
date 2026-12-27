// [impl->req~con-257~1]
import { useStore } from '../state/store'
import { useT } from '../i18n'
import { BranchPromptModal } from './BranchPromptModal'

/**
 * Asked when a reviewer has changed their answers on a paper the consolidator
 * has already worked on.
 *
 * Consolidation's automatic steps — matching the reviewers' repeated entries
 * and adopting the answers they all gave — are safe to repeat only while the
 * reviewers' work is unchanged. Once it has changed, re-running them can write
 * into fields the consolidator has since decided about, so the choice is put to
 * them rather than made silently. Escape keeps the consolidated version, the
 * conservative side: nothing already decided is touched.
 */
export function ConsolidationUpdatePrompt() {
  const t = useT()
  const paperId = useStore((s) => s.consolidationUpdatePrompt)
  const resolve = useStore((s) => s.resolveConsolidationUpdate)
  const title = useStore((s) => s.project?.papers.find((p) => p.id === s.consolidationUpdatePrompt)?.title)

  if (!paperId) return null

  return (
    <BranchPromptModal
      title={t('consolidation.updatePrompt.title', { title: title ?? '' })}
      onClose={() => resolve(false)}
      role="alertdialog"
      actions={
        <>
          <button
            type="button"
            className="primary"
            onClick={() => resolve(false)}
            autoFocus
            title={t('consolidation.updatePrompt.keepTitle')}
          >
            {t('consolidation.updatePrompt.keep')}
          </button>
          <button
            type="button"
            onClick={() => resolve(true)}
            title={t('consolidation.updatePrompt.updateTitle')}
          >
            {t('consolidation.updatePrompt.update')}
          </button>
        </>
      }
    >
      <p>{t('consolidation.updatePrompt.body')}</p>
    </BranchPromptModal>
  )
}
