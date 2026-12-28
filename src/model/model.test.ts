// [utest->req~llm-580~1]
// [utest->req~llm-630~1]
// [utest->req~llm-650~1]
// [utest->req~llm-660~1]
// [utest->req~llm-670~1]
import { describe, it, expect } from 'vitest'
import {
  resolveSchema,
  isRepeatable,
  gateOn,
  compactVisibleIf,
  type AnnotationDef,
} from './schema'
import {
  initTree,
  normalizeTree,
  pruneTree,
  canAdd,
  canRemove,
  makeInstance,
  annotationText,
  isFieldVisible,
  isRecordedAnswer,
  instanceHoldsAnswer,
  hasAnnotations,
  orphanedNodePaths,
  type AnnotationValueTree,
} from './annotations'
import { loadProject, serializeProject, ProjectLoadError, aiSeatId, seatLabel, deepEqualJson } from './project'

const sampleSchema: AnnotationDef[] = [
  { name: 'Relevant', type: 'boolean' },
  { name: 'Study Type', type: 'string', min: 1, max: 1 },
  { name: 'Year', type: 'number' },
  {
    name: 'Findings',
    min: 1,
    max: null,
    children: [
      { name: 'Claim', type: 'string' },
      { name: 'Evidence', type: 'string' },
      { name: 'Confidence', type: 'number' },
    ],
  },
]

function makeProjectJson(annotations: unknown = {}) {
  return JSON.stringify({
    version: 1,
    config: { schema: sampleSchema },
    papers: [
      {
        id: 'p1',
        title: 'Some Paper',
        authors: ['A. Author'],
        doi: '10.1000/xyz',
        pdf: 'pdfs/some.pdf',
        annotations,
      },
    ],
  })
}

describe('schema resolution', () => {
  it('applies defaults and assigns path ids', () => {
    // [utest->req~dat-110~1]
    const resolved = resolveSchema(sampleSchema)
    expect(resolved[0]).toMatchObject({ id: 'Relevant', min: 1, max: 1 })
    const findings = resolved[3]
    expect(findings.max).toBeNull()
    expect(findings.children[0].id).toBe('Findings/Claim')
  })

  // [utest->req~dat-120~1]
  it('flags a node with neither type nor children', () => {
    expect(() => loadProject(
      JSON.stringify({ config: { schema: [{ name: 'Bad' }] }, papers: [] }),
    )).toThrow(ProjectLoadError)
  })

  it('rejects duplicate sibling names', () => {
    const dup: AnnotationDef[] = [
      { name: 'X', type: 'string' },
      { name: 'X', type: 'number' },
    ]
    expect(() => resolveSchema(dup)).toThrow(/Duplicate sibling/)
  })

  it('resolves and round-trips enum options', () => {
    const opts = ['A', 'B', 'C']
    const resolved = resolveSchema([{ name: 'Kind', type: 'string', options: opts }])
    expect(resolved[0].options).toEqual(opts)

    const project = loadProject(
      JSON.stringify({
        config: { schema: [{ name: 'Kind', type: 'string', options: opts }] },
        papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: {} }],
      }),
    )
    const reDumped = JSON.parse(serializeProject(project))
    expect(reDumped.config.schema[0].options).toEqual(opts)
  })

  it('rejects options on a non-string field', () => {
    expect(() =>
      loadProject(
        JSON.stringify({
          config: { schema: [{ name: 'N', type: 'number', options: ['1', '2'] }] },
          papers: [],
        }),
      ),
    ).toThrow(ProjectLoadError)
  })

  it('rejects max < min', () => {
    expect(() =>
      loadProject(
        JSON.stringify({
          config: { schema: [{ name: 'X', type: 'string', min: 3, max: 2 }] },
          papers: [],
        }),
      ),
    ).toThrow(ProjectLoadError)
  })

  it('defaults required to false and round-trips it only when set', () => {
    const project = loadProject(
      JSON.stringify({
        config: {
          schema: [
            { name: 'Claim', type: 'string', required: true },
            { name: 'Notes', type: 'string' },
          ],
        },
        papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: {} }],
      }),
    )
    expect(project.schema[0].required).toBe(true)
    expect(project.schema[1].required).toBe(false)

    // [utest->req~dat-130~1]
    const reDumped = JSON.parse(serializeProject(project))
    expect(reDumped.config.schema[0].required).toBe(true)
    // false is the default, so the key stays out of the file.
    expect('required' in reDumped.config.schema[1]).toBe(false)
  })

  it('drops required on a boolean field — a checkbox is never empty, so it can never fire', () => {
    // Not a load error (a file with this currently opens), just silently
    // dropped at resolve time and never re-serialized — see resolveSchema.
    const project = loadProject(
      JSON.stringify({
        config: { schema: [{ name: 'Relevant', type: 'boolean', required: true }] },
        papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: {} }],
      }),
    )
    expect(project.schema[0].required).toBe(false)
    const reDumped = JSON.parse(serializeProject(project))
    expect('required' in reDumped.config.schema[0]).toBe(false)
  })

  it('rejects required on a group (a group holds no value)', () => {
    expect(() =>
      loadProject(
        JSON.stringify({
          config: {
            schema: [
              { name: 'G', required: true, children: [{ name: 'Claim', type: 'string' }] },
            ],
          },
          papers: [],
        }),
      ),
    ).toThrow(ProjectLoadError)
  })

  it('detects repeatable nodes', () => {
    const resolved = resolveSchema(sampleSchema)
    expect(isRepeatable(resolved[3])).toBe(true)
    expect(isRepeatable(resolved[0])).toBe(false)
  })

  // [utest->req~dat-140~1]
  it('keeps visibleIf when it names a real sibling field', () => {
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Study Type', type: 'string', visibleIf: 'Relevant' },
    ])
    expect(resolved[1].visibleIf).toEqual(gateOn('Relevant'))
  })

  it('drops visibleIf that self-references', () => {
    const resolved = resolveSchema([{ name: 'Relevant', type: 'boolean', visibleIf: 'Relevant' }])
    expect(resolved[0].visibleIf).toBeUndefined()
  })

  it('drops visibleIf that names a nonexistent sibling', () => {
    const resolved = resolveSchema([{ name: 'Relevant', type: 'boolean', visibleIf: 'Nope' }])
    expect(resolved[0].visibleIf).toBeUndefined()
  })

  it('drops visibleIf that names a sibling group (no type)', () => {
    const resolved = resolveSchema([
      { name: 'Findings', children: [{ name: 'Claim', type: 'string' }] },
      { name: 'Study Type', type: 'string', visibleIf: 'Findings' },
    ])
    expect(resolved[1].visibleIf).toBeUndefined()
  })

  it('keeps visibleIf that names a direct ancestor (parent, grandparent, ...)', () => {
    const resolved = resolveSchema([
      {
        name: 'Field A',
        type: 'boolean',
        children: [
          {
            name: 'Field B',
            type: 'string',
            visibleIf: 'Field A',
            children: [{ name: 'Field C', type: 'string', visibleIf: 'Field A' }],
          },
        ],
      },
    ])
    const fieldA = resolved[0]
    const fieldB = fieldA.children[0]
    const fieldC = fieldB.children[0]
    expect(fieldB.visibleIf).toEqual(gateOn('Field A'))
    // Field C is two levels down from Field A — still a straight ancestor
    // chain, not just an immediate parent.
    expect(fieldC.visibleIf).toEqual(gateOn('Field A'))
  })

  it('resolves a root-level bare name seen from inside a group through the path route', () => {
    // Neither a sibling nor an ancestor of Field B, so the first two routes
    // miss and "Uncle" is read as a one-segment absolute path.
    const resolved = resolveSchema([
      { name: 'Uncle', type: 'boolean' },
      {
        name: 'Field A',
        type: 'boolean',
        children: [{ name: 'Field B', type: 'string', visibleIf: 'Uncle' }],
      },
    ])
    const fieldB = resolved[1].children[0]
    expect(fieldB.visibleIf).toEqual(gateOn('Uncle'))
  })

  it('keeps visibleIf naming a field in an unrelated branch by absolute path', () => {
    const resolved = resolveSchema([
      { name: 'Findings', children: [{ name: 'Claim', type: 'string' }] },
      { name: 'Method', children: [{ name: 'Detail', type: 'string', visibleIf: 'Findings/Claim' }] },
      { name: 'Study Type', type: 'string', visibleIf: 'Findings/Claim' },
    ])
    // From a cousin one level down, and from a root-level sibling of the branch.
    expect(resolved[1].children[0].visibleIf).toEqual(gateOn('Findings/Claim'))
    expect(resolved[2].visibleIf).toEqual(gateOn('Findings/Claim'))
  })

  it('drops visibleIf naming a field inside the gated node\'s own subtree', () => {
    // A field under a hidden node can never be answered, so such a gate could
    // never open — for a group and for a field that owns a sub-tree alike.
    const resolved = resolveSchema([
      {
        name: 'Findings',
        visibleIf: 'Findings/Claim',
        children: [{ name: 'Claim', type: 'string' }],
      },
      {
        name: 'Field A',
        type: 'boolean',
        visibleIf: 'Field A/Field B',
        children: [{ name: 'Field B', type: 'string' }],
      },
    ])
    expect(resolved[0].visibleIf).toBeUndefined()
    expect(resolved[1].visibleIf).toBeUndefined()
  })

  it('drops an absolute path that names the gated node itself, a group, or nothing', () => {
    const resolved = resolveSchema([
      { name: 'Method', children: [{ name: 'Detail', type: 'string' }] },
      {
        name: 'Findings',
        children: [
          // Its own path — the bare-name self check cannot see this one.
          { name: 'Claim', type: 'string', visibleIf: 'Findings/Claim' },
          { name: 'Evidence', type: 'string', visibleIf: 'Method' },
          { name: 'Confidence', type: 'string', visibleIf: 'Method/Nope' },
        ],
      },
    ])
    expect(resolved[1].children.map((c) => c.visibleIf)).toEqual([
      undefined,
      undefined,
      undefined,
    ])
  })

  it('applies the equals rules to a cross-branch target too', () => {
    const resolved = resolveSchema([
      {
        name: 'Findings',
        children: [
          { name: 'Relevant', type: 'boolean' },
          { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
          { name: 'Notes', type: 'string' },
        ],
      },
      {
        name: 'Study Type',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            { field: 'Findings/Relevant', equals: [true] },
            { field: 'Findings/Kind', equals: ['RCT', 'case study'] },
            // Free text across a branch has no closed set either.
            { field: 'Findings/Notes', equals: ['x'] },
          ],
        },
      },
    ])
    expect(resolved[1].visibleIf).toEqual({
      mode: 'all',
      conditions: [
        { field: 'Findings/Relevant', equals: [true] },
        { field: 'Findings/Kind', equals: ['RCT'] },
        { field: 'Findings/Notes' },
      ],
    })
  })

  it('keeps visibleIf on a group (a node with children but no type), gating the whole group', () => {
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Findings', visibleIf: 'Relevant', children: [{ name: 'Claim', type: 'string' }] },
    ])
    expect(resolved[1].visibleIf).toEqual(gateOn('Relevant'))
  })

  it('expands the legacy bare-name form into a one-condition spec', () => {
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Study Type', type: 'string', visibleIf: 'Relevant' },
    ])
    expect(resolved[1].visibleIf).toEqual({ mode: 'all', conditions: [{ field: 'Relevant' }] })
  })

  it('keeps an equals on a boolean target and on an enum-string target', () => {
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            { field: 'Relevant', equals: [true] },
            { field: 'Kind', equals: ['RCT'] },
          ],
        },
      },
    ])
    expect(resolved[2].visibleIf).toEqual({
      mode: 'all',
      conditions: [
        { field: 'Relevant', equals: [true] },
        { field: 'Kind', equals: ['RCT'] },
      ],
    })
  })

  it('drops an equals on a target with no closed answer set, degrading to "answered"', () => {
    // Free text, number and year have no set to pick from — see VisibleCondition.
    const resolved = resolveSchema([
      { name: 'Notes', type: 'string' },
      { name: 'Count', type: 'number' },
      { name: 'Year', type: 'year' },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            { field: 'Notes', equals: ['x'] },
            { field: 'Count', equals: ['3'] },
            { field: 'Year', equals: ['2020'] },
          ],
        },
      },
    ])
    expect(resolved[3].visibleIf).toEqual({
      mode: 'all',
      conditions: [{ field: 'Notes' }, { field: 'Count' }, { field: 'Year' }],
    })
  })

  it('filters equals values the target cannot hold', () => {
    // [utest->req~dat-170~1]
    const resolved = resolveSchema([
      { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
      { name: 'Relevant', type: 'boolean' },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode: 'any',
          conditions: [
            // "case study" is not an option; a string is not a boolean.
            { field: 'Kind', equals: ['RCT', 'case study'] },
            { field: 'Relevant', equals: ['yes', false] },
          ],
        },
      },
    ])
    expect(resolved[2].visibleIf).toEqual({
      mode: 'any',
      conditions: [
        { field: 'Kind', equals: ['RCT'] },
        { field: 'Relevant', equals: [false] },
      ],
    })
  })

  it('drops the whole spec when every condition is invalid', () => {
    const resolved = resolveSchema([
      { name: 'Findings', children: [{ name: 'Claim', type: 'string' }] },
      {
        name: 'Study Type',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            { field: 'Nope' }, // does not exist
            { field: 'Findings' }, // a group, not answerable
            { field: 'Study Type' }, // self-reference
          ],
        },
      },
    ])
    expect(resolved[1].visibleIf).toBeUndefined()
  })

  it('keeps only the valid conditions of a mixed spec, preserving the mode', () => {
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      {
        name: 'Study Type',
        type: 'string',
        visibleIf: {
          mode: 'any',
          conditions: [{ field: 'Nope' }, { field: 'Relevant', equals: [true] }],
        },
      },
    ])
    expect(resolved[1].visibleIf).toEqual({
      mode: 'any',
      conditions: [{ field: 'Relevant', equals: [true] }],
    })
  })

  it('accepts a nested condition group on disk, and rejects an unknown key inside one', () => {
    const withGate = (visibleIf: unknown) =>
      JSON.stringify({
        config: {
          schema: [
            { name: 'Relevant', type: 'boolean' },
            { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
            { name: 'Claim', type: 'string', visibleIf },
          ],
        },
        papers: [],
      })
    const nested = {
      mode: 'all',
      conditions: [
        { field: 'Relevant', equals: [true] },
        { mode: 'any', conditions: [{ field: 'Kind', equals: ['RCT'] }] },
      ],
    }
    expect(loadProject(withGate(nested)).schema[2].visibleIf).toEqual(nested)
    // Both levels stay strict: a typo'd key is a load error, not a silent drop.
    expect(() =>
      loadProject(
        withGate({
          mode: 'all',
          conditions: [{ mode: 'any', conditions: [{ field: 'Kind', euqals: ['RCT'] }] }],
        }),
      ),
    ).toThrow(ProjectLoadError)
    expect(() =>
      loadProject(
        withGate({
          mode: 'all',
          conditions: [{ mode: 'any', conditions: [{ field: 'Kind' }], all: true }],
        }),
      ),
    ).toThrow(ProjectLoadError)
  })

  it('keeps a valid nested structure, and every nested mode, verbatim', () => {
    const spec = {
      mode: 'all' as const,
      conditions: [
        { field: 'Relevant', equals: [true] },
        {
          mode: 'any' as const,
          conditions: [
            { field: 'Kind', equals: ['RCT'] },
            { mode: 'all' as const, conditions: [{ field: 'Notes' }] },
          ],
        },
      ],
    }
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
      { name: 'Notes', type: 'string' },
      { name: 'Claim', type: 'string', visibleIf: spec },
    ])
    expect(resolved[3].visibleIf).toEqual(spec)
  })

  it('drops invalid conditions inside a nested group, keeping the rest', () => {
    // [utest->req~dat-80~1]
    const resolved = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Findings', children: [{ name: 'Claim', type: 'string' }] },
      {
        name: 'Study Type',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            { field: 'Relevant' },
            {
              mode: 'any',
              conditions: [
                { field: 'Nope' }, // does not exist
                { field: 'Findings' }, // a group, not answerable
                { field: 'Study Type' }, // self-reference
                { field: 'Relevant', equals: [false] },
              ],
            },
          ],
        },
      },
    ])
    expect(resolved[2].visibleIf).toEqual({
      mode: 'all',
      conditions: [
        { field: 'Relevant' },
        { mode: 'any', conditions: [{ field: 'Relevant', equals: [false] }] },
      ],
    })
  })

  it('drops a nested group left with no valid conditions, and the gate once nothing is left', () => {
    const partial = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      {
        name: 'Study Type',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [{ field: 'Relevant' }, { mode: 'any', conditions: [{ field: 'Nope' }] }],
        },
      },
    ])
    // The empty group vanishes rather than making the parent unsatisfiable.
    expect(partial[1].visibleIf).toEqual({ mode: 'all', conditions: [{ field: 'Relevant' }] })

    const whole = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      {
        name: 'Study Type',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [{ mode: 'any', conditions: [{ field: 'Nope' }] }],
        },
      },
    ])
    expect(whole[1].visibleIf).toBeUndefined()
  })

  it('applies the equals rules inside a nested group too', () => {
    // [utest->req~dat-260~1]
    const resolved = resolveSchema([
      { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
      { name: 'Relevant', type: 'boolean' },
      { name: 'Notes', type: 'string' },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            {
              mode: 'any',
              conditions: [
                // Filtered to what the target can hold, exactly as at the top level.
                { field: 'Kind', equals: ['RCT', 'case study'] },
                { field: 'Relevant', equals: ['yes', true] },
                // Free text has no closed set, so the equals degrades to "answered".
                { field: 'Notes', equals: ['x'] },
              ],
            },
          ],
        },
      },
    ])
    expect(resolved[3].visibleIf).toEqual({
      mode: 'all',
      conditions: [
        {
          mode: 'any',
          conditions: [
            { field: 'Kind', equals: ['RCT'] },
            { field: 'Relevant', equals: [true] },
            { field: 'Notes' },
          ],
        },
      ],
    })
  })

  it('compactVisibleIf never shortens a single nested group to a bare name', () => {
    // Only a lone plain "is it answered" condition has a bare-name equivalent.
    expect(compactVisibleIf(gateOn('Relevant'))).toBe('Relevant')
    const group = {
      mode: 'all' as const,
      conditions: [{ mode: 'any' as const, conditions: [{ field: 'Relevant' }] }],
    }
    expect(compactVisibleIf(group)).toEqual(group)
  })

  it('compactVisibleIf keeps the spec for a value condition or several conditions', () => {
    const valued = { mode: 'all' as const, conditions: [{ field: 'Relevant', equals: [true] }] }
    expect(compactVisibleIf(valued)).toBe(valued)
    expect(compactVisibleIf({ mode: 'all', conditions: [{ field: 'Relevant', equals: [] }] })).toBe('Relevant')
    const two = { mode: 'all' as const, conditions: [{ field: 'Relevant' }, { field: 'Kind' }] }
    expect(compactVisibleIf(two)).toBe(two)
  })

  it('drops a bare name below a field when it is neither a sibling, an ancestor nor a path', () => {
    const resolved = resolveSchema([
      { name: 'Field A', type: 'boolean', children: [{ name: 'Field B', type: 'string', visibleIf: 'Nope' }] },
    ])
    expect(resolved[0].children[0].visibleIf).toBeUndefined()
  })

  function loadDetails(schema: unknown, papers: unknown[] = []): string[] {
    try {
      loadProject(JSON.stringify({ config: { schema }, papers }))
    } catch (err) {
      if (err instanceof ProjectLoadError) return err.details
      throw err
    }
    throw new Error('loaded')
  }

  it('names the node and the broken rule in each structural load error', () => {
    expect(loadDetails([{ name: 'X', type: 'string', min: 3, max: 2 }])).toEqual([
      'config.schema.0: "X": max (2) must be >= min (3)',
    ])
    expect(loadDetails([{ name: 'Bad' }])).toEqual([
      'config.schema.0: "Bad": a node must have a "type" or non-empty "children"',
    ])
    expect(loadDetails([{ name: 'N', type: 'number', options: ['1'] }])).toEqual([
      'config.schema.0: "N": "options" (enum) is only allowed on a string field (set "type": "string")',
    ])
    expect(
      loadDetails([{ name: 'G', required: true, children: [{ name: 'C', type: 'string' }] }]),
    ).toEqual(['config.schema.0: "G": "required" is only allowed on a field (set a "type")'])
    expect(
      loadDetails([{ name: 'C', type: 'string', visibleIf: { mode: 'all', conditions: [{ field: '' }] } }]),
    ).toEqual(['config.schema.0.visibleIf.conditions.0.field: "visibleIf" condition needs a field name'])
  })

  it('accepts an empty options list on a non-string field', () => {
    const project = loadProject(
      JSON.stringify({
        config: { schema: [{ name: 'N', type: 'number', options: [] }] },
        papers: [],
      }),
    )
    expect(project.schema[0].type).toBe('number')
  })

  it('points a missing schema and a missing pdf at their paths', () => {
    expect(loadDetails([])).toEqual(['config.schema: config.schema must have at least one node'])
    expect(
      loadDetails([{ name: 'C', type: 'string' }], [{ id: 'p1', title: 'T', authors: [] }]),
    ).toEqual(['papers.0.pdf: Each paper needs a "pdf" path'])
  })

  it('names the place of a duplicate, a whitespace clash and a __proto__ name', () => {
    expect(() => resolveSchema([{ name: 'X', type: 'string' }, { name: 'X', type: 'string' }])).toThrow(
      'Duplicate sibling annotation name "X" at the top level. Sibling names must be unique.',
    )
    expect(() =>
      resolveSchema([
        { name: 'G', children: [{ name: 'X', type: 'string' }, { name: 'X', type: 'string' }] },
      ]),
    ).toThrow('Duplicate sibling annotation name "X" under "G". Sibling names must be unique.')
    expect(() =>
      resolveSchema([
        { name: 'G', children: [{ name: 'Claim', type: 'string' }, { name: 'Claim ', type: 'string' }] },
      ]),
    ).toThrow(
      'Annotation names "Claim" and "Claim " under "G" differ only by surrounding spaces, which makes answers to them indistinguishable. Rename one of them.',
    )
    expect(() => resolveSchema([{ name: '__proto__', type: 'string' }])).toThrow(
      'Annotation name "__proto__" is not allowed: answers stored under it cannot be saved. Rename the field.',
    )
    expect(() =>
      resolveSchema([{ name: 'G', children: [{ name: '__proto__', type: 'string' }] }]),
    ).toThrow(
      'Annotation name "__proto__" is not allowed (under "G"): answers stored under it cannot be saved. Rename the field.',
    )
  })

  it('lists every unknown uniqueBy name, and states the instance budget', () => {
    expect(() =>
      resolveSchema([
        {
          name: 'G',
          max: null,
          unique: true,
          uniqueBy: ['A', 'B'],
          children: [{ name: 'C', type: 'string' }],
        },
      ]),
    ).toThrow('"G": "uniqueBy" names unknown child field(s): "A", "B".')
    expect(() => resolveSchema([{ name: 'X', type: 'string', min: 100_001, max: null }])).toThrow(
      'This schema would create at least 100000 empty entries before anything is filled in. Lower the "min" values, or nest fewer repeated groups inside each other.',
    )
  })
})

describe('loadProject: input validation', () => {
  it('rejects invalid JSON with a friendly message', () => {
    try {
      loadProject('{ not json')
      expect.unreachable('expected loadProject to throw')
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectLoadError)
      expect((err as ProjectLoadError).message).toBe('The file is not valid JSON.')
    }
  })

  // [utest->req~ann-30~1]
  it('reports structural errors per path', () => {
    try {
      loadProject(
        JSON.stringify({
          config: { schema: sampleSchema },
          papers: [{ id: 'p1', authors: [], pdf: 'a.pdf', annotations: {} }],
        }),
      )
      expect.unreachable('expected loadProject to throw')
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectLoadError)
      expect((err as ProjectLoadError).message).toBe('The project file does not match the expected structure.')
      // Missing `title` on papers[0] — the path is reported, not just "invalid".
      expect((err as ProjectLoadError).details.some((d) => d.startsWith('papers.0.title'))).toBe(true)
    }
  })

  it('rejects duplicate paper identifiers', () => {
    // [utest->req~dat-270~1]
    const dup = JSON.stringify({
      config: { schema: sampleSchema },
      papers: [
        { id: 'p1', title: 'One', authors: [], pdf: 'a.pdf', annotations: {} },
        { id: 'p1', title: 'Two', authors: [], pdf: 'b.pdf', annotations: {} },
      ],
    })
    try {
      loadProject(dup)
      expect.unreachable('expected loadProject to throw')
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectLoadError)
      expect((err as ProjectLoadError).details.join(' ')).toMatch(/"p1" appears more than once/)
    }
  })

  const loadError = (input: unknown): ProjectLoadError => {
    try {
      loadProject(input)
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectLoadError)
      return err as ProjectLoadError
    }
    throw new Error('expected loadProject to throw')
  }
  const withConfig = (config: Record<string, unknown>, papers: unknown[] = []) =>
    JSON.stringify({ version: 1, config: { schema: sampleSchema, ...config }, papers })

  it('names each kind of load failure with its own message and details', () => {
    const notJson = loadError('{ not json')
    expect(notJson.details).toHaveLength(1)
    expect(notJson.details[0]).toMatch(/SyntaxError/)

    let deep: unknown = 1
    for (let i = 0; i < 250; i++) deep = [deep]
    const tooDeep = loadError(deep)
    expect(tooDeep.message).toBe('The project file is nested too deeply.')
    expect(tooDeep.details).toEqual(['Nesting deeper than 200 levels is not supported.'])

    const root = loadError('5')
    expect(root.message).toBe('The project file does not match the expected structure.')
    expect(root.details[0]).toMatch(/^\(root\): /)

    const schema = loadError(withConfig({ schema: [{ name: 'A', type: 'string' }, { name: 'A', type: 'string' }] }))
    expect(schema.message).toBe('The annotation schema is invalid.')
    expect(schema.details).toHaveLength(1)
    expect(schema.details[0]).not.toBe('')

    const paper = { id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: {} }
    expect(loadError(withConfig({}, [paper, paper])).message).toBe('Duplicate paper id.')
    expect(loadError(withConfig({ strict: 'yes' })).message).toBe('The strict mode settings are invalid.')
    expect(loadError(withConfig({ promptOverrides: { outputFormat: 'free text' } })).message).toBe(
      'The prompt overrides are invalid.',
    )
  })

  it('rejects a screening config whose reasons are all blank', () => {
    for (const reasons of [['  '], ['', ' ']]) {
      const err = loadError(JSON.stringify({ version: 1, config: { screening: { reasons } }, papers: [] }))
      expect(err.message).toBe('The screening configuration is invalid.')
      expect(err.details).toEqual(['config.screening.reasons must list at least one exclusion reason'])
    }
  })

  it('remembers no refused annotations folder when the name is accepted or absent', () => {
    const ok = loadProject(JSON.stringify({ version: 1, annotationsDir: 'notes', config: { schema: sampleSchema }, papers: [] }))
    expect('refusedAnnotationsDir' in ok).toBe(false)
    expect('refusedAnnotationsDir' in loadProject(withConfig({}))).toBe(false)
  })
})

describe('Paper.finished (a human declaration, not derived)', () => {
  const projectJson = (paperOverrides: Record<string, unknown>) =>
    JSON.stringify({
      version: 1,
      config: { schema: [{ name: 'Claim', type: 'string' }] },
      papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: {}, ...paperOverrides }],
    })

  it('only a literal true declares finished; other truthy values do not', () => {
    expect(loadProject(projectJson({ finished: true })).papers[0].finished).toBe(true)
    expect(loadProject(projectJson({ finished: 'true' })).papers[0].finished).toBe(false)
    expect(loadProject(projectJson({ finished: 1 })).papers[0].finished).toBe(false)
    expect(loadProject(projectJson({}))).toBeTruthy()
    expect(loadProject(projectJson({})).papers[0].finished).toBe(false)
  })

  it('is not re-derived from the annotation data: stays true even though the schema is unfulfilled', () => {
    const project = loadProject(projectJson({ finished: true }))
    expect(project.papers[0].annotations.Claim[0].value).toBeNull()
    expect(project.papers[0].finished).toBe(true)
  })

  it('round-trips through serialize/reload, and is omitted from the file when false', () => {
    const finished = JSON.parse(serializeProject(loadProject(projectJson({ finished: true }))))
    expect(finished.papers[0].finished).toBe(true)
    const untouched = JSON.parse(serializeProject(loadProject(projectJson({}))))
    expect('finished' in untouched.papers[0]).toBe(false)
  })

  it('keeps only whole reviewer-number keys in reviewsFinished and reviewsLock, and tolerates null', () => {
    const lock = { finishedAt: 't' }
    const p = loadProject(projectJson({
      reviewsFinished: { '1a': true, a1: true, '01': true, '12': true },
      reviewsLock: { '1a': lock, a1: lock, '2': null, '3': 'str', '12': lock },
    })).papers[0]
    expect(p.reviewsFinished).toEqual({ '12': true })
    expect(p.reviewsLock).toEqual({ '12': lock })
    const nulls = loadProject(projectJson({ reviewsFinished: null, reviewsLock: null })).papers[0]
    expect(nulls.reviewsFinished).toEqual({})
    expect('reviewsLock' in nulls).toBe(false)
  })
})

describe('serializeProject: optional paper fields', () => {
  const MARK = {
    id: 'm1', page: 1, kind: 'highlight' as const, rects: [{ x: 0.1, y: 0.1, width: 0.1, height: 0.05 }],
    color: '#ffe066', comment: '', createdAt: '', updatedAt: '',
  }
  const load = (paper: Record<string, unknown>, root: Record<string, unknown> = {}) =>
    loadProject(JSON.stringify({
      version: 1,
      ...root,
      config: { schema: [{ name: 'Claim', type: 'string' }] },
      papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', ...paper }],
    }))
  const saved = (project: ReturnType<typeof loadProject>) => JSON.parse(serializeProject(project)).papers[0]

  it('writes year, venue, doi and a non-empty abstract, and nothing for absent ones', () => {
    const full = saved(load({ year: 2020, venue: 'ICSE', doi: '10.1/x', abstract: 'A.' }))
    expect(full).toMatchObject({ year: 2020, venue: 'ICSE', doi: '10.1/x', abstract: 'A.' })
    const bare = saved(load({ abstract: '' }))
    for (const key of ['year', 'venue', 'doi', 'abstract']) expect(key in bare).toBe(false)
  })

  it('writes alignment, consolidationSync, marks and reviewMarks only when they hold something', () => {
    const project = load({
      alignment: { Claim: [{}] },
      consolidationSync: 'sync-1',
      marks: [MARK],
      reviewMarks: { '1': [MARK] },
    })
    const out = saved(project)
    expect(out.alignment).toEqual(project.papers[0].alignment)
    expect(out.consolidationSync).toBe('sync-1')
    expect(out.marks).toEqual([MARK])
    expect(out.reviewMarks).toEqual({ '1': [MARK] })

    project.papers[0].reviewMarks = { '1': [], '2': [MARK] }
    project.papers[0].reviewsFinished = { '1': false, '2': true }
    const filtered = saved(project)
    expect(filtered.reviewMarks).toEqual({ '2': [MARK] })
    expect(filtered.reviewsFinished).toEqual({ '2': true })

    const bare = saved(load({}))
    for (const key of ['alignment', 'consolidationSync', 'marks', 'reviewMarks', 'reviewsFinished']) {
      expect(key in bare).toBe(false)
    }
  })

  it('stamps every per-reviewer tree and mark list with the project schema version', () => {
    const project = load(
      { reviews: { '1': {} }, reviewMarks: { '2': [MARK] } },
      { schemaVersion: 'v1', schemaHistory: [{ id: 'v1', parents: [], at: '2026-01-01T00:00:00.000Z', moves: [] }] },
    )
    expect(saved(project).schemaVersions).toEqual({
      consolidated: 'v1',
      'marks-consolidated': 'v1',
      'review-1': 'v1',
      'marks-2': 'v1',
    })
    expect('schemaVersions' in saved(load({}))).toBe(false)
  })

  it('writes the screening reasons, and no schemaHistory key when there is none', () => {
    const screening = loadProject(JSON.stringify({ version: 1, config: { screening: { reasons: ['off-topic'] } }, papers: [] }))
    const out = JSON.parse(serializeProject(screening))
    expect(out.config.screening).toEqual({ reasons: ['off-topic'] })
    expect('schemaHistory' in out).toBe(false)
  })
})

describe('annotation tree init', () => {
  it('creates at least min (>=1) instances', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    expect(tree['Relevant']).toHaveLength(1)
    expect(tree['Findings']).toHaveLength(1)
    expect(tree['Findings'][0].children!['Claim']).toHaveLength(1)
    // boolean defaults false, others null
    expect(tree['Relevant'][0].value).toBe(false)
    expect(tree['Year'][0].value).toBeNull()
  })

  it('makeInstance builds nested structure', () => {
    const findings = resolveSchema(sampleSchema)[3]
    const inst = makeInstance(findings)
    expect(inst.children!['Confidence'][0].value).toBeNull()
    expect(inst.value).toBeUndefined() // group node has no value
  })
})

describe('isFieldVisible', () => {
  const gatedBy = (conditions: unknown[]) =>
    ({ ...resolveSchema([{ name: 'X', type: 'string' }])[0], visibleIf: { mode: 'all', conditions } }) as never

  it('treats an empty equals list as the answered test', () => {
    expect(isFieldVisible(gatedBy([{ field: 'K', equals: [] }]), { K: [{ value: 'a' }] })).toBe(true)
    expect(isFieldVisible(gatedBy([{ field: 'K', equals: [] }]), { K: [{ value: '' }] })).toBe(false)
  })

  it('hides behind a gate instance that has no value', () => {
    expect(isFieldVisible(gatedBy([{ field: 'K' }]), { K: [{}] })).toBe(false)
  })

  it('fails open when a path segment has no children', () => {
    expect(isFieldVisible(gatedBy([{ field: 'A/B' }]), {}, {}, { A: [{ value: 1 }] })).toBe(true)
  })

  it('is always true when the def has no visibleIf', () => {
    const [relevant] = resolveSchema([{ name: 'Relevant', type: 'boolean' }])
    expect(isFieldVisible(relevant, {})).toBe(true)
  })

  it('is true for a boolean gate only once it is true', () => {
    const [, gated] = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Study Type', type: 'string', visibleIf: 'Relevant' },
    ])
    expect(isFieldVisible(gated, { Relevant: [{ value: false }] })).toBe(false)
    expect(isFieldVisible(gated, { Relevant: [{ value: true }] })).toBe(true)
  })

  it('is true for a string/number gate once it is non-empty', () => {
    const [, gated] = resolveSchema([
      { name: 'Kind', type: 'string' },
      { name: 'Detail', type: 'string', visibleIf: 'Kind' },
    ])
    expect(isFieldVisible(gated, { Kind: [{ value: '' }] })).toBe(false)
    expect(isFieldVisible(gated, { Kind: [{ value: null }] })).toBe(false)
    expect(isFieldVisible(gated, { Kind: [{ value: 'RCT' }] })).toBe(true)
  })

  it('fails open when the gate sibling is missing from the container', () => {
    const [, gated] = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Study Type', type: 'string', visibleIf: 'Relevant' },
    ])
    expect(isFieldVisible(gated, {})).toBe(true)
  })

  it('checks the ancestors map when the gate is not a same-level sibling', () => {
    const resolved = resolveSchema([
      {
        name: 'Field A',
        type: 'boolean',
        children: [{ name: 'Field B', type: 'string', visibleIf: 'Field A' }],
      },
    ])
    const fieldB = resolved[0].children[0]
    expect(isFieldVisible(fieldB, {}, { 'Field A': false })).toBe(false)
    expect(isFieldVisible(fieldB, {}, { 'Field A': true })).toBe(true)
  })

  it('prefers a same-level sibling over the ancestors map when both hold the same name', () => {
    const [, gated] = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Study Type', type: 'string', visibleIf: 'Relevant' },
    ])
    // The sibling container says answered; a stale/unrelated ancestors entry
    // of the same name must not override that.
    expect(isFieldVisible(gated, { Relevant: [{ value: true }] }, { Relevant: false })).toBe(true)
  })

  it('fails open when the gate name is in neither the container nor the ancestors map', () => {
    const [, gated] = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Study Type', type: 'string', visibleIf: 'Relevant' },
    ])
    expect(isFieldVisible(gated, {}, { 'Something Else': true })).toBe(true)
  })

  it('mode "all" needs every condition, mode "any" needs only one', () => {
    const schema = (mode: 'all' | 'any'): AnnotationDef[] => [
      { name: 'Relevant', type: 'boolean' },
      { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode,
          conditions: [
            { field: 'Relevant', equals: [true] },
            { field: 'Kind', equals: ['RCT'] },
          ],
        },
      },
    ]
    const both = { Relevant: [{ value: true }], Kind: [{ value: 'RCT' }] }
    const one = { Relevant: [{ value: true }], Kind: [{ value: 'survey' }] }
    const neither = { Relevant: [{ value: false }], Kind: [{ value: 'survey' }] }

    const [, , all] = resolveSchema(schema('all'))
    expect(isFieldVisible(all, both)).toBe(true)
    expect(isFieldVisible(all, one)).toBe(false)

    const [, , any] = resolveSchema(schema('any'))
    expect(isFieldVisible(any, one)).toBe(true)
    expect(isFieldVisible(any, neither)).toBe(false)
  })

  it('shows a field gated on a boolean being false — what "answered" could never express', () => {
    const [, gated] = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      {
        name: 'Exclusion Reason',
        type: 'string',
        visibleIf: { mode: 'all', conditions: [{ field: 'Relevant', equals: [false] }] },
      },
    ])
    expect(isFieldVisible(gated, { Relevant: [{ value: false }] })).toBe(true)
    expect(isFieldVisible(gated, { Relevant: [{ value: true }] })).toBe(false)
  })

  it('matches any of several enum values', () => {
    const [, gated] = resolveSchema([
      { name: 'Kind', type: 'string', options: ['RCT', 'survey', 'case study'] },
      {
        name: 'Sample Size',
        type: 'string',
        visibleIf: { mode: 'all', conditions: [{ field: 'Kind', equals: ['RCT', 'survey'] }] },
      },
    ])
    expect(isFieldVisible(gated, { Kind: [{ value: 'RCT' }] })).toBe(true)
    expect(isFieldVisible(gated, { Kind: [{ value: 'survey' }] })).toBe(true)
    expect(isFieldVisible(gated, { Kind: [{ value: 'case study' }] })).toBe(false)
  })

  it('resolves a value condition against the ancestors map', () => {
    // [utest->req~dat-60~1]
    const resolved = resolveSchema([
      {
        name: 'Field A',
        type: 'boolean',
        children: [
          {
            name: 'Field B',
            type: 'string',
            visibleIf: { mode: 'all', conditions: [{ field: 'Field A', equals: [false] }] },
          },
        ],
      },
    ])
    const fieldB = resolved[0].children[0]
    expect(isFieldVisible(fieldB, {}, { 'Field A': false })).toBe(true)
    expect(isFieldVisible(fieldB, {}, { 'Field A': true })).toBe(false)
  })

  it('evaluates an outer "all" around an inner "any", and the other way round', () => {
    const schema = (outer: 'all' | 'any', inner: 'all' | 'any'): AnnotationDef[] => [
      { name: 'Relevant', type: 'boolean' },
      { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
      { name: 'Notes', type: 'string' },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode: outer,
          conditions: [
            { field: 'Relevant', equals: [true] },
            {
              mode: inner,
              conditions: [{ field: 'Kind', equals: ['RCT'] }, { field: 'Notes' }],
            },
          ],
        },
      },
    ]
    const tree = (relevant: boolean, kind: string, notes: string) => ({
      Relevant: [{ value: relevant }],
      Kind: [{ value: kind }],
      Notes: [{ value: notes }],
    })

    // "Relevant is Yes AND (Kind is RCT OR Notes answered)"
    const [, , , allAny] = resolveSchema(schema('all', 'any'))
    expect(isFieldVisible(allAny, tree(true, 'survey', 'x'))).toBe(true)
    expect(isFieldVisible(allAny, tree(true, 'RCT', ''))).toBe(true)
    expect(isFieldVisible(allAny, tree(true, 'survey', ''))).toBe(false)
    expect(isFieldVisible(allAny, tree(false, 'RCT', 'x'))).toBe(false)

    // "Relevant is Yes OR (Kind is RCT AND Notes answered)"
    const [, , , anyAll] = resolveSchema(schema('any', 'all'))
    expect(isFieldVisible(anyAll, tree(false, 'RCT', 'x'))).toBe(true)
    expect(isFieldVisible(anyAll, tree(true, 'survey', ''))).toBe(true)
    expect(isFieldVisible(anyAll, tree(false, 'RCT', ''))).toBe(false)
  })

  it('evaluates a group two levels deep, including a condition on an ancestor field', () => {
    // [utest->req~dat-100~1]
    const resolved = resolveSchema([
      {
        name: 'Field A',
        type: 'boolean',
        children: [
          { name: 'Kind', type: 'string', options: ['RCT', 'survey'] },
          { name: 'Notes', type: 'string' },
          {
            name: 'Detail',
            type: 'string',
            visibleIf: {
              mode: 'all',
              conditions: [
                // An ancestor field, mixed with two levels of nesting below it.
                { field: 'Field A', equals: [true] },
                {
                  mode: 'any',
                  conditions: [
                    { field: 'Kind', equals: ['RCT'] },
                    {
                      mode: 'all',
                      conditions: [{ field: 'Kind', equals: ['survey'] }, { field: 'Notes' }],
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    ])
    const detail = resolved[0].children[2]
    const container = (kind: string, notes: string) => ({
      Kind: [{ value: kind }],
      Notes: [{ value: notes }],
    })
    expect(isFieldVisible(detail, container('RCT', ''), { 'Field A': true })).toBe(true)
    expect(isFieldVisible(detail, container('survey', 'x'), { 'Field A': true })).toBe(true)
    expect(isFieldVisible(detail, container('survey', ''), { 'Field A': true })).toBe(false)
    expect(isFieldVisible(detail, container('RCT', 'x'), { 'Field A': false })).toBe(false)
  })

  it('fails open inside a nested group for a name in neither the container nor the ancestors', () => {
    const [, , gated] = resolveSchema([
      { name: 'Relevant', type: 'boolean' },
      { name: 'Kind', type: 'string', options: ['RCT'] },
      {
        name: 'Claim',
        type: 'string',
        visibleIf: {
          mode: 'all',
          conditions: [
            { field: 'Relevant', equals: [true] },
            { mode: 'all', conditions: [{ field: 'Kind', equals: ['RCT'] }] },
          ],
        },
      },
    ])
    // Kind is missing entirely (stale/hand-edited data), so its clause — and
    // with it the nested group — must not hide the field.
    expect(isFieldVisible(gated, { Relevant: [{ value: true }] })).toBe(true)
    // Present but not matching still hides it.
    expect(
      isFieldVisible(gated, { Relevant: [{ value: true }], Kind: [{ value: null }] }),
    ).toBe(false)
  })

  it('reads instance 0 of a repeatable branch for a cross-branch condition', () => {
    const [, summary] = resolveSchema([
      { name: 'Findings', max: null, children: [{ name: 'Claim', type: 'string' }] },
      { name: 'Summary', type: 'string', visibleIf: 'Findings/Claim' },
    ])
    const root = (...claims: (string | null)[]): AnnotationValueTree => ({
      Findings: claims.map((value) => ({ children: { Claim: [{ value }] } })),
      Summary: [{ value: null }],
    })
    const first = root('yes', null)
    expect(isFieldVisible(summary, first, {}, first)).toBe(true)
    // Only the first entry is consulted: outside its own lineage a gate has no
    // "current" instance to read, so a later entry cannot open it.
    const later = root(null, 'yes')
    expect(isFieldVisible(summary, later, {}, later)).toBe(false)
  })

  it('fails open on a cross-branch condition when no root tree is passed', () => {
    const [, summary] = resolveSchema([
      { name: 'Findings', children: [{ name: 'Claim', type: 'string' }] },
      { name: 'Summary', type: 'string', visibleIf: 'Findings/Claim' },
    ])
    const tree: AnnotationValueTree = {
      Findings: [{ children: { Claim: [{ value: null }] } }],
      Summary: [{ value: null }],
    }
    // The path is not a key of the container, and a caller with no root to
    // walk must never hide a field it cannot judge.
    expect(isFieldVisible(summary, tree)).toBe(true)
    expect(isFieldVisible(summary, tree, {}, tree)).toBe(false)
  })

  it('keeps reading its own instance for a bare-name gate inside a repeatable group', () => {
    const [findings] = resolveSchema([
      {
        name: 'Findings',
        max: null,
        children: [
          { name: 'Relevant', type: 'boolean' },
          { name: 'Claim', type: 'string', visibleIf: 'Relevant' },
        ],
      },
    ])
    const claim = findings.children[1]
    const root: AnnotationValueTree = {
      Findings: [
        { children: { Relevant: [{ value: false }], Claim: [{ value: null }] } },
        { children: { Relevant: [{ value: true }], Claim: [{ value: null }] } },
      ],
    }
    // Per entry, not instance 0 for all of them — the bare-name form keeps the
    // per-instance semantics the path form deliberately does not have.
    expect(isFieldVisible(claim, root.Findings[0].children!, {}, root)).toBe(false)
    expect(isFieldVisible(claim, root.Findings[1].children!, {}, root)).toBe(true)
  })
})

describe('add/remove guards', () => {
  it('canAdd respects max (unbounded and finite)', () => {
    const resolved = resolveSchema(sampleSchema)
    expect(canAdd(resolved[3], 5)).toBe(true) // unbounded
    expect(canAdd(resolved[1], 1)).toBe(false) // max 1
  })

  it('canRemove respects min (floor of 1)', () => {
    const resolved = resolveSchema(sampleSchema)
    expect(canRemove(resolved[3], 1)).toBe(false)
    expect(canRemove(resolved[3], 2)).toBe(true)
  })

  it('canRemove keeps the floor of 1 when min is 0', () => {
    const [def] = resolveSchema([{ name: 'X', type: 'string', min: 0 }])
    expect(canRemove(def, 1)).toBe(false)
  })
})

// [utest->req~dat-160~1]
// [utest->req~dat-165~1]
describe('normalize', () => {
  it('pads missing and clamps excess instances', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = normalizeTree(resolved, {
      Findings: [
        { children: { Claim: [{ value: 'a' }], Evidence: [{ value: 'b' }], Confidence: [{ value: 1 }] } },
        { children: { Claim: [{ value: 'c' }], Evidence: [{ value: 'd' }], Confidence: [{ value: 2 }] } },
      ],
    })
    expect(tree['Findings']).toHaveLength(2)
    expect(tree['Relevant']).toHaveLength(1) // padded
    expect(tree['Relevant'][0].value).toBe(false)
  })

  it('keeps keys the schema no longer has, so a removed field does not destroy answers', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = normalizeTree(resolved, { Bogus: [{ value: 'x' }] } as never)
    expect(tree['Bogus']).toEqual([{ value: 'x' }])
  })

  it('clamps a list longer than max', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = normalizeTree(resolved, { 'Study Type': [{ value: 'a' }, { value: 'b' }] })
    expect(tree['Study Type']).toEqual([{ value: 'a' }])
  })

  it('keeps a removed key when any one of its entries holds an answer', () => {
    const resolved = resolveSchema(sampleSchema)
    expect(normalizeTree(resolved, { Gone: [{}, { value: 'x' }] })['Gone']).toEqual([{}, { value: 'x' }])
    expect(normalizeTree(resolved, { Gone: [{}, null] } as never)).not.toHaveProperty('Gone')
  })

  it('keeps a null entry of a field as a null value', () => {
    const resolved = resolveSchema([{ name: 'X', type: 'string' }])
    expect(normalizeTree(resolved, { X: [null] } as never)).toEqual({ X: [{ value: null }] })
  })
})

describe('isRecordedAnswer / instanceHoldsAnswer', () => {
  it('an object or array is not a recorded answer', () => {
    expect(isRecordedAnswer({})).toBe(false)
    expect(isRecordedAnswer([])).toBe(false)
  })

  it('looks through every child list, tolerating malformed ones', () => {
    expect(instanceHoldsAnswer(null)).toBe(false)
    expect(instanceHoldsAnswer({ children: null })).toBe(false)
    expect(instanceHoldsAnswer({ children: { a: [{}] } })).toBe(false)
    expect(instanceHoldsAnswer({ children: { a: [{}, { value: 'x' }] } })).toBe(true)
    expect(instanceHoldsAnswer({ children: { a: 'x', b: [{ value: 1 }] } })).toBe(true)
  })
})

describe('hasAnnotations', () => {
  it('ignores empty values and finds a filled one anywhere in a list', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    expect(hasAnnotations(resolved, tree)).toBe(false)
    tree['Study Type'][0].value = ''
    expect(hasAnnotations(resolved, tree)).toBe(false)
    tree['Findings'][0].children!['Claim'] = [{ value: null }, { value: 'x' }]
    expect(hasAnnotations(resolved, tree)).toBe(true)
  })

  it('counts a real 0', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Year'][0].value = 0
    expect(hasAnnotations(resolved, tree)).toBe(true)
  })

  it('treats a missing value, a stray group value and a group without children as empty', () => {
    const resolved = resolveSchema(sampleSchema)
    expect(hasAnnotations(resolved, { 'Study Type': [{}] })).toBe(false)
    expect(hasAnnotations(resolved, { Findings: [{ value: 'x' } as never] })).toBe(false)
    expect(hasAnnotations(resolved, { Findings: [{}] })).toBe(false)
  })
})

// [utest->req~dat-215~1]
describe('orphanedNodePaths', () => {
  it('names every orphan with its full path, at any depth, once', () => {
    const resolved = resolveSchema([
      { name: 'Year', type: 'number' },
      { name: 'Outer', children: [{ name: 'Inner', children: [{ name: 'Leaf', type: 'string' }] }] },
    ])
    const tree = {
      Gone: [{ value: 'x' }],
      Year: [{ value: 1, children: { Old: [{ value: 'o' }] } }],
      Outer: [
        {
          children: {
            Stray: [{ value: 's' }],
            Inner: [{ children: { Leaf: [{ value: null }], Lost: [{ value: 'l' }] } }],
          },
        },
        {},
        null,
      ],
    } as unknown as AnnotationValueTree
    expect(orphanedNodePaths(resolved, tree)).toEqual(['Gone', 'Year › Old', 'Outer › Stray', 'Outer › Inner › Lost'])
  })
})

describe('load -> edit -> serialize -> reload round-trip', () => {
  it('preserves filled annotation data', () => {
    const project = loadProject(makeProjectJson())
    const paper = project.papers[0]
    paper.annotations['Relevant'][0].value = true
    paper.annotations['Study Type'][0].value = 'RCT'
    paper.annotations['Year'][0].value = 2021
    paper.annotations['Findings'][0].children!['Claim'][0].value = 'X improves Y'
    // add a second finding
    paper.annotations['Findings'].push(
      makeInstance(project.schema[3]),
    )
    paper.annotations['Findings'][1].children!['Claim'][0].value = 'Z reduces W'

    const json = serializeProject(project)
    const reloaded = loadProject(json)
    const rp = reloaded.papers[0]
    expect(rp.annotations['Relevant'][0].value).toBe(true)
    expect(rp.annotations['Study Type'][0].value).toBe('RCT')
    expect(rp.annotations['Year'][0].value).toBe(2021)
    expect(rp.annotations['Findings']).toHaveLength(2)
    expect(rp.annotations['Findings'][1].children!['Claim'][0].value).toBe('Z reduces W')
  })

  it('preserves extra/unknown fields and config on save', () => {
    const project = loadProject(
      JSON.stringify({
        version: 2,
        note: 'keep me',
        config: { schema: sampleSchema },
        papers: [
          { id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: {}, tag: 'x' },
        ],
      }),
    )
    const json = JSON.parse(serializeProject(project))
    expect(json.note).toBe('keep me')
    expect(json.papers[0].tag).toBe('x')
    expect(json.config.schema[3].name).toBe('Findings')
    expect(json.config.schema[3].max).toBeNull()
  })
})

describe('prune', () => {
  it('drops trailing empty optional instances but keeps min', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    // Two empty findings; min is 1 so one should remain.
    tree['Findings'].push(makeInstance(resolved[3]))
    const pruned = pruneTree(resolved, tree)
    expect(pruned['Findings']).toHaveLength(1)
  })

  it('keeps empty instances up to a min above 1', () => {
    const resolved = resolveSchema([{ name: 'Pair', type: 'string', min: 2 }])
    const pruned = pruneTree(resolved, { Pair: [{ value: null }, { value: null }, { value: null }] })
    expect(pruned['Pair']).toHaveLength(2)
  })

  it('writes an absent key as an empty list', () => {
    const resolved = resolveSchema([{ name: 'Year', type: 'number' }])
    expect(pruneTree(resolved, {})).toEqual({ Year: [] })
  })

  it('gives a group instance no value of its own', () => {
    const resolved = resolveSchema(sampleSchema)
    const pruned = pruneTree(resolved, initTree(resolved))
    expect(pruned['Findings'][0]).not.toHaveProperty('value')
  })

  it('keeps orphaned children under a leaf field', () => {
    const resolved = resolveSchema([{ name: 'Year', type: 'number' }])
    const pruned = pruneTree(resolved, { Year: [{ value: 1, children: { Gone: [{ value: 'x' }] } }] })
    expect(pruned['Year']).toEqual([{ value: 1, children: { Gone: [{ value: 'x' }] } }])
  })
})

describe('annotationText (annotation-mode search haystack)', () => {
  it('collects filled string and number values, lowercased and space-joined', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Study Type'][0].value = 'RCT'
    tree['Year'][0].value = 2021
    tree['Findings'][0].children!['Claim'][0].value = 'X Improves Y'
    expect(annotationText(resolved, tree)).toBe('rct 2021 x improves y')
  })

  it('skips booleans — every paper has one, so it would match every search', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Relevant'][0].value = true
    expect(annotationText(resolved, tree)).toBe('')
  })

  it('skips empty/null values but keeps the real 0', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Year'][0].value = 0
    expect(annotationText(resolved, tree)).toBe('0')
  })

  it('walks nested children, not just top-level fields', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Findings'][0].children!['Claim'][0].value = 'Alpha'
    tree['Findings'][0].children!['Evidence'][0].value = 'Beta'
    tree['Findings'].push(makeInstance(resolved[3]))
    tree['Findings'][1].children!['Claim'][0].value = 'Gamma'
    expect(annotationText(resolved, tree)).toBe('alpha beta gamma')
  })

  it('never throws on a hand-edited tree that does not match the schema shape', () => {
    const resolved = resolveSchema(sampleSchema)
    const malformed = {
      Relevant: 'not-an-array',
      'Study Type': [null, 42, { value: 'ok' }, { children: 'nope' }],
      Findings: [{ children: { Claim: [{ value: 'nested ok' }] } }],
    } as unknown as AnnotationValueTree
    expect(() => annotationText(resolved, malformed)).not.toThrow()
    expect(annotationText(resolved, malformed)).toBe('ok nested ok')
  })

  it('returns an empty string for a paper with no annotations at all', () => {
    const resolved = resolveSchema(sampleSchema)
    expect(annotationText(resolved, {})).toBe('')
  })

  it('skips an empty string and a stray value on a group instance', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Study Type'][0].value = ''
    tree['Year'][0].value = 2021
    tree['Findings'][0].value = 'stray'
    expect(annotationText(resolved, tree)).toBe('2021')
  })

  it('returns an empty string for a missing tree', () => {
    expect(annotationText(resolveSchema(sampleSchema), undefined as unknown as AnnotationValueTree)).toBe('')
  })

  it('keeps original case when caseSensitive is true', () => {
    const resolved = resolveSchema(sampleSchema)
    const tree = initTree(resolved)
    tree['Study Type'][0].value = 'RCT'
    expect(annotationText(resolved, tree, true)).toBe('RCT')
  })
})

describe('config.ai (AI-annotation opt-in)', () => {
  const withAi = (ai: unknown) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema, ...(ai === undefined ? {} : { ai }) },
      papers: [],
    })

  it('defaults to disabled when config.ai is absent', () => {
    expect(loadProject(withAi(undefined)).aiEnabled).toBe(false)
  })

  it('is enabled only by an explicit true', () => {
    expect(loadProject(withAi(false)).aiEnabled).toBe(false)
    expect(loadProject(withAi(true)).aiEnabled).toBe(true)
  })

  it('writes config.ai: true only when enabled, and keeps a normal file clean', () => {
    const disabled = JSON.parse(serializeProject(loadProject(withAi(undefined))))
    expect('ai' in disabled.config).toBe(false)

    const enabled = JSON.parse(serializeProject(loadProject(withAi(true))))
    expect(enabled.config.ai).toBe(true)
  })

  it('round-trips the opt-in through load → serialize → reload', () => {
    const once = serializeProject(loadProject(withAi(true)))
    expect(loadProject(once).aiEnabled).toBe(true)
  })
})

describe('Paper.aiUsage (AI-use disclosure)', () => {
  const withUsage = (aiUsage: unknown) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      papers: [
        {
          id: 'p1',
          title: 'Some Paper',
          authors: [],
          pdf: 'pdfs/some.pdf',
          annotations: {},
          ...(aiUsage === undefined ? {} : { aiUsage }),
        },
      ],
    })

  it('is empty when AI was never used on the paper', () => {
    expect(loadProject(withUsage(undefined)).papers[0].aiUsage).toEqual([])
  })

  it('loads a well-formed record', () => {
    const record = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z' }
    expect(loadProject(withUsage([record])).papers[0].aiUsage).toEqual([record])
  })

  it('round-trips a screening-mode record', () => {
    const record = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z', mode: 'screening' }
    const loaded = loadProject(withUsage([record]))
    expect(loaded.papers[0].aiUsage).toEqual([record])
    expect(loadProject(serializeProject(loaded)).papers[0].aiUsage).toEqual([record])
  })

  it('keeps array order — that order is how "which use came first" is read', () => {
    const a = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z' }
    const b = { provider: 'anthropic', model: 'claude-opus-4-8', appliedAt: '2026-07-15T10:05:00.000Z' }
    expect(loadProject(withUsage([a, b])).papers[0].aiUsage).toEqual([a, b])
  })

  it('drops malformed entries rather than failing the whole file to load — the JSON is hand-editable', () => {
    const good = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z' }
    const cases = [
      null,
      'not an object',
      42,
      {}, // missing every field
      { provider: 'openai' }, // missing model/appliedAt
      { provider: 'openai', model: 123, appliedAt: '2026-07-15T10:00:00.000Z' }, // wrong type
    ]
    for (const bad of cases) {
      expect(loadProject(withUsage([good, bad])).papers[0].aiUsage).toEqual([good])
    }
    // A paper whose key isn't even an array (hand-edited into an object, say).
    expect(loadProject(withUsage({ oops: true })).papers[0].aiUsage).toEqual([])
  })

  it('is written only when non-empty, so a paper AI never touched stays clean', () => {
    const untouched = JSON.parse(serializeProject(loadProject(withUsage(undefined))))
    expect('aiUsage' in untouched.papers[0]).toBe(false)

    const used = JSON.parse(
      serializeProject(
        loadProject(withUsage([{ provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z' }])),
      ),
    )
    expect(used.papers[0].aiUsage).toHaveLength(1)
  })

  it('round-trips through load → serialize → reload', () => {
    const record = { provider: 'google', model: 'gemini-3.5-flash', appliedAt: '2026-07-15T10:00:00.000Z' }
    const once = serializeProject(loadProject(withUsage([record])))
    expect(loadProject(once).papers[0].aiUsage).toEqual([record])
  })

  // [utest->req~llm-240~1]
  it('loads and round-trips the optional disclosure fields (mode, judge, rounds, verdicts, fewShot, edited, reviewer)', () => {
    const record = {
      provider: 'openai',
      model: 'gpt-5.5',
      appliedAt: '2026-07-15T10:00:00.000Z',
      mode: 'agent' as const,
      judge: { provider: 'anthropic', model: 'claude-opus-4-8' },
      rounds: 2,
      verdicts: { accept: 5, revise: 1, reject: 0 },
      fewShot: 3,
      edited: 3,
      rechecked: 2,
      webSearches: 4,
      unverifiedQuotes: 1,
      promptVersion: 'agent-1+judge-1',
      reviewer: '2',
    }
    expect(loadProject(withUsage([record])).papers[0].aiUsage).toEqual([record])
    const once = serializeProject(loadProject(withUsage([record])))
    expect(loadProject(once).papers[0].aiUsage).toEqual([record])
  })

  it('drops a malformed optional field but keeps the base record', () => {
    const base = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z' }
    expect(loadProject(withUsage([{ ...base, mode: 'bogus' }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, judge: { provider: 'anthropic' } }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, rounds: 'two' }])).papers[0].aiUsage).toEqual([base])
    expect(
      loadProject(withUsage([{ ...base, verdicts: { accept: 1, revise: 1 } }])).papers[0].aiUsage,
    ).toEqual([base])
    expect(loadProject(withUsage([{ ...base, fewShot: '3' }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, edited: '3' }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, rechecked: '2' }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, webSearches: null }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, unverifiedQuotes: '1' }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, reviewer: 42 }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, promptVersion: 42 }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, promptVersion: '' }])).papers[0].aiUsage).toEqual([base])
  })

  it('drops a null or non-numeric judge or verdicts record on its own', () => {
    const base = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z' }
    expect(loadProject(withUsage([{ ...base, judge: null, verdicts: null }])).papers[0].aiUsage).toEqual([base])
    expect(loadProject(withUsage([{ ...base, judge: { model: 'm' } }])).papers[0].aiUsage).toEqual([base])
    expect(
      loadProject(withUsage([{ ...base, verdicts: { accept: 1, revise: '1', reject: 0 } }])).papers[0].aiUsage,
    ).toEqual([base])
    const infinite = JSON.parse(withUsage([{ ...base, verdicts: { accept: 1, revise: 1, reject: 0 } }]))
    infinite.papers[0].aiUsage[0].verdicts.reject = Infinity
    expect(loadProject(infinite).papers[0].aiUsage).toEqual([base])
  })

  // [utest->req~llm-780~1]
  it('keeps a record without a prompt version unchanged on save', () => {
    const record = { provider: 'openai', model: 'gpt-5.5', appliedAt: '2026-07-15T10:00:00.000Z', mode: 'prompt' }
    const saved = JSON.parse(serializeProject(loadProject(withUsage([record]))))
    expect(saved.papers[0].aiUsage).toEqual([record])
    expect('promptVersion' in saved.papers[0].aiUsage[0]).toBe(false)
  })
})

describe('config.aiSeat (AI reviewer seat)', () => {
  const withAiSeat = (config: Record<string, unknown>) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema, ai: true, ...config },
      papers: [],
    })

  it('defaults to false when config.aiSeat is absent', () => {
    expect(loadProject(withAiSeat({ reviewers: 2 })).aiSeat).toBe(false)
  })

  it('is enabled only by an explicit true', () => {
    expect(loadProject(withAiSeat({ reviewers: 2, aiSeat: false })).aiSeat).toBe(false)
    expect(loadProject(withAiSeat({ reviewers: 2, aiSeat: true })).aiSeat).toBe(true)
  })

  it('writes config.aiSeat: true only when enabled, and keeps a normal file clean', () => {
    const off = JSON.parse(serializeProject(loadProject(withAiSeat({ reviewers: 2 }))))
    expect('aiSeat' in off.config).toBe(false)
    const on = JSON.parse(serializeProject(loadProject(withAiSeat({ reviewers: 2, aiSeat: true }))))
    expect(on.config.aiSeat).toBe(true)
  })

  it('round-trips through load → serialize → reload', () => {
    const once = serializeProject(loadProject(withAiSeat({ reviewers: 2, aiSeat: true })))
    expect(loadProject(once).aiSeat).toBe(true)
  })

  describe('aiSeatId', () => {
    it('is null when aiSeat is off', () => {
      expect(aiSeatId(loadProject(withAiSeat({ reviewers: 2, aiSeat: false })))).toBeNull()
    })

    it('is null when AI-assisted annotation is disabled', () => {
      expect(aiSeatId(loadProject(withAiSeat({ reviewers: 2, aiSeat: true, ai: false })))).toBeNull()
    })

    it('is null with fewer than 2 reviewers', () => {
      expect(aiSeatId(loadProject(withAiSeat({ aiSeat: true })))).toBeNull()
    })

    it('is the last seat for a screening project too', () => {
      expect(
        aiSeatId(loadProject(withAiSeat({ reviewers: 2, aiSeat: true, screening: { reasons: ['Not relevant'] } }))),
      ).toBe('2')
    })

    it('is the last reviewer seat when everything lines up', () => {
      expect(aiSeatId(loadProject(withAiSeat({ reviewers: 3, aiSeat: true })))).toBe('3')
    })
  })

  describe('seatLabel', () => {
    it('labels Consolidation regardless of aiSeat', () => {
      const project = loadProject(withAiSeat({ reviewers: 3, aiSeat: true }))
      expect(seatLabel(project, 'consolidation')).toBe('Consolidation')
    })

    it('labels the AI seat distinctly, and every other seat as a plain reviewer', () => {
      const project = loadProject(withAiSeat({ reviewers: 3, aiSeat: true }))
      expect(seatLabel(project, '3')).toBe('AI (Reviewer 3)')
      expect(seatLabel(project, '1')).toBe('Reviewer 1')
      expect(seatLabel(project, '2')).toBe('Reviewer 2')
    })

    it('never labels a seat as AI when aiSeat is ineffective', () => {
      const project = loadProject(withAiSeat({ reviewers: 3, aiSeat: false }))
      expect(seatLabel(project, '3')).toBe('Reviewer 3')
    })
  })
})

describe('multiple reviewers (config.reviewers, Paper.reviews)', () => {
  const withReviewers = (reviewers: unknown, paperExtra: Record<string, unknown> = {}) =>
    JSON.stringify({
      version: 1,
      config: {
        schema: sampleSchema,
        ...(reviewers === undefined ? {} : { reviewers }),
      },
      papers: [
        {
          id: 'p1',
          title: 'Some Paper',
          authors: [],
          pdf: 'pdfs/some.pdf',
          annotations: {},
          ...paperExtra,
        },
      ],
    })

  it('defaults to 1 (single-reviewer) when config.reviewers is absent', () => {
    expect(loadProject(withReviewers(undefined)).reviewers).toBe(1)
  })

  it('reads a present reviewer count', () => {
    expect(loadProject(withReviewers(3)).reviewers).toBe(3)
  })

  it('rejects a reviewer count outside [1, 10] — the same bound the editor UI offers', () => {
    expect(() => loadProject(withReviewers(0))).toThrow(ProjectLoadError)
    expect(() => loadProject(withReviewers(11))).toThrow(ProjectLoadError)
  })

  it('writes config.reviewers only when it says more than the default, keeping a single-reviewer file clean', () => {
    const single = JSON.parse(serializeProject(loadProject(withReviewers(undefined))))
    expect('reviewers' in single.config).toBe(false)

    const explicit1 = JSON.parse(serializeProject(loadProject(withReviewers(1))))
    expect('reviewers' in explicit1.config).toBe(false)

    const multi = JSON.parse(serializeProject(loadProject(withReviewers(3))))
    expect(multi.config.reviewers).toBe(3)
  })

  it('a single-reviewer project round-trips byte-identical to before this feature existed', () => {
    // No `reviews` on any paper, no `config.reviewers` — nothing new in the file
    // at all for the common case, exactly like the config.ai opt-out's own test.
    const project = loadProject(withReviewers(undefined))
    const text = serializeProject(project)
    expect(text).not.toContain('"reviews"')
    expect(text).not.toContain('"reviewers"')
    // And reloading it produces the exact same text again.
    expect(serializeProject(loadProject(text))).toBe(text)
  })

  it('parses each reviewer\'s tree, normalized against the schema like annotations is', () => {
    const project = loadProject(
      withReviewers(2, {
        reviews: {
          '1': { Relevant: [{ value: true }] },
          '2': { Year: [{ value: 2021 }] },
        },
      }),
    )
    const reviews = project.papers[0].reviews
    expect(reviews['1'].Relevant[0].value).toBe(true)
    // Padded to the schema's min, same as normalizeTree does for `annotations`.
    expect(reviews['1'].Year).toHaveLength(1)
    expect(reviews['2'].Year[0].value).toBe(2021)
  })

  it('drops malformed or non-reviewer-shaped review keys, but still backfills every real reviewer', () => {
    const project = loadProject(
      withReviewers(2, {
        reviews: {
          '1': { Relevant: [{ value: true }] },
          abc: { Relevant: [{ value: true }] }, // not a reviewer number
          '0': { Relevant: [{ value: true }] }, // reviewer numbers start at 1
        },
      }),
    )
    // "abc" and "0" are dropped; "2" is not in the file at all but is still
    // backfilled, since `config.reviewers` says there are two reviewers.
    expect(Object.keys(project.papers[0].reviews)).toEqual(['1', '2'])
  })

  it('tolerates reviews being the wrong shape entirely (hand-edited into an array, say)', () => {
    const project = loadProject(withReviewers(2, { reviews: ['not', 'an', 'object'] }))
    // Nothing survives from the malformed value, but both reviewers still get
    // an empty skeleton — the same as if `reviews` had been absent outright.
    const resolved = resolveSchema(sampleSchema)
    const empty = normalizeTree(resolved, undefined)
    expect(project.papers[0].reviews).toEqual({ '1': empty, '2': empty })
  })

  it('a paper no reviewer has touched still gets a full reviews skeleton, one entry per reviewer', () => {
    // Reviewer keys remain explicit, but an unannotated tree stays empty on
    // disk rather than serializing the schema's default values.
    const untouched = JSON.parse(serializeProject(loadProject(withReviewers(2))))
    expect(Object.keys(untouched.papers[0].reviews)).toEqual(['1', '2'])
    expect(untouched.papers[0].reviews['1']).toEqual({})
    expect(untouched.papers[0].reviews['2']).toEqual({})
  })

  it('writes and prunes each reviewer tree the same way annotations is pruned', () => {
    const project = loadProject(
      withReviewers(2, {
        reviews: { '1': { Relevant: [{ value: true }] } },
      }),
    )
    const out = JSON.parse(serializeProject(project))
    expect(out.papers[0].reviews['1'].Relevant).toEqual([{ value: true }])
    // Reviewer 2 never wrote anything, but their key is still there with an
    // empty tree so the seat order remains explicit.
    expect(out.papers[0].reviews['2']).toEqual({})
  })

  it('writes empty annotations as an empty object, without schema defaults', () => {
    const out = JSON.parse(serializeProject(loadProject(withReviewers(2))))
    expect(out.papers[0].annotations).toEqual({})
  })

  it('uses a deterministic paper and reviewer order when serializing', () => {
    const project = loadProject(
      JSON.stringify({
        version: 1,
        config: { schema: sampleSchema, reviewers: 10 },
        papers: [
          { id: 'z', title: 'zebra study', authors: [], pdf: 'z.pdf', annotations: {}, reviews: { '10': {}, '2': {} } },
          { id: 'a', title: 'Alpha study', authors: [], pdf: 'a.pdf', annotations: {}, reviews: { '2': {}, '10': {} } },
        ],
      }),
    )
    const out = JSON.parse(serializeProject(project))
    expect(out.papers.map((paper: { title: string }) => paper.title)).toEqual(['Alpha study', 'zebra study'])
    expect(Object.keys(out.papers[0].reviews)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    expect(Object.keys(out.papers[0])).toMatchObject(['id', 'title', 'authors', 'pdf', 'annotations', 'reviews'])
  })

  it('round-trips a multi-reviewer project — config.reviewers, and every reviewer tree — through load → serialize → reload', () => {
    const original = loadProject(
      withReviewers(3, {
        reviews: {
          '1': { Relevant: [{ value: true }], Year: [{ value: 2020 }] },
          '2': { Relevant: [{ value: false }] },
        },
      }),
    )
    const reloaded = loadProject(serializeProject(original))
    expect(reloaded.reviewers).toBe(3)
    expect(reloaded.papers[0].reviews['1'].Year[0].value).toBe(2020)
    expect(reloaded.papers[0].reviews['2'].Relevant[0].value).toBe(false)
    // Reviewer 3 never wrote anything — still present, as an empty skeleton.
    expect('3' in reloaded.papers[0].reviews).toBe(true)
    expect(reloaded.papers[0].reviews['3']).toEqual(
      normalizeTree(resolveSchema(sampleSchema), undefined),
    )
    // `annotations` (the consolidated tree) is untouched by any of this.
    expect(reloaded.papers[0].annotations).toEqual(original.papers[0].annotations)
  })

  it('re-serializing an already-canonical multi-reviewer file is idempotent', () => {
    // The auto-migrate-on-open feature (store.ts's loadFromText) decides
    // whether a file needs fixing by comparing it to its own re-serialized
    // form — that only works, and only avoids re-writing every file on every
    // open, if a file this function already produced serializes back to
    // itself unchanged.
    const once = serializeProject(loadProject(withReviewers(3)))
    const twice = serializeProject(loadProject(once))
    expect(twice).toBe(once)
  })
})

describe('legacy reviewer identities', () => {
  it('drops reviewer identities, including Git emails, on the next save', () => {
    const legacy = JSON.stringify({
      version: 1,
      config: {
        schema: sampleSchema,
        reviewers: 2,
        reviewerIdentities: { '1': { email: 'alice@kit.edu', name: 'Alice' } },
      },
      papers: [],
    })
    const text = serializeProject(loadProject(legacy))
    expect(text).not.toContain('reviewerIdentities')
    expect(text).not.toContain('alice@kit.edu')
  })
})

describe('Paper.equal (consolidator-declared field equality)', () => {
  const withEqual = (equal: unknown) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema, reviewers: 2 },
      papers: [
        {
          id: 'p1',
          title: 'Some Paper',
          authors: [],
          pdf: 'pdfs/some.pdf',
          annotations: {},
          ...(equal === undefined ? {} : { equal }),
        },
      ],
    })

  it('is empty when nothing has been marked equal', () => {
    expect(loadProject(withEqual(undefined)).papers[0].equal).toEqual([])
  })

  it('loads a well-formed list of canonical paths', () => {
    const paths = ['Study Type', 'Findings[1]/Claim']
    expect(loadProject(withEqual(paths)).papers[0].equal).toEqual(paths)
  })

  it('dedupes a hand-edited duplicate rather than let it toggle differently from a clean one', () => {
    expect(loadProject(withEqual(['Study Type', 'Study Type'])).papers[0].equal).toEqual(['Study Type'])
  })

  it('drops malformed entries rather than failing the whole file to load', () => {
    expect(loadProject(withEqual(['Study Type', 42, null, {}, ['x'], true])).papers[0].equal).toEqual([
      'Study Type',
    ])
    // The whole field being the wrong shape entirely (hand-edited into an object, say).
    expect(loadProject(withEqual({ oops: true })).papers[0].equal).toEqual([])
  })

  it('is written only when non-empty, so a paper with no marks stays clean', () => {
    const untouched = JSON.parse(serializeProject(loadProject(withEqual(undefined))))
    expect('equal' in untouched.papers[0]).toBe(false)

    const marked = JSON.parse(serializeProject(loadProject(withEqual(['Study Type']))))
    expect(marked.papers[0].equal).toEqual(['Study Type'])
  })

  it('round-trips through load → serialize → reload', () => {
    const paths = ['Study Type', 'Findings[1]/Claim']
    const once = serializeProject(loadProject(withEqual(paths)))
    expect(loadProject(once).papers[0].equal).toEqual(paths)
  })
})

describe('screening', () => {
  const screeningProject = (opts: {
    schema?: unknown
    screening?: unknown
    pdf?: string
  } = {}) =>
    JSON.stringify({
      version: 1,
      config: {
        ...(opts.schema !== undefined ? { schema: opts.schema } : {}),
        screening: opts.screening ?? { reasons: ['Wrong topic', 'Duplicate'] },
      },
      papers: [
        {
          id: 'p1',
          title: 'Some Paper',
          authors: [],
          pdf: opts.pdf ?? '',
          annotations: {},
        },
      ],
    })

  it('round-trips config.screening', () => {
    const project = loadProject(screeningProject())
    expect(project.screening).toEqual({ reasons: ['Wrong topic', 'Duplicate'] })
  })

  it('derives config.schema and overwrites whatever the file said', () => {
    const project = loadProject(
      screeningProject({ schema: [{ name: 'Something else entirely', type: 'string' }] }),
    )
    expect(project.schema.map((d) => d.name)).toEqual(['Decision', 'Reason'])

    const reserialized = JSON.parse(serializeProject(project))
    expect(reserialized.config.schema.map((d: { name: string }) => d.name)).toEqual(['Decision', 'Reason'])
  })

  it('loads with no config.schema in the file at all', () => {
    const project = loadProject(screeningProject())
    expect(project.schema.map((d) => d.name)).toEqual(['Decision', 'Reason'])
  })

  it('a non-screening file with no/empty config.schema still fails to load', () => {
    expect(() =>
      loadProject(JSON.stringify({ config: { schema: [] }, papers: [] })),
    ).toThrow(ProjectLoadError)
    expect(() => loadProject(JSON.stringify({ config: {}, papers: [] }))).toThrow(ProjectLoadError)
  })

  it('a screening paper may have pdf: "" — a non-screening paper still may not', () => {
    expect(() => loadProject(screeningProject({ pdf: '' }))).not.toThrow()
    const nonScreening = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      papers: [{ id: 'p1', title: 'T', authors: [], pdf: '', annotations: {} }],
    })
    try {
      loadProject(nonScreening)
      expect.unreachable('expected loadProject to throw')
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectLoadError)
      expect((err as ProjectLoadError).details.join(' ')).toMatch(/needs a "pdf" path/i)
    }
  })

  it('trims and dedupes config.screening.reasons', () => {
    const project = loadProject(
      screeningProject({ screening: { reasons: [' Wrong topic ', 'Wrong topic', 'Duplicate', ''] } }),
    )
    expect(project.screening).toEqual({ reasons: ['Wrong topic', 'Duplicate'] })
  })

  it('an all-blank reasons list is a ProjectLoadError', () => {
    expect(() => loadProject(screeningProject({ screening: { reasons: ['  ', ''] } }))).toThrow(
      ProjectLoadError,
    )
  })

  it('paper.abstract round-trips and is omitted when empty', () => {
    const withAbstract = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      papers: [
        { id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', abstract: 'An abstract.', annotations: {} },
      ],
    })
    const project = loadProject(withAbstract)
    expect(project.papers[0].abstract).toBe('An abstract.')
    const reserialized = JSON.parse(serializeProject(project))
    expect(reserialized.papers[0].abstract).toBe('An abstract.')

    const withoutAbstract = makeProjectJson()
    expect(loadProject(withoutAbstract).papers[0].abstract).toBeUndefined()
    const reNoAbstract = JSON.parse(serializeProject(loadProject(withoutAbstract)))
    expect('abstract' in reNoAbstract.papers[0]).toBe(false)
  })

  it('paper.abstractFromPdf round-trips alongside a real abstract', () => {
    const withFlag = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      papers: [
        {
          id: 'p1',
          title: 'T',
          authors: [],
          pdf: 'a.pdf',
          abstract: 'Extracted text.',
          abstractFromPdf: true,
          annotations: {},
        },
      ],
    })
    const project = loadProject(withFlag)
    expect(project.papers[0].abstractFromPdf).toBe(true)
    const reserialized = JSON.parse(serializeProject(project))
    expect(reserialized.papers[0].abstractFromPdf).toBe(true)
  })

  it('drops abstractFromPdf as meaningless without an abstract to describe', () => {
    // A hand-edited or stale file: the abstract was deleted but the flag was
    // left behind. Defensive, matching every other structurally-validated
    // field in this loader — a malformed combination is dropped, not trusted.
    const orphanedFlag = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', abstractFromPdf: true, annotations: {} }],
    })
    const project = loadProject(orphanedFlag)
    expect(project.papers[0].abstract).toBeUndefined()
    expect(project.papers[0].abstractFromPdf).toBeUndefined()
    const reserialized = JSON.parse(serializeProject(project))
    expect('abstractFromPdf' in reserialized.papers[0]).toBe(false)
  })

  it('never writes abstractFromPdf for an ordinary typed or imported abstract', () => {
    const project = loadProject(
      JSON.stringify({
        version: 1,
        config: { schema: sampleSchema },
        papers: [
          { id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', abstract: 'Typed by a human.', annotations: {} },
        ],
      }),
    )
    const out = JSON.parse(serializeProject(project))
    expect('abstractFromPdf' in out.papers[0]).toBe(false)
  })

  it('a single-reviewer non-screening project carries no screening/abstract artifacts and round-trips byte-identically', () => {
    const project = loadProject(makeProjectJson({ 'Study Type': [{ value: 'RCT' }] }))
    const out = JSON.parse(serializeProject(project)) as { config: Record<string, unknown>; papers: Record<string, unknown>[] }
    expect('screening' in out.config).toBe(false)
    expect('abstract' in out.papers[0]).toBe(false)
    // The critical backwards-compatibility guarantee: this feature's presence
    // in the codebase must not perturb a single-reviewer, non-screening
    // file's serialization in any way — re-loading and re-serializing is a
    // no-op, exactly as it was before this feature existed.
    const once = serializeProject(project)
    expect(serializeProject(loadProject(once))).toBe(once)
  })
})

describe('Project.provenance (where an imported project came from)', () => {
  const VALID_PROVENANCE = {
    kind: 'screening-import',
    source: { file: 'screening.json', title: 'My Review' },
    importedAt: '2026-07-15T10:00:00.000Z',
    counts: { included: 3, undecided: 1, excluded: 2, carried: 4 },
  }

  const withProvenance = (provenance: unknown) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      ...(provenance === undefined ? {} : { provenance }),
      papers: [{ id: 'p1', title: 'Some Paper', authors: [], pdf: 'pdfs/some.pdf', annotations: {} }],
    })

  it('is null when the project was never imported', () => {
    expect(loadProject(withProvenance(undefined)).provenance).toBeNull()
  })

  it('loads a well-formed record', () => {
    expect(loadProject(withProvenance(VALID_PROVENANCE)).provenance).toEqual(VALID_PROVENANCE)
  })

  it('a source with no title loads fine — title is optional, unlike file', () => {
    const noTitle = { ...VALID_PROVENANCE, source: { file: 'screening.json' } }
    expect(loadProject(withProvenance(noTitle)).provenance).toEqual(noTitle)
    expect('title' in loadProject(withProvenance(noTitle)).provenance!.source).toBe(false)
  })

  it('drops a record with a null part, a non-string title or a non-finite count', () => {
    const cases: unknown[] = [
      null,
      { ...VALID_PROVENANCE, source: null },
      { ...VALID_PROVENANCE, source: 'screening.json' },
      { ...VALID_PROVENANCE, source: { file: 'screening.json', title: 5 } },
      { ...VALID_PROVENANCE, counts: null },
    ]
    for (const bad of cases) expect(loadProject(withProvenance(bad)).provenance).toBeNull()
    const infinite = JSON.parse(withProvenance(VALID_PROVENANCE))
    infinite.provenance.counts.carried = Infinity
    expect(loadProject(infinite).provenance).toBeNull()
  })

  it('round-trips through load -> serialize -> reload', () => {
    const once = serializeProject(loadProject(withProvenance(VALID_PROVENANCE)))
    expect(loadProject(once).provenance).toEqual(VALID_PROVENANCE)
  })

  it('is written only when present, so an ordinary (non-imported) project stays byte-clean', () => {
    const untouched = JSON.parse(serializeProject(loadProject(withProvenance(undefined))))
    expect('provenance' in untouched).toBe(false)

    const imported = JSON.parse(serializeProject(loadProject(withProvenance(VALID_PROVENANCE))))
    expect(imported.provenance).toEqual(VALID_PROVENANCE)
  })

  it('a pre-existing file with no provenance re-serializes with no provenance key — back-compat', () => {
    const out = JSON.parse(serializeProject(loadProject(withProvenance(undefined))))
    expect('provenance' in out).toBe(false)
  })

  it('drops a malformed record rather than failing the whole file to load, and never reappears under extra', () => {
    // The file is hand-editable, so a broken record must degrade to "no
    // provenance", the same rule aiUsage/reviews/equal follow — never thrown
    // over, and never silently repaired into something it didn't earn.
    const cases: unknown[] = [
      'nonsense',
      42,
      [],
      {
        kind: 'bogus',
        source: { file: 'x.json' },
        importedAt: 't',
        counts: { included: 0, undecided: 0, excluded: 0, carried: 0 },
      },
      { kind: 'screening-import', source: { file: 'x.json' }, importedAt: 't' }, // counts missing
      {
        kind: 'screening-import',
        source: {}, // file missing
        importedAt: 't',
        counts: { included: 0, undecided: 0, excluded: 0, carried: 0 },
      },
      {
        kind: 'screening-import',
        source: { file: 'x.json' },
        importedAt: 't',
        counts: { included: 0, undecided: 0, excluded: 0, carried: '3' }, // wrong type
      },
      {
        kind: 'screening-import',
        source: { file: 'x.json' },
        importedAt: 42, // wrong type
        counts: { included: 0, undecided: 0, excluded: 0, carried: 0 },
      },
    ]
    for (const bad of cases) {
      const project = loadProject(withProvenance(bad))
      expect(project.provenance).toBeNull()
      expect('provenance' in project.extra).toBe(false)
      const out = JSON.parse(serializeProject(project))
      expect('provenance' in out).toBe(false)
    }
  })

  it('does not leak into extra, and the saved file has exactly one provenance key', () => {
    const project = loadProject(withProvenance(VALID_PROVENANCE))
    expect('provenance' in project.extra).toBe(false)
    const out = JSON.parse(serializeProject(project))
    expect(Object.keys(out).filter((k) => k === 'provenance')).toHaveLength(1)
  })

  it('config.provenance is not a thing — nesting it under config silently loses it on save', () => {
    // config is z.object({...}) without .passthrough(), and serializeProject
    // rebuilds config from four known fields — anything else placed there is
    // dropped on the very first save. Pinned here so nobody "fixes" this by
    // relocating the field.
    const text = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema, provenance: VALID_PROVENANCE },
      papers: [{ id: 'p1', title: 'Some Paper', authors: [], pdf: 'pdfs/some.pdf', annotations: {} }],
    })
    const project = loadProject(text)
    expect(project.provenance).toBeNull()
    const out = JSON.parse(serializeProject(project)) as { config: Record<string, unknown> }
    expect('provenance' in out.config).toBe(false)
  })
})

describe('Project.protocol (the review protocol)', () => {
  const VALID_PROTOCOL = {
    researchQuestions: ['RQ1: What techniques?', 'RQ2: How evaluated?'],
    searchStrings: ['("code search" AND "deep learning")'],
    databases: ['Scopus', 'IEEE Xplore'],
    searchDate: '2024-03',
    notes: 'English, peer-reviewed, since 2015.',
  }

  const withProtocol = (protocol: unknown) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      ...(protocol === undefined ? {} : { protocol }),
      papers: [{ id: 'p1', title: 'Some Paper', authors: [], pdf: 'pdfs/some.pdf', annotations: {} }],
    })

  it('is null when the project records none', () => {
    expect(loadProject(withProtocol(undefined)).protocol).toBeNull()
  })

  it('loads a well-formed record', () => {
    expect(loadProject(withProtocol(VALID_PROTOCOL)).protocol).toEqual(VALID_PROTOCOL)
  })

  it('round-trips through load -> serialize -> reload', () => {
    const once = serializeProject(loadProject(withProtocol(VALID_PROTOCOL)))
    expect(loadProject(once).protocol).toEqual(VALID_PROTOCOL)
  })

  it('is written only when present, so a project without a protocol stays byte-clean', () => {
    const untouched = JSON.parse(serializeProject(loadProject(withProtocol(undefined))))
    expect('protocol' in untouched).toBe(false)
  })

  it('degrades field by field, not all-or-nothing — a bad list keeps the good fields beside it', () => {
    // Unlike provenance (rejected whole on any bad piece), an authored protocol
    // drops only the malformed field: losing the databases list should never
    // throw away the research questions typed next to it.
    const partlyBad = {
      researchQuestions: ['RQ1'],
      databases: 'Scopus', // should be an array — dropped
      searchDate: 42, // wrong type — dropped
      notes: 'kept',
    }
    expect(loadProject(withProtocol(partlyBad)).protocol).toEqual({
      researchQuestions: ['RQ1'],
      notes: 'kept',
    })
  })

  it('drops blank entries and whitespace, and an all-empty protocol becomes null', () => {
    const blanks = { researchQuestions: ['  ', ''], searchStrings: [], notes: '   ' }
    expect(loadProject(withProtocol(blanks)).protocol).toBeNull()
    expect(loadProject(withProtocol({ researchQuestions: [1, 'Q'], searchDate: '  ' })).protocol).toEqual({
      researchQuestions: ['Q'],
    })
    const out = JSON.parse(serializeProject(loadProject(withProtocol(blanks))))
    expect('protocol' in out).toBe(false)
  })

  it('drops a wholly malformed record and never lets it reappear under extra', () => {
    for (const bad of ['nonsense', 42, [], null] as unknown[]) {
      const project = loadProject(withProtocol(bad))
      expect(project.protocol).toBeNull()
      expect('protocol' in project.extra).toBe(false)
      expect('protocol' in JSON.parse(serializeProject(project))).toBe(false)
    }
  })

  it('config.protocol is a trap — nesting it under config silently loses it on save', () => {
    // The whole reason this field is root-level: config is a strict z.object
    // rebuilt from scratch on save, so a hand-added config.protocol vanishes.
    // Pinned so nobody "tidies" it back under config.
    const text = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema, protocol: VALID_PROTOCOL },
      papers: [{ id: 'p1', title: 'Some Paper', authors: [], pdf: 'pdfs/some.pdf', annotations: {} }],
    })
    const project = loadProject(text)
    expect(project.protocol).toBeNull()
    const out = JSON.parse(serializeProject(project)) as { config: Record<string, unknown> }
    expect('protocol' in out.config).toBe(false)
  })
})

describe('Project.schemaInfo (the schema-wide comment)', () => {
  const withSchemaInfo = (schemaInfo: unknown) =>
    JSON.stringify({
      version: 1,
      config: { schema: sampleSchema },
      ...(schemaInfo === undefined ? {} : { schemaInfo }),
      papers: [{ id: 'p1', title: 'Some Paper', authors: [], pdf: 'pdfs/some.pdf', annotations: {} }],
    })

  it('is null when the project records none', () => {
    expect(loadProject(withSchemaInfo(undefined)).schemaInfo).toBeNull()
  })

  it('loads a non-blank string', () => {
    expect(loadProject(withSchemaInfo('Read the inclusion criteria first.')).schemaInfo).toBe(
      'Read the inclusion criteria first.',
    )
  })

  it('round-trips through load -> serialize -> reload', () => {
    const once = serializeProject(loadProject(withSchemaInfo('See the protocol doc.')))
    expect(loadProject(once).schemaInfo).toBe('See the protocol doc.')
  })

  it('is written only when present, so a project without one stays byte-clean', () => {
    const untouched = JSON.parse(serializeProject(loadProject(withSchemaInfo(undefined))))
    expect('schemaInfo' in untouched).toBe(false)
  })

  it('a blank or whitespace-only string degrades to null', () => {
    expect(loadProject(withSchemaInfo('   ')).schemaInfo).toBeNull()
    expect(loadProject(withSchemaInfo('')).schemaInfo).toBeNull()
  })

  it('drops a non-string value and never lets it reappear under extra', () => {
    for (const bad of [42, [], {}, null] as unknown[]) {
      const project = loadProject(withSchemaInfo(bad))
      expect(project.schemaInfo).toBeNull()
      expect('schemaInfo' in project.extra).toBe(false)
      expect('schemaInfo' in JSON.parse(serializeProject(project))).toBe(false)
    }
  })

  it('config.schemaInfo is a trap — nesting it under config silently loses it on save', () => {
    const text = JSON.stringify({
      version: 1,
      config: { schema: sampleSchema, schemaInfo: 'nested, will be lost' },
      papers: [{ id: 'p1', title: 'Some Paper', authors: [], pdf: 'pdfs/some.pdf', annotations: {} }],
    })
    const project = loadProject(text)
    expect(project.schemaInfo).toBeNull()
    const out = JSON.parse(serializeProject(project)) as { config: Record<string, unknown> }
    expect('schemaInfo' in out.config).toBe(false)
  })
})

describe('hand-edited value tree with primitive instances does not crash the loader', () => {
  // Regression: `normalizeInstance` used `'value' in inst` unguarded, which
  // throws a raw TypeError on a primitive — escaping loadProject's contract to
  // only ever raise ProjectLoadError, and (worse) aborting a git pull-merge
  // that loads such a revision.
  const schema: AnnotationDef[] = [
    { name: 'Study Type', type: 'string' },
    { name: 'Count', type: 'number' },
    { name: 'Relevant', type: 'boolean' },
  ]
  const withInstances = (anno: Record<string, unknown>) =>
    JSON.stringify({
      version: 1,
      config: { schema },
      papers: [{ id: 'p1', title: 'T', authors: [], pdf: 'a.pdf', annotations: anno }],
    })

  it.each([
    ['string', { 'Study Type': ['RCT'] }, 'Study Type', 'RCT'],
    ['number', { Count: [42] }, 'Count', 42],
    ['boolean', { Relevant: [true] }, 'Relevant', true],
  ])('adopts a bare %s instance as its value instead of throwing', (_kind, anno, field, expected) => {
    expect(() => loadProject(withInstances(anno))).not.toThrow()
    const p = loadProject(withInstances(anno))
    expect(() => serializeProject(p)).not.toThrow()
    // The shorthand's value is *kept*. Normalizing it away would open the file
    // cleanly and then let the next save overwrite a real answer with null —
    // silent data loss, and worse than the crash this replaced (a git pull
    // writes the merged project straight back to disk).
    expect(p.papers[0].annotations[field as string][0].value).toBe(expected)
    const reloaded = loadProject(serializeProject(p))
    expect(reloaded.papers[0].annotations[field as string][0].value).toBe(expected)
  })

  it.each([
    ['bare string', { 'Study Type': 'RCT' }, 'Study Type', 'RCT'],
    ['bare number', { Count: 42 }, 'Count', 42],
    ['bare boolean', { Relevant: true }, 'Relevant', true],
    ['single {value} object', { 'Study Type': { value: 'RCT' } }, 'Study Type', 'RCT'],
  ])(
    'adopts a %s written where the format wants a list',
    (_kind, anno, field, expected) => {
      // The same hazard as the shorthand above, one level up: the entry is not
      // wrapped in an array at all. Dropping it opened the file cleanly and let
      // the next save write null over a real answer.
      const p = loadProject(withInstances(anno as Record<string, unknown>))
      expect(p.papers[0].annotations[field as string][0].value).toBe(expected)
      const reloaded = loadProject(serializeProject(p))
      expect(reloaded.papers[0].annotations[field as string][0].value).toBe(expected)
    },
  )

  it('still treats null and an absent key as no answer, not as a value', () => {
    for (const anno of [{ 'Study Type': null }, {}]) {
      const p = loadProject(withInstances(anno as Record<string, unknown>))
      expect(p.papers[0].annotations['Study Type'][0].value).toBeNull()
    }
  })
})

describe('Project.title', () => {
  const withTitle = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      version: 1,
      ...extra,
      config: { schema: [{ name: 'Relevant', type: 'boolean' }] },
      papers: [{ id: 'p1', title: 'A Paper', authors: [], pdf: 'a.pdf', annotations: {} }],
    })

  it('is read when set and undefined when omitted', () => {
    expect(loadProject(withTitle({ title: 'My Review' })).title).toBe('My Review')
    expect(loadProject(withTitle()).title).toBeUndefined()
  })

  it('round-trips through serialize, and is not written when absent', () => {
    const serialized = serializeProject(loadProject(withTitle({ title: 'My Review' })))
    expect(JSON.parse(serialized).title).toBe('My Review')
    expect(loadProject(serialized).title).toBe('My Review')

    const without = JSON.parse(serializeProject(loadProject(withTitle())))
    expect('title' in without).toBe(false)
  })

  it('is not swallowed into extra (which would duplicate it on save)', () => {
    const project = loadProject(withTitle({ title: 'My Review', custom: 1 }))
    expect(project.extra).toEqual({ custom: 1 })
    const out = JSON.parse(serializeProject(project)) as Record<string, unknown>
    expect(out.title).toBe('My Review')
    expect(out.custom).toBe(1)
  })

  it('rejects a non-string title', () => {
    expect(() => loadProject(withTitle({ title: 42 }))).toThrow()
  })
})

describe('deepEqualJson', () => {
  it('never equates an array with a plain object', () => {
    expect(deepEqualJson([], {})).toBe(false)
    expect(deepEqualJson({ 0: 'a' }, ['a'])).toBe(false)
    expect(deepEqualJson({ a: [1] }, { a: [1] })).toBe(true)
  })
})
