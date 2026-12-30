// The engine adapter over a fake engine, so its coverage can be measured. The same module runs
// under the real engine in tests/hook-assistant.test.ts.
import { describe, expect, test, vi } from 'vitest'

import { register } from '../hooks/register'

type Run = { exitCode: number; stdout: string; stderr: string }
type Row = { type: string; children?: unknown; source?: string }
type Event = {
  surface: string
  component: string
  viewport?: { columns: number; rows: number }
  props: Record<string, unknown>
}
type Next = (e: Event) => unknown
type Engine = {
  process: { run: (argv: string[], init: { stdin?: string }) => Promise<Run> }
  ui: { log: (message: string) => void; resolve: (e: Event) => unknown }
}
type Hook = ($: Engine, e: Event, next: Next) => Promise<unknown>

const PERSIAN = 'سلام دنیا'
const BULLET = String.fromCodePoint(0x23fa)
const reverse = (s: string): string => Array.from(s).toReversed().join('')
const ok = (stdout = ''): Run => ({ exitCode: 0, stdout, stderr: '' })

/** Reverses each line, as a stand-in for fribidi. */
const shapes = async (_argv: string[], init: { stdin?: string }): Promise<Run> =>
  ok((init.stdin ?? '').split('\n').map(reverse).join('\n'))

const element =
  (type: string) =>
  (props: Record<string, unknown>): Row => ({ type, ...props })

/** Loads the plugin and answers renders the way the engine does, `.catch` included. */
const load = (options: Record<string, unknown> = {}, run: Engine['process']['run'] = shapes) => {
  const hooks = new Map<string, { hook: Hook; recover: Hook }>()
  const on = (_event: string, matcher: { component: string }, hook: Hook) => ({
    catch: (recover: Hook) => hooks.set(matcher.component, { hook, recover }),
  })
  Reflect.apply(register, undefined, [on, options])

  const calls = vi.fn(run)
  const log = vi.fn<Engine['ui']['log']>()
  const table = { Box: element('Box'), Text: element('Text'), Code: element('Code') }
  const $: Engine = { process: { run: calls }, ui: { log, resolve: () => table } }
  const next = vi.fn<Next>(e => ({ engine: e }))

  const render = async (
    component: string,
    props: Record<string, unknown>,
    at: Partial<Event> = {},
  ): Promise<unknown> => {
    const e = { surface: 'terminal', component, viewport: { columns: 40, rows: 20 }, props, ...at }
    const found = hooks.get(component)
    if (!found) throw new Error('no hook for ' + component)
    return found.hook($, e, next).catch(() => found.recover($, e, next))
  }

  return { render, calls, log, next }
}

/** The one line of a drawn tree. */
const lineOf = (text: string) => ({
  type: 'Box',
  flexDirection: 'column',
  children: [{ type: 'Text', wrap: 'truncate-end', children: [text] }],
})

const engineRow = (props: Record<string, unknown>) => ({
  engine: expect.objectContaining({ props }) as unknown,
})

describe('assistant message', () => {
  test('a reply is right-aligned with the bullet on the right', async () => {
    const { render } = load()
    // 40 columns, less the margin of 4 and the 2-cell gutter.
    const row = ' '.repeat(34 - 9) + reverse(PERSIAN)
    expect(await render('AssistantMessage', { text: PERSIAN, isFirstOfReply: true })).toEqual(
      lineOf(row + ' ' + BULLET),
    )
    expect(await render('AssistantMessage', { text: PERSIAN, isFirstOfReply: false })).toEqual(
      lineOf(row + '  '),
    )
  })

  test('left alignment puts the bullet on the left, right alignment on the right', async () => {
    const props = { text: PERSIAN, isFirstOfReply: true }
    expect(await load({ alignment: 'left' }).render('AssistantMessage', props)).toEqual(
      lineOf(BULLET + ' ' + reverse(PERSIAN)),
    )
    expect(await load({ alignment: 'right' }).render('AssistantMessage', props)).toEqual(
      lineOf(' '.repeat(25) + reverse(PERSIAN) + ' ' + BULLET),
    )
  })

  test('an auto-aligned reply that opens in Latin keeps the bullet on the left', async () => {
    const text = 'API ' + PERSIAN
    expect(await load().render('AssistantMessage', { text, isFirstOfReply: true })).toEqual(
      lineOf(BULLET + ' ' + reverse(text)),
    )
  })

  test('an empty bullet setting draws no gutter', async () => {
    const { render } = load({ replyBullet: '', alignment: 'left' })
    expect(await render('AssistantMessage', { text: PERSIAN, isFirstOfReply: true })).toEqual(
      lineOf(reverse(PERSIAN)),
    )
  })

  test('a redraw at the same width comes from the cache', async () => {
    const { render, calls } = load()
    const props = { text: PERSIAN, isFirstOfReply: true }
    const first = await render('AssistantMessage', props)
    expect(await render('AssistantMessage', props)).toEqual(first)
    // One probe and one shaping call.
    expect(calls).toHaveBeenCalledTimes(2)
  })

  test('Latin text, other surfaces and unmeasured viewports keep the engine row', async () => {
    const { render, calls } = load()
    const latin = { text: 'the API returns JSON', isFirstOfReply: true }
    expect(await render('AssistantMessage', latin)).toEqual(engineRow(latin))
    expect(calls).toHaveBeenCalledTimes(1)
    const persian = { text: PERSIAN, isFirstOfReply: true }
    for (const at of [{ surface: 'desktop' }, { viewport: undefined }]) {
      expect(await render('AssistantMessage', persian, at)).toEqual(engineRow(persian))
    }
    expect(calls).toHaveBeenCalledTimes(1)
  })
})

describe('user message', () => {
  test('the engine draws the shaped text and a redraw is cached', async () => {
    const { render, calls, next } = load({ alignment: 'left' })
    const props = { text: PERSIAN, origin: 'composer' }
    const shaped = { text: reverse(PERSIAN), origin: 'composer' }
    expect(await render('UserMessage', props)).toEqual(engineRow(shaped))
    expect(await render('UserMessage', props)).toEqual(engineRow(shaped))
    expect(calls).toHaveBeenCalledTimes(2)
    expect(next).toHaveBeenCalledTimes(2)
  })

  test('code blocks are handed back as their source', async () => {
    const { render } = load({ alignment: 'left' })
    const text = PERSIAN + '\n```ts\nconst a = 1\n```'
    expect(await render('UserMessage', { text })).toEqual(
      engineRow({ text: reverse(PERSIAN) + '\nconst a = 1' }),
    )
  })

  test('Latin text and other surfaces reach the engine as they came', async () => {
    const { render, next } = load()
    await render('UserMessage', { text: 'hello' })
    await render('UserMessage', { text: PERSIAN }, { surface: 'desktop' })
    await render('UserMessage', { text: PERSIAN }, { viewport: undefined })
    expect(next.mock.calls.map(([e]) => e.props['text'])).toEqual(['hello', PERSIAN, PERSIAN])
  })
})

describe('command output and tool results', () => {
  test('command output is shaped as plain text, with markdown left alone', async () => {
    const { render } = load({ alignment: 'left' })
    const text = '- ' + PERSIAN
    expect(await render('CommandOutput', { text })).toEqual(lineOf(reverse(text)))
  })

  test('Bash output is shaped', async () => {
    const { render } = load({ alignment: 'left' })
    const props = { tool: 'Bash', output: { stdout: PERSIAN } }
    expect(await render('ToolResult', props)).toEqual(lineOf(reverse(PERSIAN)))
    const latin = { tool: 'Bash', output: { stdout: 'total 0' } }
    expect(await render('ToolResult', latin)).toEqual(engineRow(latin))
  })

  test('other tools, persisted output and output without text keep the engine row', async () => {
    const { render, calls } = load()
    for (const props of [
      { tool: 'Read', output: { stdout: PERSIAN } },
      { tool: 'Bash', output: { stdout: PERSIAN, persistedOutputPath: '/tmp/out.txt' } },
      { tool: 'Bash', output: null },
      { tool: 'Bash', output: PERSIAN },
      { tool: 'Bash', output: {} },
      { tool: 'Bash', output: { stdout: 1 } },
    ]) {
      expect(await render('ToolResult', props)).toEqual(engineRow(props))
    }
    expect(calls).not.toHaveBeenCalled()
  })
})

describe('fribidi failures', () => {
  const failing = [
    ['a non-zero exit', { exitCode: 1, stdout: '', stderr: 'boom' }],
    ['a wrong line count', ok('one\ntwo\n')],
  ] as const

  test.each(failing)('%s while shaping falls back in every hook', async (_name, result) => {
    const { render } = load({}, async argv => (argv.includes('--version') ? ok() : result))
    for (const [component, props] of [
      ['AssistantMessage', { text: PERSIAN, isFirstOfReply: true }],
      ['UserMessage', { text: PERSIAN }],
      ['CommandOutput', { text: PERSIAN }],
      ['ToolResult', { tool: 'Bash', output: { stdout: PERSIAN } }],
    ] as const) {
      expect(await render(component, props)).toEqual(engineRow(props))
    }
  })

  test('the first runnable install path is used when the configured one fails', async () => {
    const { render, calls } = load({ alignment: 'left' }, async (argv, init) => {
      if (argv[0] === 'fribidi') throw new Error('ENOENT')
      return shapes(argv, init)
    })
    expect(await render('CommandOutput', { text: PERSIAN })).toEqual(lineOf(reverse(PERSIAN)))
    expect(calls.mock.calls.map(([argv]) => argv[0])).toEqual([
      'fribidi',
      '/opt/homebrew/bin/fribidi',
      '/opt/homebrew/bin/fribidi',
    ])
  })

  test('a configured install path is probed once', async () => {
    const { render, calls } = load({ fribidiPath: '/usr/bin/fribidi' }, async () => {
      throw new Error('ENOENT')
    })
    await render('CommandOutput', { text: PERSIAN })
    expect(calls.mock.calls.map(([argv]) => argv[0])).toEqual([
      '/usr/bin/fribidi',
      '/opt/homebrew/bin/fribidi',
      '/usr/local/bin/fribidi',
      '/opt/local/bin/fribidi',
    ])
  })

  test('three failed probes switch shaping off and say why once', async () => {
    const answers: Record<string, () => Run> = {
      fribidi: () => ({ exitCode: 127, stdout: '', stderr: ' not found \n' }),
      '/opt/homebrew/bin/fribidi': () => ({ exitCode: 2, stdout: '', stderr: '' }),
      '/usr/local/bin/fribidi': () => {
        throw new Error('refused')
      },
    }
    const { render, calls, log } = load({}, async ([path = '']) => {
      const answer = answers[path]
      if (answer) return answer()
      // A host can reject with something that is not an Error.
      return Promise.reject<Run>('timeout')
    })

    await render('AssistantMessage', { text: PERSIAN, isFirstOfReply: true })
    await render('UserMessage', { text: PERSIAN })
    expect(log).not.toHaveBeenCalled()
    await render('UserMessage', { text: PERSIAN })
    expect(calls).toHaveBeenCalledTimes(15)
    expect(log.mock.calls).toEqual([
      [
        'no runnable fribidi after 3 tries: fribidi exited 127: not found; ' +
          '/opt/homebrew/bin/fribidi exited 2; /usr/local/bin/fribidi threw refused; ' +
          '/usr/bin/fribidi threw timeout; /opt/local/bin/fribidi threw timeout',
      ],
    ])

    await render('AssistantMessage', { text: PERSIAN, isFirstOfReply: true })
    await render('UserMessage', { text: PERSIAN })
    expect(calls).toHaveBeenCalledTimes(15)
  })

  test('renders that fail together log once', async () => {
    const { render, log } = load({}, async () => ({ exitCode: 1, stdout: '', stderr: '' }))
    const all = Array.from({ length: 6 }, () => render('CommandOutput', { text: PERSIAN }))
    await Promise.all(all)
    await render('CommandOutput', { text: PERSIAN })
    await render('CommandOutput', { text: PERSIAN })
    expect(log).toHaveBeenCalledTimes(1)
  })
})
