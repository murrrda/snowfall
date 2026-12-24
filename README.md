# Snowfall

A light winter look for the [Claude Code](https://claude.com/claude-code) desktop app: snow
dunes, falling flakes and pines behind the conversation, all made of particles, with Claude
Code's mascot in a scarf and the small copy of himself he built from snow.

![A drag through the sky and the snow, three clicks on the mascot, then a short piece of work](media/snowfall.webp)

The same film as [MP4](media/snowfall.mp4). The pictures here are renders of the scene, not
screenshots of the app, where the conversation sits in front of it.

![The whole scene while Claude works](media/scene.jpg)

He reacts to what happens in the session:

- while Claude works he jogs on the spot, and bits of code (`>` `<` `+` `/` `_`) rise off his head
- when Claude needs an answer from you he turns to you and waves
- when a job is done he leaps and throws a handful of signs
- click him, or near him, and he bounces; hold the pointer over him and he looks at it

Dragging the mouse leaves a trail of ice glitter in the sky and a small ridge in the snow.

| Clicked | Dragging the mouse |
| --- | --- |
| ![The mascot in the air, eyes shut with joy, throwing signs made of particles](media/click.jpg) | ![A ribbon of ice glitter behind the cursor](media/trail.jpg) |

## Install

In the desktop app, in a local session:

1. Click **+** next to the prompt box, then **Plugins** > **Manage plugins**. If you have no
   plugins yet, the menu shows **Add plugins** instead: click that.
2. On the Plugins page, click the **Add** button (**Add plugin** in some versions), then
   **Add marketplace**.
3. If it asks where from, choose **Add from a repository**. Enter `murrrda/snowfall` and click
   **Sync**.
4. Find **snowfall** on the Plugins page and add it.
5. Start a new session. The theme is applied when a session starts.

The commands below need [Git](https://git-scm.com/downloads) installed.

At the prompt of a terminal session:

```
/plugin install snowfall --marketplace murrrda/snowfall
```

From a shell:

```
claude plugin install snowfall --marketplace murrrda/snowfall
```

The terminal and the editors draw no themes, so there it changes nothing. Mobile shows a still
picture. With reduced motion, or without a GPU, the desktop app shows the empty landscape alone.

## What is in it

- `hooks/register.tsx`: sets the colours and the backdrop, and tells the scene whether Claude is
  working, waiting or done
- `hooks/snow.ts`: the scene, a GPU shader in Claude Code's own shader language
- `hooks/start.ts`, `hooks/still.ts`: the pictures shown before the shader is ready, and on mobile
- `hooks/make-colors.js`: Claude Code's own helper that turns a few colours into a whole theme

Check a change with `claude plugin validate .` and `claude plugin test .`.

## License

MIT, see `LICENSE`. It does not cover `hooks/make-colors.js` and `hooks/make-colors.d.ts`, which
come with Claude Code and belong to Anthropic, nor Claude Code's mascot, which the scene draws.
This is a fan-made theme, not an Anthropic product.
