# Graph Report - slr-helper  (2026-12-10)

## Corpus Check
- 702 files · ~1,136,552 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 147 file(s) not represented in the graph (top: .toml 107, (none) 12, .tex 11)

## Summary
- 7635 nodes · 21862 edges · 267 communities (221 shown, 46 thin omitted)
- Extraction: 86% EXTRACTED · 14% INFERRED · 0% AMBIGUOUS · INFERRED: 2986 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `76cf8fce`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- run_git_capped
- Rust Docs/Builders
- vitest
- ResolvedDef
- metadata.ts
- LlmConfig
- providers.ts
- Git Repo Setup
- useT
- GraphView.tsx
- Rust Project Model
- ollamaApi.ts
- Project
- Ollama & Base URLs
- Rust LLM HTTP
- merge.ts
- LlmSettingsDialog.tsx
- model/project.ts
- ollama.ts
- model/validate.ts
- Diagram View
- i18n.ts
- Cypher Worker
- annotations.ts
- PaperList.tsx
- aiStore.ts
- systemone.ts
- store.ts
- sh
- AnnotationValueTree
- clone
- t
- Git Branch/Pull Ops
- Diagram Export
- Tauri Menu
- IP/Host Validation
- Dialog Close (Rust)
- quickstart.md
- align.ts
- ProjectLocation
- agent.ts
- settings.ts
- graphQuery.ts
- editorStore.ts
- pdfFolder.ts
- ProjectEditor.tsx
- Project editor
- VisibleIfDialog.tsx
- git.rs
- Requirements: LLM-Assisted Annotation
- localruntime.rs
- rich
- GitPlatform
- PlatformAdapter
- oftlib.py
- PdfViewer.tsx
- stashOps.ts
- runtime
- aiScreeningStore.ts
- DesktopAdapter
- useKeybindings
- duplicates.test.ts
- net.rs
- AiScreeningDialog.tsx
- references.ts
- Stage
- graphWorkbook.ts
- annotations.rs
- Requirements: LLM-Assisted Annotation
- PdfViewer.demo.test.tsx
- Requirements: Git Integration
- pump
- useConsolidationAlignment.test.tsx
- Build, CI, and Release
- Requirements: Git Integration
- tauri.conf.json
- architecture.js
- Requirements: Platform, Desktop Shell & File Handling
- merge.test.ts
- download_verified
- store.saveRace.test.ts
- hardware.rs
- update.rs
- refProblem
- Project editor
- paths.rs
- GraphView.test.tsx
- Field.tsx
- MemoryStorage
- Workspace shell
- similarity.ts
- ConsolidationDialog.tsx
- Requirements: Platform, Desktop Shell & File Handling
- schemaVersion.ts
- changes.ts
- Requirements: Multi-Reviewer Consolidation & Agreement
- server_flags_and_logs
- demoProject.test.ts
- applySplit
- Requirements: Multi-Reviewer Consolidation & Agreement
- model/schema.ts
- PDF viewer
- version.ts
- store.ai.test.ts
- annotationSplit.ts
- pdfReadingPosition.integration.test.tsx
- Project file loading
- Screening
- aiScreeningStore.test.ts
- Requirements: Screening
- Action
- PdfViewer.linkPreview.test.tsx
- .checkForNativeUpdate
- Requirements: Screening
- manager
- The transport: `SlrBridge` → snake_case commands
- Authoring a SaiLoR project file
- progressiveLoad.test.ts
- store.batch-unanimous.test.ts
- store.resyncDirty.test.ts
- Testing Strategy
- PdfViewer.marks.test.tsx
- deploy
- Git Integration
- steps
- check-site-links.js
- store.align.test.ts
- AgreementDialog.tsx
- data_dir
- ValidationDialog.tsx
- PdfViewer.interaction.test.tsx
- with
- Working with several reviewers
- PdfViewer.chrome.test.tsx
- LocalRuntimeApi
- resolveSchema
- Scenarios
- fetch
- StrictGate.test.tsx
- editorStore.schemaVersion.test.ts
- state
- gitStore.ts
- 18. Port leftovers (renderer, exports, git cap)
- steps
- steps
- Getting started
- protocol.rs
- PDF viewer
- tauri.ts
- 20. Phase 6 cutover
- steps
- scenarios.ts
- Annotation form
- Annotation value trees
- Online Demo and Project Site
- check-wiki-links.js
- Annotation form
- PaperList.test.tsx
- compilerOptions
- tauri-linux-gui
- requirements/index.md
- user-guide/README.md
- sailor
- SaiLoR User Guide
- duplicates.test.ts
- naiveClassify
- compilerOptions
- TODO: Capture the report screenshots
- Build SaiLoR from source
- run
- Git support
- Setting up a project
- Evaluation: Move from Electron to Tauri
- tauri-build
- env
- package.json
- Technical report
- stryker.config.json
- ci.yml
- jobs
- openwiki.yml
- scripts
- DemoBanner
- streamPapers
- release.yml
- Requirements ↔ Code Traceability Matrix
- build
- with
- 16. Phase 4 step 4 and Phase 5 progress (updater, release)
- 21. Platform gaps
- Requirements: Project File, Schema & Data Model
- Data model & project editor ([data-model.md](data-model.md))
- steps
- store.aimarks.test.ts
- Things to know
- with
- classifyPair
- Annotation schema
- demoAdapter.ts
- AiDialog.tsx
- wiki-assets/Home.md
- env
- Installing a release
- Requirements: Project File, Schema & Data Model
- Local Models and Ollama
- OpenFastTrace migration scripts
- 22. Reload guard and menu bar
- RecentEntry
- localCatalog.ts
- 5. Impact and risks
- updates
- jobs
- checksums
- release
- store.pdfFolder.test.ts
- demoArxivUrl
- consolidationAndMerge.integration.test.tsx
- setup.sh script
- pdfMarks.ts
- git-scenarios/README.md
- 19. Remaining project channels
- openwiki/index.md
- SaiLoR — Developer Documentation
- Translations
- bundle.sh
- 6. Migration plan
- AGENTS.md
- gui-entrypoint.sh
- store.equality.test.ts
- steps
- site.js
- CLAUDE.md
- adapter.ts
- self-hosted-runner
- ci.sh
- tsconfig.json
- .hadolint.yaml
- store.corruptFiles.test.ts
- audit.sh
- e2e.sh
- lint.sh
- linux-deps.sh
- pages.sh
- rust.sh
- sbom.sh
- trace.sh
- Keyring

## God Nodes (most connected - your core abstractions)
1. `t()` - 293 edges
2. `vitest` - 280 edges
3. `useStore` - 247 edges
4. `useT()` - 204 edges
5. `loadProject()` - 140 edges
6. `Session` - 115 edges
7. `SlrBridge` - 111 edges
8. `Requirements: LLM-Assisted Annotation` - 105 edges
9. `Requirements: LLM-Assisted Annotation` - 105 edges
10. `useEditorStore` - 93 edges

## Surprising Connections (you probably didn't know these)
- `REQ-DAT-450: Write agreed corrections into the project file` --references--> `applyProjectEdit()`  [INFERRED]
  docs/requirements-oft/data-model.md → src/model/metadata.ts
- `REQ-EDT-180: Select the metadata correction mode` --references--> `buildProjectJson()`  [INFERRED]
  docs/requirements-oft/data-model.md → src/state/editorStore.ts
- `REQ-EDT-200: Set the PDF folder and the Crossref lookup` --references--> `buildProjectJson()`  [INFERRED]
  docs/requirements-oft/data-model.md → src/state/editorStore.ts
- `REQ-DAT-450: Write agreed corrections into the project file` --references--> `applyProjectEdit()`  [INFERRED]
  docs/requirements/data-model.md → src/model/metadata.ts
- `REQ-EDT-180: Select the metadata correction mode` --references--> `buildProjectJson()`  [INFERRED]
  docs/requirements/data-model.md → src/state/editorStore.ts

## Import Cycles
- 2-file cycle: `src/model/diagram.ts -> src/model/diagramSvg.ts -> src/model/diagram.ts`
- 2-file cycle: `src/model/metadata.ts -> src/model/project.ts -> src/model/metadata.ts`

## Communities (267 total, 46 thin omitted)

### Community 1 - "Rust Docs/Builders"
Cohesion: 0.07
Nodes (63): Session, add_annot(), annotation(), collect_pdfs(), colors_dates_and_text_match_pdf_lib(), embed(), embed_marks(), embed_never_changes_an_approved_pdf_outside_the_project() (+55 more)

### Community 2 - "vitest"
Cohesion: 0.03
Nodes (60): Commit history, @testing-library/jest-dom, @testing-library/react, @testing-library/user-event, vitest, USAGE, writes, project (+52 more)

### Community 3 - "ResolvedDef"
Cohesion: 0.04
Nodes (99): REQ-LLM-350: Bounded judge review loop, REQ-LLM-610: Re-check already-filled fields, REQ-LLM-721: Detect silent input truncation, REQ-LLM-350: Bounded judge review loop, REQ-LLM-610: Re-check already-filled fields, REQ-LLM-721: Detect silent input truncation, Unanimous adoption, agreedValue() (+91 more)

### Community 4 - "metadata.ts"
Cohesion: 0.08
Nodes (49): REQ-ANN-200: Confirm each new PDF file, REQ-CON-530: Consolidate metadata corrections, REQ-DAT-440: Stable paper identifier on metadata correction, REQ-ANN-200: Confirm each new PDF file, REQ-CON-530: Consolidate metadata corrections, REQ-DAT-440: Stable paper identifier on metadata correction, Metadata corrections, badYear() (+41 more)

### Community 5 - "LlmConfig"
Cohesion: 0.02
Nodes (81): AI-assisted annotation (`src/llm`), Availability is gated twice, and defaults to off, The flow, The modules, Why the call goes through the Rust shell, Response parsing, AgentDeps, AgentResult (+73 more)

### Community 6 - "providers.ts"
Cohesion: 0.06
Nodes (65): REQ-LLM-720: Ollama native chat with explicit context, REQ-LLM-720: Ollama native chat with explicit context, Change Guidance, Model listing and reasoning effort, Extension points, The provider abstraction, runAgentTurn(), ANTHROPIC_WEB_SEARCH (+57 more)

### Community 8 - "useT"
Cohesion: 0.08
Nodes (62): App Initialization (`src/App.tsx`), UI components, react, App(), AiEvaluationDialog(), AnnotationPanel(), BranchSwitchPrompt(), ClosePrompt() (+54 more)

### Community 9 - "GraphView.tsx"
Cohesion: 0.06
Nodes (66): REQ-UI-210: Knowledge graph sub-graph and performance, REQ-UI-220: Knowledge graph relations, REQ-UI-250: Knowledge graph Cypher query in a background worker, REQ-UI-260: Knowledge graph image download, REQ-UI-210: Knowledge graph sub-graph and performance, REQ-UI-220: Knowledge graph relations, REQ-UI-250: Knowledge graph Cypher query in a background worker, REQ-UI-260: Knowledge graph image download (+58 more)

### Community 10 - "Rust Project Model"
Cohesion: 0.09
Nodes (67): Head, normalize(), annotations_dir_for(), annotations_folder_for(), batches_follow_links_only_inside_the_annotations_folder(), batches_use_the_papers_and_folder_listed_when_opened(), DEFAULT_ANNOTATIONS_DIR, deletable() (+59 more)

### Community 11 - "ollamaApi.ts"
Cohesion: 0.09
Nodes (10): Pull, LocalServerInfo, OllamaRunning, PullProgress, WebFetchResult, LocalServerResult, OllamaApi, OllamaResult (+2 more)

### Community 12 - "Project"
Cohesion: 0.08
Nodes (35): REQ-PLT-136: Resolve a save that met changed files, REQ-PLT-136: Resolve a save that met changed files, `AiUsageRecord`, `ProjectProvenance`, `ProjectProtocol`, In-memory types, `Paper`, `Project`, Props, agreePercent() (+27 more)

### Community 13 - "Ollama & Base URLs"
Cohesion: 0.09
Nodes (61): response(), base_url_refuses_link_local(), base_urls(), capabilities_of(), check_base_url(), client(), context_of(), delete() (+53 more)

### Community 14 - "Rust LLM HTTP"
Cohesion: 0.07
Nodes (50): API_KEY_SENTINEL, build_call_headers(), call(), call_can_be_aborted(), call_can_be_aborted_while_the_local_model_starts(), call_headers(), call_pins_the_origin_and_splices_the_key(), CallRequest (+42 more)

### Community 15 - "merge.ts"
Cohesion: 0.08
Nodes (71): REQ-GIT-580: Merge and commit metadata corrections, REQ-GIT-590: Keep finished work locked in a merge, REQ-GIT-600: Merge papers by PDF hash, REQ-GIT-580: Merge and commit metadata corrections, REQ-GIT-590: Keep finished work locked in a merge, REQ-GIT-600: Merge papers by PDF hash, Git integration ([git-integration.md](git-integration.md)), The merge (`src/git/merge.ts`) (+63 more)

### Community 16 - "LlmSettingsDialog.tsx"
Cohesion: 0.08
Nodes (52): REQ-LLM-732: Explicit context window per model, REQ-LLM-732: Explicit context window per model, Guided setup panels, Model plan and install, ContextFields(), hostedPreset(), HostedSystemOnePanel(), JEV_URL (+44 more)

### Community 17 - "model/project.ts"
Cohesion: 0.04
Nodes (106): Paper list, REQ-LST-10: List papers with status, REQ-LST-20: Two-mode search, REQ-LST-25: Case-sensitive paper search toggle, REQ-LST-60: Search and completeness performance, REQ-LST-70: Resume where the reviewer left off, REQ-LST-80: Mark corrected metadata in the paper list, REQ-LST-90: Mark a missing PDF file in the paper list (+98 more)

### Community 18 - "ollama.ts"
Cohesion: 0.09
Nodes (54): REQ-LLM-722: Local server discovery and model listing, REQ-LLM-723: Curated local model shortlist with consent sizes, REQ-LLM-722: Local server discovery and model listing, REQ-LLM-723: Curated local model shortlist with consent sizes, Model discovery, Checked, anthropicReasoning(), groqReasoning() (+46 more)

### Community 19 - "model/validate.ts"
Cohesion: 0.04
Nodes (65): Reference import, REQ-DAT-180: Total, non-throwing validation, REQ-DAT-190: Required, type, enum, and cardinality checks, REQ-DAT-200: Skip hidden fields in validation, REQ-DAT-210: Separate unannotated papers, REQ-DAT-215: Report hidden answers in validation, REQ-DAT-370: Convert LaTeX escapes, REQ-DAT-380: Extract PDF hints from references (+57 more)

### Community 20 - "Diagram View"
Cohesion: 0.04
Nodes (90): REQ-PDF-185: Show the screeners' highlights, REQ-PDF-190: Single-page view, REQ-UI-100: Open the Settings dialog, REQ-UI-130: Complete language files, REQ-UI-150: Open the Settings dialog from the help, REQ-UI-180: Keep focus inside open dialogs, REQ-UI-25: Project in the window title, REQ-UI-280: Diagram view and settings (+82 more)

### Community 21 - "i18n.ts"
Cohesion: 0.08
Nodes (22): REQ-UI-110: Language setting, REQ-UI-110: Language setting, AiSection(), GeneralSection(), LanguageSection(), SETTINGS_SECTIONS, current, fill() (+14 more)

### Community 22 - "Cypher Worker"
Cohesion: 0.04
Nodes (81): REQ-UI-230: Knowledge graph Cypher query, REQ-UI-240: Knowledge graph Cypher limits and safety, REQ-UI-400: Knowledge graph query box, REQ-UI-230: Knowledge graph Cypher query, REQ-UI-240: Knowledge graph Cypher limits and safety, REQ-UI-400: Knowledge graph query box, Cypher query, Knowledge graph (+73 more)

### Community 23 - "annotations.ts"
Cohesion: 0.16
Nodes (29): Cardinality: `min`, `max`, and repeatable groups, Field usage: guarding schema renames and removes, Orphaned answers, Annotation value tree, Edit: `setFieldValue` / `addInstance` / `removeInstance`, Prune: `pruneTree`, Layer 1 — Vitest unit tests, ensureInstance() (+21 more)

### Community 24 - "PaperList.tsx"
Cohesion: 0.06
Nodes (72): REQ-LST-30: Five-state annotation indicator, REQ-LST-40: Annotation progress filter, REQ-DAT-250: Derive finished when the checkbox is disabled, REQ-LST-30: Five-state annotation indicator, REQ-LST-40: Annotation progress filter, REQ-DAT-250: Derive finished when the checkbox is disabled, Annotation state and the finished flag (`src/model/annotationState.ts`), Completeness dot (+64 more)

### Community 25 - "aiStore.ts"
Cohesion: 0.06
Nodes (69): REQ-LLM-510: Resume an interrupted all-papers run, REQ-LLM-540: Role-based model assignment remembered per project, REQ-LLM-600: Collect schema remarks and per-field outcomes as feedback, REQ-LLM-680: Schema feedback saved to the feedback folder, REQ-LLM-510: Resume an interrupted all-papers run, REQ-LLM-540: Role-based model assignment remembered per project, REQ-LLM-600: Collect schema remarks and per-field outcomes as feedback, REQ-LLM-680: Schema feedback saved to the feedback folder (+61 more)

### Community 26 - "systemone.ts"
Cohesion: 0.07
Nodes (54): REQ-LLM-520: System One decision models for choice and yes/no fields, REQ-LLM-560: System One cross-check, REQ-LLM-711: System One question packing and label budgets, REQ-LLM-713: Hosted Clef via Cloudflare Workers AI, REQ-LLM-742: Report what the model could not handle (fields, state mode), REQ-LLM-520: System One decision models for choice and yes/no fields, REQ-LLM-560: System One cross-check, REQ-LLM-711: System One question packing and label budgets (+46 more)

### Community 27 - "store.ts"
Cohesion: 0.05
Nodes (65): Picking a seat (`ReviewerPrompt`), writeValue(), SplitRow, UpdateInfo, HISTORY_LIMIT, pushPast(), safeRemove(), adoptAndSave() (+57 more)

### Community 28 - "sh"
Cohesion: 0.25
Nodes (27): assert_openable(), bare_pair(), branch_switch_begin_abort_finish(), clone_pair(), commit_all(), commit_partial_restores_working_and_write_working(), configure(), contents() (+19 more)

### Community 29 - "AnnotationValueTree"
Cohesion: 0.06
Nodes (55): AnnotationNode (recursive renderer), Importing from a screening project, Task Routing, Counts and PRISMA totals, Decision writes and auto-advance, Focused tests, Reason usage tracking, Screening Mode (+47 more)

### Community 30 - "clone"
Cohesion: 0.11
Nodes (23): apply_managed_block(), carry_over_ref(), clone(), git_stash_list(), is_word(), js_trim(), list_stashes(), Managed (+15 more)

### Community 31 - "t"
Cohesion: 0.06
Nodes (56): REQ-UI-160: Show project entries only with a project, REQ-UI-170: Hide AI entries when AI is off, REQ-UI-190: Knowledge graph view, REQ-UI-20: Toolbar project controls, REQ-UI-270: Result view menu and tabs, REQ-UI-90: Settings dialog, REQ-UI-160: Show project entries only with a project, REQ-UI-170: Hide AI entries when AI is off (+48 more)

### Community 32 - "Git Branch/Pull Ops"
Cohesion: 0.04
Nodes (38): BranchSwitchStart, MergeStart, beginBranchSwitchResult, beginMergeCalls, beginMergeResult, beginPullResult, branchesResult, branchSwitchAbortCalls (+30 more)

### Community 33 - "Diagram Export"
Cohesion: 0.08
Nodes (44): REQ-UI-320: Diagram export, REQ-UI-370: Vector PDF export of diagrams, REQ-UI-320: Diagram export, REQ-UI-370: Vector PDF export of diagrams, Characters outside WinAnsi, Export, deflate(), DiagramFormat (+36 more)

### Community 34 - "Tauri Menu"
Cohesion: 0.07
Nodes (37): app_set_language(), app_urls_stay_in_the_window(), build_menu(), copy_never_overwrites_and_skips_missing(), copy_new(), data_dir_moves_once_and_never_overwrites(), DE, ES (+29 more)

### Community 35 - "IP/Host Validation"
Cohesion: 0.07
Nodes (32): ACCEPT, blocked_addresses(), blocked_hostnames(), body_is_capped(), charset(), check_public_host(), client(), content_types() (+24 more)

### Community 36 - "Dialog Close (Rust)"
Cohesion: 0.09
Nodes (32): app_reload(), app_save_complete(), ask_user(), CANCEL, Choice, choice(), Cancel, Discard (+24 more)

### Community 37 - "quickstart.md"
Cohesion: 0.32
Nodes (3): Files, Files, Files

### Community 38 - "align.ts"
Cohesion: 0.10
Nodes (42): REQ-CON-160: Widen frozen alignments for late reviewers, REQ-CON-410: Align repeated entries independent of entry order, REQ-CON-160: Widen frozen alignments for late reviewers, REQ-CON-410: Align repeated entries independent of entry order, Matching the reviewers' repeated entries (`src/consolidate/`), Freezing and widening, Similarity, Stored alignment and persistence (+34 more)

### Community 39 - "ProjectLocation"
Cohesion: 0.07
Nodes (17): ProjectLocation, FixturePaper, LOCATION, mockPlatform, folderPicked, LOCATION, mockPlatform, mockPlatform (+9 more)

### Community 40 - "agent.ts"
Cohesion: 0.09
Nodes (35): REQ-LLM-360: Treat fetched web content as untrusted data, REQ-LLM-620: Provider-native web search (optional, agent mode), REQ-LLM-833: Limit the URLs the agent fetches, REQ-LLM-360: Treat fetched web content as untrusted data, REQ-LLM-620: Provider-native web search (optional, agent mode), REQ-LLM-833: Limit the URLs the agent fetches, FittedText, AGENT_TOOLS (+27 more)

### Community 41 - "settings.ts"
Cohesion: 0.12
Nodes (29): REQ-PLT-450: Open the demo in English, REQ-PLT-450: Open the demo in English, Key Actions, Settings & Theming (`src/state/settings.ts`), State Management, State Shape, applyFontScale(), applyTheme() (+21 more)

### Community 42 - "graphQuery.ts"
Cohesion: 0.08
Nodes (40): REQ-UI-200: Knowledge graph query, REQ-UI-200: Knowledge graph query, Cypher subset, Filter with depth queries, Knowledge Graph View, Node-type filter, statistics and saved filters, Nodes drawer, Tests and requirements (+32 more)

### Community 43 - "editorStore.ts"
Cohesion: 0.04
Nodes (103): REQ-EDT-100: Unique toggle and compare-by picker, REQ-EDT-120: Validate strict mode settings on load, REQ-EDT-310: Preview the draft schema as an annotation form, REQ-EDT-320: Show the schema problems instead of the preview, REQ-EDT-41: Move answers with a renamed or moved field, REQ-EDT-100: Unique toggle and compare-by picker, REQ-EDT-120: Validate strict mode settings on load, REQ-EDT-310: Preview the draft schema as an annotation form (+95 more)

### Community 44 - "pdfFolder.ts"
Cohesion: 0.14
Nodes (25): PDF folder watch, REQ-DAT-540: Find new PDF files by file hash, REQ-DAT-550: Propose metadata for a new PDF file, REQ-DAT-570: Keep papers and identifiers on a scan, PDF folder watch, REQ-DAT-540: Find new PDF files by file hash, REQ-DAT-550: Propose metadata for a new PDF file, REQ-DAT-570: Keep papers and identifiers on a scan (+17 more)

### Community 45 - "ProjectEditor.tsx"
Cohesion: 0.08
Nodes (43): REQ-EDT-46: Own annotations folder for a project started from screening, REQ-EDT-46: Own annotations folder for a project started from screening, How it works, Sibling projects sharing a folder, AiUsageDisclosure(), providerLabel(), DropPosition, DropTarget (+35 more)

### Community 46 - "Project editor"
Cohesion: 0.05
Nodes (86): REQ-CON-500: Gate consolidation until all persons finish, REQ-CON-510: Override the consolidation gate, REQ-CON-540: Lock finished work at the next save, REQ-CON-560: Refuse edits of locked work in the store, Project editor, REQ-EDT-10: Validate drafts before save, REQ-EDT-130: Manage persons in the project editor, REQ-EDT-140: Assign papers to persons (+78 more)

### Community 47 - "VisibleIfDialog.tsx"
Cohesion: 0.11
Nodes (45): REQ-EDT-60: Edit schema tree graphically, REQ-EDT-60: Edit schema tree graphically, Editing a gate: the VisibleIfDialog, DropTarget, addEntryAt(), buildTargets(), canMoveEntry(), ConditionGroup() (+37 more)

### Community 48 - "git.rs"
Cohesion: 0.05
Nodes (163): add_and_commit(), ALLOWED_SCHEMES, annotation_authors(), annotation_authors_parser(), annotations_rel_dir(), apply_repo_setup(), as_run(), assert_inside_root() (+155 more)

### Community 49 - "Requirements: LLM-Assisted Annotation"
Cohesion: 0.04
Nodes (57): REQ-LLM-10: Support multiple LLM providers, REQ-LLM-110: Deliver the paper as text or PDF, REQ-LLM-120: Refuse text delivery of image-only PDFs, REQ-LLM-130: Anti-hallucination prompt rules, REQ-LLM-140: Flatten schema text in prompts, REQ-LLM-150: Bind replies to their run, REQ-LLM-160: Discard superseded runs, REQ-LLM-170: Validate every suggestion against the schema (+49 more)

### Community 50 - "localruntime.rs"
Cohesion: 0.07
Nodes (34): allowed_download_url(), assets(), CANCELLED, CLEF, COMMUNITY, CREATE_NO_WINDOW, DATA_DIR_NAME, download_hosts() (+26 more)

### Community 51 - "rich"
Cohesion: 0.27
Nodes (20): REQ-UI-120: Translated user interface, REQ-UI-120: Translated user interface, annotateHelp(), annotateKeys(), commonFaqs(), editorHelp(), editorKeys(), Faq() (+12 more)

### Community 52 - "GitPlatform"
Cohesion: 0.06
Nodes (6): Why desktop-shell-only, Layer 2 — Integration suite, The Rust shell in `src-tauri/src/git.rs`, Building & testing, Mutation tests, GitPlatform

### Community 53 - "PlatformAdapter"
Cohesion: 0.04
Nodes (9): How a call crosses the seam, On-disk layout, Quick Commands, Repository Layout, SaiLoR — Quickstart, Tech Stack, What is SaiLoR?, OsInfo (+1 more)

### Community 54 - "oftlib.py"
Cohesion: 0.07
Nodes (31): convert(), fix_links(), needs(), render(), tags(), apply(), main(), plan() (+23 more)

### Community 55 - "PdfViewer.tsx"
Cohesion: 0.12
Nodes (22): Internal-link hover previews, clearHighlights(), destinationPoint(), LinkPreviewImage, MarkOpenEvent, MarkOverlayItem(), markTooltipCoords(), useClampedAnchor() (+14 more)

### Community 56 - "stashOps.ts"
Cohesion: 0.13
Nodes (28): mergeBlockingPaths(), BRANCH_SWITCH_STASH_MESSAGE, MANUAL_STASH_PREFIX, parseStashList(), STASH_LIST_FORMAT, stashBranchName(), StashOrigin, branchFromStash() (+20 more)

### Community 57 - "runtime"
Cohesion: 0.15
Nodes (23): digests_and_tags(), display(), extract(), find_binary(), find_system(), get_json(), includes_route(), install_into() (+15 more)

### Community 58 - "aiScreeningStore.ts"
Cohesion: 0.05
Nodes (67): RFC-9110, REQ-LLM-440: Retry with backoff on rate limits/overload, REQ-LLM-500: Parallel all-papers runs, REQ-LLM-530: Keyless local targets, REQ-LLM-640: Conservative default ticks for screening proposals, REQ-LLM-440: Retry with backoff on rate limits/overload, REQ-LLM-500: Parallel all-papers runs, REQ-LLM-530: Keyless local targets (+59 more)

### Community 59 - "DesktopAdapter"
Cohesion: 0.06
Nodes (14): PdfFolderScan, PdfSource, PickedPdf, SharedAnnotations, OpenedHead, baseName(), DesktopAdapter, MAX_RECENTS (+6 more)

### Community 60 - "useKeybindings"
Cohesion: 0.14
Nodes (22): REQ-LST-50: Keyboard navigation, REQ-UI-10: Global keyboard shortcuts, REQ-CON-460: Show only assigned papers, REQ-LST-50: Keyboard navigation, REQ-UI-10: Global keyboard shortcuts, REQ-CON-460: Show only assigned papers, REQ-PLT-120: Guard reload shortcuts, REQ-PLT-310: Application undo via menu (+14 more)

### Community 61 - "duplicates.test.ts"
Cohesion: 0.18
Nodes (18): REQ-DAT-320: Duplicate matching rules, REQ-DAT-320: Duplicate matching rules, Cost guards, diceOfSets(), DupReason, foldDiacritics(), fuzzyScoreAtLeast(), halfSumAbsDiff() (+10 more)

### Community 62 - "net.rs"
Cohesion: 0.10
Nodes (13): llm_abort(), abort(), abort_and_timeout(), Flight, IN_FLIGHT, NO_REDIRECT, serve(), Server (+5 more)

### Community 63 - "AiScreeningDialog.tsx"
Cohesion: 0.10
Nodes (26): Annotation names and descriptions, react-dom, AiPreviewNotice(), AiScreeningDialog(), allPapersWarning(), ENGINE_INFO, modelOption(), Notes() (+18 more)

### Community 64 - "references.ts"
Cohesion: 0.13
Nodes (34): REQ-DAT-360: Parse BibTeX, RIS, and CSL-JSON, REQ-DAT-360: Parse BibTeX, RIS, and CSL-JSON, Reference-file parsing (`src/model/references.ts`), appendRis(), cleanBibPathSegment(), cleanBibValue(), collapseSpace(), detectFormat() (+26 more)

### Community 65 - "Stage"
Cohesion: 0.23
Nodes (3): review(), start(), Stage

### Community 66 - "graphWorkbook.ts"
Cohesion: 0.07
Nodes (54): REQ-CON-290: Compute Krippendorff's alpha, REQ-CON-300: Report degenerate metric cases, REQ-CON-290: Compute Krippendorff's alpha, REQ-CON-300: Report degenerate metric cases, METRICS, MetricSpec, COHEN, AgreementInput (+46 more)

### Community 67 - "annotations.rs"
Cohesion: 0.08
Nodes (46): annotations_dir_users(), base_name(), collide_needs_same_kind_and_a_shared_paper(), colliding(), files_collide(), folder_ok(), is_screening(), known() (+38 more)

### Community 68 - "Requirements: LLM-Assisted Annotation"
Cohesion: 0.03
Nodes (71): REQ-LLM-100: Ask only about unanswered fields, REQ-LLM-390: Annotate all papers only after a consequences warning, REQ-LLM-470: AI reviewer seat, REQ-LLM-630: AI-assisted screening proposals, REQ-LLM-650: AI seat in screening projects, REQ-LLM-100: Ask only about unanswered fields, REQ-LLM-10: Support multiple LLM providers, REQ-LLM-110: Deliver the paper as text or PDF (+63 more)

### Community 69 - "PdfViewer.demo.test.tsx"
Cohesion: 0.33
Nodes (3): load(), mockPlatform, st()

### Community 70 - "Requirements: Git Integration"
Cohesion: 0.03
Nodes (63): REQ-GIT-100: Clone a project repository, REQ-GIT-10: Use the user's installed git, REQ-GIT-110: Detect repository context on open, REQ-GIT-120: Show working-tree status and diff, REQ-GIT-130: Field-level review of project changes, REQ-GIT-140: Whole-file fallback for structural changes, REQ-GIT-150: Commit a subset of field changes, REQ-GIT-160: Confirm mixed discard commits (+55 more)

### Community 71 - "pump"
Cohesion: 0.43
Nodes (3): pump(), ring_log_keeps_the_last_lines(), RingLog

### Community 72 - "useConsolidationAlignment.test.tsx"
Cohesion: 0.13
Nodes (21): REQ-CON-255: Run the automatic steps only once per state of the reviews, REQ-CON-255: Run the automatic steps only once per state of the reviews, `align.ts` is a structural no-op here, and needs no guard, Batch-adopting across the whole project (`adoptAllUnanimousAnnotations`), Batch operations, Readiness checks, Scheduling, When the automatic steps are allowed to run (+13 more)

### Community 73 - "Build, CI, and Release"
Cohesion: 0.14
Nodes (14): Build, CI, and Release, Build pipeline, CI: `.github/workflows/ci.yml`, Generation, Linux Docker build, Loop prevention, Makefile targets, Mirroring (publish ↔ import) (+6 more)

### Community 74 - "Requirements: Git Integration"
Cohesion: 0.03
Nodes (60): REQ-GIT-100: Clone a project repository, REQ-GIT-10: Use the user's installed git, REQ-GIT-110: Detect repository context on open, REQ-GIT-120: Show working-tree status and diff, REQ-GIT-130: Field-level review of project changes, REQ-GIT-140: Whole-file fallback for structural changes, REQ-GIT-150: Commit a subset of field changes, REQ-GIT-160: Confirm mixed discard commits (+52 more)

### Community 75 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 76 - "architecture.js"
Cohesion: 0.26
Nodes (20): addEdge(), anchor(), build(), chip(), detail(), edgePath(), el(), flowNodes() (+12 more)

### Community 77 - "Requirements: Platform, Desktop Shell & File Handling"
Cohesion: 0.04
Nodes (56): REQ-PLT-100: Prompt on close with unsaved changes, REQ-PLT-10: Desktop-only operation, REQ-PLT-110: Keep project open on failed save, REQ-PLT-11: Single application instance, REQ-PLT-130: Preserve newer changes during save, REQ-PLT-135: Stop saving over externally changed files, REQ-PLT-140: Recent projects list, REQ-PLT-150: Re-check recents on display (+48 more)

### Community 78 - "merge.test.ts"
Cohesion: 0.12
Nodes (12): REQ-GIT-255: Merge the schema node by node, REQ-GIT-255: Merge the schema node by node, MergeOutcome, mergeResultProblem(), paper(), PaperOpts, project(), ProjectOpts (+4 more)

### Community 79 - "download_verified"
Cohesion: 0.17
Nodes (11): Allow, content_range_starts_at(), Download, download_verified(), Emit, get(), host_of(), LOOPBACK (+3 more)

### Community 80 - "store.saveRace.test.ts"
Cohesion: 0.14
Nodes (8): batchGates, BIG, config, mockPlatform, OTHER, saveGates, saves, SMALL

### Community 81 - "hardware.rs"
Cohesion: 0.24
Nodes (20): backends(), disk_free(), Gpu, gpu(), HardwareInfo, has_word(), local_probe(), named() (+12 more)

### Community 82 - "update.rs"
Cohesion: 0.17
Nodes (9): error(), only_appimage_windows_and_macos_self_update(), Pending, percent(), percent_needs_a_known_total_and_caps_at_100(), self_update_supported(), update_check(), update_download() (+1 more)

### Community 83 - "refProblem"
Cohesion: 0.21
Nodes (13): 4. The hard part: shared TypeScript, Build Configuration, Deleting a branch, The renderer never names an argv, Security gates: input never chooses argv, hasControlChar(), RefProblem, refProblem() (+5 more)

### Community 84 - "Project editor"
Cohesion: 0.10
Nodes (25): REQ-DAT-470: Propose corrections from the PDF files, REQ-DAT-470: Propose corrections from the PDF files, App(), Opened, A missing abstract is extracted from the PDF, and flagged durably, PDF metadata extraction, react-pdf, abstractFromLines() (+17 more)

### Community 85 - "paths.rs"
Cohesion: 0.12
Nodes (27): content_problem(), feedback_dir_for(), FeedbackFile, file_name_problem(), list_feedback(), MAX_FEEDBACK_BYTES, name_and_content_rules(), project_list_feedback() (+19 more)

### Community 86 - "GraphView.test.tsx"
Cohesion: 0.11
Nodes (8): ctx, FakeWorker, listed(), nodeList(), PointerEventPolyfill, query(), saved, submit()

### Community 87 - "Field.tsx"
Cohesion: 0.18
Nodes (18): REQ-ANN-20: Type-specific field controls, REQ-ANN-20: Type-specific field controls, Field component, AnnotationFormContext, AnnotationFormWrites, AnnotationNodeProps, Field(), FieldLinkPopoverProps (+10 more)

### Community 89 - "Workspace shell"
Cohesion: 0.09
Nodes (23): REQ-UI-140: Right-to-left layout, REQ-PDF-185: Show the screeners' highlights, REQ-PDF-190: Single-page view, REQ-UI-100: Open the Settings dialog, REQ-UI-130: Complete language files, REQ-UI-140: Right-to-left layout, REQ-UI-150: Open the Settings dialog from the help, REQ-UI-180: Keep focus inside open dialogs (+15 more)

### Community 90 - "similarity.ts"
Cohesion: 0.37
Nodes (11): REQ-CON-180: Type-aware value comparison, REQ-CON-180: Type-aware value comparison, blank(), computeStringSimilarity(), levenshtein(), levenshteinRatio(), NO_EVIDENCE, normalizeText() (+3 more)

### Community 91 - "ConsolidationDialog.tsx"
Cohesion: 0.05
Nodes (71): Agreement and the disagreement overview, AI is not available in Consolidation, Dropdown component, Multiple reviewers & Consolidation, Per-field verdict coloring (`ConsolidationVerdicts`), Readiness: what Consolidation can act on (`readiness.ts`), Reused verbatim, and the one thing that had to be scoped, Semantic equality (`Paper.equal`) (+63 more)

### Community 92 - "Requirements: Platform, Desktop Shell & File Handling"
Cohesion: 0.04
Nodes (56): REQ-PLT-100: Prompt on close with unsaved changes, REQ-PLT-10: Desktop-only operation, REQ-PLT-110: Keep project open on failed save, REQ-PLT-11: Single application instance, REQ-PLT-130: Preserve newer changes during save, REQ-PLT-135: Stop saving over externally changed files, REQ-PLT-140: Recent projects list, REQ-PLT-150: Re-check recents on display (+48 more)

### Community 93 - "schemaVersion.ts"
Cohesion: 0.19
Nodes (22): REQ-DAT-167: Carry answers across renames and moves, REQ-DAT-167: Carry answers across renames and moves, Where the draft's moves become version history, Schema versions: renames and moves, atHistory(), mergedSchemaVersion(), withMoves(), absorbedInto() (+14 more)

### Community 94 - "changes.ts"
Cohesion: 0.06
Nodes (53): REQ-GIT-170: Stage only the project's own files, REQ-GIT-170: Stage only the project's own files, Field-level commit review, Git, Merging another branch, Not weakening git, only removing what cannot work here, Rejected: streamed clone progress and a cancel button, Renderer-named paths are allowlisted to what a dialog actually produced (+45 more)

### Community 95 - "Requirements: Multi-Reviewer Consolidation & Agreement"
Cohesion: 0.04
Nodes (48): REQ-CON-100: Deterministic multi-reviewer alignment, REQ-CON-10: Isolate reviewer seats, REQ-CON-110: Similarity threshold for merging, REQ-CON-115: Compare single entries of a repeatable field regardless of similarity, REQ-CON-120: Persist only slot membership, REQ-CON-130: Grow-only consolidated tree on alignment, REQ-CON-140: Alignment as single undo step, REQ-CON-150: Freeze answered alignments (+40 more)

### Community 96 - "server_flags_and_logs"
Cohesion: 0.40
Nodes (5): build_server_args(), digits(), explain_start_failure(), parse_server_log(), server_flags_and_logs()

### Community 97 - "demoProject.test.ts"
Cohesion: 0.18
Nodes (8): REQ-PLT-454: Bundle a PDF for every demo paper, REQ-PLT-454: Bundle a PDF for every demo paper, project, consolidatedFiles, DEMO_FILE_NAME, DEMO_PDF_FILES, demoPdfUrl(), seatFiles

### Community 98 - "applySplit"
Cohesion: 0.22
Nodes (3): applySplit(), SplitFs, SplitProject

### Community 99 - "Requirements: Multi-Reviewer Consolidation & Agreement"
Cohesion: 0.04
Nodes (53): REQ-CON-550: Show locked work read-only, REQ-CON-570: Reopen locked work as the Manager, REQ-CON-100: Deterministic multi-reviewer alignment, REQ-CON-10: Isolate reviewer seats, REQ-CON-110: Similarity threshold for merging, REQ-CON-115: Compare single entries of a repeatable field regardless of similarity, REQ-CON-120: Persist only slot membership, REQ-CON-130: Grow-only consolidated tree on alignment (+45 more)

### Community 100 - "model/schema.ts"
Cohesion: 0.03
Nodes (80): Annotation Schema and Validation, Field types, How a reference resolves, Resolution: structural rules, The authoring type and the resolved type, Visibility gates (`visibleIf`), Where this fits, Zod validation of the raw JSON (+72 more)

### Community 101 - "PDF viewer"
Cohesion: 0.11
Nodes (19): PDF viewer, REQ-PDF-100: Edit marks via popover, REQ-PDF-10: Render the paper's PDF, REQ-PDF-110: Per-seat mark scoping, REQ-PDF-120: Mark edits are undoable, REQ-PDF-140: Selection through marks, REQ-PDF-150: Reference hover previews, REQ-PDF-160: Export marks into a PDF (+11 more)

### Community 102 - "version.ts"
Cohesion: 0.23
Nodes (13): In-app self-update (tauri-plugin-updater), Update check, CHECK_INTERVAL_MS, comparePre(), fetchLatestRelease(), isHttps(), isNewerVersion(), NEW_ISSUE_URL (+5 more)

### Community 103 - "store.ai.test.ts"
Cohesion: 0.24
Nodes (12): ann(), apply(), claimOf(), evidence(), findings(), loadAiSeatProject(), mockPlatform, paperById() (+4 more)

### Community 104 - "annotationSplit.ts"
Cohesion: 0.32
Nodes (11): The annotations folder (shared-folder rules), fit(), Known, known(), linkFit(), planSplit(), SplitFile, SplitPlan (+3 more)

### Community 105 - "pdfReadingPosition.integration.test.tsx"
Cohesion: 0.14
Nodes (7): handle, mockPlatform, project, renderedPages, schema, StubResizeObserver, textLayerCallbacks

### Community 106 - "Project file loading"
Cohesion: 0.18
Nodes (11): Project file loading, REQ-DAT-100: Mark PDF-extracted abstracts, REQ-DAT-10: Reject invalid JSON with a message, REQ-DAT-20: Bound input nesting depth, REQ-DAT-30: Report structural errors per path, REQ-DAT-40: Preserve unknown keys, REQ-DAT-50: Reject duplicate paper identifiers, REQ-DAT-60: Require paper identity and PDF (+3 more)

### Community 107 - "Screening"
Cohesion: 0.22
Nodes (9): AI proposals, Excluding, with a reason, Renaming a reason, Screening, Several reviewers, Starting the next phase from a screening project, The fast keyboard flow, The summary (+1 more)

### Community 108 - "aiScreeningStore.test.ts"
Cohesion: 0.22
Nodes (11): ai(), calls, CHAT, configs, mockPlatform, openAll(), openOne(), project() (+3 more)

### Community 109 - "Requirements: Screening"
Cohesion: 0.05
Nodes (40): REQ-SCR-100: Exclude-with-reason as single undo step, REQ-SCR-10: Identify screening projects by configuration, REQ-SCR-110: Auto-advance after deciding, REQ-SCR-120: Toggle decision back to undecided, REQ-SCR-130: Restrict reason entry to excluded papers, REQ-SCR-140: Screening keyboard shortcuts, REQ-SCR-150: Reject AI suggestions in screening projects, REQ-SCR-160: Adopt unanimous screening values (+32 more)

### Community 110 - "Action"
Cohesion: 0.17
Nodes (13): Action, action(), About, CloseWindow, Emit, Fullscreen, Github, Minimize (+5 more)

### Community 111 - "PdfViewer.linkPreview.test.tsx"
Cohesion: 0.17
Nodes (5): fakePage1Annotations, fakePdfDoc, GENERIC_RECT, mockPlatform, MockResizeObserver

### Community 113 - "Requirements: Screening"
Cohesion: 0.05
Nodes (40): REQ-SCR-100: Exclude-with-reason as single undo step, REQ-SCR-10: Identify screening projects by configuration, REQ-SCR-110: Auto-advance after deciding, REQ-SCR-120: Toggle decision back to undecided, REQ-SCR-130: Restrict reason entry to excluded papers, REQ-SCR-140: Screening keyboard shortcuts, REQ-SCR-150: Reject AI suggestions in screening projects, REQ-SCR-160: Adopt unanimous screening values (+32 more)

### Community 114 - "manager"
Cohesion: 0.20
Nodes (6): app_set_dirty(), main(), os_info(), probe_auto(), focus_main(), State

### Community 115 - "The transport: `SlrBridge` → snake_case commands"
Cohesion: 0.17
Nodes (11): LLM targets and API-key handling (`llm.rs`), Migration context, Network plumbing (`net.rs`) and the web-fetch SSRF guard (`webfetch.rs`), Other shell behavior (`shell.rs`), Self-update (`update.rs`), `slr-file://` serving (`protocol.rs`), Tauri Shell, IPC and Self-Update, Tests (+3 more)

### Community 116 - "Authoring a SaiLoR project file"
Cohesion: 0.05
Nodes (37): 10. Screening projects, 1. Overview, 2. File structure at a glance, 3.1 Simple fields (string, number, boolean, year), 3.2 Enum fields: constraining a string to a set of options, 3.3 Groups and nested taxonomies, 3.4 Cardinality: `min` and `max`, 3.5 Repeatable groups (multiple parallel sub‑trees) (+29 more)

### Community 117 - "progressiveLoad.test.ts"
Cohesion: 0.20
Nodes (8): config, gate, head, mockPlatform, only(), papers, readPapers, release()

### Community 118 - "store.batch-unanimous.test.ts"
Cohesion: 0.24
Nodes (9): claimsOf(), findingCE(), findingCM(), mockPlatform, st(), swappedProject(), swappedSchema, trapProject() (+1 more)

### Community 119 - "store.resyncDirty.test.ts"
Cohesion: 0.29
Nodes (6): config, handle, mockPlatform, onDisk, relevant(), st()

### Community 120 - "Testing Strategy"
Cohesion: 0.18
Nodes (11): CI gating, `ci.yml` — eight jobs, Layer 3 — Rust unit tests, Layer 4 — The e2e probe, `release.yml` — not a test gate, Requirement tracing and mutation testing, `scripts/ci.sh` — the provider-agnostic renderer pipeline, Testing Strategy (+3 more)

### Community 121 - "PdfViewer.marks.test.tsx"
Cohesion: 0.20
Nodes (3): mockPlatform, MockResizeObserver, rect

### Community 122 - "deploy"
Cohesion: 0.06
Nodes (34): runs-on, steps, timeout-minutes, concurrency, cancel-in-progress, group, environment, needs (+26 more)

### Community 123 - "Git Integration"
Cohesion: 0.20
Nodes (8): Concurrent reads: `readAllConcurrently`, Git Integration, Merge preview, backup refs and Undo last merge, Tests that matter, The `gitStore` state machine (`src/state/gitStore.ts`), The pull / merge / branch-switch conflict-resolution flow, readAllConcurrently(), CloneState

### Community 124 - "steps"
Cohesion: 0.07
Nodes (28): concurrency, cancel-in-progress, group, BASE, jobs, links, runs-on, steps (+20 more)

### Community 125 - "check-site-links.js"
Cohesion: 0.22
Nodes (8): attributeValues(), demoDir, errors, htmlFiles(), idCache, idsOf(), pages, root

### Community 126 - "store.align.test.ts"
Cohesion: 0.22
Nodes (6): claimsOf(), mockPlatform, schema, st(), swapped, TEST_USAGE

### Community 127 - "AgreementDialog.tsx"
Cohesion: 0.33
Nodes (8): What the agreement numbers do and do not cover, Inter-rater agreement statistics, copyText(), AgreementDialog(), PerFieldTable(), perFieldTsv(), MenuItem, needsAlignmentCount()

### Community 128 - "data_dir"
Cohesion: 0.15
Nodes (28): CATALOG, catalog_matches_the_renderer(), data_dir(), disk_free(), emitter(), Entry, entry(), find_entry() (+20 more)

### Community 129 - "ValidationDialog.tsx"
Cohesion: 0.36
Nodes (9): BackIcon(), ForwardIcon(), IssueList(), JumpButton(), KIND_KEY, matchesQuery(), PaperFilter(), TargetIcon() (+1 more)

### Community 130 - "PdfViewer.interaction.test.tsx"
Cohesion: 0.22
Nodes (3): mockPlatform, MockResizeObserver, zeroRect

### Community 131 - "with"
Cohesion: 0.07
Nodes (27): runs-on, steps, timeout-minutes, concurrency, cancel-in-progress, group, jobs, compile (+19 more)

### Community 132 - "Working with several reviewers"
Cohesion: 0.25
Nodes (8): AI evaluation, Consolidation, ⚠ Disagreements and ⚖ Agreement, Metadata corrections in Consolidation, Picking a seat, Reviewer-seat identity, Strict mode, Working with several reviewers

### Community 135 - "resolveSchema"
Cohesion: 0.07
Nodes (51): REQ-LLM-300: Report run progress, REQ-LLM-300: Report run progress, Why a misbehaving model cannot corrupt a project, Contents, Where to Go Next, AI-Assisted Annotation, End-to-end flow, Paths and field selection (+43 more)

### Community 136 - "Scenarios"
Cohesion: 0.10
Nodes (20): `conflict-markers`, `conflicting-renames`, `detached-head`, `disjoint-reviewers`, `rename-vs-edit`, `repo-setup-existing`, `repo-setup-fresh`, `risky-local-config` (+12 more)

### Community 137 - "fetch"
Cohesion: 0.25
Nodes (8): client(), download_can_be_cancelled(), download_verifies_resumes_and_refuses(), fetch(), local_cancel(), Progress, temp_dir(), builder()

### Community 138 - "StrictGate.test.tsx"
Cohesion: 0.15
Nodes (13): BASE, HW, localRuntime(), MODEL_PLAN, ollamaPlatform(), platform, RT_PLAN, saveLlmConfig (+5 more)

### Community 139 - "editorStore.schemaVersion.test.ts"
Cohesion: 0.33
Nodes (5): es(), mockPlatform, PROJECT, saved, uidOf()

### Community 140 - "state"
Cohesion: 0.18
Nodes (19): kill(), launch(), LaunchError, local_logs(), lock(), probe_route(), Running, running() (+11 more)

### Community 141 - "gitStore.ts"
Cohesion: 0.06
Nodes (39): REQ-GIT-550: Show a dry-run summary before a merge, REQ-GIT-550: Show a dry-run summary before a merge, 15. Phase 3 progress, The module layout, Output parsing (`src/git/output.ts`), AVAILABLE, REPO, deriveGitInfo() (+31 more)

### Community 142 - "18. Port leftovers (renderer, exports, git cap)"
Cohesion: 0.25
Nodes (8): 18.1 Project and revision assembly, 18.2 Exports, 18.3 Git output cap, 18.4 Desktop shell detection, 18.5 Update UI, 18.6 Close guard, 18.7 Verification and gaps, 18. Port leftovers (renderer, exports, git cap)

### Community 143 - "steps"
Cohesion: 0.09
Nodes (22): concurrency, cancel-in-progress, group, GH_TOKEN, jobs, publish, name, on (+14 more)

### Community 144 - "steps"
Cohesion: 0.09
Nodes (21): concurrency, cancel-in-progress, group, GH_TOKEN, if, runs-on, steps, jobs (+13 more)

### Community 145 - "Getting started"
Cohesion: 0.09
Nodes (22): Adding new PDFs from a folder, Annotating with AI, Changing the language, Correcting paper metadata, Creating diagrams, Exploring the knowledge graph, Filtering by annotation state, Finding a paper (+14 more)

### Community 146 - "protocol.rs"
Cohesion: 0.17
Nodes (10): get(), parse_range(), plus_in_query_is_a_space_like_url_search_params(), preflight(), ranges(), respond(), serve(), setup() (+2 more)

### Community 147 - "PDF viewer"
Cohesion: 0.10
Nodes (20): PDF viewer, REQ-PDF-100: Edit marks via popover, REQ-PDF-10: Render the paper's PDF, REQ-PDF-110: Per-seat mark scoping, REQ-PDF-120: Mark edits are undoable, REQ-PDF-140: Selection through marks, REQ-PDF-150: Reference hover previews, REQ-PDF-160: Export marks into a PDF (+12 more)

### Community 148 - "tauri.ts"
Cohesion: 0.04
Nodes (75): REQ-DAT-172: Highlight file names by project kind, REQ-DAT-172: Highlight file names by project kind, REQ-PLT-230: Renderer sandboxing, REQ-PLT-40: Split project storage, REQ-PLT-41: Write only changed files, REQ-PLT-459: Load project files off the main thread, REQ-PLT-230: Renderer sandboxing, REQ-PLT-40: Split project storage (+67 more)

### Community 149 - "20. Phase 6 cutover"
Cohesion: 0.25
Nodes (7): 20.1 Removed, 20.2 App identity, 20.3 Probe build, 20.5 Workflows, 20.6 Not done, 20.7 Window title and Close project button, 20. Phase 6 cutover

### Community 150 - "steps"
Cohesion: 0.10
Nodes (20): jobs, mutation, runs-on, steps, timeout-minutes, name, on, workflow_dispatch (+12 more)

### Community 151 - "scenarios.ts"
Cohesion: 0.06
Nodes (48): REQ-GIT-411: Consent and commit for repository rules, REQ-GIT-411: Consent and commit for repository rules, The repository's own config is not trusted (`safe_config`), The git-scenario rig, answers(), assert(), AUTHORS, PaperAnswers (+40 more)

### Community 152 - "Annotation form"
Cohesion: 0.10
Nodes (20): Annotation form, REQ-ANN-100: Link PDF marks to fields as evidence, REQ-ANN-10: Render form from schema, REQ-ANN-110: Auto-link fresh marks once, REQ-ANN-120: Reindex links on instance removal, REQ-ANN-130: Three-section validation view, REQ-ANN-140: Filter papers within a validation section, REQ-ANN-150: Per-paper issue collapse in "Other papers" (+12 more)

### Community 153 - "Annotation value trees"
Cohesion: 0.29
Nodes (7): Annotation value trees, REQ-DAT-160: Normalize trees on load, REQ-DAT-165: Preserve answers hidden by schema changes, REQ-DAT-166: Schema version, REQ-DAT-168: Report files of an unknown schema version, REQ-DAT-169: Annotations folder confined to the project directory, REQ-DAT-170: Prune only trailing empties on save

### Community 154 - "Online Demo and Project Site"
Cohesion: 0.29
Nodes (7): Citation on the site, Demo content, Online Demo and Project Site, Site and Pages deploy, Tests and requirements, The compile-time demo switch, The demo adapter

### Community 155 - "check-wiki-links.js"
Cohesion: 0.38
Nodes (6): allProblems, checkDir(), results, slug(), stripFrontmatter(), SUBWIKI_PAGES

### Community 156 - "Annotation form"
Cohesion: 0.11
Nodes (19): Annotation form, REQ-ANN-100: Link PDF marks to fields as evidence, REQ-ANN-10: Render form from schema, REQ-ANN-110: Auto-link fresh marks once, REQ-ANN-120: Reindex links on instance removal, REQ-ANN-130: Three-section validation view, REQ-ANN-140: Filter papers within a validation section, REQ-ANN-150: Per-paper issue collapse in "Other papers" (+11 more)

### Community 157 - "PaperList.test.tsx"
Cohesion: 0.47
Nodes (4): fiveStateProject(), projectJson(), SCHEMA, twoModeProject()

### Community 158 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowImportingTsExtensions, jsx, lib, module, moduleDetection, moduleResolution, noEmit (+11 more)

### Community 159 - "tauri-linux-gui"
Cohesion: 0.12
Nodes (18): context, dockerfile, SCREEN_RESOLUTION, VNC_PASSWORD, services, tauri-linux, tauri-linux-gui, build (+10 more)

### Community 160 - "requirements/index.md"
Cohesion: 0.15
Nodes (5): Coverage summary, Files, Glossary, Method & evidence notes, SaiLoR: Software Requirements

### Community 171 - "SaiLoR User Guide"
Cohesion: 0.29
Nodes (7): Before you start, Desktop app and online demo, Getting help inside the app, Guide contents, License, Quick start, SaiLoR User Guide

### Community 172 - "duplicates.test.ts"
Cohesion: 0.60
Nodes (5): DupTarget, baseTitlePair(), classifyOne(), rec(), verdict()

### Community 173 - "naiveClassify"
Cohesion: 0.53
Nodes (5): naiveClassify(), authorSim(), baseOf(), pairVerdict(), surnameOf()

### Community 174 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, noFallthroughCasesInSwitch (+9 more)

### Community 175 - "TODO: Capture the report screenshots"
Cohesion: 0.12
Nodes (16): 0. Status, 1. Prepare the build, 2. Figure list, 3.1 `figures/annotate-overview.png`, 3.2 `figures/project-editor-schema.png`, 3.3 `figures/screening-record.png`, 3.4 `figures/consolidation-compare-popup.png`, 3.5 `figures/git-merge-conflicts.png` (+8 more)

### Community 176 - "Build SaiLoR from source"
Cohesion: 0.12
Nodes (14): Build in Docker (Linux only), Build SaiLoR from source, Build the online demo, Common problems, Installer output, Limits, Prerequisites, Preview the project website (+6 more)

### Community 177 - "run"
Cohesion: 0.23
Nodes (16): steps, REPORT, rust, steps, runs-on, steps, timeout-minutes, env (+8 more)

### Community 178 - "Git support"
Cohesion: 0.12
Nodes (16): Before and after a merge, Cloning a repository, Commit history, Credentials, Field-level commit review, Git support, How the project's own settings are merged, Merging another branch (+8 more)

### Community 179 - "Setting up a project"
Cohesion: 0.12
Nodes (17): Adding papers, Building the schema, Duplicate detection, Missing seats, Paper ids, Project settings, Provenance, Saving (+9 more)

### Community 180 - "Evaluation: Move from Electron to Tauri"
Cohesion: 0.13
Nodes (14): 10. Facts to verify before deciding, 11.1 tauri-driver e2e spike results (2026-11-01), 11. Phase 0 spike results (2026-11-01), 12. Decisions, 13. Phase 2 progress, 14. Phase 4 progress (AI), 17. Phase 4 step 3 progress (local runtime), 1. Summary (+6 more)

### Community 181 - "tauri-build"
Cohesion: 0.15
Nodes (15): run, tauri-build, tauri-e2e, os, shell, fail-fast, matrix, defaults (+7 more)

### Community 182 - "env"
Cohesion: 0.12
Nodes (16): APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD, APPLE_ID, APPLE_PASSWORD, APPLE_SIGNING_IDENTITY, APPLE_TEAM_ID, ARTIFACT_PATHS, GITHUB_TOKEN (+8 more)

### Community 183 - "package.json"
Cohesion: 0.05
Nodes (55): allowScripts, esbuild@0.25.12, author, dependencies, d3-force@3.0.0, d3-quadtree@3.0.1, exceljs@^4.4.0, react@^19.1.0 (+47 more)

### Community 184 - "Technical report"
Cohesion: 0.33
Nodes (5): Audience and scope, Layout, Phases, Section plan, Technical report

### Community 185 - "stryker.config.json"
Cohesion: 0.13
Nodes (14): cleanTempDir, htmlReporter, fileName, incremental, incrementalFile, jsonReporter, fileName, mutate (+6 more)

### Community 186 - "ci.yml"
Cohesion: 0.14
Nodes (13): concurrency, cancel-in-progress, group, name, on, pull_request, push, workflow_dispatch (+5 more)

### Community 187 - "jobs"
Cohesion: 0.14
Nodes (14): runs-on, steps, timeout-minutes, runs-on, timeout-minutes, jobs, audit, build (+6 more)

### Community 188 - "openwiki.yml"
Cohesion: 0.14
Nodes (13): jobs, update, name, on, schedule, workflow_dispatch, permissions, contents (+5 more)

### Community 189 - "scripts"
Cohesion: 0.14
Nodes (14): scripts, build, build:demo, check:site, check:wiki, dev, preview, scenario (+6 more)

### Community 190 - "DemoBanner"
Cohesion: 0.40
Nodes (5): REQ-PLT-448: Show a demo notice with a download link, REQ-PLT-455: Link the demo back to the project page, REQ-PLT-448: Show a demo notice with a download link, REQ-PLT-455: Link the demo back to the project page, DemoBanner()

### Community 191 - "streamPapers"
Cohesion: 0.21
Nodes (12): REQ-PLT-440: Open a project in two steps, REQ-PLT-442: Do not save a project that is still loading, REQ-PLT-443: Show the load progress and wait with whole-project features, REQ-PLT-440: Open a project in two steps, REQ-PLT-442: Do not save a project that is still loading, REQ-PLT-443: Show the load progress and wait with whole-project features, Flow, Progressive Project Loading (+4 more)

### Community 192 - "release.yml"
Cohesion: 0.15
Nodes (12): concurrency, cancel-in-progress, group, name, on, push, release, workflow_dispatch (+4 more)

### Community 193 - "Requirements ↔ Code Traceability Matrix"
Cohesion: 0.40
Nodes (5): Coverage statistics, How the links were recovered, Link semantics, Requirements ↔ Code Traceability Matrix, Screening ([screening.md](screening.md))

### Community 194 - "build"
Cohesion: 0.15
Nodes (13): defaults, needs, runs-on, strategy, run, os, platform, target (+5 more)

### Community 195 - "with"
Cohesion: 0.11
Nodes (18): with, args, cache, key, merge-multiple, name, node-version, overwrite (+10 more)

### Community 196 - "16. Phase 4 step 4 and Phase 5 progress (updater, release)"
Cohesion: 0.50
Nodes (4): 16.1 Updater, 16.2 Release workflow, 16.3 Signing key and secrets, 16. Phase 4 step 4 and Phase 5 progress (updater, release)

### Community 197 - "21. Platform gaps"
Cohesion: 0.50
Nodes (4): 21.1 Behavior, 21.2 Differences from Electron, 21.3 Verification and gaps, 21. Platform gaps

### Community 198 - "Requirements: Project File, Schema & Data Model"
Cohesion: 0.06
Nodes (31): Annotation value trees, Completeness & finished state, Multi-reviewer data, Project file loading, REQ-DAT-100: Mark PDF-extracted abstracts, REQ-DAT-10: Reject invalid JSON with a message, REQ-DAT-160: Normalize trees on load, REQ-DAT-165: Preserve answers hidden by schema changes (+23 more)

### Community 199 - "Data model & project editor ([data-model.md](data-model.md))"
Cohesion: 0.05
Nodes (96): Knowledge graph export, REQ-DAT-480: Build the knowledge graph, REQ-DAT-490: Source of the graph data, REQ-DAT-500: Graph export formats, REQ-DAT-510: Escape values in the graph export, REQ-DAT-520: Graph export dialog, REQ-DAT-600: Answer table export, REQ-DAT-610: Export formats in the graph download panel (+88 more)

### Community 200 - "steps"
Cohesion: 0.35
Nodes (11): steps, steps, steps, steps, id, if, name, run (+3 more)

### Community 201 - "store.aimarks.test.ts"
Cohesion: 0.27
Nodes (8): apply(), isMarked(), marks(), mockPlatform, PROJECT, saved, st(), TEST_USAGE

### Community 202 - "Things to know"
Cohesion: 0.18
Nodes (11): A smaller one: a Yes/No field can never be reported as missing, AI proposals can be wrong, Discard in the git commit review is real the moment you press the button, Hand-editing config in the JSON silently deletes your changes, No file locking between people sharing one folder, PDF paths are relative to the JSON file, Renaming, moving, or removing a schema field, Strict mode does not protect the data (+3 more)

### Community 203 - "with"
Cohesion: 0.20
Nodes (10): with, cache, components, if-no-files-found, name, node-version, path, tool (+2 more)

### Community 204 - "classifyPair"
Cohesion: 0.22
Nodes (11): Duplicate detection, REQ-DAT-310: Classify imports in three verdicts, REQ-DAT-330: Demote conflicting matches, REQ-DAT-340: Human decision on probable duplicates, REQ-DAT-350: Merge fills empty fields only, Duplicate detection, REQ-DAT-310: Classify imports in three verdicts, REQ-DAT-330: Demote conflicting matches (+3 more)

### Community 205 - "Annotation schema"
Cohesion: 0.33
Nodes (6): Annotation schema, REQ-DAT-110: Schema node structure, REQ-DAT-120: Unique sibling names, REQ-DAT-130: Drop required on booleans, REQ-DAT-140: Restrict visibleIf targets and values, REQ-DAT-150: Bound schema instance fan-out

### Community 206 - "demoAdapter.ts"
Cohesion: 0.13
Nodes (21): REQ-PLT-445: Open a bundled demo project at start, REQ-PLT-456: Open a schema editor demo that saves by download, REQ-PLT-445: Open a bundled demo project at start, REQ-PLT-456: Open a schema editor demo that saves by download, DEMO_MODE, demoProjectText(), DEMO_SCHEMA_MODE, DEMO_BACK_LABEL (+13 more)

### Community 207 - "AiDialog.tsx"
Cohesion: 0.04
Nodes (110): REQ-LLM-210: Human review before applying, REQ-LLM-380: Switch between prompt and agent mode, REQ-LLM-410: Show judge verdicts and default flagged rows unticked, REQ-LLM-420: Report token usage after a run, REQ-LLM-430: Cost estimate from user-entered prices, REQ-LLM-450: Few-shot examples from finished papers, REQ-LLM-460: Jump from evidence to the PDF, REQ-LLM-480: Separate judge model (+102 more)

### Community 208 - "wiki-assets/Home.md"
Cohesion: 0.22
Nodes (6): 📘 [Development documentation](Development), SaiLoR Wiki, 📗 [User guide](User-Guide), [SaiLoR — Developer Documentation](Home), [User Guide](User-Guide), [🏠 Wiki home](Home)

### Community 209 - "env"
Cohesion: 0.22
Nodes (9): env, CONCEPT_RECID, GH_REPO, GH_TOKEN, RELEASE_BODY, RELEASE_NAME, TAG, ZENODO_TOKEN (+1 more)

### Community 210 - "Installing a release"
Cohesion: 0.33
Nodes (6): Installing a release, Linux, macOS, Quick start, Run the development variant with npm, Windows

### Community 211 - "Requirements: Project File, Schema & Data Model"
Cohesion: 0.10
Nodes (19): Annotation schema, Completeness & finished state, Multi-reviewer data, REQ-DAT-110: Schema node structure, REQ-DAT-120: Unique sibling names, REQ-DAT-130: Drop required on booleans, REQ-DAT-140: Restrict visibleIf targets and values, REQ-DAT-150: Bound schema instance fan-out (+11 more)

### Community 212 - "Local Models and Ollama"
Cohesion: 0.12
Nodes (15): Base-URL and tag validation, Downloads: resume, cancel, stall, Hardware probing and backend choice, Local Models and Ollama, `localserver:discover`, Ollama operations, Runtime discovery (`local_runtime`), Runtime plan and install (+7 more)

### Community 213 - "OpenFastTrace migration scripts"
Cohesion: 0.25
Nodes (7): Conversion rules, Files, OpenFastTrace migration scripts, Procedure, Proposed text for AGENTS.md, Tag rules, The `make trace` target

### Community 214 - "22. Reload guard and menu bar"
Cohesion: 0.50
Nodes (4): 22.1 Reload guard, 22.2 Menu bar, 22.3 Verification and gaps, 22. Reload guard and menu bar

### Community 215 - "RecentEntry"
Cohesion: 0.04
Nodes (22): mockPlatform, PROJECT, mockPlatform, saveLlmConfig, RecentEntry, mockPlatform, projectJson(), existing (+14 more)

### Community 216 - "localCatalog.ts"
Cohesion: 0.39
Nodes (5): findCatalogEntry(), LOCAL_MODEL_CATALOG, LocalModelEntry, requireAvailableEntry(), RUNTIME_LICENSE_NOTE

### Community 217 - "5. Impact and risks"
Cohesion: 0.50
Nodes (4): 5.1 Benefits, 5.2 Risks, 5.3 Requirements documents, 5. Impact and risks

### Community 218 - "updates"
Cohesion: 0.29
Nodes (6): interval, updates, directory, package-ecosystem, schedule, version

### Community 219 - "jobs"
Cohesion: 0.29
Nodes (7): jobs, latest-json, zenodo, needs, runs-on, if, runs-on

### Community 220 - "checksums"
Cohesion: 0.29
Nodes (7): needs, permissions, runs-on, timeout-minutes, checksums, attestations, id-token

### Community 221 - "release"
Cohesion: 0.29
Nodes (7): release, id, tag, environment, if, outputs, runs-on

### Community 222 - "store.pdfFolder.test.ts"
Cohesion: 0.33
Nodes (6): handle, meta, mockPlatform, open(), scan, st()

### Community 223 - "demoArxivUrl"
Cohesion: 0.67
Nodes (3): REQ-PLT-453: Show a neutral notice for a demo paper without a PDF, REQ-PLT-453: Show a neutral notice for a demo paper without a PDF, demoArxivUrl()

### Community 224 - "consolidationAndMerge.integration.test.tsx"
Cohesion: 0.03
Nodes (42): app, Architecture, Citation, Deployment, Developing with Docker, Diagrams, Git, Keyboard shortcuts (+34 more)

### Community 225 - "setup.sh script"
Cohesion: 0.62
Nodes (6): confirm(), node_ok(), say(), setup.sh script, choose(), have()

### Community 226 - "pdfMarks.ts"
Cohesion: 0.05
Nodes (59): REQ-PDF-130: Mark cycling in reading order, REQ-PDF-130: Mark cycling in reading order, PdfViewer, Defensive parsing and merge, Demo notice, Field-linking, In-PDF search, Mark export (+51 more)

### Community 227 - "git-scenarios/README.md"
Cohesion: 0.40
Nodes (3): Git scenarios, One annotations folder, two projects, Samples

### Community 228 - "19. Remaining project channels"
Cohesion: 0.67
Nodes (3): 19.2 Differences from Electron, 19.3 Verification and gaps, 19. Remaining project channels

### Community 236 - "Translations"
Cohesion: 0.33
Nodes (5): Add a language, Add a text, Checks, Translations, What stays in English

### Community 237 - "bundle.sh"
Cohesion: 0.50
Nodes (4): SAILOR_PROBE_PROJECT, SAILOR_PROBE_REPORT, bundle.sh script, step()

### Community 238 - "6. Migration plan"
Cohesion: 0.25
Nodes (8): 6. Migration plan, Phase 0 — Spike (1–2 weeks), Phase 1 — Bridge abstraction (about 1 week), Phase 2 — Core file and project commands (1–2 weeks), Phase 3 — Git (2–3 weeks), Phase 4 — AI, update, secrets (2–3 weeks), Phase 5 — Release engineering (about 1 week), Phase 6 — Cutover (about 1 week)

### Community 239 - "AGENTS.md"
Cohesion: 0.50
Nodes (3): Caveman mode, OpenWiki, Requirements docs

### Community 243 - "store.equality.test.ts"
Cohesion: 0.40
Nodes (4): equalOf(), mockPlatform, schema, st()

### Community 245 - "steps"
Cohesion: 0.50
Nodes (4): runs-on, steps, timeout-minutes, cargo-audit

### Community 251 - "adapter.ts"
Cohesion: 0.03
Nodes (47): CFG, mockPlatform, PROJECT, LOCATION, mockPlatform, mockPlatform, SaveHandle, mockPlatform (+39 more)

### Community 259 - "store.corruptFiles.test.ts"
Cohesion: 0.22
Nodes (5): changedTargets(), StampedTarget, corruptFiles, mockPlatform, PROJECT

## Knowledge Gaps
- **24 isolated node(s):** `About`, `CloseWindow`, `Fullscreen`, `Github`, `Minimize` (+19 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2846 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **46 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `jobs` connect `jobs` to `release.yml`, `build`, `checksums`, `release`?**
  _High betweenness centrality (0.216) - this node is a cross-community bridge._
- **Are the 5 inferred relationships involving `t()` (e.g. with `REQ-UI-120: Translated user interface` and `REQ-UI-120: Translated user interface`) actually correct?**
  _`t()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **What connects `About`, `CloseWindow`, `Fullscreen` to the rest of the system?**
  _24 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Rust Docs/Builders` be split into smaller, more focused modules?**
  _Cohesion score 0.07160493827160494 - nodes in this community are weakly interconnected._
- **Why does `with` connect `with` to `steps`?**
  _High betweenness centrality (0.204) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `useT()` (e.g. with `REQ-UI-120: Translated user interface` and `REQ-UI-120: Translated user interface`) actually correct?**
  _`useT()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Should `vitest` be split into smaller, more focused modules?**
  _Cohesion score 0.027421541028047128 - nodes in this community are weakly interconnected._