# Requirements: Platform, Desktop Shell & File Handling

Requirements for the Tauri desktop shell: project open/save, unsaved-changes
protection, recents, window/settings persistence, PDF file access, security posture,
self-update, and build targets. See the [index](../requirements/index.md) for the glossary.

---

### REQ-PLT-10: Desktop-only operation
`req~plt-10~1`

When the application runs outside the Tauri desktop shell, the system shall present a notice that the web variant is discontinued and shall reject every project-opening action. The online demo build (REQ-PLT-444) is the exception.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/platform/unsupported.ts:4-28`, `src/platform/index.ts:9-24`, commit `7fbaa84`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-11: Single application instance
`req~plt-11~1`

When the application is launched while another instance is running, the system shall not start a second instance and shall bring the existing window to the front.

Comment:
- **Type:** Non-functional (ISO 25010: Reliability)
- **Evidence:** `src-tauri/src/main.rs` (`main`, which registers tauri_plugin_single_instance), `src-tauri/src/shell.rs` (`focus_main`), commit `6ce60d5` (removed Electron main process), commit `0bc6c9c`
- **Status:** Implemented

Needs: impl

Tags: NonFunctional, Reliability

### REQ-PLT-20: Open projects via native dialog
`req~plt-20~1`

When "Open project" is triggered, the system shall present a native file-open dialog filtered to `.json` files and shall treat dialog cancellation as a no-op.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`project_open`, `open`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-30: Restrict saves to session-authorized paths
`req~plt-30~1`

The system shall write a project only to a path that was opened or chosen via a native dialog in the current session, and shall refuse writes to any other path.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/authz.rs` (`Session`), `src-tauri/src/project.rs` (`save`, `project_open`, `project_pick_save_path`)
- **Verified by:** `src-tauri/src/project.rs` (`save_refuses_unauthorized_path`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-40: Split project storage
`req~plt-40~1`

The system shall store a project as a metadata-only `project.json` plus one annotation file per paper per reviewer seat under a sibling `annotations/` folder, and shall reassemble these into one logical project on open.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`read_project`, `write_project_files`), `src/platform/tauri.ts` (`assembleProject`), `src/model/project.ts:881-1029`, commit `7fbaa84`
- **Verified by:** `src-tauri/src/project.rs` (`save_round_trip_stale_and_deletion_rules`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-41: Write only changed files
`req~plt-41~1`

When saving to the location a project was last opened from or saved to, the system shall write only the project file and the annotation files whose serialized content differs from what that open or save produced, leaving every other file byte-identical; after any git operation that can rewrite the working tree, the next save shall write every file.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/platform/desktop.ts` (`noteWritten`, `noteOpened`, `withBaselineDropped`, `saveProject`), commits `27bf461`, `4abaebb`
- **Verified by:** `src/platform/desktop.test.ts` (`writes only the papers edited since the project was opened`, `forgets the baseline when a git call rewrites the working tree`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-42: Remove files of removed or renamed papers
`req~plt-42~1`

When saving to the same location, the system shall delete the annotation files the project previously wrote for a paper that has since been removed or whose identifier changed, subject to REQ-PLT-61, and shall remove a paper folder that deletion leaves empty; a folder still holding any other file shall be kept.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/platform/desktop.ts` (`saveProject`), `src-tauri/src/project.rs` (`write_project_files`), commit `fc8aa26`
- **Verified by:** `src/platform/desktop.test.ts` (`deletes the files of a paper removed since the project was opened`, `moves a paper's files when its id is renamed, leaving nothing behind`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-43: Do not rewrite files a schema version only migrated
`req~plt-43~1`

When a save introduces a new schema version, the system shall compare each annotation file against its previous content as read under the new version, writing only files whose content changed beyond that migration.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/platform/desktop.ts` (`rebaselined`), commit `40e0668`
- **Verified by:** `src/platform/desktop.test.ts` (`writes only project.json when a new schema version renames a field nobody edited since`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-50: Migrate single-file projects
`req~plt-50~1`

When a pre-split single-file project is opened, the system shall load it unchanged and shall write the split layout on the next save.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`is_legacy_shape`, `read_project`), `src/model/project.ts:1036-1109`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-60: Tolerate corrupt annotation files
`req~plt-60~1`

When an individual annotation file is unreadable or corrupt during project open, the system shall treat that file as absent and continue opening the project.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`read_project`, `safe_read`)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-61: Never delete unparseable annotation files
`req~plt-61~1`

When writing the `annotations/` folder, the system shall never delete an existing annotation file whose on-disk content is non-empty and not valid JSON, even when the in-memory project state maps that slot to absent.

Comment:
- **Type:** Non-functional (ISO 25010: Reliability)
- **Evidence:** `src/model/project.ts:1041-1049` (`isDeletableAnnotationText`), `src-tauri/src/project.rs` (`deletable`, `write_project_files`)
- **Verified by:** `src/model/split.test.ts` (`isDeletableAnnotationText` describe block), `src-tauri/src/project.rs` (`save_round_trip_stale_and_deletion_rules`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Reliability

### REQ-PLT-62: Report unparseable annotation files on open
`req~plt-62~1`

When a project opens with one or more annotation files that could not be parsed, the system shall keep the project loaded, shall surface a load error naming the affected files (capped at ten, with a count of any remainder) instead of silently treating them as unannotated, and shall keep a warning visible for as long as the project is open that displays the list again.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.ts:439-453,506,1713`, `src/components/Toolbar.tsx:369`, `src/platform/adapter.ts`, commit `7e82c96`
- **Verified by:** `src/state/store.corruptFiles.test.ts`, `src/components/Toolbar.test.tsx` (`unreadable annotation files stay visible for the whole session`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-70: Refuse symlinked and escaping write targets
`req~plt-70~1`

The system shall refuse a file write whose target is a symbolic link or whose resolved path lies outside the project's `annotations/` directory. The system shall apply the same checks before it deletes an annotation file.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/project.rs` (`write_project_files`), `src-tauri/src/authz.rs` (`assert_not_symlink`, `within`)
- **Verified by:** `src-tauri/src/project.rs` (`save_refuses_symlinks`, `save_refuses_to_delete_through_symlinks`, `save_refuses_escapes_and_feedback`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-80: Save As with path rebasing
`req~plt-80~1`

When a project is saved to a new location, the system shall re-derive every paper's relative PDF path against the new location, write nothing on dialog cancellation, and clear the undo history so undo cannot restore pre-rebase paths.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`project_pick_save_path`), `src-tauri/src/paths.rs` (`paths_rebase`), `src/platform/desktop.ts` (`rebasePdfPaths`), `src/state/store.saveas.test.ts:79-133`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-90: Keep one annotations folder per project
`req~plt-90~1`

When a project is saved to a directory where another project file of the same kind (screening or annotation) listing at least one of the same paper identifiers already uses its annotations folder, the system shall save it with a folder named after the file instead, and refuse the save when that name is taken too; the project editor shall refuse a folder name another project file next to it uses while the two are of the same kind and share a paper identifier; other projects may share a folder.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`projects_using_folder`), `src/state/store.ts`, commit `c1b40ec`, `src-tauri/src/annotations.rs` (`annotations_dir_users`)
- **Verified by:** `src/state/store.saveas.test.ts` (`takes a folder named after the file when the destination already uses the default one`), `src/state/editorStore.annotationsDir.test.ts`, `src-tauri/src/annotations.rs` (tests)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-95: Split a shared annotations folder
`req~plt-95~1`

When a project is opened whose annotations folder other project files in the same directory also use while being of the same kind and listing at least one of the same paper identifiers, the system shall propose giving each of them its own folder, assigning each annotation file by paper identifier and file kind and, where several projects could own it, by the schema version it records or by which project's schema its answers fit, listing those files for confirmation and copying undecidable ones to each; on confirmation it shall copy the files, record each project's folder in its project file, and only then remove the originals, refusing while the open project has unsaved changes, a target folder is not empty, or a listed project file changed. The system shall refuse the split before it writes any file if a path it would copy to, rewrite, or remove is a symbolic link.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/annotationSplit.ts`, `src/components/SplitAnnotationsDialog.tsx`, commit `c1b40ec`, `src-tauri/src/annotations.rs` (`shared`, `split`)
- **Verified by:** `src/model/annotationSplit.test.ts`, `src/state/store.annotationsSplit.test.ts`, `src/test/integration/annotationSplit.integration.test.tsx`, `src-tauri/src/annotations.rs` (tests)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-96: Move the annotations folder on rename
`req~plt-96~1`

When the annotations folder of a saved project is renamed in the project editor, the system shall rename the folder on disk and record the new name in the project file together, restoring the folder if the project file cannot be written.

Comment:
- **Type:** Functional (ISO 25010: Reliability)
- **Evidence:** `src/state/editorStore.ts`, commit `c1b40ec`, `src-tauri/src/annotations.rs` (`move_dir`)
- **Verified by:** `src/state/editorStore.annotationsDir.test.ts` (`moves the folder of an existing project before saving the new name`), `src-tauri/src/annotations.rs` (tests)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Reliability

### REQ-PLT-100: Prompt on close with unsaved changes
`req~plt-100~1`

When the window is closed or the application quits with unsaved changes, the system shall present a three-choice dialog (Save, Don't Save, Cancel) and shall close only after a successful save or an explicit discard. The system shall show the same dialog for a window close and a user quit, and shall close after a save only when the dialog requested that save.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/close.rs` (`intercept`, `app_set_dirty`, `app_save_complete`), `src/hooks/useCloseGuard.ts` (`useCloseGuard`), `src/state/store.close.test.ts:59-135`
- **Verified by:** `src-tauri/src/close.rs` (`dirty_project_asks_once_and_cancel_keeps_it_open`, `closes_only_after_a_requested_save_succeeds`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-110: Keep project open on failed save
`req~plt-110~1`

When a save triggered by a close or open-another-project prompt fails, the system shall keep the current project open and dirty.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.close.test.ts:59-252`
- **Status:** Implemented

Needs: utest

Tags: Functional, Functional_Suitability

### REQ-PLT-120: Guard reload shortcuts
`req~plt-120~1`

When the user reloads the page with unsaved changes, by the View menu, Ctrl/Cmd+R or F5, the system shall show the three-choice dialog of REQ-PLT-100 (Save, Don't Save, Cancel) and shall reload only after a successful save or an explicit discard. When no changes are unsaved, the system shall reload at once.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/close.rs` (`request_reload`, `app_reload`, `on_reload`, `saved`), `src-tauri/src/shell.rs` (`action`, `run`, `macos_menu`, `menu`), `src/hooks/useKeybindings.ts` (`useKeybindings`), `src/platform/tauri.ts` (`requestReload`), `src/hooks/useDirtyGuard.ts` (`useDirtyGuard` and its beforeunload listener), commit `6ce60d5` (removed Electron main process)
- **Verified by:** `src-tauri/src/close.rs` (`clean_project_reloads_at_once`, `dirty_reload_asks_once_and_cancel_keeps_the_page`, `discard_reloads_without_allowing_a_later_close`, `reload_waits_for_a_requested_save_to_succeed`, `open_close_dialog_blocks_reload`), `src/hooks/useKeybindings.test.tsx` (`reload shortcuts`), `src-tauri/src/shell.rs` (`menu_ids_map_to_actions`)
- **Status:** Implemented. Windows and Linux were not run by hand. See `docs/tauri-migration.md` §22.3.

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-130: Preserve newer changes during save
`req~plt-130~1`

When the project changes while a save is being written, the system shall keep the project marked dirty and retain the newer in-memory value.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/store.save.test.ts:52-86`, commit `7f96e40`
- **Status:** Implemented

Needs: utest

Tags: Functional, Functional_Suitability

### REQ-PLT-135: Stop saving over externally changed files
`req~plt-135~1`

When a save would write or delete a file that has changed on disk, or has appeared, since the application last read or wrote it, the system shall write nothing and ask the user how to proceed (REQ-PLT-136), naming the changed files by paper and seat (up to ten, with a count of any remainder); files rewritten by the application's own git operations shall not count as changed.

Comment:
- **Type:** Non-functional (ISO 25010: Reliability)
- **Evidence:** `src-tauri/src/project.rs` (`save`), `src-tauri/src/authz.rs` (`stamp`, `changed`), `src/model/fileStamps.ts:41-45`, `src/platform/desktop.ts` (`saveProject`), `src/state/store.ts:1558`, `src/components/StaleSaveDialog.tsx:10-25`, commits `0bc6c9c`, `5e2abb4`
- **Verified by:** `src/model/fileStamps.test.ts`, `src/state/store.staleSave.test.ts` (`writes nothing and asks, instead of raising an error`), `src-tauri/src/project.rs` (`save_round_trip_stale_and_deletion_rules`), `src-tauri/src/authz.rs` (`changed_targets_rule`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Reliability

### REQ-PLT-136: Resolve a save that met changed files
`req~plt-136~1`

When a save has been stopped under REQ-PLT-135, the system shall offer to overwrite the changed files with the user's version, to keep the on-disk version of those files while saving the user's other edits, or to combine both versions with the field-level three-way merge of REQ-GIT-240 against the project as last read or written, letting the user decide each field both sides changed; files the user did not edit shall keep their on-disk content in every case. When the versions cannot be combined, the system shall say why and offer the other two choices; when the user postpones the decision, the next save shall ask again rather than write.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/staleSave.ts` (`resolveClash`), `src/state/store.ts:1102-1113,1524,1568-1669`, `src/components/StaleSaveDialog.tsx:33-140`, `src/components/ConflictResolutionDialog.tsx`, commit `5e2abb4`
- **Verified by:** `src/model/staleSave.test.ts`, `src/state/store.staleSave.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-140: Recent projects list
`req~plt-140~1`

The system shall maintain a locally persisted list of the five most recently opened projects, newest first, deduplicated by absolute path, displaying each project's stored title.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/platform/recents.ts:7-69`, `src/platform/recents.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-150: Re-check recents on display
`req~plt-150~1`

When displaying the recents list, the system shall re-check each entry's file existence and current title on disk, presenting missing files as unavailable while keeping their entries removable.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/project.rs` (`project_peek`, `peek`), `src/platform/desktop.ts` (`checkRecents`), `src/platform/recents.ts:16-20`, `src/state/store.close.test.ts:137-175`
- **Verified by:** `src-tauri/src/project.rs` (`peek_reports_existence_and_title`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-160: Persist window state
`req~plt-160~1`

The system shall persist window size, position, and maximized state across runs, defaulting to 1400×900, and shall reuse a saved position only when it still overlaps a connected display.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/main.rs`, using `tauri_plugin_window_state` with `StateFlags::SIZE | POSITION | MAXIMIZED`, `src-tauri/tauri.conf.json` (`app.windows`), commit `6ce60d5` (removed Electron main process)
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-170: Persist appearance settings
`req~plt-170~1`

The system shall persist locally the theme (defaulting to the operating-system preference), the font scale (clamped to 0.7–2.0), the autosave toggle (off by default), and the pane widths.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/state/settings.ts`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-180: Migrate legacy settings folder
`req~plt-180~1`

When the application starts with a never-used `<config dir>/SaiLoR` profile, the system shall copy window state and local storage from a pre-rename "SLR Helper" settings folder if one exists, without overwriting an existing profile and without failing startup on error.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/shell.rs` (`migrate_legacy`, `copy_new`), commit `6ce60d5` (removed Electron main process)
- **Verified by:** `src-tauri/src/shell.rs` (`migrates_legacy_profile_once`, `copy_never_overwrites_and_skips_missing`, `migration_without_legacy_creates_nothing`)
- **Status:** Implemented. Limit: the Tauri WebView and the window-state plugin do not read the copied files. The copy only keeps the old data in the SaiLoR folder.

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-190: Portable relative PDF paths
`req~plt-190~1`

The system shall store each paper's PDF path relative to the project file using forward slashes on all platforms.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/paths.rs` (`relative`, `slashed`), `src/platform/adapter.ts:169-175`
- **Verified by:** `src-tauri/src/paths.rs` (`relative_matches_node`, `windows_separators_case_and_drives`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-200: Confine PDF access to the project folder
`req~plt-200~1`

The system shall serve a paper's PDF only when its resolved real path lies inside the project folder; for a path outside the folder, the system shall ask the user via a native main-process dialog and, on approval, allow that exact path for the current session only.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/protocol.rs` (`serve`), `src-tauri/src/pdf.rs` (`resolve_project_path`, `pdf_allow_path`), commit `8c52edf`
- **Verified by:** `src-tauri/src/protocol.rs` (`statuses_and_traversal`), `src-tauri/src/pdf.rs` (`project_path_resolution`, `symlink_inside_project_pointing_out_is_an_escape`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-210: Explain blocked PDF loads
`req~plt-210~1`

When a paper's PDF cannot be loaded, the system shall report the specific reason (path escapes the project, file not found, or no project) instead of a generic load failure.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/pdf.rs` (`pdf_check_path`), `src/platform/desktop.ts` (`getPdfSource`), commit `445a6a5`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-220: Recursive PDF folder import
`req~plt-220~1`

When a folder is picked for PDF import, the system shall collect every `*.pdf` file recursively, matching the extension case-insensitively and skipping unreadable directories.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/pdf.rs` (`collect_pdfs`, `pdf_pick_folder`)
- **Verified by:** `src-tauri/src/pdf.rs` (`folder_walk_finds_pdfs_case_insensitively`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-230: Renderer sandboxing
`req~plt-230~1`

The system shall give the user-interface webview no Node.js runtime. The webview shall reach native capability only through the commands that the shell registers. The app manifest in `build.rs` shall list every registered command. The capability file shall grant the webview the `core:default` permission set, the window title permission and one `allow-<command>` permission per listed command.

Comment:
- **Type:** Non-functional, design constraint (ISO 25010: Security)
- **Evidence:** `src-tauri/src/main.rs` (`main`'s generate_handler! command list), `src-tauri/build.rs` (`COMMANDS`), `src-tauri/capabilities/default.json`, `src/platform/tauri.ts` (`command`, `tauriBridge`)
- **Verified by:** `src/platform/tauri.test.ts` (`lists every registered command in the app manifest and the capability`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-240: Deny device permissions
`req~plt-240~1`

The system shall deny every permission request of the WebView (camera, microphone, geolocation, notifications, and the other kinds the platform reports).

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/main.rs`, using `on_permission_request`, commit `6ce60d5` (removed Electron main process)
- **Status:** Implemented. Platform limit: on macOS, WKWebView reports only camera and microphone requests to the app. macOS itself blocks geolocation and notifications, because the app has no entitlement or usage description for them.

Needs: impl

Tags: NonFunctional, Security

### REQ-PLT-250: Route external links to the system browser
`req~plt-250~1`

The system shall deny in-app window creation and shall hand navigation away from the application document to the default system browser, restricted to the http and https schemes. The system shall cancel navigation to every other scheme.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/shell.rs` (`setup`, `is_app_url`, `is_external`), `src-tauri/tauri.conf.json` (`app.windows[0].create`), commit `6ce60d5` (removed Electron main process)
- **Verified by:** `src-tauri/src/shell.rs` (`only_http_and_https_are_external`, `app_urls_stay_in_the_window`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-260: Restrict export writes
`req~plt-260~1`

The system shall write text, image and PDF exports only to destinations picked via an export save dialog in the current session, refusing symlinked targets and reporting failures as results rather than crashes. The system shall embed marks only into a PDF of the open project (inside the project folder or an approved outside path). The system shall overwrite the original PDF only if the PDF lies inside the project folder.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/pdf.rs` (`export_target`, `write_file`, `text_write`, `export_write_bytes`, `project_pdf`, `pdf_embed_marks`)
- **Verified by:** `src-tauri/src/pdf.rs` (`text_write_needs_an_export_dialog_path`, `text_write_refuses_a_symlink`, `export_write_bytes_needs_a_picked_path`, `embed_reads_only_project_pdfs`, `embed_never_changes_an_approved_pdf_outside_the_project`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-270: Self-update per bundle type
`req~plt-270~1`

The system shall offer in-app update download and install for the AppImage, the Windows installer and the macOS app. For the deb and rpm packages, the system shall report self-update as `{ supported: false, manual: true }`, so that their users update through the package manager. The update notice shall show the download and install buttons only when the shell reports self-update as supported, and shall otherwise show the download link.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/update.rs` (`self_update_supported`, `update_check`), `src/platform/adapter.ts` (`PlatformAdapter.checkForNativeUpdate`), commit `9b8eb12`
- **Verified by:** `src-tauri/src/update.rs` (`only_appimage_windows_and_macos_self_update`), `src/state/store.update.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-280: No unattended updates
`req~plt-280~1`

The system shall download and install updates only on explicit user actions and shall never update automatically. The system shall take the update feed URL only from `tauri.conf.json` and never from the renderer.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/update.rs` (`update_check`, `update_download`, `update_install`), `src-tauri/tauri.conf.json` (`plugins.updater.endpoints`)
- **Verified by:** `src-tauri/src/update.rs` (`feed_is_fixed_https_github_and_signed_versions_are_required`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-290: Verify update signatures
`req~plt-290~1`

The system shall verify the minisign signature of the downloaded update artifact against the `plugins.updater.pubkey` in `tauri.conf.json`, shall require the signed version to match the announced version (`requireSignedVersion`), and shall report a failed verification as `update:error`.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/update.rs` (`update_download`, `error`), `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`, `requireSignedVersion`), commit `742ad60`
- **Verified by:** `src-tauri/src/update.rs` (`feed_is_fixed_https_github_and_signed_versions_are_required`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-300: Startup update check
`req~plt-300~1`

On startup, the system shall compare the running version against the latest published release using semantic-version ordering, cache the result for 15 minutes, remain silent on any check failure, and offer the installer asset matching the platform and architecture or the release page when none matches.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/model/version.ts:1-177`, `src/model/version.test.ts`, commit `c6d3689`
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-310: Application undo via menu
`req~plt-310~1`

The system shall route the Edit-menu Undo and Redo commands to the application's annotation history rather than native text undo, while keeping cut, copy, paste, and select-all native. One key press shall run one undo step.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/shell.rs` (`macos_menu`, `menu`, `action`, `run`) replaces the native Undo and Redo of the macOS default menu, and builds the Windows and Linux menu bar, with items that emit `app:undo` and `app:redo`. `src/hooks/useCloseGuard.ts` (`useCloseGuard`) routes these events to the editor or the project history. `src/hooks/useKeybindings.ts` (`useKeybindings`) handles Ctrl/Cmd+Z and Ctrl/Cmd+Y and calls `preventDefault`, so WKWebView does not pass the key on to the menu. Commit `6ce60d5` (removed Electron main process).
- **Verified by:** `src-tauri/src/shell.rs` (`menu_ids_map_to_actions`)
- **Status:** Implemented on macOS, Windows, and Linux. Windows and Linux were not run by hand. The Windows and Linux menus are described in REQ-PLT-370.

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-320: Build targets
`req~plt-320~1`

The system shall build the macOS app and dmg (arm64 and x64), the Windows NSIS installer (x64), and the Linux AppImage, deb and rpm packages (x64 and arm64). The files shall use the Tauri default names, for example `SaiLoR_<version>_aarch64.dmg`, `SaiLoR_<version>_x64-setup.exe` and `SaiLoR_<version>_amd64.AppImage`. The macOS builds shall require macOS 15 or later. Each build shall include a signed updater artifact, and one `latest.json` feed shall list every platform. Each build shall upload its own feed fragment, and one job shall merge the fragments after all builds finish. The release workflow shall attach these files to a draft release tagged `v<version>`. Only the AppImage, Windows and macOS builds shall update in-app. Users shall update the deb and rpm packages by hand.

Comment:
- **Type:** Non-functional, design constraint (ISO 25010: Portability: Adaptability)
- **Evidence:** `.github/workflows/release.yml` (jobs `release`, `build`, `latest-json`), `src-tauri/tauri.release.conf.json` (`bundle.targets`, `createUpdaterArtifacts`), `src-tauri/tauri.conf.json` (`bundle.macOS.minimumSystemVersion`), `README.md` (release table)
- **Status:** Implemented

Tags: NonFunctional, Portability_Adaptability

### REQ-PLT-330: Ad-hoc sign unsigned macOS builds
`req~plt-330~1`

When no Apple signing secrets are set, the release workflow shall ad-hoc sign the macOS app (`APPLE_SIGNING_IDENTITY=-`), so that macOS reports it as unidentified rather than damaged.

Comment:
- **Type:** Non-functional, design constraint (ISO 25010: Usability: Operability)
- **Evidence:** `.github/workflows/release.yml` (job `build`, step "macOS signing and notarization (optional)")
- **Status:** Implemented

Tags: NonFunctional, Usability_Operability

### REQ-PLT-340: Optional autosave
`req~plt-340~1`

When autosave is enabled, the system shall save the open project automatically every 5 minutes.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/Toolbar.tsx`, Save menu, `src/state/settings.ts`, key `slr.autosave`
- **Status:** Implemented

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-350: Archive releases on Zenodo
`req~plt-350~1`

When the draft GitHub release is published, the release workflow shall archive it on Zenodo as a new version of the existing SaiLoR record (concept record 23804729), so that all archived releases share one concept DOI. The Zenodo version shall use the release notes as description, the tag as version, and shall contain a source zip of the tagged commit plus every release asset. Files inherited from the previous Zenodo version shall be removed before upload. The step shall not run for tag pushes or manual workflow runs.

Comment:
- **Type:** Non-functional, design constraint (ISO 25010: Portability: Adaptability)
- **Evidence:** `.github/workflows/release.yml` (job `zenodo`), `README.md` (Zenodo badge)
- **Status:** Implemented

Tags: NonFunctional, Portability_Adaptability

### REQ-PLT-360: Refuse update install with unsaved changes
`req~plt-360~1`

When the user asks to install a downloaded update while the project has unsaved changes, the system shall refuse the install and show a message asking the user to save the project first.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/update.rs` (`update_install`), `src-tauri/src/close.rs` (`Guard`, `is_dirty`), commit `251b64a`
- **Status:** Implemented. No automated check: the refusal depends on the Tauri command context.

Needs: impl

Tags: Functional, Functional_Suitability

### REQ-PLT-370: Menu bar on Windows and Linux
`req~plt-370~1`

On Windows and Linux, the system shall show a menu bar. The File menu shall offer Close project and Quit. Quit shall pass the unsaved-changes guard of REQ-PLT-100. The Edit menu shall offer Undo and Redo, which route to the application history, and native Cut, Copy, Paste, and Select All. The View menu shall offer Reload, which passes the guard of REQ-PLT-120, and Full Screen. The Window menu shall offer Minimize, Maximize/Restore, and Close, where Close passes the guard of REQ-PLT-100. The Help menu shall offer Project on GitHub, which opens the system browser, and About, which shows the application version. On macOS, the View menu shall also offer Reload.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src-tauri/src/shell.rs` (`menu`, `macos_menu`, `run`), `src-tauri/src/close.rs` (`request_quit`), `src/hooks/useCloseGuard.ts` (`useCloseGuard`), `docs/tauri-migration.md` §22
- **Verified by:** `src-tauri/src/shell.rs` (`menu_ids_map_to_actions`), `src/hooks/useCloseGuard.test.tsx` (`routes File > Close project through the store close request`)
- **Status:** Implemented. Windows and Linux were not run by hand. The macOS View menu was not run by hand.

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-380: Run in a container with a browser view
`req~plt-380~1`

The system shall provide a Linux container image that runs SaiLoR as a non-root user on a virtual display and serves the window through noVNC on port 6080. The compose service shall publish port 6080 on `127.0.0.1` only. The container shall accept VNC clients on port 5900 only when `VNC_LISTEN_ALL=1` is set, and shall refuse that setting without `VNC_PASSWORD`. Without `VNC_PASSWORD`, the container shall print a warning and bind the VNC listener to its loopback interface.

Comment:
- **Type:** Non-functional, design constraint (ISO 25010: Security: Confidentiality)
- **Evidence:** `Dockerfile.tauri-linux-gui` (stages `build`, `runtime`), `docker/gui-entrypoint.sh` (checks for `VNC_LISTEN_ALL` and `VNC_PASSWORD`, `-localhost`), `docker-compose.dev.yml` (service `tauri-linux-gui`), `docs/building.md` (section "Run the app in a container (Linux only)")
- **Status:** Implemented. No automated check: verified by a manual container run only.

Tags: NonFunctional, Security_Confidentiality

### REQ-PLT-390: Hidden data folder in the home directory
`req~plt-390~1`

The system shall store AI provider settings, the local runtime and local models in the folder `.sailor` in the user home directory, and shall hide that folder on Windows. On first start, if `.sailor` does not exist and `<config dir>/SaiLoR` exists, the system shall move that folder to `.sailor` and shall not overwrite an existing `.sailor`.

Comment:
- **Type:** Functional (ISO 25010: Portability: Adaptability)
- **Evidence:** `src-tauri/src/localruntime.rs` (`data_dir`, `DATA_DIR_NAME`), `src-tauri/src/llm.rs` (`config_file`), `src-tauri/src/shell.rs` (`migrate_data_dir` and the Windows-only hide step it calls, `setup`), `README.md` (Upgrading from 1.x)
- **Verified by:** `src-tauri/src/shell.rs` (`data_dir_moves_once_and_never_overwrites`)
- **Status:** Implemented. The Windows hidden attribute was not run by hand.

Needs: impl, utest

Tags: Functional, Portability_Adaptability

### REQ-PLT-400: Translated native menus
`req~plt-400~1`

The renderer shall send the active language to the desktop shell at start and after each change. The shell shall then build the native menu again with the labels of that language. The About dialog shall also use that language. Each label that SaiLoR gives to a native menu item shall have a text in each supported language. Labels that the operating system supplies, for example the Services submenu on macOS, can stay in the language of the operating system.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src-tauri/src/shell.rs` (`app_set_language`, `tr`, `TABLES`, `menu`, `macos_menu`), `src/App.tsx`, `src/platform/tauri.ts` (`setLanguage`)
- **Verified by:** `src-tauri/src/shell.rs` (`every_menu_label_has_an_entry_in_every_language`), `src/platform/tauri.test.ts` (`invokes exactly the commands main.rs registers`)
- **Status:** Implemented. The translated menus were not run by hand on Windows and Linux.

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-420: Scan the PDF folder in the desktop shell
`req~plt-420~1`

The desktop shell shall list the PDF files of the PDF folder and its subfolders, and shall return the SHA-256 hash of each file with its path relative to the project folder. The shell shall refuse a folder outside the project folder and shall not follow links. For each given paper path, the shell shall return the hash, "missing" when the file does not exist, or nothing when the path is outside the project folder. The shell shall keep the hash of a file until its size or its modification time changes.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability, Security, Performance Efficiency)
- **Evidence:** `src-tauri/src/pdf.rs` (`pdf_scan_folder`, `scan_folder`, `sha256_file`), `src/platform/tauri.ts`, `src/platform/desktop.ts` (`scanPdfFolder`)
- **Verified by:** `src-tauri/src/pdf.rs` (`scan_folder_hashes_and_reports_missing`), `src/platform/tauri.test.ts` (`invokes exactly the commands main.rs registers`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability, Security, Performance_Efficiency

### REQ-PLT-430: Run every CI job from a script
`req~plt-430~1`

The repository shall hold one script for each CI job. The CI workflow shall only install toolchains and call these scripts. Each script shall stop on the first error and shall work from the repository root. Each script shall have a Makefile target, so a developer can run the job on a local machine.

Comment:
- **Type:** Non-functional (ISO 25010: Maintainability, Portability)
- **Evidence:** `scripts/ci.sh`, `scripts/ci/rust.sh`, `scripts/ci/trace.sh`, `scripts/ci/bundle.sh`, `scripts/ci/e2e.sh`, `Makefile` (`ci`, `ci-all`), `.github/workflows/ci.yml`
- **Verified by:** `src/ci/ciScripts.test.ts` (`every workflow job step that builds or tests calls a script that exists`)
- **Status:** Implemented

Needs: utest

Tags: NonFunctional, Maintainability, Portability

### REQ-PLT-431: Install Linux packages in CI with time limits and a cache
`req~plt-431~1`

The Linux dependency script shall limit every apt call to a fixed time (300 seconds by default) and retry it up to three times, so a stalled package mirror fails fast instead of blocking a job until its timeout. A failed package index update shall not stop the install. When `APT_CACHE_DIR` is set, the script shall keep the downloaded packages in that folder and remove packages the mirror no longer offers. The CI workflows shall install the Linux packages through one shared step that restores this folder from the GitHub Actions cache and saves a new cache entry only when the set of downloaded packages changed. Without `APT_CACHE_DIR` the script shall work on a developer machine as before.

Comment:
- **Type:** Non-functional (ISO 25010: Reliability, Performance efficiency)
- **Evidence:** `scripts/ci/linux-deps.sh`, `.github/actions/linux-deps/action.yml`, `.github/workflows/ci.yml`, `.github/workflows/update-dependencies.yml`
- **Verified by:** `src/ci/ciScripts.test.ts` (`the Linux dependency install is time-limited, retried and cached`)

Needs: utest

Tags: NonFunctional, Reliability, Performance_efficiency

### REQ-PLT-440: Open a project in two steps
`req~plt-440~1`

When the desktop shell opens a project in the split layout, the shell shall read only the project file first. The renderer shall show the project with the metadata of all papers. The renderer shall then read the annotation files of the papers in batches. The renderer shall parse each batch once and share the parsed papers between the save baseline and the store. The renderer shall give control back to the event loop between two batches. A project in the legacy single-file layout shall open in one step, as before. Limit: the legacy layout keeps every paper and answer in one JSON file. The shell must read and parse that file as a whole, so batches would not make the first view faster. To open a large legacy project progressively, the user saves it once in the split layout. All callers that need the whole project, for example a reload after a stale save, shall read all papers before they continue.

Comment:
- **Type:** Non-functional (ISO 25010: Performance Efficiency, Usability)
- **Evidence:** `src-tauri/src/project.rs` (`read_head`, `open`), `src/platform/tauri.ts` (`opened`), `src/platform/desktop.ts` (`opened`), `src/state/store.ts` (`streamPapers`, `openProject`, `openRecent`)
- **Verified by:** `src-tauri/src/project.rs` (`open_reads_the_head_and_batches_only_listed_papers`), `src/platform/tauri.test.ts` (`opens the head first and assembles papers in batches`), `src/platform/desktop.test.ts` (`streams papers on request and refuses to save the project until every paper was read`), `src/state/progressiveLoad.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Performance_Efficiency, Usability

### REQ-PLT-441: Read paper batches only for an opened project
`req~plt-441~1`

The desktop shell shall read a batch of paper files only for a project file that the user opened before. The shell shall read only the folders of papers that the project file listed when the user opened it. The shell shall parse the project file once per open, not once per batch. The shell shall check the annotations folder again for each batch. The shell shall apply the same path checks as for the first open, so a paper id or a link cannot name a file outside the annotations folder. The shell shall read the stamps of the paper files in the same pass as the files.

Comment:
- **Type:** Functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/project.rs` (`read_papers`, `read_paper_files`, `open`), `src-tauri/src/authz.rs` (`Head`, `remember_stamps`), `src-tauri/src/annotations.rs` (`move_dir`)
- **Verified by:** `src-tauri/src/project.rs` (`open_reads_the_head_and_batches_only_listed_papers`, `batches_use_the_papers_and_folder_listed_when_opened`, `batches_follow_links_only_inside_the_annotations_folder`), `src/platform/tauri.test.ts` (`invokes exactly the commands main.rs registers`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Security

### REQ-PLT-442: Do not save a project that is still loading
`req~plt-442~1`

While the renderer reads the papers of a project, SaiLoR shall not write the project. A save, an automatic save and a save on close shall stop and tell the user why. The desktop adapter shall also refuse to write the project file until it has read every paper, so a partial project can never replace the whole project on disk.

Comment:
- **Type:** Functional (ISO 25010: Reliability)
- **Evidence:** `src/platform/desktop.ts` (`streaming`, `saveProject`), `src/state/store.ts` (`stillLoading`, `save`, `saveAs`), `src/hooks/useAutosave.ts`
- **Verified by:** `src/platform/desktop.test.ts` (`streams papers on request and refuses to save the project until every paper was read`), `src/state/progressiveLoad.test.ts` (`refuses to save until every paper has loaded, then saves the whole project`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Reliability

### REQ-PLT-443: Show the load progress and wait with whole-project features
`req~plt-443~1`

While the renderer reads the papers of a project, the paper list shall show how many papers have loaded, for example "Loading papers: 12,000 / 50,000". The paper list shall also show the usual progress line over the papers that have loaded. The user shall be able to open and annotate each paper that has loaded. If the project opens on its first unfinished paper, SaiLoR shall select that paper when its batch has loaded. If the user selected a paper before, SaiLoR shall keep that selection. SaiLoR shall disable each feature that reads all papers until the last paper has loaded: save, save as, validation, AI evaluation, the knowledge graph export and view, the PDF folder scan, the Git panel, the consolidation overview, the disagreement lists, the screening summary, the screening agreement and adopt all. Each disabled control shall tell the user why in its tooltip. If validation or adopt all starts while the project loads, SaiLoR shall refuse it and tell the user why. If a batch of papers cannot be read, SaiLoR shall keep the project open with the papers that have loaded and with every edit. SaiLoR shall show the error and keep save blocked. The paper list shall show where the load stopped and a retry button that reads the failed batch again. If the user closes the project during the load, SaiLoR shall stop the load.

Comment:
- **Type:** Functional (ISO 25010: Usability, Reliability)
- **Evidence:** `src/state/store.ts` (`loadState`, `loadProgress`, `loadFailed`, `retryLoad`, `streamPapers`, `stillLoading`, `runValidation`, `adoptAllUnanimousScreening`, `adoptAllUnanimousAnnotations`, `scanPdfFolder`, `resyncProjectFromDisk`), `src/components/PaperList.tsx`, `src/components/Toolbar.tsx`, `src/components/AnnotationPanel.tsx`, `src/components/ScreeningPanel.tsx`, `src/locales/*.json` (`paperList.loading.progress`, `paperList.loading.wait`, `paperList.loading.failed`, `paperList.loading.retry`, `store.loadError.batchFailed`, `store.loadError.stillLoadingRun`)
- **Verified by:** `src/state/progressiveLoad.test.ts`, `src/components/PaperList.test.tsx` (`shows how many papers have loaded next to the usual progress line`, `says where loading stopped and retries the failed batch`), `src/components/Toolbar.test.tsx` (`disables validation, AI, saving and the exports with the reason`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability, Reliability

### REQ-PLT-444: Build an online demo with its own command
`req~plt-444~1`

The system shall build the online demo with the command `npm run build:demo`. The demo build shall write its files to `dist-demo/` and shall use relative asset paths, so the demo runs from any subpath of a web server.

Comment:
- **Type:** Non-functional (ISO 25010: Portability, Maintainability)
- **Evidence:** `vite.config.ts` (`isDemo`, `outDir`, `base`), `package.json` (`build:demo`), `src/vite-env.d.ts` (`__DEMO__`)
- **Verified by:** `src/platform/index.demo.test.ts` (`returns the demo adapter, once, for the whole visit`)
- **Status:** Implemented. A headless browser loaded the built demo from a subpath without console errors.

Needs: impl, utest

Tags: NonFunctional, Portability, Maintainability

### REQ-PLT-445: Open a bundled demo project at start
`req~plt-445~1`

When the demo starts, the system shall open a bundled example project without a file dialog. The example project shall hold seven papers and two reviewer seats. Each open of the demo shall start from the bundled project. The demo shall show no recent projects.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability, Usability)
- **Evidence:** `src/platform/demoAdapter.ts` (`createDemoAdapter`, `openProject`, `getRecents`), `src/demo/project.ts` (`demoProjectText`), `src/demo/data/project.json`, `src/App.tsx` (demo open effect)
- **Verified by:** `src/platform/demoAdapter.test.ts` (`opens the bundled project without a file dialog`, `starts again from the bundled project on every open`), `src/demo/demoSession.test.ts` (`opens the bundled project into the store`), `src/demo/demoProject.test.ts` (`passes the app schema and loads through the app parser`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability, Usability

### REQ-PLT-446: Keep demo edits in memory and refuse saving
`req~plt-446~1`

The demo shall keep every edit in memory only. The demo shall refuse each save with a message that says nothing is saved. The demo shall write no project data to local storage, to session storage or to a file. A reload shall discard all edits.

Comment:
- **Type:** Functional (ISO 25010: Security, Reliability)
- **Evidence:** `src/platform/demoAdapter.ts` (`saveProject`, `moveAnnotationsDir`, `writeTextFile`, `embedPdfAnnotations`), `src/components/Toolbar.tsx` (`saveItems`), `src/demo/text.ts` (`DEMO_NOT_SAVED`)
- **Verified by:** `src/platform/demoAdapter.test.ts` (`refuses every save and writes no storage`, `keeps the feedback and PDF folder lists empty`), `src/demo/demoSession.test.ts` (`keeps an edit in memory, refuses to save it, and drops it on reopen`)
- **Status:** Implemented. The demo keeps UI settings such as theme, font size and language in local storage. These settings hold no project data.

Needs: impl, utest

Tags: Functional, Security, Reliability

### REQ-PLT-447: Disable desktop-only operations in the demo
`req~plt-447~1`

The demo shall disable save, save as, autosave, Git, file dialogs, the PDF folder, the update check and the AI network calls. Each disabled control shall tell the user why. The demo shall not read the release feed and shall not call an AI provider.

Comment:
- **Type:** Functional (ISO 25010: Security, Functional Suitability)
- **Evidence:** `src/platform/demoAdapter.ts` (`getGit`, `checkForNativeUpdate`, `callLlm`, `pickPdfs`, `scanPdfFolder`), `src/components/Toolbar.tsx` (`saveItems`), `src/App.tsx` (update check effect), `src/demo/text.ts` (`DEMO_NOT_AVAILABLE`)
- **Verified by:** `src/platform/demoAdapter.test.ts` (`has no git, no update and no local AI runtime`, `refuses network AI and web fetches`, `cancels every file dialog`), `src/platform/index.demo.test.ts` (`returns the demo adapter, once, for the whole visit`)
- **Status:** Implemented. The AI button stays hidden, because the demo project does not set `config.ai`.

Needs: impl, utest

Tags: Functional, Security, Functional_Suitability

### REQ-PLT-448: Show a demo notice with a download link
`req~plt-448~1`

The demo shall show this notice on every screen: "Demo: nothing is saved. Download the app to keep your work." The notice shall link to the releases page. The user shall be able to hide the notice. While the notice is hidden, the demo shall show a small "Demo" button. A click on that button shall show the notice again.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/components/DemoBanner.tsx`, `src/App.tsx` (`DemoBanner` in the app shell), `src/demo/text.ts` (`DEMO_RELEASES_URL`), `src/styles/index.css` (`.demo-banner`, `.demo-chip`)
- **Verified by:** `src/components/DemoBanner.test.tsx` (`says nothing is saved and links to the releases page`, `folds into a chip when hidden, and the chip brings the notice back`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-449: Keep demo code out of the desktop build
`req~plt-449~1`

The normal build shall not contain the demo data, the demo PDFs or the demo notice text. The demo code shall run only in a build that defines `__DEMO__` as true.

Comment:
- **Type:** Non-functional (ISO 25010: Maintainability, Security)
- **Evidence:** `vite.config.ts` (`__DEMO__`, `demoPdf` plugin), `src/demo/mode.ts` (`DEMO_MODE`), `src/platform/index.ts` (`getPlatform`)
- **Verified by:** `src/demo/demoProject.test.ts` (`is off in the test run, so the normal build keeps its behaviour`)
- **Status:** Implemented. The absence of demo strings and of the demo PDF in `dist/` was checked after `npm run build`.

Needs: impl, utest

Tags: NonFunctional, Maintainability, Security

### REQ-PLT-450: Open the demo in English
`req~plt-450~1`

When the visitor has not chosen a language, the demo shall use English, whatever the browser language. A language that the visitor chose shall stay in use.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/state/settings.ts` (`loadLanguage`), `src/demo/text.ts`
- **Verified by:** `src/demo/language.test.ts` (`opens in English whatever the browser language`, `keeps the language the visitor chose`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-451: Publish the project website and the demo with GitHub Pages
`req~plt-451~1`

When a commit reaches `main`, the Pages workflow shall build the online demo, copy it under `demo/` next to the files of `site/`, and check every relative link and image of the site pages. The workflow shall deploy the result to GitHub Pages only after the check passes. The site pages shall use relative links, so that the site works under the project path. The site pages shall load no script, style, font or image from another host. The site shall contain an interactive architecture map page (`architecture.html`) that shows the components, their connections and the main flows, and that needs no build step. The site shall offer a light and a dark theme with a toggle, and shall serve its fonts from `site/assets/fonts/`. The walkthrough on the site shall contain project files that the project loader accepts.

Comment:
- **Type:** Non-functional (ISO 25010: Portability, Reliability)
- **Evidence:** `.github/workflows/pages.yml`, `scripts/ci/pages.sh` (runs the link check), `site/index.html`, `site/create-project.html`, `site/architecture.html`, `site/assets/site.css`, `site/assets/fonts/`, `Makefile` (`ci-pages`)
- **Verified by:** `src/model/siteExamples.test.ts` (`the minimal example loads as a SaiLoR project`, `the extended example loads as a SaiLoR project`), `src/ci/ciScripts.test.ts` (`every CI script stops on the first error and works from the repository root`)
- **Status:** Implemented

Needs: utest

Tags: NonFunctional, Portability, Reliability

### REQ-PLT-452: Start the demo on the paper with a PDF
`req~plt-452~1`

When the demo opens, the system shall select the demo's start paper, which has a bundled PDF, and shall select reviewer seat 1. The system shall not show the reviewer seat prompt at the start. The visitor shall be able to switch the seat from the toolbar.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/state/store.ts` (`openProject`, demo landing paper and seat), `src/demo/text.ts` (`DEMO_START`)
- **Verified by:** `src/demo/demoStart.test.ts` (`opens on the paper with the bundled PDF, in reviewer 1 seat, without the seat prompt`, `lets the visitor switch seats after the start`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-453: Show a neutral notice for a demo paper without a PDF
`req~plt-453~1`

When a demo paper has no bundled PDF, the system shall show a neutral notice in the PDF pane instead of an error. When the paper names an arXiv abstract page, the notice shall contain a link to that page. The link shall open in a new tab.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/components/PdfViewer.tsx` (demo notice in the PDF pane), `src/demo/text.ts` (`DEMO_NO_PDF`, `demoArxivUrl`), `src/styles/index.css` (`.pdf-notice`)
- **Verified by:** `src/components/PdfViewer.demo.test.tsx` (`shows a neutral notice and links to the arXiv page of the paper`, `shows the notice without a link when the paper names no arXiv page`), `src/demo/demoStart.test.ts` (`takes the arXiv abstract page from the venue text`, `returns null when the venue names no arXiv page`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-454: Bundle a PDF for every demo paper
`req~plt-454~1`

The online demo shall bundle the PDF of every paper in the demo project, so that each paper opens in the PDF viewer. The demo build shall write these PDFs to `papers/` next to the demo's `index.html`. The repository shall record the source URL, the licence and the download date of each bundled PDF in `src/demo/PDF-LICENSES.md`.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/demo/project.ts` (`DEMO_PDF_FILES`, `demoPdfUrl`), `src/platform/demoAdapter.ts` (`getPdfSource`), `vite.config.ts` (`slr-demo-pdfs`), `samples/pdfs/` (the PDF files), `src/demo/PDF-LICENSES.md`
- **Verified by:** `src/demo/demoProject.test.ts` (`bundles a PDF file for every paper`), `src/platform/demoAdapter.test.ts` (`serves the bundled PDF of every demo paper and says why for any other path`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-455: Link the demo back to the project page
`req~plt-455~1`

The online demo shall show a link labelled "← Back to project page" on every screen. The link shall go to the parent folder of the demo, which is the project page, so that it works under any subpath of the web server. The link shall stay on screen when the user hides the demo notice.

Comment:
- **Type:** Functional (ISO 25010: Usability)
- **Evidence:** `src/components/DemoBanner.tsx` (`DemoBanner`), `src/demo/text.ts` (`DEMO_BACK_URL`, `DEMO_BACK_LABEL`), `src/styles/index.css` (`.demo-folded`)
- **Verified by:** `src/components/DemoBanner.test.tsx` (`links back to the project page from the notice and while the notice is folded`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability

### REQ-PLT-456: Open a schema editor demo that saves by download
`req~plt-456~1`

When the online demo opens with the query `?mode=schema`, the system shall open the project editor on a new, empty project, without a file dialog. The editor shall let the visitor add and change schema fields. When the visitor saves, the system shall download the project as `project.json` and shall write nothing else. The demo notice shall say that save downloads `project.json`. The annotation demo shall keep its own start and its refusal to save. The project page and the create-project page shall link to both demos with relative links.

Comment:
- **Type:** Functional (ISO 25010: Usability, Security)
- **Evidence:** `src/demo/schemaMode.ts` (`DEMO_SCHEMA_MODE`), `src/App.tsx` (demo start effect), `src/platform/demoAdapter.ts` (`pickProjectLocation`, `saveProject`, `download`), `src/components/DemoBanner.tsx`, `src/demo/text.ts` (`DEMO_SCHEMA_NOTICE`), `site/index.html`, `site/create-project.html`, `scripts/check-site-links.js`
- **Verified by:** `src/demo/schemaDemo.test.ts` (`opens a new project in the editor, adds a field and saves it as a download`), `src/platform/demoSchemaAdapter.test.ts` (`downloads the saved text as project.json and writes nothing else`), `src/components/DemoBanner.schema.test.tsx` (`says that save downloads project.json and keeps the link back`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Usability, Security

### REQ-PLT-457: Keep a save on its own project when another project opens
`req~plt-457~1`

When the user opens another project while a save or a "Save as" of the previous project is written, the system shall keep the save location, the disk baseline and the change detection of the newly opened project. A save that waits in the queue shall not write while the newly opened project still loads.

Comment:
- **Type:** Non-functional (ISO 25010: Reliability)
- **Evidence:** `src/state/store.ts` (`saveOnce`, `saveAs`, `projectGeneration`), `src/platform/desktop.ts` (`saveProject`)
- **Verified by:** `src/state/store.saveRace.test.ts`, `src/platform/desktop.test.ts` (`keeps the baseline of a project opened while an earlier save was written`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Reliability

### REQ-PLT-458: Set the project folder only for a known project
`req~plt-458~1`

The system shall refuse to set the project folder for PDF access from a project file that the user did not open or choose via a dialog in this session.

Comment:
- **Type:** Non-functional (ISO 25010: Security)
- **Evidence:** `src-tauri/src/project.rs` (`set_dir`, `project_set_dir`)
- **Verified by:** `src-tauri/src/project.rs` (`set_dir_refuses_a_project_that_was_not_opened`)
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Security

### REQ-PLT-459: Load project files off the main thread
`req~plt-459~1`

While the renderer opens a project in the split layout, the main thread shall not parse, assemble or validate the project files. A background worker shall do this work for the head and for each batch, so the user interface stays responsive. Each batch shall hold at most 250 papers, so the loading progress updates often. If the environment has no worker support, the same steps shall run inline.

Comment:
- **Type:** Non-functional (ISO 25010: Performance Efficiency, Usability)
- **Evidence:** `src/platform/projectJobs.ts` (`runJob`), `src/platform/projectJobs.worker.ts`, `src/platform/offMain.ts` (`offMain`), `src/platform/assemble.ts` (`assembler`), `src/platform/tauri.ts` (`opened`), `src/platform/desktop.ts` (`opened`), `src/state/store.ts` (`PAPER_BATCH`, `loadFromText`)
- **Verified by:** `src/platform/projectJobs.test.ts`, `src/state/progressiveLoad.test.ts`
- **Status:** Implemented

Needs: impl, utest

Tags: NonFunctional, Performance_Efficiency, Usability

### REQ-PLT-460: Read system fonts for the diagram PDF
`req~plt-460~1`

The desktop shell shall return the bytes of the n-th readable font file from a fixed list of system font paths for the operating system, and nothing if n is past the end of the list. The shell shall read no path outside this list. The demo shall return no font.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability, Security)
- **Evidence:** `src-tauri/src/pdf.rs` (`pdf_system_font`, `font_candidates`, `nth_readable_font`), `src/platform/tauri.ts`, `src/platform/desktop.ts` (`readSystemFont`)
- **Verified by:** `src-tauri/src/pdf.rs` (`pdf_system_font_picks_nth_readable_candidate`), `src/platform/tauri.test.ts` (`invokes exactly the commands main.rs registers`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability, Security

### REQ-PLT-461: Check for updates from Settings
`req~plt-461~1`

The Settings dialog shall have an Updates section. It shall show the running version and a Check for updates button. The button shall run the release lookup without the 15-minute cache. The section shall report whether a newer version is available, the app is up to date, or the lookup failed. For a newer version it shall link to the release notes.

Comment:
- **Type:** Functional (ISO 25010: Functional Suitability)
- **Evidence:** `src/components/SettingsDialog.tsx` (`UpdatesSection`), `src/state/store.ts` (`checkForUpdate`)
- **Verified by:** `src/components/SettingsDialog.test.tsx` (`Updates forces a check and reports`), `src/state/store.update.test.ts` (`checkForUpdate: forced check`)
- **Status:** Implemented

Needs: impl, utest

Tags: Functional, Functional_Suitability

### REQ-PLT-470: Update dependencies on a schedule
`req~plt-470~1`

The repository shall hold a workflow that runs once a week and on request. It shall raise the npm dependencies to versions at least seven days old, and Cargo.lock to the latest compatible crates. It shall keep the update only if scripts/ci.sh, the npm audit, fmt, clippy and the Rust tests pass. If the update with major npm versions fails, it shall retry with minor and patch npm versions only, and then without the Cargo.lock update. A separate job without package code shall check that the changed files differ in versions only, open a pull request on the branch dependency-update, and start the full CI on that branch.

Comment:
- **Type:** Non-functional (ISO 25010: Maintainability, Security)
- **Evidence:** `.github/workflows/update-dependencies.yml`
- **Verified by:** `src/ci/updateDependencies.test.ts`
- **Status:** Implemented. The workflow itself was not run on GitHub yet; the tests cover the version-only check.

Needs: utest

Tags: NonFunctional, Maintainability, Security

### REQ-PLT-480: Install script for macOS
`req~plt-480~1`

The repository shall hold a shell script that installs SaiLoR on macOS 15 or later with one `curl … | sh` command. The script shall pick the dmg for the hardware (Apple Silicon also under Rosetta, else Intel), take the latest published release unless `SAILOR_VERSION` is set, and refuse to install if the dmg's SHA-256 differs from `SHA256SUMS.txt` of the release. It shall copy `SaiLoR.app` into `/Applications`, or into `~/Applications` if `/Applications` is not writable, or into `SAILOR_INSTALL_DIR`. It shall replace an installed copy only after the new copy is complete, put the old copy back if the swap fails, discard a partial copy from an interrupted run, and refuse while the installed copy is running. It shall run nothing until the whole script is downloaded. Because curl sets no quarantine flag, the installed app shall open without the Gatekeeper "Open Anyway" steps.

Comment:
- **Type:** Non-functional (ISO 25010: Usability: Operability, Security: Integrity)
- **Evidence:** `scripts/install-macos.sh`, `README.md` (macOS, Option 1), `site/index.html` (Quickstart)
- **Verified by:** `src/ci/macInstall.test.ts` (`macOS install script`)
- **Status:** Implemented. Tested by hand on macOS 26 (Apple Silicon); the dmg tests run only on macOS.

Needs: utest

Tags: NonFunctional, Usability_Operability, Security_Integrity

### REQ-PLT-490: Homebrew cask for macOS
`req~plt-490~1`

The tap repository `Gram21/homebrew-tap` shall hold a cask `sailor` that installs the macOS dmg of the latest published release for the hardware, checks its SHA-256, requires macOS 15 or later, marks the app as self-updating, removes the quarantine flag after the install, and removes the app data on `--zap`. When a full release (not a prerelease) is published, the release workflow shall generate the cask from the release's `SHA256SUMS.txt`, waiting up to 20 minutes for that file, and push it to the tap. The generator shall refuse a version with characters other than letters, digits, dots and hyphens. Without the secret `HOMEBREW_TAP_TOKEN` the workflow shall only print the cask.

Comment:
- **Type:** Non-functional (ISO 25010: Usability: Operability, Portability: Installability)
- **Evidence:** `scripts/ci/homebrew-cask.sh`, `.github/workflows/release.yml` (job `homebrew`), `README.md` (macOS, Option 2)
- **Verified by:** `src/ci/macInstall.test.ts` (`Homebrew cask generator`)
- **Status:** Implemented. The cask passed `brew style` and `brew audit --strict --online` and was installed by hand; the `homebrew` job was not run on GitHub yet.

Needs: utest

Tags: NonFunctional, Usability_Operability, Portability_Installability
