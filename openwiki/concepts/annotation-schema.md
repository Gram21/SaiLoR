---
type: concept
title: Annotation Schema and Validation
description: How a hand-authored schema in project.json becomes a typed, validated annotation form — AnnotationDef/ResolvedDef types, zod validation, field types, cardinality, unique/uniqueBy, visibleIf gates, the schema editor's draft lifecycle, required/enum/type/cardinality/duplicate checks, schema-problem reports, orphaned-answer recovery, schema-version moves, completeness, and duplicate detection.
tags: [annotation-schema, validation, schema, completeness, duplicates, zod, orphaned-answers, visibleif, unique]
sources:
  - id: openwiki-source-57771ec2f8e2fcc75b7e3567
    resource: repo://src/components/AnnotationPanel.tsx
  - id: openwiki-source-4599b619fa759e59c83c5e95
    resource: repo://src/components/PaperList.tsx
  - id: openwiki-source-6dcdb38541424370473bc2db
    resource: repo://src/components/SchemaTreeEditor.tsx
  - id: openwiki-source-ef51b2e3b1037894541eaa97
    resource: repo://src/components/ValidationDialog.tsx
  - id: openwiki-source-65150f62cb332bb33bc50944
    resource: repo://src/components/VisibleIfDialog.tsx
  - id: openwiki-source-ded932c19c04aac08bb5edf2
    resource: repo://src/model/annotations.ts
  - id: openwiki-source-8cea3d31e78ed048bd98459e
    resource: repo://src/model/annotationState.ts
  - id: openwiki-source-10f28c6eb0d085b63a96d626
    resource: repo://src/model/completeness.ts
  - id: openwiki-source-71d9c0c25913dcadf68162e8
    resource: repo://src/model/duplicates.ts
  - id: openwiki-source-e9e2373841f50ccebfc6fbe2
    resource: repo://src/model/fieldUsage.ts
  - id: openwiki-source-68e9e61da0efb614946dda70
    resource: repo://src/model/project.ts
  - id: openwiki-source-a0459bce65b7490683280544
    resource: repo://src/model/schema.ts
  - id: openwiki-source-8265ce16bf0c745a31657d73
    resource: repo://src/model/schemaVersion.ts
  - id: openwiki-source-d167c09f718b0f4364641d0a
    resource: repo://src/model/unique.ts
  - id: openwiki-source-ff5f46fa2216a7ebb3226632
    resource: repo://src/model/validate.ts
  - id: openwiki-source-f7e2548450f906ff26910c43
    resource: repo://src/model/year.ts
  - id: openwiki-source-c0a5a9016440eaf62ed2a380
    resource: repo://src/screening/schema.ts
  - id: openwiki-source-fa765b0e395ba25b6016d05a
    resource: repo://src/screening/validate.ts
  - id: openwiki-source-c1ab92e18d72fec6435ab66e
    resource: repo://src/state/aiStore.ts
  - id: openwiki-source-f222dc1d70cd27df6524150a
    resource: repo://src/state/editorStore.ts
  - id: openwiki-source-89409d7a9c0280067e058c1a
    resource: repo://src/state/store.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-14T23:38:21.729Z" }
verified:
  - by: openwiki/0.9.0
    at: 2026-12-14T23:38:21.729Z
---

# Annotation Schema and Validation

A SaiLoR project carries its **annotation schema** under `config.schema`: a tree of
nodes describing the taxonomy of fields a reviewer fills in for each paper. The
schema is authored as plain JSON (or built in the schema editor), then *resolved*
into an in-memory `ResolvedDef[]` that the form, the validator, the completeness
dot, and the duplicate detector all consume. This page covers the whole path: the
authoring types, the zod validation of the raw JSON, the resolution step that
applies defaults and enforces structural rules, the field/cardinality model, the
per-entry `unique` rule, the `visibleIf` gate language, the schema editor's draft
lifecycle and its rename/move machinery, the validation walk (including how
answers orphaned by a schema rename are carried through rather than lost), the
completeness computation behind the paper-list dot, the field-usage guard that
warns before a schema rename orphans answers, and the duplicate detection run at
import time.

The user-facing authoring guide, with copy-paste examples and the full format
table, lives in `docs/annotation-schema.md`; this page is the implementation
companion to it.

## The authoring type and the resolved type

`AnnotationDef` (`src/model/schema.ts`) is the author-facing shape written into
the file:

| Field        | Type                                   | Default | Meaning                                                                  |
| ------------ | -------------------------------------- | ------- | ------------------------------------------------------------------------ |
| `name`       | `string`                               | —       | Display label and the key under which answers are stored.                |
| `type`       | `FieldType`                            | —       | `string` / `number` / `boolean` / `year`. Omit to make a group.          |
| `children`   | `AnnotationDef[]`                      | —       | A nested sub-tree. A node may have `type`, `children`, or both.          |
| `min`        | `number`                               | `1`     | Minimum instances (a group repeats its whole sub-tree).                  |
| `max`        | `number \| null`                       | `1`     | Maximum instances; `null` = unbounded.                                   |
| `options`    | `string[]`                             | —       | Enum dropdown, only on a `string` field.                                 |
| `required`   | `boolean`                              | `false` | Field the reviewer must fill; ignored on a `boolean` (see below).        |
| `visibleIf`  | `string \| VisibleIfSpec`              | —       | Gates this node's visibility (see [Visibility gates](#visibility-gates-visibleif)). |
| `description`| `string`                               | —       | Help note shown on hover.                                                |
| `unique`     | `boolean`                              | `false` | Repeatable node only: no two entries may hold the same answer.           |
| `uniqueBy`   | `string[]`                             | —       | With `unique` on a node with children: the child names that decide equality (defaults to all). |

`ResolvedDef` is the same shape with defaults filled in and an `id` assigned:

- `id` — a stable path id derived from the node's slash-joined names
  (`parentPath ? `${parentPath}/${def.name}` : def.name`), used by the canonical
  path machinery in `src/llm/paths.ts`.
- `min` / `max` — normalized from their optional raw forms to the concrete
  `1` / `1` (or `null`) defaults.
- `required` — resolved as `false` for a boolean no matter what the file said
  (a checkbox is never "empty", so `required` on one can never fire; see
  "Emptiness" below). A stray flag on a boolean in a hand-edited file is
  silently cleared here rather than rejected, so a file that currently loads
  keeps loading.
- `visibleIf` — normalized into the expanded `VisibleIfSpec` form, with every
  clause that cannot be honored dropped (see below).
- `unique` / `uniqueBy` — carried through only when `unique` is set
  (`uniqueBy` only alongside it); `assertUniqueOptions` refuses a `unique`
  flag on a non-repeatable node (`max === 1`), a `uniqueBy` without `unique`,
  a `uniqueBy` on a node without children, and `uniqueBy` names that are not
  children — throwing `SchemaError` with the node's full id.
- `children` — recursively resolved.

`resolveSchema(defs)` is the public entry point: it runs `resolveDefs` over the
root array (which enforces sibling-name uniqueness and the `__proto__` /
whitespace-clash rules — see "Resolution: structural rules" below) and then
`assertInstanceBudget` over the result, refusing a schema whose empty tree would
materialize more than 100 000 instances before the reviewer types anything. It
throws a `SchemaError` on any structural failure, which `loadProject` wraps into
a friendly `ProjectLoadError("The annotation schema is invalid.")`.

## Field types

`FieldType = 'string' | 'number' | 'boolean' | 'year'`. The first three are
unconstrained value shapes; `year` is a purpose-named `number` — same on-disk
shape (a JSON number), but validated against the static range
`YEAR_MIN..YEAR_MAX` (1000–2100, in `src/model/year.ts`). `year` was chosen over
a full `date` type deliberately: an SLR needs a four-digit publication year,
nothing more, and a full date would be the wrong size for the data. A `year`
field fails to load in an older SaiLoR that predates the type, the same as any
new `type` value would — the whole point of validating `type` against a fixed
enum.

A node is a **field** when it has a `type` (`isField(def) === def.type !== undefined`)
and a **group** when it has `children` but no `type`. A node may carry both — a
field that additionally owns a sub-tree. A node with neither is invalid (it
would be a label pointing at nothing).

`options` turns a `string` field into an **enum**: the form renders it as a
searchable combobox, the value is stored as a plain string, and an unselected
value stores `null`. `options` on any non-`string` node is a schema error.

## Cardinality: `min`, `max`, and repeatable groups

Every node occurs `min` (default `1`) to `max` (default `1`; `null` = unbounded)
times. A node is **repeatable** when `isRepeatable(def)` — `def.max === null ||
def.max > 1`. `max < min` is a schema error.

Cardinality applies to **groups** too, not just fields: a repeatable group
produces several parallel copies of its whole sub-tree — the "list of findings"
shape. The annotation value tree mirrors this: at each level it is an object
keyed by node `name`, where each key holds an **array of instances** (bounded by
`min`/`max`), and each instance is an object with an optional `value` (for
fields) and/or `children` (a nested tree). See
[`data-model.md`](data-model.md) for the
on-disk shape.

The tree machinery in `src/model/annotations.ts` enforces cardinality on
read/normalize/save:

- `initTree(defs)` materializes `Math.max(def.min, 1)` instances per node
  recursively — the editor always shows at least one instance of every node, so
  the effective minimum is 1 even when `min` is 0.
- `normalizeTree(defs, existing)` reconciles a loaded (possibly partial,
  possibly hand-edited) tree: pads each list up to `min` (and at least 1),
  clamps down to `max` if exceeded, and adopts a bare primitive or single object
  written where a list was expected (`"Study Type": "RCT"` or `{...}` instead of
  `["RCT"]`) as that one entry rather than discarding a real answer — this walk
  rewrites the file, so discarding would let the next save overwrite a real
  answer with `null`, silent data loss. Keys the schema no longer has are **not**
  dropped: `orphanedNodes` carries them through verbatim (see "Orphaned
  answers" below), so a rename is reversible rather than destructive.
- `pruneTree(defs, tree)` (serialization) drops only **trailing** empty
  instances, keeping required instances (up to `min`, at least one). An empty
  instance with a filled one after it is a deliberate gap and is kept, because
  position carries meaning for consolidation's reviewer alignment (see
  `data-model.md`). Trailing-empty pruning also refuses to drop an instance that
  *holds orphans* under its old child names (`holdsOrphans`), since the current
  schema sees that subtree as nothing and dropping it would delete exactly the
  answers losing a field's children is meant to keep.
- `canAdd`/`canRemove` gate the form's `+ Add` / `×` controls against `max` and
  `min` respectively.

## Per-entry uniqueness: `unique` and `uniqueBy`

A **repeatable** node can additionally be marked `unique`: no two of its entries
may hold the same answer. It exists for the "list of keywords" / "list of
authors" shape, where a repeat that means the same thing twice is a data-entry
mistake rather than two findings.

- **Equality key.** `entryKey`/`subtreeKey` in `src/model/unique.ts` build the
  comparison key from the entry's `value` plus (for a group) its whole sub-tree,
  or — when `uniqueBy` names a subset of children — from just those children.
  A key is `null` when the entry holds no recorded answer anywhere
  (`isRecordedAnswer`), so empty entries never collide. Free-text strings are
  compared case-insensitively with whitespace collapsed (a value must be an
  `options` enum to be compared exactly); booleans/numbers/enum values compare
  exactly.
- **Detection.** `duplicateIndexes(def, list)` returns, for each entry that
  repeats an earlier one, `[its index, the earlier entry's index]`;
  `validateTree` folds that into the walk as the `duplicate` issue kind
  ("\"Keywords\" #3 repeats #1. Each entry is allowed once.").
- **Write-time guard.** `duplicateOnWrite(defs, tree, segs, value)` is the
  store's gate before a value lands: it simulates the write on a clone and
  returns a human-readable hint instead of `null` when the result would make
  two entries equal (an already-repeating entry does not block an unrelated
  edit). `setFieldValue` and `resolveConsolidationValue` in `src/state/store.ts`
  surface that hint to the reviewer rather than applying the write.
- **Suggestion filtering.** `dropDuplicateSuggestions` runs the same check over
  a batch of proposed values (AI-suggested fills in `src/state/aiStore.ts` and
  the store's batch-fill paths, and consolidation's `unanimousFills` adoption),
  splitting them into kept and dropped-with-reason so one bad suggestion does
  not block the rest — suggestions are applied in order against a working copy.

`unique` on a node with `max === 1` is a `SchemaError` (uniqueness is
meaningless without repeats), and the schema editor only offers the checkbox
on repeatable rows (`node.max !== 1`), with the "compare by" child picker
beneath when the node has children.

## Resolution: structural rules

`resolveDefs` (in `src/model/schema.ts`) walks the raw `AnnotationDef[]` and
enforces, at every level:

- **Sibling names must be unique.** Two nodes at the same level cannot share a
  `name`, because the name is the key under which answers are stored. A
  duplicate throws `SchemaError("Duplicate sibling annotation name …")`. Names
  in different branches may repeat.
- **Whitespace-clash rejection.** Siblings that differ only by surrounding
  whitespace are rejected too, because the canonical path format cannot tell
  them apart: `parsePath` trims a segment, so `"Claim "` and `"Claim"` would
  both canonicalize to the same def and a committed answer could land in the
  wrong field. A *lone* padded name is fine and resolves through a trimmed
  fallback; the refusal only fires once both exist.
- **`__proto__` rejection.** A field named `__proto__` is refused outright:
  annotation trees are plain objects, so such a name hits
  `Object.prototype`'s setter, the field reads back through the prototype but
  `Object.keys`/`JSON.stringify` skip it, and the reviewer's answers vanish on
  save with no error. This can only come from a hand-edited file; quietly
  renaming someone's schema is worse than refusing it.

`assertInstanceBudget` caps the product down each branch: `min` is a lower bound
on instance count and `initTree`/`normalizeTree` *materialize*
`Math.max(min, 1)` instances per node recursively at load. Seven levels each
with `min: 7` is about 400 bytes of file and ~820 000 instances; ten levels of
ten is ~500 bytes and 10^10 instances — an out-of-memory kill of the whole
process during load, with no error dialog. A per-node `min` cap cannot stop the
nested case, so the product is bounded directly (100 000), and `countInstances`
stops counting once it exceeds the cap so a 10^10 schema is rejected in the time
it takes to exceed the budget.

## Zod validation of the raw JSON

`annotationDefSchema` (a recursive `z.lazy`) is the schema-level validator. Its
`.strict()` object rejects unknown keys, and `superRefine` enforces the
cross-field rules that the per-field zod constraints cannot express:

- `max >= min` (with `null` treated as unbounded),
- a node must have a `type` or non-empty `children`,
- `options` only on a `string` field,
- `required` only on a field (one with a `type`).

`uniqueBy` is checked for a non-empty array at the zod layer; the
cross-references (`unique` must be repeatable, `uniqueBy` must name children)
live in `assertUniqueOptions` at resolve time, where the node's full id is
available for the message.

`projectSchema` wraps `config.schema` (optional-and-unbounded at the zod layer,
because a screening project's schema is derived, not authored) and enforces, in
its own `superRefine`:

- a **non-empty `schema`** unless `config.screening` is present (screening's
  schema is derived from `config.screening.reasons` — see
  `src/screening/schema.ts`), and
- a **non-empty `pdf`** on every paper, again unless `config.screening` is
  present (screening is normally done from title + abstract, before any PDF is
  attached).

`ScreeningConfig` is the one authorable screening setting: `reasons: string[]`
(non-empty, trimmed and deduped by `project.ts`; order is the order the summary
reports counts in). Its presence under `config` is what makes a project a
screening project; `config.schema` is then ignored on load and rewritten on
save as the projection `screeningSchemaDefs(config)` returns — a fixed two-field
schema (`Decision` as a two-option `Include`/`Exclude` enum, `Reason` as an enum
of the reasons). The two-option enum (not a boolean) is a hard constraint of
this codebase: a checkbox cannot tell "I decided to include" from "I have not
looked at this yet", and that distinction *is* the screening output.

`paperSchema` is deliberately loose on `year`, `annotations`, `reviews`,
`aiUsage`, and `equal` (`z.unknown()` / `z.record(z.unknown())`): these are
repaired-or-dropped structurally in `project.ts` rather than enforced at the
zod layer, so a hand-edited file with a plausible shape (e.g. `"year": "2021"`)
that currently loads keeps loading.

## Visibility gates (`visibleIf`)

A node can be hidden until another field is answered, in one of two on-disk
forms: a **bare field name** (the shorthand for "hidden until that field has any
answer") or a full **`VisibleIfSpec`** — `{ mode: 'all' | 'any', conditions:
[…] }`, where each entry is either a leaf `VisibleCondition` (`{ field, equals? }`)
or another nested spec, to arbitrary depth. `equals` narrows "has any
answer" to "holds one of these values", and only booleans and `string` fields
with `options` have a closed set to match.

### How a reference resolves

`resolveVisibleIf`/`resolveSpec` expand the shorthand, then resolve every
clause's `field` against three ranks in order — a **sibling** in the same
children list, then a **direct ancestor** (the parent chain only, never an
ancestor's sibling), then an **absolute slash-joined path** (`"Findings/Claim"`,
the `ResolvedDef.id` shape) that can reach a cousin or unrelated branch. This
order keeps files written before paths existed resolving unchanged.

A reference is **dropped silently** at resolve time when it:

- names the gated node itself or anything in its own subtree (a hidden
  descendant can never be answered, so the gate could never open),
- is unresolvable at all three ranks, or
- carries an `equals` list the target's type cannot hold (a free-text or
  `year` field has no closed set).

A spec left with no conditions gates nothing — the same "degrade defensively on
hand-edited data" convention used elsewhere in this schema. On the read side,
`isFieldVisible` (`src/model/annotations.ts`) applies the same ranks against the
value tree: sibling via the instance's own container, ancestor via a threaded
`gateAncestors` record, absolute path via `instanceAtPath`, which always reads
instance 0 of a repeatable group (outside its own lineage there is no "current"
instance). A clause fails **open** (the field stays visible) if its target
resolves nowhere, so malformed or stale data never hides a field.

`compactVisibleIf` is the inverse of the shorthand: a single-condition,
no-`equals` spec is written back as the bare name so a hand-written schema (and
a file written before value conditions existed) round-trips unchanged.
`dehydrateSchema` (`project.ts`) applies it on save.

### Editing a gate: the VisibleIfDialog

A gate with several conditions and values cannot be expressed by a single
`<select>`, so each schema row shows only a one-line summary
(`describeVisibleIf`: "Always visible", "If …", or "If all/any of N
conditions") with the full gate in the button's tooltip
(`describeVisibleIfFull`); clicking it opens `VisibleIfDialog`, where the
editing actually happens.

The dialog offers every legal gate target through `buildTargets`, in three
ranks in reading order: **Same level** (the sibling fields), **Ancestors**
(the direct parent chain, nearest first, with a "levels up" label), and
**Elsewhere in the schema** (every other typed field, in document order,
disambiguated by its full slash-joined path). Same-level and ancestor targets
keep their bare name in `cond.field` — that is the per-instance-correct
reference inside a repeatable group — while a cross-branch target stores its
absolute path, like a `ResolvedDef.id`. The gated node's own subtree is
excluded from the picker, and a group (no value) is never a target. When a
condition's stored `field` no longer resolves to any target, the row says so
instead of silently rewriting the file.

Each condition offers two match modes: "has any answer", or "has a specific
value". The value picker appears only for a boolean (a Yes/No dropdown) or a
`string` field with options (checkboxes, any one of which counts) — exactly the
closed sets `resolveEquals` preserves; on free text, `number`, or `year` the
second radio is disabled with an explanation. Unticking the last value falls
back to "has any answer", and switching the target field drops the old `equals`
because the values belong to the field no longer watched.

The gate's entries are structured: the root group plus any number of nested
groups, each with its own AND/OR mode. Entries can be added, removed, and
reordered with up/down buttons, or dragged — the drag plumbing mirrors the
schema tree's (`draggable` only once the handle is pressed, illegal drops
refused by not preventing `dragover`); a group is a drop target in its own
right, so the gesture's point — moving a condition *into* another group — works
directly. When a cross-branch target is in use, the dialog notes that it is
read from the first entry of any repeatable group on its way there.

The dialog edits a **draft**: every change goes through the path helpers
(`mapGroupAt`/`addEntryAt`/`replaceEntryAt`/`removeEntryAt`/`moveEntryAt`/
`moveEntryTo`) replacing the local draft wholesale, so the store's copy — and
the undo stack — only see the single `updateNode` fired on Save. Empty groups
are pruned on remove and on Save (`pruneEmptyGroups`) but not on drag, so
emptying a group mid-edit does not delete it; an "Always visible" button clears
the whole gate, and Cancel/Escape/outside-click discard.

## The schema editor and its draft lifecycle

`SchemaTreeEditor.tsx` edits the schema as a nested, drag-reorderable tree of
`EditorNode`s held in the project editor's own store (`src/state/editorStore.ts`).
An `EditorNode` carries the same attributes as an `AnnotationDef` plus stable
`uid`s for React keys and drag-and-drop, with `visibleIf` always held in its
expanded spec form — `toAnnotationDefs` re-compacts it (and `cleanVisibleIf`
drops blank field names and empty nested groups) when the draft is written to
the file. `fromAnnotationDefs` does the reverse when a project is opened for
editing.

The draft lifecycle:

- **Live draft vs saved copy.** `nodes` is the draft; `savedNodes` is the tree
  as last written, and `savedSchemaJson` is the serialized form of that saved
  schema. `openEditorSession` (and the new-project path) seeds all of them and
  resets `keepHidden` to `{}`.
- **Undo.** Every edit (`addNode`, `updateNode`, `removeNode`, `moveNode`) is
  pushed onto a session-only undo stack (`HISTORY_LIMIT` 100) via `pushPast`;
  typing into one input coalesces into a single step keyed by
  `node:<uid>:<patch keys>`. The snapshot covers `nodes`, `papers`, and the
  project-level settings — not `savedNodes`/`savedSchemaJson`/`schemaVersion`/
  `schemaHistory`/`keepHidden`, which describe what was *saved*, not the draft.
- **Rename guard.** A rename commits on blur (`commitRename`): the row
  remembers the name the input had on focus, and if the answers will simply
  follow the node (`answersFollow` — a carried, not-kept move, see below) the
  confirm is skipped and gate conditions that referenced the old name are
  rewritten (`renameGateRefs`); otherwise `confirmDestructive` counts the papers
  holding answers or PDF-mark links under the old name (over every candidate
  name, because a typed-but-uncommitted rename still leaves papers recording
  the old one) and asks before proceeding, with the "how many commits behind
  upstream" caveat from the git store. Declining puts the old name back.
- **Move guard.** `confirmMove` applies the same rule to drag-and-drop, but only
  when the *parent changes* — reordering among siblings never changes an
  answer's path, because answers are keyed by name at each level and never by
  position, so warning there would be the crying-wolf failure.
- **Save.** `save()` first runs `commitFocusedEdit()` (blurring the focused
  input so the rename guard fires even for keyboard saves), then `validateDraft`
  (the same zod + `resolveSchema` load-time checks, plus editor-specific ones:
  non-empty named schema, at least one screening reason, valid paper ids/titles/
  PDFs, and strict-mode person config). When `brokenGateFields` finds gate
  conditions whose watched field no longer resolves (the target was removed or
  moved out of reach), save asks before proceeding rather than writing a
  silently-broken gate. On success, `nextSchemaVersion` derives the
  schema-version stamp (see below), `buildProjectJson` assembles the file, and
  `savedNodes`/`savedSchemaJson`/`keepHidden` are re-synced from what was
  written.

### Pending moves: what happens to answers under an edited schema

`pendingSchemaMoves(savedNodes, draft, keepHidden)` diffs the saved tree against
the draft by `uid` and returns one `PendingSchemaMove` per renamed/moved node —
its `from`/`to` name paths (with earlier applied moves already composed in,
parents first), whether the answers **can follow** (`carried`: only when every
level the move passes through on both sides is a single-instance group — through
a repeated group there is no telling which entry an answer belongs to), and
whether the reviewer chose to leave them hidden (`kept`). A node the reviewer
left behind, or one whose answers cannot follow, takes its descendants with it.

The editor renders the consequence per row (`pendingMove`): answers under the
old name will move to the node when the file is saved (and follow once other
reviewers pull their work), they stay hidden because the reviewer chose so, or
they cannot follow through a repeated group. `setKeepHidden(uid, keep)` toggles
that choice; it is cleared on save.

### Where the draft's moves become version history

`model/schemaVersion.ts` is the machinery that turns a saved schema edit into
carried-over answers:

- Every schema-changing save gets a `schemaVersion` id recorded in
  `schemaHistory` with the id(s) it replaced (`parents`) and the
  `SchemaMove`s (`from`/`to` name paths) whose answers should follow.
  `nextSchemaVersion` **amends** the current version instead of appending a new
  one while that version is still private — never committed in a git
  repository, or younger than `PRIVATE_VERSION_MS` (6 minutes) without one — so
  the history does not grow one entry per save; the amended entry still gets a
  fresh id and an `absorbed` record, because files already stamped with the old
  id have seen only its first moves.
- Each annotation/mark file carries the version it was written under
  (`schemaVersions`); on load, `pendingMoves(history, fileVersion, current)`
  returns the moves that file has not seen yet — `'unknown'` when the project's
  history does not know the file's version (another branch, or hand-edited),
  which leaves the file untouched and records its key in
  `Paper.unknownSchemaFiles` for validation to report (see below).
- `moveInTree` applies a move to an annotation tree: below the shared prefix of
  `from` and `to`, answers are pulled out of and put back into the tree through
  **single-instance levels only** — a move that would need to choose between
  repeated entries, or would land on answers already at the destination, is
  abandoned and the old answers stay hidden. `moveInMarks` applies the same rule
  to PDF-mark field links (parsed via `parsePath`, index 0 through the shared
  prefix), `moveInDefs` replays a move on a resolved schema (for merges), and
  `mergeHistories` unions two sides' histories with ours' order first.

See [`data-model.md`](data-model.md) for how the per-file version stamps ride
the split-file load path.

## Validation: the schema walk

`src/model/validate.ts` walks a resolved schema against a paper's annotation
tree and reports what a reviewer still has to fix. It is deliberately
defensive: the project JSON is hand-editable, so anything can be anywhere, and
a broken tree must surface as an issue, never a thrown exception.

A `ValidationIssue` carries both a human-readable `path`
(`"Findings #2 › Evidence › Metric"`) and a canonical machine `canonicalPath`
(`"Findings[1]/Evidence/Metric"`, the `formatPath` form from
`src/llm/paths.ts`) so the UI can jump straight to the field, not just the
paper. `canonicalPath` is empty for a paper-level issue that names no field (a
caught structural error, a screening cross-field rule, or the schema-version
notice).

The walk produces five issue kinds:

- **`required`** — a `required` field whose value is empty. Booleans can never
  be `required`-empty: an unticked box is a real `false`, not "not answered".
- **`type`** — a value of the wrong type for its field (`typeMismatch`).
  `null`/`undefined` is "not answered" and is the `required` check's job, not
  the type check's. A `year` out of `[1000, 2100]` is reported as `type`, not a
  new kind, with the expected clause spelling out the bound. A type mismatch
  short-circuits: a mistyped value tells us nothing about requiredness or enum
  membership, so the field is not also checked for those. A node whose stored
  value is not the instance list the tree shape promises, or whose instance is
  not an object, is also a `type` issue rather than a crash.
- **`enum`** — a non-empty string value not in its field's `options` list.
- **`cardinality`** — a node whose instance count is below `min` or above
  `max`.
- **`duplicate`** — an entry of a `unique` node whose comparison key equals an
  earlier entry's (`duplicateIndexes`; see "Per-entry uniqueness" above).

Four more kinds never come from the field walk but live in the shared
`IssueKind` union because `ValidationIssue` and everything that renders one is
shared across annotation and screening projects:

- **`screening`** — emitted by `src/screening/validate.ts` for the two
  cross-field rules the schema language cannot express (excluded with no
  reason; reason recorded but not excluded).
- **`orphaned`** — emitted by `validateProject`, not the field walk. It names
  the answers a paper still holds under field names the schema no longer
  describes (see "Orphaned answers" below), so a colleague's work sitting there
  is not silently filed as "not started".
- **`schema-version`** — likewise emitted only by `validateProject`: when a
  paper's file was written under a schema version the project's history does
  not know, its answers could not be carried across the renames since, so
  validation says so (naming which files — a reviewer's answers or their PDF
  highlights — rather than just "this paper").
- **`schema`** — also from `validateProject`: problems the resolver accepts but
  that still read as mistakes, reported once per project with no paper
  (`paperId`/`paperTitle` empty): a field name padded with spaces (a path that
  names it will not match), a blank enum option, or a duplicate enum option.

`validateProject` also folds in `missingSeatIssues` at the store layer (see
below), producing the tenth kind, **`strict`**: while strict mode is active, one
issue per paper that is short of the configured persons per paper.

```mermaid
flowchart TD
    Raw["Raw project.json"] -->|projectSchema<br/>zod + superRefine| ZodErr["zod parse error"]
    ZodErr --> Load["loadProject throws ProjectLoadError"]
    Raw -->|parsed| Resolve["resolveSchema config.schema<br/>or screeningSchemaDefs screening"]
    Resolve -->|SchemaError| Load
    Resolve --> Resolved["ResolvedDef array"]
    Resolved --> Version["schemaVersions + schemaHistory<br/>pendingMoves and moveInTree per file"]
    Version --> Normalize["normalizeTree schema, paper.annotations"]
    Normalize --> Tree["AnnotationValueTree"]
    Tree --> Validate["validateProject / validatePaper"]
    Resolved --> Validate
    Validate --> Issues["ValidationIssue array<br/>required / type / enum / cardinality / duplicate /<br/>screening / strict / orphaned / schema-version / schema"]
    Tree --> Complete["completeness schema, tree"]
    Resolved --> Complete
    Complete --> Dot["paper-list dot + annotationState"]
    Resolved --> Dup["classifyImport duplicates"]
    Resolved --> Usage["countPapersUsingField rename guard"]
    Resolved --> Unique["duplicateOnWrite write guard"]
    Tree --> Unique
```

The diagram traces the load path from raw JSON through zod, resolution,
per-file version migration, and tree normalization, and on to the consumers
that read a resolved schema and a value tree: validation, completeness, the
duplicate / field-usage checks, and the per-entry unique write guard.

### Skipping unannotated papers

`validateProject` skips papers with no annotations at all
(`hasAnnotations(schema, tree)` is false). A paper nobody has touched fails
every required field for the single reason it hasn't been started, which says
nothing a reviewer doesn't already know from the paper list's own "not annotated
yet" dot; validating it would produce a wall of "missing" issues. Skipped
papers are returned separately as `unannotated: UnannotatedPaper[]`, so "not
started" is never silently indistinguishable from "actually valid". The
orphaned check runs *before* that skip: a paper whose only answers sit under
removed field names has none the current schema can see and would otherwise be
filed as "not started" — the wrong thing to tell somebody whose colleague's
work is sitting there — so it instead gets an `orphaned` issue naming the
hidden paths. If the walker itself throws on a surprise in a hand-edited file,
the paper gets a single `type` issue (`"Could not validate this paper's
annotations: …"`) rather than taking the app down — a validation run must
never crash over a hand-edited file.

The store layer (`runValidation` in `src/state/store.ts`) remaps every paper's
`annotations` to the tree the current reviewer seat owns via `currentTree`
(a numbered reviewer's own, or the consolidated tree for Consolidation) before
calling `validateProject`, returns early when a multi-reviewer project has no
seat picked, and appends `screeningIssues` for a screening project plus
`missingSeatIssues` when strict mode is on — `screeningIssues` does its own
seat routing over the original project because it reads the decision and the
reason at once rather than one active tree. The combined list is stored in
state `validation`/`validationUnannotated` and the dialog opened; both are
cleared when a project is closed or replaced.

`ValidationDialog.tsx` splits the result rather than rendering one flat list,
because the flat list made it hard to find the open paper's own issues among
every other paper's. **Schema** problems (when present) come first in their own
section, since they belong to the project and no paper; **Current paper** is
always expanded and shows the open paper's issues (or "No problems"); **Other
papers** and **Not started yet** default to collapsed, each independently
expandable by clicking its header, with "Other papers" naming the combined
problem count across those papers. Both of the latter two carry their own
paper-title filter (with a case-sensitive toggle, mirroring the paper list's
own search) and, inside "Other papers", each paper is itself collapsed to its
title and problem count until clicked. Clicking a paper's jump control selects
it without closing the dialog — every paper jumped to this way is recorded in a
browser-style history stack with back/forward controls — while clicking an
issue itself selects the paper, scrolls the annotation panel to that field and
flashes it via `canonicalPath` (now for 4 seconds, up from the original 1.5),
and closes the dialog. A paper with no issues shows "No problems", and the
dialog notes that yes/no fields always count as answered.

### Emptiness

`isEmptyValue(type, value)` defines "not answered" and is shared by validation
and completeness:

- `boolean` is **never** empty — an unchecked box is a legitimate `false`, and a
  missing/`null` boolean is read as `false`. A required boolean can therefore
  never be reported missing. This is intentional product behaviour, not an
  oversight.
- `number`: `0` is a real answer; only `null`/`undefined` is empty.
- `string`: whitespace-only counts as empty (it is invisible in the UI).

### Orphaned answers

A rename or remove in the schema editor orphans every answer recorded under the
old field name. That used to destroy the data — the next load pruned it and the
next save made that permanent — which made a one-line schema edit by one person
wipe out several other reviewers' un-pulled work with no way back. The orphan
machinery in `src/model/annotations.ts` reverses that decision: orphans are
**carried through load and save verbatim**, not pruned, so restoring the name
(or letting git bring the newer schema in) brings the answers back.

`orphanedNodes(defs, tree)` returns the keys `tree` holds that no `def` names —
but only those that actually hold a recorded answer (`instanceHoldsAnswer`),
because `normalizeTree` materializes an empty instance for every def and a field
the schema had a moment ago leaves a placeholder behind; carrying empty
placeholders would resurrect files full of nothing and make every schema edit
look like a data change. `instanceHoldsAnswer` is def-free on purpose — it has
to judge data the schema no longer describes — and `isRecordedAnswer` is the
shared emptiness rule it builds on (an unticked boolean and a blank string are
not answers, matching `isEmptyValue`).

`normalizeTree` and `pruneTree` both fold `orphanedNodes` back into their
output, and recurse so a node that merely *lost some children* keeps the answers
beneath the names it used to have (`normalizeTree` with no defs returns just the
orphans, so one rule covers both losing a top-level field and losing a child).
`pruneTree`'s trailing-empty drop is guarded by `holdsOrphans` so it does not
delete the answers a node losing its children is meant to keep. On save,
`serializeProject` keeps a paper's annotation file alive whenever it holds
either a real answer *or* an orphan (`hasContent`/`treeHoldsOrphans`), so
removing the one field a reviewer had filled in is not what deletes their work.

Nothing in the app renders an orphan — no form field, no export, no agreement
figure — so `orphanedNodePaths` (readable paths like "Findings › Notes") is the
*only* way a reviewer can be told the data is there at all. `validateProject`
emits one `orphaned` issue per paper that holds any, naming the hidden paths
and capping the list; the `ValidationDialog` labels it "Hidden by a schema
change". The schema editor's rename/remove/move guard (above) is the
*pre-emptive* half of the same concern — it asks before the orphan is created.

## Completeness and the paper-list dot

`src/model/completeness.ts` computes how much of a paper's *answerable surface*
is filled in — the numbers behind the paper list's completeness dot. It is
store-free and DOM-free: it only ever reads a resolved schema and a value tree.

`completeness(defs, tree)` returns `{ filled, total }` over the paper's tree,
with three rules that keep it aligned with validation and with what the form
shows:

- **Denominator.** Required fields only when the schema marks anything required
  (`hasRequiredFields`), otherwise every field. `validate.ts` defines "not
  finished" as "a required field left empty"; wherever that rule has teeth, the
  dot must count the same fields, or the dot and the Validate dialog would
  disagree about the same paper. Where nothing is required, required-only would
  mean 0/0 for every paper; counting every field is the only fallback under
  which the dot can ever read 100%.
- **Booleans are excluded** from both `filled` and `total`. `isEmptyValue` says
  a boolean is never empty (so counting it would make an untouched paper read as
  partially filled), and `hasAnnotations`' private `isEmptyInstance` says the
  opposite (a boolean counts only when `true`, so a correctly-recorded `false`
  would be unreachable). Neither rule is safe to reuse, so — matching
  `annotationText`'s reason for the same exclusion — booleans carry no
  completeness signal.
- **Repeatable nodes have no fixed size**, so the denominator comes from the
  data: every instance actually present in `tree` is counted once, not one per
  schema def and not `pruneTree`d first. Adding an empty entry lowers the ratio
  (the form now really does show one more unanswered field); removing it, or
  saving (which drops trailing empties), recovers it.
- **`visibleIf`-hidden fields are skipped** entirely, exactly as `validate.ts`
  skips them — and for a stronger reason here: a hidden field is one the form
  does not show, so a reviewer cannot fill it. Counting it puts a denominator
  out of reach behind a dot that can never complete, and since the "finished but
  a required field is empty" mark reads this same fraction (see
  `annotationState.ts`), it would paint such a paper permanently red over a
  field nobody could answer — while the Validate dialog, correctly, reports no
  problem. The two must agree, so they apply the same gate. The gate ancestor
  values are threaded through the walk identically to `validateTree`'s
  `gateAncestors`.

`completenessPercent(c)` turns the fraction into the dot's fill: `null` when
`total === 0` (a boolean-only schema, an absent tree, or a schema no data has
reached yet — callers fall back to a binary dot); exact `0`/`100` at the
endpoints; and the interior clamped to `[5, 99]` so 199/200 does not *look*
complete and 1/200 does not *look* untouched — the dot's pre-existing meaning
was "touched vs not", and that must not regress now that it also shows degree.

`annotationState` (`src/model/annotationState.ts`) is the single vocabulary that
combines `Completeness` (a fact about the data) with `Paper.finished` (a
reviewer's declaration) into the dot's color — `untouched` / `partial` /
`complete` / `finished` / `flagged`. `flagged` (red) is "declared finished
while a **required** field is empty", reachable only in a schema that marks
something required, and re-evaluated from the current data on every read so it
flips to and from `finished` on its own as fields are emptied and refilled.
`completenessApplies` excludes only screening projects (which have their own
tri-state marker and no finished checkbox). `PaperList.tsx` calls
`completeness` for the dot's *fill* (progress) and `annotationState` for its
*color* (whose move it is) — the two are deliberately independent inputs so a
full-but-unsigned-off paper reads as `complete`, never `finished`, until a human
ticks the box.

## Field usage: guarding schema renames and removes

`src/model/fieldUsage.ts` answers the one question the schema editor needs to
warn *before* a rename or remove: how many papers still record an answer under
a given field.

Answers are stored keyed by the schema field's *name*, so renaming a field (or
removing one) orphans every answer recorded under the old name. Nothing
migrates them, and nothing shows or exports them in the meantime — but they are
no longer destroyed by the rename: `normalizeTree`/`pruneTree` carry the
orphaned keys through verbatim (`orphanedNodes`), the file stays alive for them
(`hasContent`/`treeHoldsOrphans` in `serializeProject`), and they come back the
moment the name does. The guard still fires because *hidden* data is still worth
being asked about; the warning's text now says "hides that … from every screen
and export" rather than claiming the answers are lost. `countPapersUsingField(
papers, path)` counts, across each paper's consolidated tree *and* every
reviewer's own tree (kept verbatim under `extra.reviews`), how many hold a real
recorded answer at exactly `path` — the field's names from the schema root
down to it.

Matching is by the field's **path** from the root, not by its bare name anywhere
in the tree. Matching on the bare name over-warned in the most common editor
action — add a field, type a name another field already uses, change your mind,
delete it — and a guard that cries wolf on a node holding nothing is a guard
users learn to click through. `instanceHoldsAnswer` mirrors the app's shared
emptiness rule (via `isRecordedAnswer`): an unticked checkbox is not evidence
(every boolean reads `false` whether or not anyone looked), and a
blank/whitespace-only string is not an answer, so neither makes a rename look
destructive when it is not.

`countLinksUsingField(papers, path)` is the counterpart for a PDF-mark link — a
"why I picked this value" link pointing at `path`. An orphaned link is a
distinct hazard from an orphaned answer: the answer is carried through and
returns with the name, but the *mark* keeps showing a label for a field that no
longer resolves, with no way for a reviewer to discover or clean it up short of
opening every mark's popover — worth warning about for that reason. The
linked-field canonical path is parsed via `parsePath` rather than
string-prefix-matched, since a name containing `/` or `[` is escaped in the
canonical form.

`SchemaTreeEditor.tsx` is the consumer: it calls `countPapersUsingField` /
`countLinksUsingField` and warns before a rename/remove/move that would orphan
answers or links (see the draft lifecycle above). The screening-reasons editor
has its exactly-analogous guard in `src/screening/reasonUsage.ts`
(`countPapersUsingReason`/`renameReasonInPapers`); the two hazards are the same
shape.

## Duplicate detection at import

`src/model/duplicates.ts` flags probable duplicate papers at import time,
reusing `consolidate/similarity`'s lexical matcher rather than a second one. It
is pure and store-free: it knows nothing of `EditorPaper`, the DOM, or React;
the caller (`editorStore.ts`) adapts its own paper/reference shapes into
`DupRecord` and turns a `DupVerdict` into an actual store mutation.

`classifyImport(existing, incoming)` returns one `DupVerdict` per incoming
record (index-aligned): `new`, or `certain`/`probable` against a `target`
(either an existing paper or an earlier entry in the same batch — a single
`.bib` can list the same paper twice). Each incoming entry is compared against
every existing record *and* every earlier incoming entry, and the best
candidate wins by `rank`: a DOI-`certain` match beats a title-`certain` match
beats any `probable` match, and `probable` matches rank by score. A
DOI-`certain` match short-circuits the search (nothing beats it).

`classifyPair` evaluates a candidate pair in a fixed priority order, each rule
strictly stronger than the next, first fire wins:

1. **DOI** — identical normalized DOI is `certain`. An identical DOI is the same
   record whatever year two databases claim for it, so the year veto never
   applies to a DOI match. Two *different* known DOIs demote everything below.
2. **Exact normalized title** — `normalizeTitleForMatch` strips casing,
   whitespace, and *all* punctuation (so an em-dash vs a hyphen, or a colon vs
   none, already collapse). `certain` when nothing contradicts it; demoted to
   `probable` by a large year gap or a DOI conflict; demoted to `probable` when
   both sides have authors but share *none* (titles like "Introduction" /
   "Editorial" are shared by unrelated proceedings papers, and `certain` merges
   silently — `fillFromRef` would then write one paper's DOI/year/venue onto
   the other, a wrong record rather than a missing one).
3. **Fuzzy title** — `fuzzyScoreAtLeast` against the `TITLE_SIM_THRESHOLD`
   (0.90) whole-title threshold. `probable`.
4. **Base title + authors** — the title up to its first colon, fuzzy-scored,
   corroborated by author surname-set Dice ≥ `AUTHOR_SIM_THRESHOLD` (0.50).
   `probable`.

A **year gap** of `>= YEAR_GAP_VETO` (2) on an otherwise title-matching pair
means "different artifact" (a workshop paper and its journal extension share a
title and are both worth citing separately) rather than "database
disagreement", and downgrades what would otherwise be a match all the way to
`new`. It is `>=`, not `!==`: databases disagree by one year constantly
(online-first vs. issue date), and treating that routine noise as a different
paper would be a far more common false negative than the workshop/journal case
is a false positive.

### Cost guards

Detection is O(existing × incoming): a 2000-paper project against a 1000-entry
`.bib` is 2 000 000 title pairs, run synchronously inside the store's `set`.
Calling `stringSimilarity` (a full Levenshtein matrix) on every pair measures
at over 40 seconds of hard UI freeze — a shipped non-feature. `fuzzyScoreAtLeast`
brings the provably-identical result down to well under a second by proving
most pairs cannot reach the threshold before ever computing an edit distance.
It uses two independent, sound **lower bounds** on the edit distance (hence
upper bounds on the ratio): a length bound (`lev >= |len(a) - len(b)|`) and a
histogram bound (`lev >= (Σ|countA(c) - countB(c)|) / 2`), cheapest first,
only calling the real `stringSimilarity` when neither rules the pair out. A
token-Dice check runs before any skip (short, heavily-reordered titles can pass
where the length bound would skip), and when Dice alone clears the bar the
reported score is Dice itself — only the `>= threshold` verdict decides
`certain`/`probable`/`new`, not the exact number.

## Where this fits

The resolved schema is the shared backbone of the annotation side of SaiLoR.
Beyond the consumers above, it feeds AI-assisted annotation (the LLM prompt
hands a model the schema it has never seen via `SCHEMA_FORMAT_DOC` in
`src/llm/prompt.ts`, kept in step by hand with `docs/annotation-schema.md`),
consolidation alignment (`src/consolidate/`), and the git merge/reviewers
machinery. See:

- [`../architecture.md`](../architecture.md) for the overall
  runtime and the split on-disk storage layout.
- [`data-model.md`](data-model.md) for the
  on-disk annotation value tree, the per-reviewer / consolidation split, and
  where the per-file schema-version stamps ride the load path.
- [`../workflows/screening.md`](../workflows/screening.md) for the
  screening project workflow, its derived two-field schema, and its
  reason-usage guard.
- `docs/annotation-schema.md` for the user-facing authoring guide with
  copy-paste examples.
