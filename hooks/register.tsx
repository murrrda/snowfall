import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'
import { START } from './start.js'
import { STILL } from './still.js'

const { theme, problems } = makeColors({
  label: 'Snowfall',
  only: 'light',
  roles: { accent: '#c2603f', danger: '#b8324a', success: '#2f7d62', warning: '#a86a12', pro: '#5b62b5' },
  light: {
    gray: {
      anchors: {
        'surface-0': '#eaf1f7',
        'surface-1': '#f3f7fb',
        'surface-2': '#fafcfe',
        'text-primary': '#17222e',
        'text-secondary': '#334352',
        'text-muted': '#4a5a69',
      },
    },
  },
})

const LOOK: ThemeSetArgs = {
  colors: theme,
  overrideColorScheme: 'light',
  backdrop: { scene: 'snowfall', glass: { blur: 14, tint: '#f6fafd', opacity: 0.66 } },
}

export const register: Register = on => {
  // The creature jogs while Claude works and waves while Claude waits for an answer.
  // A reload raises a busy or waiting state again, so this needs no store.
  let status = 'idle'

  on('session.state', ($, e, next) => {
    status = e.status
    $.ui.invalidate('ui.render')

    return next(e)
  })

  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))

    if (unpainted !== undefined) {
      $.ui.toast(unpainted)
    }
    // Its answer says whether anything draws it yet. At the start of a session nothing does,
    // and the terminal never will, so there is nothing to tell the person.
    await $.theme.set(LOOK)

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') {
      return next(e)
    }

    if (e.props.plugin !== 'snowfall') {
      return next(e)
    }

    const { Shader, Svg } = $.ui.resolve(e)

    return (
      <Shader
        module="./snow.ts"
        values={{ busy: status === 'busy' ? 1 : 0, waiting: status === 'waiting' ? 1 : 0 }}
      >
        {e.surface === 'desktop' ? (
          // Shows until the shader rises in over the same sky and snow, and is all that a desktop without it gets.
          <Svg source={START} alt="Quiet snow under a pale winter sky" />
        ) : (
          <Svg source={STILL} alt="Snow falling on Claude Code's mascot, in a scarf, beside a small snow copy of itself" isInteractive />
        )}
      </Shader>
    )
  })
}
