import { ErrorPanel } from './ErrorPanel'
import { HelpDialog } from './HelpDialog'
import { SettingsDialog } from './SettingsDialog'
import { SchemaInfoDialog } from './SchemaInfoDialog'
import { ValidationDialog } from './ValidationDialog'
import { ExportPdfDialog } from './ExportPdfDialog'
import { ConsolidationDialog } from './ConsolidationDialog'
import { ReviewerPrompt } from './ReviewerPrompt'
import { PersonPicker } from './PersonPicker'
import { RepoSetupPrompt } from './RepoSetupPrompt'
import { RepoSetupToast } from './RepoSetupToast'
import { AgreementDialog } from './AgreementDialog'
import { ConsolidationOverview } from './ConsolidationOverview'
import { DisagreementOverview } from './DisagreementOverview'
import { ClosePrompt } from './ClosePrompt'
import { ConsolidationUpdatePrompt } from './ConsolidationUpdatePrompt'
import { AiDialog } from './AiDialog'
import { AiScreeningDialog } from './AiScreeningDialog'
import { LlmSettingsDialog } from './LlmSettingsDialog'
import { ScreeningSummary } from './ScreeningSummary'
import { ScreeningImportDialog } from './ScreeningImportDialog'
import { DuplicateReviewDialog } from './DuplicateReviewDialog'
import { GitCloneDialog } from './GitCloneDialog'
import { GitDialog } from './GitDialog'
import { GitMergeDialog } from './GitMergeDialog'
import { StaleSaveDialog } from './StaleSaveDialog'
import { SplitAnnotationsDialog } from './SplitAnnotationsDialog'
import { BranchSwitchPrompt } from './BranchSwitchPrompt'
import { NewBranchPrompt } from './NewBranchPrompt'
import { MergeBranchPrompt } from './MergeBranchPrompt'
import { DeleteBranchPrompt } from './DeleteBranchPrompt'
import { GitHistoryDialog } from './GitHistoryDialog'

/** Global dialogs and overlays mounted at the application root. */
export function AppDialogs() {
  return (
    <>
      <ErrorPanel />
      <HelpDialog />
      <SettingsDialog />
      <SchemaInfoDialog />
      <ValidationDialog />
      <ExportPdfDialog />
      <ConsolidationDialog />
      <ReviewerPrompt />
      <PersonPicker />
      <RepoSetupPrompt />
      <RepoSetupToast />
      <AgreementDialog />
      <ConsolidationOverview />
      <DisagreementOverview />
      <ClosePrompt />
      <ConsolidationUpdatePrompt />
      <AiDialog />
      <AiScreeningDialog />
      <LlmSettingsDialog />
      <ScreeningSummary />
      <ScreeningImportDialog />
      <DuplicateReviewDialog />
      <GitCloneDialog />
      <GitDialog />
      <GitMergeDialog />
      <StaleSaveDialog />
      <SplitAnnotationsDialog />
      <BranchSwitchPrompt />
      <NewBranchPrompt />
      <MergeBranchPrompt />
      <DeleteBranchPrompt />
      <GitHistoryDialog />
    </>
  )
}
