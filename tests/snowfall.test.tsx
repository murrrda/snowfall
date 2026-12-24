import { expect, test } from 'claude-code/testing'

const BACKDROP = {
  plugin: 'snowfall',
  component: 'Backdrop',
  requestId: 'backdrop',
} as const
const PROPS = { scene: 'snowfall', plugin: 'snowfall', glass: false } as const

test('the snow draws on desktop and mobile, with the still picture under it', async $ => {
  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BACKDROP, surface, props: PROPS })
    expect(await ui.find({ type: 'Shader' })).toBeDefined()
    expect(await ui.find({ type: 'Svg' })).toBeDefined()
    await ui.unmount()
  }
})

test('the session starts in the light snowy theme', async ($, on) => {
  const looks: unknown[] = []
  on('theme.set', (_, e) => {
    looks.push(e)

    return { value: { isDrawn: true, requestId: 'theme' } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(looks.length).toBe(1)
  expect(looks[0]).toMatchObject({ overrideColorScheme: 'light', backdrop: { scene: 'snowfall' } })
})

test('the creature is told when Claude works, waits and rests', async ($, on) => {
  on('session.state', (_, e) => ({ status: e.status }))
  const ui = await $.ui.mount({ ...BACKDROP, surface: 'desktop', props: PROPS })
  const mood = async () => (await ui.find({ type: 'Shader' }))?.props.values

  expect(await mood()).toEqual({ busy: 0, waiting: 0 })
  await $.session.state({ status: 'busy' })
  expect(await mood()).toEqual({ busy: 1, waiting: 0 })
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await mood()).toEqual({ busy: 0, waiting: 1 })
  await $.session.state({ status: 'idle' })
  expect(await mood()).toEqual({ busy: 0, waiting: 0 })
  await ui.unmount()
})
