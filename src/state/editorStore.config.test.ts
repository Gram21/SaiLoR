// [utest->req~edt-180~1]
// [utest->req~edt-200~1]
import { describe, it, expect } from 'vitest'
import { useEditorStore, buildProjectJson, editorStateFromOpened, makeNode } from './editorStore'
import { loadProject } from '../model/project'
import { makeOpenedProject } from '../test/factories/fixtures'

/**
 * Project-level config settings through the project editor: `buildProjectJson`
 * rebuilds `config` from scratch on every save, so each setting must round-trip
 * through `editorStateFromOpened` -> `buildProjectJson` -> `loadProject` and
 * integrate with editor undo/redo.
 */

const node = { ...makeNode(), name: 'A', required: true }

const draft = (overrides: Record<string, unknown> = {}) => ({
  version: 1,
  aiEnabled: true,
  reviewers: 1,
  extra: {},
  nodes: [node],
  papers: [],
  ...overrides,
})

const opened = (config: Record<string, unknown>) =>
  makeOpenedProject(
    JSON.stringify({
      version: 1,
      config: { schema: [{ name: 'A', type: 'string', required: true }], ...config },
      papers: [],
    }),
    { handle: { kind: 'electron', path: 'd:/x/project.json' } },
  )

describe('config.finishCheckbox', () => {
  it('writes nothing when the default is in force, so an untouched file stays byte-identical', () => {
    const config = buildProjectJson(draft()).config as Record<string, unknown>
    expect(config).not.toHaveProperty('finishCheckbox')
  })

  it('writes the opt-out, and it survives back through loadProject', () => {
    const json = buildProjectJson(draft({ finishCheckbox: false }))
    expect((json.config as Record<string, unknown>).finishCheckbox).toBe(false)
    expect(loadProject(json).finishCheckbox).toBe(false)
  })

  it('treats an absent value as enabled, matching Project.finishCheckbox', () => {
    expect(loadProject(buildProjectJson(draft())).finishCheckbox).toBe(true)
  })

  it('reads an existing opt-out and treats absent as enabled', () => {
    expect(editorStateFromOpened(opened({ finishCheckbox: false })).finishCheckbox).toBe(false)
    expect(editorStateFromOpened(opened({})).finishCheckbox).toBe(true)
  })

  it('survives the full open → save round trip untouched', () => {
    const state = editorStateFromOpened(opened({ finishCheckbox: false }))
    const saved = loadProject(buildProjectJson({ ...state, nodes: [node] } as never))
    expect(saved.finishCheckbox).toBe(false)
  })

  it('toggles, dirties the draft, and is its own undo step', () => {
    useEditorStore.setState({ finishCheckbox: true, dirty: false, past: [], future: [] })
    const s = () => useEditorStore.getState()

    s().setFinishCheckbox(false)
    expect(s().finishCheckbox).toBe(false)
    expect(s().dirty).toBe(true)

    s().undo()
    expect(s().finishCheckbox).toBe(true)
    s().redo()
    expect(s().finishCheckbox).toBe(false)
  })
})

describe('metadata edit setting', () => {
  it('writes nothing for off and keeps the other modes', () => {
    expect(buildProjectJson(draft()).config).not.toHaveProperty('metadataEdit')
    expect(buildProjectJson(draft({ metadataEdit: 'off' })).config).not.toHaveProperty('metadataEdit')
    const json = buildProjectJson(draft({ metadataEdit: 'annotation' }))
    expect((json.config as Record<string, unknown>).metadataEdit).toBe('annotation')
    expect(loadProject(json).metadataEdit).toBe('annotation')
  })

  it('reads the mode of an opened project and defaults to off', () => {
    expect(editorStateFromOpened(opened({ metadataEdit: 'project' })).metadataEdit).toBe('annotation')
    expect(editorStateFromOpened(opened({})).metadataEdit).toBe('off')
  })

  it('is its own undo step', () => {
    useEditorStore.setState({ metadataEdit: 'off', dirty: false, past: [], future: [] })
    const s = () => useEditorStore.getState()
    s().setMetadataEdit('annotation')
    expect(s().metadataEdit).toBe('annotation')
    expect(s().dirty).toBe(true)
    s().undo()
    expect(s().metadataEdit).toBe('off')
  })
})

describe('pdf folder settings', () => {
  it('writes the keys only when set', () => {
    const plain = buildProjectJson(draft({ pdfFolder: '  ', crossrefLookup: false })).config
    expect(plain).not.toHaveProperty('pdfFolder')
    expect(plain).not.toHaveProperty('crossrefLookup')
    const json = buildProjectJson(draft({ pdfFolder: ' pdfs/new ', crossrefLookup: true }))
    expect(json.config).toMatchObject({ pdfFolder: 'pdfs/new', crossrefLookup: true })
    expect(loadProject(json)).toMatchObject({ pdfFolder: 'pdfs/new', crossrefLookup: true })
  })

  it('reads an opened project and defaults to no folder and no lookup', () => {
    expect(editorStateFromOpened(opened({ pdfFolder: 'pdfs', crossrefLookup: true }))).toMatchObject({
      pdfFolder: 'pdfs',
      crossrefLookup: true,
    })
    expect(editorStateFromOpened(opened({ crossrefLookup: 'yes' }))).toMatchObject({ pdfFolder: '', crossrefLookup: false })
  })

  it('undoes each change', () => {
    useEditorStore.setState({ pdfFolder: '', crossrefLookup: false, dirty: false, past: [], future: [] })
    const s = () => useEditorStore.getState()
    s().setPdfFolder('p')
    s().setPdfFolder('pdfs')
    s().setCrossrefLookup(true)
    expect(s()).toMatchObject({ pdfFolder: 'pdfs', crossrefLookup: true, dirty: true })
    s().undo()
    expect(s().crossrefLookup).toBe(false)
    s().undo()
    expect(s().pdfFolder).toBe('')
  })
})
