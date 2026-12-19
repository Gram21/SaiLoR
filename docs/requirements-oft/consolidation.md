# Requirements: Multi-Reviewer Consolidation & Agreement

Requirements for reviewer seats, alignment of repeated entries, disagreement detection,
unanimous adoption, agreement metrics, and disagreement export. See the [index](../requirements/index.md)
for the glossary.

---

### REQ-CON-10: Isolate reviewer seats
`req~con-10~1`

When a numbered reviewer seat is active in a multi-reviewer project, the system shall write annotation edits only into that reviewer's own annotation tree, leaving other reviewers' trees and the consolidated tree unchanged.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.reviewers.test.ts:149`, `src/components/ReviewerPrompt.tsx:50-54`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-20: Mandatory seat selection
`req~con-20~1`

When a multi-reviewer project is opened without a stored seat choice, the system shall display a non-dismissable prompt requiring selection of a numbered reviewer or the Consolidation seat before any annotation input is accepted.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ReviewerPrompt.tsx:20-43`, `src/state/store.reviewers.test.ts:119-135`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-30: Persist seat choice locally
`req~con-30~1`

The system shall persist, per project on the local machine, the seat last in use and the seat each paper was last read in, keyed by the project's file path and recorded together with a sample of up to eight of the project's paper identifiers, and shall not store seat choices in the project file.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts:208-210,230-235,250-253,324-333,339-345`, commits `d6c5177`, `2c2724c`
- **Verified by:** `src/state/store.reviewers.test.ts` (`reviewer selection is persisted per project`, `the seat follows the paper`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-35: Seat follows the paper
`req~con-35~1`

When the reviewer arrives at a paper: by selecting it, on opening the project, or through an undo or redo that lands on it: the system shall switch to the seat that paper was last read in, and shall keep the current seat for a paper not yet read on this machine; the disagreements view of the Consolidation seat shall not switch seats.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts:353-357,1352,1612`, commit `2c2724c`
- **Verified by:** `src/state/store.reviewers.test.ts` (`the seat follows the paper`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-40: Discard stale seat choices
`req~con-40~1`

When a stored seat number exceeds the project's current reviewer count, or when the project at the stored path shares none of the paper identifiers recorded with the seat, the system shall discard the stored choice and prompt for a new seat selection; a choice stored before identifiers were recorded shall be honored and rewritten with them.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts:265-281,285-290,304-322,1340`, commit `d6c5177`
- **Verified by:** `src/state/store.reviewers.test.ts` (`reviewer selection is persisted per project`, `a remembered seat belongs to a project, not to a path`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-50: Seat switch outside undo history
`req~con-50~1`

When the reviewer seat changes, the system shall neither mark the project dirty nor record an undo step, and shall terminate undo coalescing so that a single undo cannot combine edits from different seats.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.reviewers.test.ts:387-398,544-566`
- **Status:** Implemented

Needs: utest

Tags: Functional, Functional_Suitability

### REQ-CON-60: Consolidation seat writes shipping tree
`req~con-60~1`

When the Consolidation seat is active, the system shall write edits into the consolidated annotation tree.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.reviewers.test.ts:328`
- **Status:** Implemented

Needs: utest

Tags: Functional, Functional_Suitability

### REQ-CON-70: Show per-paper readiness
`req~con-70~1`

The system shall present a paper as consolidation-ready only when every numbered reviewer has recorded at least one annotation on that paper, and shall display the count of ready papers on the Consolidation seat selector.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/readiness.ts:24-39`, `src/components/ReviewerPrompt.tsx:84-101`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-80: Optimal matching of repeated entries
`req~con-80~1`

When aligning repeated schema entries recorded by different reviewers, the system shall match entries into shared slots using a maximum-total-weight assignment over pairwise similarity scores.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts:114-174`, `src/consolidate/assign.ts:24-50`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-90: Hierarchical alignment
`req~con-90~1`

When aligning nested repeated groups, the system shall match child entries only within an already-matched parent slot, so that alignments never cross parent boundaries.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts:32-37,302-309`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-100: Deterministic multi-reviewer alignment
`req~con-100~1`

When aligning entries from more than two reviewers, the system shall anchor slots on the reviewer with the most entries and fold in the remaining reviewers in a fixed order (entry count descending, then reviewer number), so that identical input always produces the identical alignment.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts:222-262`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-110: Similarity threshold for merging
`req~con-110~1`

When two reviewers' entries have a similarity score of 0.5 or lower, the system shall place them in separate slots instead of merging them.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts:82-111` (`MIN_MATCH_SCORE`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-115: Compare single entries of a repeatable field regardless of similarity
`req~con-115~1`

When a repeatable schema node has no sub-fields and no reviewer recorded more than one entry for it, the system shall place all reviewers' entries in a single slot regardless of their similarity score, so that differing answers are presented as one disagreement rather than as two one-sided entries.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts:113-135` (`singlePairing`), `src/consolidate/align.test.ts:421-461`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-120: Persist only slot membership
`req~con-120~1`

When storing an alignment, the system shall persist only slot membership and the manual marker of each slot, and shall re-derive agreement and evidence scores on demand. When loading an alignment, the system shall keep slot keys that it does not know.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/apply.ts:20-38`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-130: Grow-only consolidated tree on alignment
`req~con-130~1`

When applying an alignment, the system shall grow the consolidated tree to one entry per slot, bounded by the schema node's maximum cardinality, without deleting existing consolidated entries and without modifying any reviewer's tree.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/apply.ts:74-113`, `src/state/store.align.test.ts:124-302`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-140: Alignment as single undo step
`req~con-140~1`

When an alignment run changes the project, the system shall mark the project dirty and record the run as exactly one undo entry; when the alignment is already current, the system shall record no undo entry.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.align.test.ts:144-219`
- **Status:** Implemented

Needs: utest

Tags: Functional, Functional_Suitability

### REQ-CON-150: Freeze answered alignments
`req~con-150~1`

When the Consolidation seat has recorded any answer under a schema node for a paper, or the consolidator has remapped an entry of that node by hand, the system shall not re-match that node's alignment for that paper.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/readiness.ts:52-54`, `src/state/store.align.test.ts:228`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-160: Widen frozen alignments for late reviewers
`req~con-160~1`

When a reviewer absent from every slot of a frozen node later records entries, the system shall fold that reviewer's entries into the existing slots by the standard matching rules without moving existing slot members.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts` (`widenAlignment`), `src/state/store.reviewers.test.ts:305`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-170: Evidence-weighted similarity
`req~con-170~1`

When comparing two entries, the system shall compute a similarity score weighted by the number of comparable answered fields, where fields left blank by either side contribute no weight.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/similarity.ts:18-53`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-180: Type-aware value comparison
`req~con-180~1`

When comparing field values, the system shall compare free text by the maximum of a Levenshtein ratio and a token Dice coefficient after normalization, enum labels by exact normalized equality, years by exact equality, numbers by relative closeness, and boolean pairs only when at least one side is true.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/similarity.ts` (`valueSimilarity`, `stringSimilarity`, `levenshtein`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-190: Detect field disagreements over the alignment
`req~con-190~1`

When computing per-field verdicts for a paper, the system shall compare reviewer answers through the stored alignment so that the same slot index refers to the same matched entry across reviewers.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/disagreements.ts:19-131`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-200: Normalize answers for agreement
`req~con-200~1`

When deciding whether reviewer answers agree, the system shall compare values after trimming, lowercasing, and collapsing whitespace, so that case and whitespace differences do not count as disagreement.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/unanimous.ts` (`comparable`), commit `88b0394`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-210: Ignore skeleton boolean answers
`req~con-210~1`

When counting boolean answers, the system shall count a `false` value as an answer only from a reviewer who has recorded at least one annotation on that paper.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/disagreements.ts:119-121,186-198`, commit `60c9d48`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-220: Flag one-sided entries
`req~con-220~1`

When a repeated entry was recorded by only some of two or more participating reviewers, the system shall flag its fields as one-sided disagreements while excluding them from the agreement statistics.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/disagreements.ts:44-53,148-179`, commits `5927055`, `137ab4a`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-230: Single field-status rule
`req~con-230~1`

The system shall classify each field for a paper as `agree` (all configured reviewers answered identically), `disagree` (one-sided with an answer, conflicting answers, or answered-versus-blank), or unclassified, and shall use this classification consistently for field border colors, both overview dialogs, and the disagreement export filter.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ConsolidationVerdicts.ts:21-43`, `src/components/DisagreementOverview.tsx:47-60`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-240: Auto-fill unanimous values
`req~con-240~1`

When running unanimous adoption, the system shall fill a consolidated field only when at least two reviewers exist, every reviewer answered that field, and all answers are equal after normalization, writing the lowest-numbered reviewer's trimmed wording into fields the consolidator has not answered.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/unanimous.ts:54-135`, `src/state/store.align.test.ts:361-426`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-250: Mark auto-filled values
`req~con-250~1`

When a consolidated field is filled by unanimous adoption, the system shall mark the field with the machine-fill marker so that its origin is visible.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/unanimous.ts:15-18`, `src/state/store.batch-unanimous.test.ts:297`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-255: Run the automatic steps only once per state of the reviews
`req~con-255~1`

When the Consolidation seat is opened on a paper, the system shall run entry matching and unanimous adoption only if the reviewers' answers or the consolidated tree have changed since those steps last ran on that paper, and shall record that state in the project file so it survives a reload.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/readiness.ts:102-147` (`consolidationMark`), `src/hooks/useConsolidationAlignment.ts:66-83`, `src/state/store.ts:2472-2493`, `src/hooks/useConsolidationAlignment.test.tsx:62-91`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-257: Ask before rewriting an edited consolidation
`req~con-257~1`

When the reviewers' answers have changed and the consolidator has edited the consolidated tree since the automatic steps last ran, the system shall ask whether to update or keep the consolidated version, shall change nothing until answered, and shall not ask again for the same state of the reviews once answered.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ConsolidationUpdatePrompt.tsx`, `src/state/store.ts:2494-2511`, `src/hooks/useConsolidationAlignment.test.tsx:93-173`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-260: Batch unanimous adoption
`req~con-260~1`

When "Adopt all unanimous" is triggered, the system shall process the whole project paper by paper, aligning then adopting per paper, skipping papers whose alignable nodes the consolidator already answered, recording the whole run as one undo entry, reporting live progress, refusing a second concurrent run, and stopping on project close or undo.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.batch-unanimous.test.ts:169-412`, `src/components/ConsolidationOverview.tsx:113-143`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-270: Compute Cohen's kappa
`req~con-270~1`

When exactly two reviewers have co-rated at least two units, the system shall compute Cohen's kappa over the co-rated units with marginals restricted to those units.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/metrics.ts:95-163`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-280: Compute Fleiss' kappa
`req~con-280~1`

When two or more reviewers have each rated every unit and at least two units exist, the system shall compute Fleiss' kappa; otherwise the system shall report the metric as inapplicable with a reason.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/metrics.ts:181-269`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-290: Compute Krippendorff's alpha
`req~con-290~1`

When two or more reviewers and at least two pairable units exist, the system shall compute nominal Krippendorff's alpha via a coincidence matrix, tolerating missing ratings and skipping units with fewer than two ratings.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/metrics.ts` (`krippendorffAlpha`, `accumulateCoincidences`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-300: Report degenerate metric cases
`req~con-300~1`

When all ratings fall in a single category so that chance agreement equals one, the system shall report each affected coefficient as undefined with an explanatory note instead of a numeric value.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/metrics.ts` (`degenerateNote`, `cohenKappaApplicable`, `fleissKappaApplicable`, `krippendorffAlphaApplicable`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-310: Per-field agreement breakdown
`req~con-310~1`

When displaying agreement, the system shall additionally report each coefficient per schema field, pooling repeated instances within a field and preserving schema order, with the table copyable as tab-separated values.

The per-field table shall start each row with a checkbox, and a header checkbox shall select or deselect all rows. The dialog shall show, next to each overall coefficient, a "selected fields" coefficient pooled over the ticked fields only. All fields are ticked when the dialog opens.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/agreement.ts:18-40,100-105`, `src/components/AgreementDialog.tsx`, `src/consolidate/agreement.ts` (`pooledInput`), `src/consolidate/agreement.test.ts`, `src/components/AgreementDialog.test.tsx`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-320: Screening agreement on decision only
`req~con-320~1`

When computing agreement for a screening project, the system shall include only the include/exclude decision and shall exclude the exclusion-reason field from the unit set.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/agreement.ts:71-80`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-330: Warn on unaligned papers in agreement
`req~con-330~1`

When at least one paper needs alignment, the system shall display a warning in the Agreement dialog with an action that runs the batch alignment/adoption before the statistics are relied on.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/AgreementDialog.tsx:94-235`, `src/consolidate/readiness.ts:79-100`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-340: Side-by-side answer comparison
`req~con-340~1`

When a compared field is opened from the disagreement overview, the system shall display every reviewer's answer for the aligned entry side by side with an agree/disagree badge.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ConsolidationDialog.tsx:116-134`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-350: Adopt a reviewer's answer
`req~con-350~1`

When the consolidator selects a reviewer's answer in the comparison view, the system shall write that value into the consolidated tree as one undo step.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ConsolidationDialog.tsx:157-248`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-360: Mark answers as equivalent
`req~con-360~1`

When at least two differing answers exist for a non-decision field, the system shall offer a per-field equivalence mark that causes the differing answers to count as agreement.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ConsolidationDialog.tsx:136-150`, `src/state/store.reviewers.test.ts:347-376`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-370: Guard stranded equivalence marks
`req~con-370~1`

When the comparison view is closed while a field is marked equivalent but has no consolidated value, the system shall require either entering a value or explicitly closing with the mark removed.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/ConsolidationDialog.tsx:27-33,97-110,251-268`, commit `01cb118`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-380: Export disagreements per paper
`req~con-380~1`

When a paper's disagreements are exported, the system shall produce text containing the paper identifier, authors, title, and for each disagreeing field its display path and each answering reviewer's formatted value.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/exportDisagreements.ts:13-34`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-390: Export disagreements project-wide
`req~con-390~1`

When the project-wide disagreement export is triggered, the system shall concatenate, in paper order, the per-paper export text of every paper with at least one disagreement, offering the result via clipboard copy or a text-file save.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/exportDisagreements.ts:36-51`, `src/components/ConsolidationOverview.tsx:86-89`, commit `9125ee0`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-400: Disable AI suggestions for Consolidation seat
`req~con-400~1`

When the Consolidation seat is active, the system shall disable the AI-suggestion feature while keeping it available to numbered reviewer seats.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.align.test.ts:442-464`
- **Status:** Implemented

Needs: utest

Tags: Functional, Functional_Suitability

### REQ-CON-410: Align repeated entries independent of entry order
`req~con-410~1`

When aligning the entries of a repeatable node, the system shall pair entries by best sub-field match, and shall produce the same pairing and the same agreement scores for any order in which the reviewers recorded their entries, including the order of nested entries.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/align.ts` (`contentOrder`, `sortSlots`), `src/consolidate/align.property.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-420: Remap repeated entries by hand
`req~con-420~1`

When the consolidator picks a different entry of a reviewer for a consolidated entry, the system shall pair that reviewer entry with the consolidated entry, shall move the replaced entry into the slot that held the picked entry, and shall mark both slots as manual. When the consolidator picks no entry, the system shall remove the reviewer from that slot. The system shall rematch the nested entries of each changed slot, and shall record the change as one undo entry.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts` (`remapConsolidationEntry`), `src/components/ConsolidationDialog.tsx`, `src/state/store.align.test.ts`, `src/components/ConsolidationDialog.test.tsx`, `src/model/alignment.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-430: Show unmatched entries as only in one reviewer
`req~con-430~1`

When a repeated entry is not recorded by every participating reviewer, the system shall name the reviewers who recorded that entry as "Only in" in the disagreement list and in the compare dialog.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/disagreements.ts` (`onlyIn`), `src/components/DisagreementOverview.tsx`, `src/components/ConsolidationDialog.tsx`, `src/consolidate/disagreements.test.ts`, `src/components/ConsolidationDialog.test.tsx`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-440: Compute agreement per repeated entry
`req~con-440~1`

The system shall compute agreement per sub-field and per entry of a repeatable node. An entry counts as one unit when at least two reviewers recorded an answer in it. Two reviewers agree on an entry only when all their sub-field answers in that entry agree. Per-entry units shall not change the pooled or per-field values. Entry order shall not change any agreement value. The agreement dialog shall show a "Per entry" table.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/consolidate/agreement.ts` (`perEntry`), `src/components/AgreementDialog.tsx`, `src/consolidate/agreement.test.ts`, `src/consolidate/agreement.property.test.ts`, `src/components/AgreementDialog.test.tsx`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-450: Ask who is working
`req~con-450~1`

When a project with active strict mode opens and no valid person is remembered for that project, the system shall show a blocking dialog that lists the persons and a Manager choice. The system shall remember the choice for that project on that computer.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/PersonPicker.tsx` (`PersonPicker`), `src/state/store.ts` (`strictPerson`, `choosePerson`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-460: Show only assigned papers
`req~con-460~1`

While a person works in strict mode, the paper list and paper navigation shall show and select only the papers assigned to that person.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/strict.ts` (`personPapers`), `src/components/PaperList.tsx`, `src/hooks/useKeybindings.ts` (`stepPaper`), `src/state/store.ts` (`selectPaper`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-470: Fix the seat of a person
`req~con-470~1`

While a person works in strict mode, the system shall set the seat to the seat that the person has on the current paper and shall hide the seat switch.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/strict.ts` (`assignedSeat`), `src/state/store.ts` (`choosePerson`, `selectPaper`, `selectReviewer`), `src/components/Toolbar.tsx`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-480: Switch person without unsaved changes
`req~con-480~1`

The system shall let the user switch to a different person or to the Manager only when the project has no unsaved changes.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability, Reliability)
- **Evidence:** `src/components/StrictPersonBar.tsx` (`StrictPersonBar`), `src/state/store.ts` (`switchPerson`, `choosePerson`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability, Reliability

### REQ-CON-490: Finish the work of a person
`req~con-490~1`

When a person selects Finish and confirms, the system shall set the finished flag of the person's seat on every assigned paper and save the project. A person shall not remove a finished flag that is saved on disk; the Manager reopens work in the project editor or in the annotation panel (REQ-CON-570).

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/StrictPersonBar.tsx` (`StrictPersonBar`), `src/state/store.ts` (`finishPersonWork`, `setAnnotationFinished`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-500: Gate consolidation until all persons finish
`req~con-500~1`

In strict mode, when the Consolidation seat opens a paper on which an assigned person has not finished, the system shall hide the consolidation form, stop the automatic alignment and list the persons who have not finished.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/strict.ts` (`missingFinishers`), `src/state/store.ts` (`consolidationGateMissing`), `src/components/StrictGate.tsx` (`StrictGate`), `src/components/AnnotationPanel.tsx`, `src/hooks/useConsolidationAlignment.ts`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-510: Override the consolidation gate
`req~con-510~1`

While the Manager works in strict mode, the system shall let the Manager open a gated paper for consolidation after a confirmation. The override shall last until the project is opened again.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts` (`overrideConsolidationGate`, `consolidationOverrides`), `src/components/StrictGate.tsx` (`StrictGate`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-CON-520: State that strict mode is not security
`req~con-520~1`

The person dialog, the strict mode section of the project editor and the documentation shall state that strict mode is a workflow aid and does not protect data against a person who edits the files or picks a different person.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/components/PersonPicker.tsx`, `src/components/StrictModeEditor.tsx`, `docs/annotation-schema.md` §9
- **Status:** Implemented

Needs: impl

Tags: Functional, Usability

### REQ-CON-530: Consolidate metadata corrections
`req~con-530~1`

The Metadata dialog in the Consolidation seat shall show one entry per paper with metadata overrides of the human seats, as a group of the fields title, authors, year and DOI. With one reviewer, the dialog in seat 1 shall show these entries for the overrides of seat 1. A field that no seat changed shall keep the value of the project file. A field shall be agreed only when every human seat changed it to the same value. Any other changed field shall be a disagreement. The dialog shall show the value of each seat, with the project value for a seat that did not change the field. Accept ("Update project metadata") shall write the values into the project file (REQ-DAT-450). Ignore shall keep the project file. After Accept or Ignore, the entry shall stay hidden until a seat changes its overrides again. "Accept all" shall skip entries with a disagreement.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/metadata.ts` (`mergeSeatMetadata`, `metadataFingerprint`), `src/components/MetadataDialog.tsx` (`MetadataDialog`), `src/state/store.ts` (`applyMetadataEdits`)
- **Verified by:** `src/model/metadata.test.ts` (`mergeSeatMetadata`), `src/state/store.metadata.test.ts` (`metadata consolidation`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-540: Lock finished work at the next save
`req~con-540~1`

In strict mode, the Finish button shall be green when every assigned paper of the person that is not locked has no validation issue in the seat of the person. Finish shall not lock by itself. Finish shall start a finish request. The first save after Finish shall lock the seat of the person on every assigned and finished paper, but only when the Finish button is green at that save. The locking save shall write `finishedAt` (ISO time) into the annotation file of that seat. Any edit before that save shall cancel the finish request. When the Finish button is not green, the save shall not lock, and the person shall keep editing. The locking save shall clear the undo history.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/strict.ts` (`seatLocked`), `src/state/store.ts` (`finishReady`, `finishPersonWork`, `save`), `src/components/StrictPersonBar.tsx` (`StrictPersonBar`), `src/model/project.ts` (`splitProjectFiles`, `assembleLegacyProjectJson`)
- **Verified by:** `src/state/store.strict.test.ts` (`edit lock`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-CON-550: Show locked work read-only
`req~con-550~1`

When the seat of the current paper is locked, the annotation panel shall show the banner "Finished. Ask the manager to reopen." and shall show the form read-only.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability, Usability)
- **Evidence:** `src/components/AnnotationPanel.tsx` (`AnnotationPanel`), `src/components/StrictLockBanner.tsx` (`StrictLockBanner`)
- **Verified by:** `src/components/StrictLockBanner.test.tsx`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability, Usability

### REQ-CON-560: Refuse edits of locked work in the store
`req~con-560~1`

The store shall refuse every edit of a locked seat on a paper: field values, add and remove entry, the finished checkbox, PDF marks, AI batch apply and metadata corrections. One guard `isLocked(paperId, seat)` shall decide for all these edit paths.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability, Reliability)
- **Evidence:** `src/model/strict.ts` (`seatLocked`), `src/state/store.ts` (`isLocked`)
- **Verified by:** `src/state/store.strict.test.ts` (`edit lock`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability, Reliability

### REQ-CON-570: Reopen locked work as the Manager
`req~con-570~1`

Only the Manager shall reopen a locked seat on a paper. The banner of a locked seat shall show a Reopen button to the Manager. Reopen shall ask for a confirmation. Reopen shall remove the finished flag and `finishedAt` of that seat, and shall write `reopenedAt` (ISO time) into the annotation file of that seat.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts` (`reopenSeat`), `src/components/StrictLockBanner.tsx` (`StrictLockBanner`)
- **Verified by:** `src/state/store.strict.test.ts` (`edit lock`), `src/components/StrictLockBanner.test.tsx`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability
