import { describe, expect, test } from 'claude-code/testing'

import type { RenderChildren, RenderNode } from 'claude-code'

import type { DrawTable } from '../hooks/render-tree'
import { treeOf } from '../hooks/render-tree'
import type { RenderLine } from '../hooks/transform'

/** The scalar props an element was handed, as the engine stores them. */
const scalars = (props: object): Record<string, string | number | boolean> => {
  const kept: Record<string, string | number | boolean> = {}
  Object.entries(props).forEach(([key, value]: [string, unknown]) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      kept[key] = value
    }
  })
  return kept
}

const isList = (value: RenderChildren): value is readonly RenderChildren[] => Array.isArray(value)

/** Flattens children as the engine does, dropping the empty values JSX allows. */
const nodes = (child: RenderChildren): RenderNode[] => {
  if (isList(child)) return child.flatMap(nodes)
  return typeof child === 'string' || (typeof child === 'object' && child !== null) ? [child] : []
}

/** A stand-in for the surface's table: records the props it was handed. */
const table: DrawTable = {
  Box: ({ children, ...props }) => ({
    type: 'Box',
    props: scalars(props),
    children: nodes(children),
  }),
  Text: ({ children, ...props }) => ({
    type: 'Text',
    props: scalars(props),
    children: nodes(children),
  }),
  Code: props => ({ type: 'Code', props }),
}

/** A row as this mod draws it. `wrap` is the only prop it may carry. */
const row = (text: string) => ({ type: 'Text', props: { wrap: 'truncate-end' }, children: [text] })

const column = (...children: object[]) => ({
  type: 'Box',
  props: { flexDirection: 'column' },
  children,
})

/** The props the Code constructor receives for a fence without a language. */
const codeProps = (source: string): object => {
  let seen: object = {}
  const Code: DrawTable['Code'] = props => {
    seen = props
    return table.Code(props)
  }
  treeOf([{ kind: 'code', source }], { ...table, Code })
  return seen
}

describe('render-tree', () => {
  test('each text line is a truncating Text in a column Box, with no other prop', () => {
    expect(treeOf([{ kind: 'text', text: 'سلام' }], table)).toEqual(column(row('سلام')))
  })

  test('a blank line draws a space so the row does not collapse', () => {
    expect(treeOf([{ kind: 'text', text: '' }], table)).toEqual(column(row(' ')))
  })

  test('a code block becomes a Code element with its language', () => {
    expect(treeOf([{ kind: 'code', source: 'const a = 1', language: 'ts' }], table)).toEqual(
      column({ type: 'Code', props: { source: 'const a = 1', language: 'ts' } }),
    )
  })

  test('language is absent, not undefined, when the fence had none', () => {
    expect(JSON.stringify(Object.keys(codeProps('raw')))).toBe('["source"]')
  })

  test('a code block at the cap is still a Code element', () => {
    const source = 'x'.repeat(10000)
    expect(treeOf([{ kind: 'code', source }], table)).toEqual(
      column({ type: 'Code', props: { source } }),
    )
  })

  test('an over-long code block falls back to plain rows, blank ones included', () => {
    const long = 'x'.repeat(10000)
    expect(treeOf([{ kind: 'code', source: long + '\n\ny' }], table)).toEqual(
      column(row(long), row(' '), row('y')),
    )
  })

  const lines: RenderLine[] = [
    { kind: 'text', text: 'alpha' },
    { kind: 'text', text: 'beta' },
  ]

  test('a gutter marks the first line and indents the rest', () => {
    expect(treeOf(lines, table, { first: 'B ', rest: '  ', side: 'left' })).toEqual(
      column(row('B alpha'), row('  beta')),
    )
  })

  test('a right-side gutter puts the marker at the end of the line', () => {
    expect(treeOf(lines, table, { first: ' B', rest: '  ', side: 'right' })).toEqual(
      column(row('alpha B'), row('beta  ')),
    )
  })
})
