import {
  abs,
  buffer,
  clamp,
  composer,
  cos,
  dt,
  exp,
  floor,
  fract,
  frame,
  max,
  min,
  mix,
  picture,
  pointers,
  pow,
  px,
  range,
  shader,
  shapes,
  sin,
  size,
  smoothstep,
  sqrt,
  table,
  time,
  values,
  vec2,
  vec3,
  vec4,
} from 'claude-code/shader'
import type { Buffer, Spot } from 'claude-code/shader'

// Everything is worked out in plain numbers, lane by lane, so the same file
// also runs in the small preview renderer.

// What Claude is doing, set by register.tsx: the app eases each from 0 to 1 and back.
const mood = values({ busy: [0, 1], waiting: [0, 1] })

const HORIZON = 0.42
const FOCAL = 0.46
const CREATURE_DEPTH = 1.75

const hash = (i: number, seed: number) => fract(sin(fract(i * 0.61803 + seed * 0.317) * 6.2831 + seed) * 43758.5)

// The app shows the Svg first. Every layer rises in over it, so nothing cuts or jumps.
const risen = (c: vec4) => {
  const rise = smoothstep(0, 1.6, time)
  return vec4(c.x * rise, c.y * rise, c.z * rise, c.w * rise)
}
// `cover` is a promise with teeth: the app adds up what the shapes of a draw cover, their
// padding included, and hides the WHOLE draw once it is more than that. So nothing that grows
// with the window is drawn this way (the snow is part of the picture), and each value has
// room to spare at the lowest sharpness the app falls to.
const drawn: typeof shapes = (options, place, paint) => shapes(options, place, s => risen(paint(s)))

// --------------------------------------------------------------- the cursor

// The cursor sheds ice glitter. Each frame notes in one row of this ring how far it came, and
// that frame's glitter lives off the row until the ring comes round to it again.
const RING = 48
// What a row holds, texel by texel.
const WAY = 0 // where the cursor got to (x, y) and where from (z, w)
const PACE = 1 // the row's age (x), the cursor's speed (y, z), a lot drawn for this row (w)
const PRESS = 2 // where a press came down (x, y), if one did (z), and how freely the cursor sheds (w)
const FOLLOWER = 3 // a point that trails half a second behind (x, y), how far the cursor went meanwhile (z)
const shed: Buffer = buffer({ size: [4, RING], float: 32, filter: 'nearest' }, p => {
  const row = frame % RING
  const holds = (what: number) => abs(p.cell.x - what) < 0.5
  if (abs(p.cell.y - row) > 0.5) {
    const kept = shed.at(p.cell)
    return vec4(kept.x + (holds(PACE) ? dt : 0), kept.y, kept.z, kept.w)
  }

  // A press is a pointer of its own on top of the one that moves: only the farthest is followed.
  let path = vec4(0, 0, 0, 0)
  let len = 0
  let press = vec3(0, 0, 0)
  for (const q of pointers) {
    const mx = q.at.x - q.was.x
    const my = q.at.y - q.was.y
    const isFarther = mx * mx + my * my > len * len
    path = isFarther ? vec4(q.at.x, q.at.y, q.was.x, q.was.y) : path
    len = isFarther ? sqrt(mx * mx + my * my) : len
    press = q.down > 0.5 && q.age <= 0 ? vec3(q.at.x, q.at.y, 1) : press
  }

  // Scribbling over one spot would pile up grains and flicker. So a cursor that goes far but
  // stays near its follower sheds less.
  const before = (row + RING - 1) % RING
  const follower = shed.at(vec2(FOLLOWER, before))
  const keep = exp(-dt * 2)
  const isSetOff = follower.z < 5
  const fromX = isSetOff ? path.z : follower.x
  const fromY = isSetOff ? path.w : follower.y
  const x = len > 0 ? mix(path.x, fromX, keep) : follower.x
  const y = len > 0 ? mix(path.y, fromY, keep) : follower.y
  const gone = follower.z * keep + len
  const away = sqrt((path.x - x) * (path.x - x) + (path.y - y) * (path.y - y))
  const free = clamp((1.9 * (away + 25)) / (gone + 50), 0.2, 1)

  // The mouse reports in fits and starts: its speed is evened out over a few frames.
  const last = shed.at(vec2(PACE, before))
  const half = 0.5 / max(dt, 0.008)
  const vx = last.y * 0.5 + (path.x - path.z) * half
  const vy = last.z * 0.5 + (path.y - path.w) * half

  return holds(WAY)
    ? path
    : holds(PACE)
      ? vec4(0, vx, vy, fract(frame * 0.7548777))
      : holds(PRESS)
        ? vec4(press, free)
        : vec4(x, y, gone, 0)
})

// The crest of snow it throws up, narrow and soft: how high (x), which way it went (y, z) and
// how its sides catch the light (w). It settles within a second and a half; at rest there is none.
const wake: Buffer = buffer({ scale: 0.2, float: 16 }, p => {
  const row = frame % RING
  const path = shed.at(vec2(WAY, row))
  const free = shed.at(vec2(PRESS, row)).w
  const mx = path.x - path.z
  const my = path.y - path.w
  const len = sqrt(mx * mx + my * my) + 0.001
  const s = clamp(((p.point.x - path.z) * mx + (p.point.y - path.w) * my) / (len * len), 0, 1)
  const ox = p.point.x - path.z - mx * s
  const oy = p.point.y - path.w - my * s
  const near = exp(-(ox * ox + oy * oy) / 200) * smoothstep(0, 4, len) * free

  const old = wake.sample(p.uv)
  const fade = exp(-dt * 2.6)
  const isHigher = near > old.x * fade
  const toSun = wake.sample(vec2(p.uv.x - 5 / size.x, p.uv.y + 7 / size.y)).x
  const toShade = wake.sample(vec2(p.uv.x + 5 / size.x, p.uv.y - 7 / size.y)).x
  return vec4(
    isHigher ? near : old.x * fade,
    isHigher ? (mx / len) * near : old.y * fade,
    isHigher ? (my / len) * near : old.z * fade,
    toShade - toSun,
  )
})

// ---------------------------------------------------------------- the dunes

const swellingSnow = (x: number, z: number, u: number) => {
  const swell =
    0.2 * sin(x * 0.8 + z * 0.75 + time * 0.1) +
    0.13 * sin(x * 1.55 - z * 0.9 - time * 0.08) +
    0.05 * sin(x * 3.3 + z * 2.1 + time * 0.12)
  // A valley: the snow banks up at the sides and lies low behind the words.
  const side = smoothstep(0.16, 0.52, abs(u - 0.5))
  // Close to the eye a small swell already fills the view, so it is kept low there.
  return (swell * (0.55 + 0.75 * side) + side * (0.34 + 0.1 * z)) * mix(0.35, 1, smoothstep(0.25, 1.3, z))
}

// It stands on the snow right of the message box, as big as that margin allows.
const margin = () => (1 - clamp(composer.z, 0.5, 1)) * size.x
const col = () => clamp(margin() * 0.0235, 3.4, 10.5 * clamp(size.y / 945, 1, 1.4))
const unit = () => col() * 8.5
const centerX = () => size.x - max(margin() * 0.5, unit() * 1.25)
const shown = () => smoothstep(70, 130, margin())
const seat = () => {
  const u = centerX() / size.x
  return swellingSnow(((u - 0.5) * CREATURE_DEPTH * (size.x / size.y)) / FOCAL, CREATURE_DEPTH, u)
}
const groundY = () => (HORIZON - ((1 - seat()) * FOCAL) / CREATURE_DEPTH) * size.y

// The snow is level where the creature stands, so no bank cuts across it.
const duneWith = (x: number, z: number, u: number, floorHeight: number) => {
  const across = ((u - centerX() / size.x) * size.x) / (unit() * 3.2)
  const along = (z - CREATURE_DEPTH + 0.1) / 0.55
  const level = exp(-(across * across + along * along)) * shown()
  return mix(swellingSnow(x, z, u), floorHeight, level)
}
const dune = (x: number, z: number, u: number) => duneWith(x, z, u, seat())

// Where the creature's warmth falls on the snow: 1 at its feet, 0 far off.
const warmth = (sx: number, sy: number) => {
  const ox = (sx - centerX()) / (unit() * 2.6)
  const oy = (sy - groundY() + unit() * 0.1) / unit()
  return exp(-(ox * ox + oy * oy)) * shown() * (0.8 + 0.35 * mood.busy)
}

// A dot in each cell of a grid laid on the snow, worked out pixel by pixel: tens of
// thousands of them for the price of none. `across` and `along` count cells, `wide` and
// `tall` are a cell's size on the screen in points and `lean` how far a step across
// climbs, so a dot stays round on any slope. Answers its cover (x), whiteness (y), chance (z).
const grain = (across: number, along: number, wide: number, tall: number, lean: number, seed: number) => {
  const i = floor(across)
  const j = floor(along)
  const h1 = fract(sin(fract(i * 0.1031 + seed) * 78.233 + fract(j * 0.1137) * 127.1) * 4375.85)
  const h2 = fract(h1 * 57.31 + 0.17)
  const h3 = fract(h1 * 131.7 + 0.61)
  const ox = across - i - 0.2 - 0.6 * h1
  const oy = along - j - 0.2 - 0.6 * h2
  const x = ox * wide
  const y = oy * tall + ox * lean
  const d = sqrt(x * x + y * y)
  // Where the snow is seen edge-on a cell is thin, and its dot shrinks to fit.
  const r = (0.45 + 0.65 * h3) * clamp(abs(tall) / 2.6, 0.3, 1)
  return vec3(smoothstep(r + 0.45, r - 0.3, d), h2, h3)
}

// The snow itself, worked out for the whole window at once, so it fits one of any size: first
// how high it stands on the screen at each place across, for rows from close to far away. Its last
// number is the height the creature stands at, the same everywhere...
const LAND_ACROSS = 256
const LAND_ROWS = 28
const LAND_UP = 256
const LAND_TOP = 0.56 // of the window: no bank reaches higher
const CLOSE = 1 / 0.6
const FAR = 1 / 15
const rowAt = (row: number) => mix(CLOSE, FAR, row / (LAND_ROWS - 1)) // as 1 / depth, which is even on the screen
const acrossAt = (u: number, z: number) => ((u - 0.5) * z * (size.x / size.y)) / FOCAL

const ridges = buffer({ size: [LAND_ACROSS, LAND_ROWS], float: 32, filter: 'nearest' }, p => {
  const u = p.uv.x
  const z = 1 / rowAt(p.cell.y)
  const x = acrossAt(u, z)
  const h = dune(x, z, u)
  const lean = (dune(x + 0.15, z, u) - h) / 0.15
  const away = (dune(x, z + 0.15, u) - h) / 0.15
  return vec4(HORIZON - ((1 - h) * FOCAL) / z, clamp(0.62 + lean * 0.75 - away * 0.35, 0, 1), 0, seat())
})

// ...then which row is seen at each spot, near ones hiding far ones. It answers 1 / depth (x),
// how it is lit (y), whether there is snow at all (z), and how high the snow in front of the
// creature stands there (w).
const land = buffer({ size: [LAND_ACROSS, LAND_UP], float: 16 }, p => {
  const y = p.uv.y * LAND_TOP
  let before = ridges.at(vec2(p.cell.x, 0))
  let top = before.x
  let seen = vec2(CLOSE, before.y)
  let isFound = y <= top
  let front = top
  for (let row = 1; row < LAND_ROWS; row++) {
    const now = ridges.at(vec2(p.cell.x, row))
    if (now.x > top) {
      const part = isFound ? 0 : clamp((y - before.x) / max(now.x - before.x, 0.0001), 0, 1)
      seen = isFound ? seen : vec2(mix(rowAt(row - 1), rowAt(row), part), mix(before.y, now.y, part))
      isFound = isFound || y <= now.x
      top = now.x
    }
    front = rowAt(row) >= 1 / CREATURE_DEPTH ? top : front
    before = now
  }
  return vec4(seen.x, seen.y, clamp(((top - y) / LAND_TOP) * LAND_UP + 0.5, 0, 1), front)
})

// For what stands behind the snow in front of the creature: it hides their feet.
const behindSnow: typeof shapes = (options, place, paint) =>
  drawn(options, place, s => {
    const c = paint(s)
    const front = land.sample(vec2(s.uv.x, 0.5)).w
    const shows = smoothstep(-0.001, 0.001, s.uv.y - front)
    return vec4(c.x * shows, c.y * shows, c.z * shows, c.w * shows)
  })

// The colour of the snow at a spot of the window, dots and all: `seen` is what `land` says there.
const snowAt = (uv: vec2, seen: vec4) => {
  const u = uv.x
  // One step from the table's answer to the exact depth, or the dots would show its cells.
  const about = clamp(seen.x, FAR, CLOSE)
  const z = 1 / about
  const stands = ridges.at(vec2(0, 0)).w
  const h = duneWith(acrossAt(u, z), z, u, stands)
  // How the surface runs on the screen, in points: down it for a point of depth, and across it.
  // Read off the table a step up and a step aside, with the ridges' own jumps kept out.
  const up = land.sample(vec2(u, (uv.y + 0.004) / LAND_TOP)).x
  const aside = land.sample(vec2(u + 0.006, uv.y / LAND_TOP)).x
  const fall = clamp(0.004 / (FOCAL * min(up - seen.x, -0.0008)), -2.5, -0.06)
  const climb = clamp(((seen.x - aside) / 0.006) * FOCAL * fall, -0.8, 0.8) * size.y
  const exact = about + clamp((uv.y - HORIZON + (1 - h) * FOCAL * about) / (FOCAL * fall), -0.05, 0.05)
  const depth = exact * FOCAL * size.y

  const lit = seen.y
  const near = clamp(about, 0, 2.5)
  const glow = warmth(u * size.x, uv.y * size.y)
  const snow = mix(vec3(0.735, 0.825, 0.9), vec3(0.985, 0.985, 0.98), smoothstep(0.15, 0.95, lit))
  const far = mix(snow, vec3(0.95, 0.95, 0.945), smoothstep(3.5, 15, z))
  let c = mix(far, vec3(0.985, 0.84, 0.76), glow * 0.5)

  const quiet = mix(0.42, 1, smoothstep(0.1, 0.36, abs(u - 0.5)))
  for (const layer of range(2)) {
    const cell = 3.6 + layer * 1.5
    const across = ((u - time * 0.003 * (1 + layer * 0.35)) * size.x) / cell
    // Each column is set off from the next, or the dots would stand in rows.
    const g = grain(across, depth / cell + fract(floor(across) * 0.618), cell, fall * cell, (climb * cell) / size.x, 0.53 + layer * 0.37)
    const shade = clamp(lit * 1.1 - 0.12 + (g.y - 0.5) * 0.75, 0, 1)
    const cool = mix(vec3(0.4, 0.56, 0.73), vec3(1, 1, 1), smoothstep(0.36, 0.62, shade))
    const ember = max(smoothstep(0.02, 0.12, glow * 0.62 - g.y), g.z > 0.985 ? 0.8 : 0)
    // The second sheet of dots lies on the near snow alone.
    const sheet = layer < 0.5 ? 1 : smoothstep(0.45, 0.75, near)
    const strength = g.x * mix(0.32, 0.8, clamp(near * 1.3, 0, 1)) * quiet * sheet * (g.z > 0.25 ? 1 : 0)
    c = mix(c, mix(cool, vec3(0.87, 0.46, 0.32), ember), strength)
  }

  // The cursor's crest: white toward the sun, blue in its own shade.
  const crest = wake.sample(uv)
  c = mix(c, vec3(0.5, 0.65, 0.81), clamp(crest.x * 0.3 - crest.w * 0.5, 0, 0.8))
  c = mix(c, vec3(1, 1, 1), clamp(crest.w * 0.9, 0, 0.9))
  return vec4(c, seen.z * smoothstep(15, 9, z))
}

// The particles that ride on it.
const dunes = (from: number, to: number, count: number, cover: number, seed: number, lay: typeof shapes) =>
  lay(
    { count, cover, draw: 'points' },
    i => {
      const h1 = hash(i, seed + 1)
      const h2 = hash(i, seed + 2)
      const h3 = hash(i, seed + 3)
      const depth = fract(i * 0.5698403 + h3 * 0.05)
      const z = 1 / mix(1 / from, 1 / to, depth)
      const u = fract(h1 + (time * 0.0045) / max(z, 0.9)) * 1.04 - 0.02
      const x = ((u - 0.5) * z * (size.x / size.y)) / FOCAL
      const h = dune(x, z, u)
      const slope = (dune(x + 0.12, z, u) - h) / 0.12

      const sx = u * size.x
      let sy = (HORIZON - ((1 - h) * FOCAL) / z) * size.y + h2 * h2 * 7

      // It lifts a little where the cursor went by.
      const stir = wake.sample(vec2(sx / size.x, sy / size.y)).x
      sy += stir * (1 + 4 * h2)

      const near = 1 / z
      const lit = clamp(0.5 + slope * 1.1 + (h3 - 0.5) * 0.7, 0, 1)
      const cool = mix(vec3(0.37, 0.53, 0.7), vec3(1, 1, 1), smoothstep(0.36, 0.66, lit))
      const glow = warmth(sx, sy)
      const ember = max(smoothstep(0.02, 0.1, glow * 0.75 - h3), smoothstep(0.988, 0.995, h2) * 0.8)
      const tint = mix(cool, vec3(0.86, 0.43, 0.29), ember)

      // A few flakes close to the eye go wide and soft.
      const bokeh = smoothstep(0.99, 1, h3) * smoothstep(0.45, 0.9, near)
      const quiet = mix(0.5, 1, smoothstep(0.1, 0.36, abs(u - 0.5)))
      const alpha = mix(0.3, 0.9, clamp(near * 1.4, 0, 1)) * mix(1, 0.35, bokeh) * quiet
      const points = mix(0.95, 2.1, clamp(near * 0.8, 0, 1)) * (0.65 + 0.75 * h2) + bokeh * 14
      return {
        at: vec2((sx / size.x) * 2 - 1, (sy / size.y) * 2 - 1),
        size: clamp(points / px, 1, 48),
        a: vec4(tint, alpha),
        b: vec4(bokeh, 0, 0, 0),
      }
    },
    s => {
      const ox = s.coord.x - 0.5
      const oy = s.coord.y - 0.5
      const d = sqrt(ox * ox + oy * oy) * 2
      const a = smoothstep(1, mix(0.45, 0, s.b.x), d) * s.a.w
      return vec4(s.a.x * a, s.a.y * a, s.a.z * a, a)
    },
  )

const roundSpeck = (s: Spot) => {
  const ox = s.coord.x - 0.5
  const oy = s.coord.y - 0.5
  const a = smoothstep(1, 0.6, sqrt(ox * ox + oy * oy) * 2) * s.a.w
  return vec4(s.a.x * a, s.a.y * a, s.a.z * a, a)
}

// Pines on the far banks, at the sides only: across the window, depth, height in points.
const PINES = table([
  [0.018, 3.1, 150], [0.062, 2.5, 190], [0.105, 3.5, 120], [0.15, 2.9, 145], [0.2, 4, 96],
  [0.79, 4.1, 92], [0.905, 3.3, 128], [0.955, 2.5, 185], [0.99, 3, 150],
])
// How far a tree's own picture reaches to each side and below its foot, in tree heights.
const PINE_WIDE = 0.36
const PINE_DEEP = 0.28
const pines = behindSnow(
  { count: 4, instances: 9, cover: 0.31, draw: 'strip' },
  (i, n) => {
    const tree = PINES.at(n)
    const u = tree.x
    const z = tree.y
    const h = dune(((u - 0.5) * z * (size.x / size.y)) / FOCAL, z, u)
    const foot = (HORIZON - ((1 - h) * FOCAL) / z) * size.y
    const tall = (tree.z * clamp(size.y, 600, 1250)) / 945
    const side = (i % 2) * 2 - 1
    const up = floor(i / 2)
    const height = up * (1.02 + PINE_DEEP) - PINE_DEEP
    // It sways from the foot, which stays where it is.
    const sway = sin(time * 0.7 + u * 40) * height * 4
    const sx = u * size.x + side * tall * PINE_WIDE + sway
    const sy = foot + height * tall
    return {
      at: vec2((sx / size.x) * 2 - 1, (sy / size.y) * 2 - 1),
      a: vec4(side * PINE_WIDE, height, tall, smoothstep(2, 6, z)),
      // Which tree, and which way its shadow leans.
      b: vec4(n, clamp((u - 0.2) * 1.5, -0.6, 0.9), 0, 0),
    }
  },
  s => {
    // The sun stands low behind the hills, so each tree throws a long soft shadow toward us,
    // to the side the sun is not on. That is what sets it on the ground.
    const away = -s.a.y / PINE_DEEP
    const middle = s.b.y * PINE_DEEP * away
    const width = mix(0.21, 0.05, clamp(away, 0, 1))
    const inShade = smoothstep(width + 0.05, width - 0.07, abs(s.a.x - middle)) * smoothstep(-0.1, 0.02, away)
    let a = inShade * smoothstep(1, 0.05, away) * mix(0.38, 0.22, s.a.w)
    let c = vec3(0.47 * a, 0.6 * a, 0.77 * a)
    // Three sheets of particles; each one shows if its own place is on a branch or in the snow.
    for (const layer of range(3)) {
      const cell = (2.5 + layer * 0.7) / s.a.z
      const across = s.a.x / cell + 200 + layer * 0.5
      const along = s.a.y / cell + 200 + layer * 0.3
      const g = grain(across, along, cell * s.a.z, cell * s.a.z, 0, 0.21 * layer + s.b.x * 0.13)
      const px2 = (floor(across) + 0.5 - 200 - layer * 0.5) * cell
      const height = (floor(along) + 0.5 - 200 - layer * 0.3) * cell
      const up = clamp(height, 0, 1)
      // Five skirts, each wider at its hem, drooping at the tips.
      const drop = clamp(up + abs(px2) * 0.35, 0, 1)
      const skirt = fract(drop * 5)
      const wide = (1 - drop) * (1 - 0.52 * skirt) * 0.27 + 0.006
      // Seen a little from above, the lowest skirt ends in a curve.
      const isOn = abs(px2) < wide && height > px2 * px2 * 0.35 ? 1 : 0
      const side = px2 / wide
      const isSnow = g.y < 0.12 + smoothstep(0.5, 0.05, skirt) * 0.2 + smoothstep(0.1, -0.9, side) * 0.32 ? 1 : 0
      const green = mix(vec3(0.17, 0.34, 0.4), vec3(0.4, 0.58, 0.62), clamp(0.45 - side * 0.4 + (g.z - 0.5) * 0.6, 0, 1))
      // Snow has drifted against the foot: a low uneven mound that the lowest branches sink into.
      const slope = 1 - pow(px2 / 0.25, 2)
      const mound = (0.056 + 0.014 * sin(px2 * 34 + s.b.x * 2.3) + 0.009 * sin(px2 * 81 + s.b.x)) * slope
      const isMound = height < mound && height > -0.012 * slope - g.z * 0.022
      const drift = mix(vec3(0.84, 0.905, 0.96), vec3(1, 1, 1), smoothstep(-0.012, 0.03, height + (g.y - 0.5) * 0.04))
      const tone = isMound ? drift : mix(mix(green, vec3(1, 1, 1), isSnow), vec3(0.85, 0.905, 0.945), s.a.w * 0.72)
      const cover = clamp(g.x * 1.3, 0, 1) * (isMound ? 1 : isOn)
      c = mix(c, tone, cover)
      a = mix(a, 1, cover)
    }
    return vec4(c.x, c.y, c.z, a)
  },
)

// Ice catching the sun: slow four-pointed glints, a few at a time.
const glints = drawn(
  { count: 90, cover: 0.05, draw: 'points' },
  i => {
    const h1 = hash(i, 91)
    const h2 = hash(i, 92)
    const z = 1 / mix(1 / 0.6, 1 / 6, h2)
    const x = ((h1 - 0.5) * z * (size.x / size.y)) / FOCAL
    const sy = HORIZON - ((1 - dune(x, z, h1)) * FOCAL) / z
    const wink = pow(max(0, sin(time * 0.55 + h2 * 50)), 14)
    return {
      at: vec2(h1 * 2 - 1, sy * 2 - 1),
      size: clamp(mix(9, 22, clamp(0.7 / z, 0, 1)) / px, 1, 64),
      a: vec4(wink * mix(0.35, 1, smoothstep(0.12, 0.34, abs(h1 - 0.5))), 0, 0, 0),
    }
  },
  s => {
    const x = abs(s.coord.x * 2 - 1)
    const y = abs(s.coord.y * 2 - 1)
    const star = clamp(0.05 / (x * y * 9 + 0.05) - 0.12, 0, 1) * smoothstep(1, 0.15, sqrt(x * x + y * y))
    const a = star * s.a.x
    return vec4(a, a * 0.985, a * 0.95, a)
  },
)

// Snow the wind lifts off the ridges and carries a little way before it settles.
const spindrift = behindSnow(
  { count: 8000, cover: 0.155, draw: 'points' },
  i => {
    const h1 = hash(i, 41)
    const h2 = hash(i, 42)
    const h3 = hash(i, 43)
    const life = fract(h2 + time * (0.03 + 0.03 * h3))
    const z = 1 / mix(1 / 1.8, 1 / 9, h3 * h3 * 0.4 + fract(i * 0.5698403) * 0.6)
    const u = h1 * 1.1 - 0.08 + (life * 0.09) / z
    const x = ((u - 0.5) * z * (size.x / size.y)) / FOCAL
    const h = dune(x, z, u)
    const crest = smoothstep(-0.05, 0.3, h)
    const rise = life * (22 + 80 * h2 * h2) + sin(time * 0.7 + h1 * 40) * 5 * life
    const sx = u * size.x
    const sy = (HORIZON - ((1 - h) * FOCAL) / z) * size.y + rise * mix(0.5, 1.2, clamp(1 / z, 0, 1))
    const quiet = mix(0.3, 1, smoothstep(0.12, 0.36, abs(u - 0.5)))
    const tint = mix(vec3(0.5, 0.64, 0.79), vec3(1, 1, 1), h1 > 0.45 ? 1 : 0)
    const ember = clamp(warmth(sx, sy) * 1.4 - h3 * 0.6, 0, 1)
    return {
      at: vec2((sx / size.x) * 2 - 1, (sy / size.y) * 2 - 1),
      size: clamp(mix(1.1, 2.3, h2 * clamp(1.6 / z, 0, 1)) / px, 1, 12),
      a: vec4(mix(tint, vec3(0.86, 0.45, 0.31), ember), smoothstep(0, 0.12, life) * smoothstep(1, 0.4, life) * (0.65 + 0.35 * mood.busy) * quiet * crest),
    }
  },
  roundSpeck,
)

// -------------------------------------------------------------- the creature

// Claude Code's own mascot, to its proportions, given a little depth. One unit
// is one cell of the terminal drawing across; a half row is ROW of them tall.
const ROW = 1.615
const BODY_X = 6.5
const SCARF_Y = 5.3 * ROW
const SCARF_H = 0.5 * ROW
const BODY_Z = 3
const ARM_Z = 1.4
const LEG_Z = 0.8
const DOTS = 5 // to a cell
const ROWS = 65 // of them up the body, 16 up a limb

// What it remembers from one frame to the next, a row of four numbers for each thing. It
// moves by springs and weight, not by formulas of a pointer's age: a click finds it where
// it is, on the ground or in the air, and pushes. Nothing starts over, so quick clicks add up.
const JUMP = 0 // height in cells, its speed, squash (under 0 pressed flat), its speed
const LOOSE = 1 // how far the snow cap trails behind, its speed, the scarf, its speed
const MIND = 2 // where it looks (x, y), how much it notices the pointer, how glad it is
const WILL = 3 // the speed of a leap it is about to make, how long it has crouched, how long it stays buoyant, how taut the scarf is drawn
const PUFFS = 4 // two puffs of snow: how much of each is left and how strong it was
const CHEERS = 5 // four handfuls of signs: how much of each is left
const PAST = 6 // how fast it sweeps, how busy Claude was, how long it stays glad, the time
const TOUCH = 7 // the lens under the pointer: x, y, strength
const RIPPLE = 8 // where a press struck: x, y, how much of the ripple is left
const recall = (row: number) => memory.at(vec2(row, 0))

const TOSS = 13.2 // cells a second, for a click right on it
const HANG = 4.5 // slower than this it is near the top, and hangs there a moment
const CROUCH = 0.12 // seconds
const PUFF_LIFE = 0.75
const CHEER_LIFE = 1.05
const RIPPLE_LIFE = 0.42

// How it is pulled down: lighter at the top, heavy on the way down. Just tossed in the
// air again it stays light for a moment, so quick clicks carry it up in one smooth climb.
const weight = (speed: number, buoyant: number) => (speed > HANG ? 44 : buoyant > 0 ? 12 : speed > 0 ? 22 : 72)

// The part of its speed that is a real rush: the small nudges of quick clicks shake nothing.
const rush = (speed: number) => speed - clamp(speed, -HANG, HANG)

// How much a damped spring changes its speed in one step.
const pull = (off: number, speed: number, stiff: number, damp: number, step: number) =>
  -(off * stiff * stiff + speed * 2 * damp * stiff) * step

const memory: Buffer = buffer({ size: [9, 1], float: 32, filter: 'nearest' }, p => {
  const row = p.cell.x
  const quick = min(dt, 0.05)

  // The pointer closest to it is the one it looks at. A press is a poke on its first frame.
  const touch = recall(TOUCH)
  let seen = 0
  let look = vec2(0, 0)
  let under = vec2(touch.x, touch.y)
  let near = mood.waiting
  let poke = 0
  let struck = vec2(0, 0)
  for (const q of pointers) {
    const ox = (q.at.x - centerX()) / unit()
    const oy = (q.at.y - groundY()) / unit() - 0.95
    const d2 = ox * ox + oy * oy
    const here = 1 - clamp(q.gone * 3, 0, 1)
    const close = exp(-(d2 * d2) / 3)
    near = max(near, close * here)
    const sight = exp(-d2 / 6) * here
    if (sight > seen) {
      seen = sight
      look = vec2(clamp(ox, -1.3, 1.3) * sight, clamp(oy, -1.3, 1.3) * sight)
      under = vec2(q.at.x, q.at.y)
    }
    if (q.down > 0.5 && q.age <= 0 && close > 0.03) {
      poke = max(poke, close)
      struck = vec2(q.at.x, q.at.y)
    }
  }
  const isPoked = poke > 0

  // Now and then it hops for the fun of it, and once whenever Claude starts or finishes.
  // A question to you in the middle of a job is still the same job, and one cheer ends before the next.
  const working = min(mood.busy + mood.waiting, 1)
  const past = recall(PAST)
  const isNew = past.w <= 0
  const worked = isNew ? working : past.y
  const before = isNew ? time : past.w
  const strikes = (at: number) => mood.busy < 0.5 && floor((time - at) / 19) > floor((before - at) / 19)
  const isSmallHop = strikes(11)
  const isBigHop = strikes(12.9)
  const isWorkTurn = past.z < 0.2 && ((working > 0.05 && worked <= 0.05) || (working < 0.95 && worked >= 0.95))

  const jump = recall(JUMP)
  let height = jump.x
  let speed = jump.y
  let squash = jump.z
  let squashSpeed = jump.w
  const will = recall(WILL)
  const isDone = isWorkTurn && worked > 0.5
  let leap = isDone || isBigHop ? 12 : isWorkTurn || isSmallHop ? 8.5 : will.x
  let crouch = will.y
  let buoyant = will.z

  // A click tosses it up at once, and again from wherever it is: quick ones carry it higher
  // step by step, less and less, so it neither shakes on the spot nor leaves the picture.
  const isUp = height > 0
  let hit = 0
  if (isPoked) {
    const toss = isUp ? mix(4.6, 0.6, clamp(height / 6, 0, 1)) : TOSS * mix(0.6, 1, smoothstep(0, 0.6, poke))
    speed = max(speed, toss)
    height = max(height, 0.001)
    buoyant = isUp ? 0.7 : 0
    hit = isUp ? 0 : 0.45
    leap = 0
  }

  const step = quick / 2
  for (const _ of range(2)) {
    const isStanding = height <= 0
    crouch = isStanding && leap > 0 ? crouch + step : 0
    speed = isStanding ? 0 : speed - weight(speed, buoyant) * step
    buoyant = max(buoyant - step, 0)
    if (crouch >= CROUCH) {
      speed = leap
      hit = 0.45
      leap = 0
    }

    height += speed * step
    if (height <= 0 && speed < 0) {
      squashSpeed += speed * 0.42
      hit = min(-speed / 20, 1.2)
      speed = 0
    }
    height = max(height, 0)

    // Pressed down to leap, drawn long by its own speed.
    const target = leap > 0 && isStanding ? -0.06 : min(abs(rush(speed)) * 0.007, 0.09)
    squashSpeed += pull(squash - target, squashSpeed, 20, 0.6, step)
    squash = clamp(squash + squashSpeed * step, -0.18, 0.12)
  }

  const ease = 1 - exp(-dt * 8)
  const gladFor = isPoked ? 1.3 : isWorkTurn || isBigHop ? 1.6 : max(past.z - dt, 0)

  if (row < JUMP + 0.5) {
    return vec4(height, speed, squash, squashSpeed)
  }
  if (row < LOOSE + 0.5) {
    const loose = recall(LOOSE)
    const cap = loose.y + pull(loose.x - clamp(-rush(speed) * 0.08, -0.5, 1.1), loose.y, 13, 0.6, quick)
    const scarf = loose.w + pull(loose.z - clamp(-rush(speed) * 0.13, -1.4, 1.6), loose.w, 8, 0.5, quick)
    return vec4(loose.x + cap * quick, cap, loose.z + scarf * quick, scarf)
  }
  if (row < MIND + 0.5) {
    const mind = recall(MIND)
    const glad = mix(mind.w, smoothstep(0, 0.1, gladFor), 1 - exp(-dt * 22))
    return vec4(mix(mind.x, look.x, ease), mix(mind.y, look.y, ease), mix(mind.z, near, ease), glad)
  }
  if (row < WILL + 0.5) {
    return vec4(leap, crouch, buoyant, mix(will.w, past.x, 1 - exp(-dt * 9)))
  }
  // A new puff or handful takes the place of the oldest, so those in flight finish theirs.
  if (row < PUFFS + 0.5) {
    const puffs = recall(PUFFS)
    const fade = dt / PUFF_LIFE
    const isFirst = hit > 0.2 && puffs.x <= puffs.z
    const isSecond = hit > 0.2 && puffs.x > puffs.z
    return vec4(
      isFirst ? 1 : max(puffs.x - fade, 0),
      isFirst ? hit : puffs.y,
      isSecond ? 1 : max(puffs.z - fade, 0),
      isSecond ? hit : puffs.w,
    )
  }
  if (row < CHEERS + 0.5) {
    const cheers = recall(CHEERS)
    const fade = dt / CHEER_LIFE
    // Quick clicks throw the next handful only once the last has spread, or they fly into each other.
    const newest = max(max(cheers.x, cheers.y), max(cheers.z, cheers.w))
    const oldest = isDone || (isPoked && newest < 0.55) ? min(min(cheers.x, cheers.y), min(cheers.z, cheers.w)) : -1
    const slot = cheers.x <= oldest ? 0 : cheers.y <= oldest ? 1 : cheers.z <= oldest ? 2 : cheers.w <= oldest ? 3 : 4
    return vec4(
      slot === 0 ? 1 : max(cheers.x - fade, 0),
      slot === 1 ? 1 : max(cheers.y - fade, 0),
      slot === 2 ? 1 : max(cheers.z - fade, 0),
      slot === 3 ? 1 : max(cheers.w - fade, 0),
    )
  }
  if (row < PAST + 0.5) {
    // One hop alone can keep more of its grain than many clicks in a row.
    const sweep = smoothstep(0.3, 2.5, abs(speed) + abs(squashSpeed) * 4) * (buoyant > 0 ? 1 : 0.82)
    return vec4(max(mix(past.x, sweep, 1 - exp(-dt * 16)), past.x * exp(-dt * 2.5)), working, gladFor, time)
  }
  if (row < TOUCH + 0.5) {
    // It glides after the pointer, but begins where a new one comes.
    const glide = touch.z < 0.02 ? 1 : 1 - exp(-dt * 15)
    return vec4(mix(touch.x, under.x, glide), mix(touch.y, under.y, glide), mix(touch.z, seen > 0.01 ? 1 : 0, ease), 0)
  }
  const ripple = recall(RIPPLE)
  return isPoked && !isUp ? vec4(struck.x, struck.y, 1, 0) : vec4(ripple.x, ripple.y, max(ripple.z - dt / RIPPLE_LIFE, 0), 0)
})

// How it holds itself right now, for every part of it to follow.
const pose = () => {
  const jump = recall(JUMP)
  const loose = recall(LOOSE)
  const mind = recall(MIND)
  return {
    height: jump.x,
    squash: jump.z,
    cap: loose.x,
    scarf: loose.z,
    lookX: mind.x,
    lookY: mind.y,
    near: mind.z,
    glad: mind.w,
    // The body rides on its legs: it bobs, and sinks between them in a crouch.
    ride: 0.14 * sin(time * 1.4) + mood.busy * 0.2 * sin(time * 4.5) + min(jump.z, 0) * 2.5,
    // Texture that sweeps past fast would flicker, so it goes softer then, never away.
    calm: 1 - recall(PAST).x,
  }
}
type Pose = ReturnType<typeof pose>

// It looks at the chat, sometimes turns to its snow twin, and faces you when it needs you.
const yawFor = (him: Pose) => {
  const beat = fract(time / 23)
  const twin = smoothstep(0.5, 0.54, beat) * smoothstep(0.72, 0.68, beat)
  return mix(-0.2 + 0.08 * sin(time * 0.35) - 0.2 * twin, 0.04, mood.waiting) + him.lookX * 0.4
}
const pitchFor = (him: Pose) => 0.17 - him.lookY * 0.09

// The arms rest level, wave when someone comes close, and go up when it is glad.
const armLift = (side: number, him: Pose) =>
  0.12 * sin(time * 1.1 + side) +
  mood.busy * 0.5 * sin(time * 4.5 + side * 1.57) +
  him.near * (0.7 + 0.75 * sin(time * 5.2 + side * 1.57)) * (1 - him.glad) +
  him.glad * 2.2 +
  him.cap * 0.6

// Turned about the upright axis, then tipped a little toward the eye.
const turned = (x: number, y: number, z: number, yaw: number, pitch: number) => {
  const depth = z * cos(yaw) - x * sin(yaw)
  return vec3(x * cos(yaw) + z * sin(yaw), y * cos(pitch) - depth * sin(pitch), depth)
}

// The same spot on the body's front, for a place on the screen: is it covered by it?
const isBehindFront = (at: vec3, yaw: number, pitch: number, ride: number) => {
  const x = (at.x - BODY_Z * sin(yaw)) / cos(yaw)
  const depth = BODY_Z * cos(yaw) - x * sin(yaw)
  const y = (at.y + depth * sin(pitch)) / cos(pitch) - ride
  const isScarf = abs(x) < BODY_X + 0.5 && abs(y - SCARF_Y) < SCARF_H + 0.15
  return isScarf || (abs(x) < BODY_X && y > 2 * ROW && y < 10 * ROW)
}

// While Claude works it jogs on the spot, one pair of legs and then the other. In the air
// it tucks them up, kicking a little, so a low hop clears the snow by a lot.
const legLift = (slot: number, him: Pose) => {
  const phase = slot % 2 < 0.5 ? 0 : 3.1416
  const tuck = smoothstep(0.4, 1.8, him.height) * (0.85 + 0.2 * sin(time * 8 + phase))
  return mood.busy * 0.95 * max(0, sin(time * 4.5 + phase)) + tuck
}

// The six limbs, far arm first and near arm last: middle x and y, half width, half depth.
const limb = (slot: number, yaw: number, him: Pose) => {
  const nearSide = yaw < 0 ? 1 : -1
  const isArm = slot < 0.5 || slot > 4.5
  const side = slot < 0.5 ? -nearSide : nearSide
  const legX = slot < 1.5 ? -6 : slot < 2.5 ? -4 : slot < 3.5 ? 4 : 6
  return isArm
    ? vec4(side * 7.5, 5 * ROW + armLift(side, him) + him.ride, 1, ARM_Z)
    : vec4(legX, ROW + legLift(slot, him), 0.5, LEG_Z)
}

// How far the snow on its head hangs down the front, in cells.
const snowEdge = (x: number) =>
  0.75 + 0.42 * sin(x * 0.85 + 0.5) + 0.28 * sin(x * 1.9 + 2) + 0.12 * sin(x * 4.7)

const onScreen = (sx: number, sy: number) => vec2((sx / size.x) * 2 - 1, (sy / size.y) * 2 - 1)

// From its own cells to a place on the screen, in points: pressed flat and wide, or drawn
// long, from the feet up, and as high as it has jumped.
const breadth = (him: Pose) => 1 - min(him.squash, 0) * 0.6
const stand = (at: vec3, him: Pose) =>
  vec2(centerX() + at.x * breadth(him) * col(), groundY() + (at.y * (1 + him.squash) + him.height) * col())

// Its solid faces: eight blocks from the far arm to the near one, the scarf just before
// the near arm, each a side, a top and a front. The last of a says which: arm 0, body 1, leg 2, scarf 3.
const blockFace = (i: number, face: number, him: Pose, yaw: number, pitch: number) => {
  const block = floor(face / 3)
  const kind = face - block * 3
  const isBody = block > 4.5 && block < 5.5
  const isScarf = block > 5.5 && block < 6.5
  const l = limb(block > 6.5 ? 5 : min(block, 5), yaw, him)
  const isMiddle = isBody || isScarf
  const hx = isBody ? BODY_X : isScarf ? BODY_X + 0.22 : l.z
  const hy = isBody ? 4 * ROW : isScarf ? SCARF_H : ROW
  const hz = isBody ? BODY_Z : isScarf ? BODY_Z + 0.22 : l.w
  const cx = isMiddle ? 0 : l.x
  const cy = isBody ? 6 * ROW + him.ride : isScarf ? SCARF_Y + him.ride : l.y

  const u = (i % 2) * 2 - 1
  const v = floor(i / 2) * 2 - 1
  const isFront = kind > 1.5
  const isSide = kind < 0.5
  const x = isSide ? (yaw < 0 ? hx : -hx) : u * hx
  const y = isFront || isSide ? v * hy : hy
  const z = isFront ? hz : isSide ? u * hz : v * hz
  return {
    at: turned(cx + x, cy + y, z, yaw, pitch),
    a: vec4(isSide ? z : x, isFront || isSide ? y : z, kind, isBody ? 1 : isScarf ? 3 : block > 0.5 && block < 4.5 ? 2 : 0),
    b: vec4(isSide ? hz : hx, isFront || isSide ? hy : hz, 0, 0),
    // The scarf is a ring: it has no top of its own.
    hide: isScarf && !isFront && !isSide,
  }
}

// Knitted: rows of small stitches with a pale stripe through the middle.
const knit = (x: number, y: number, deep: vec3, pale: vec3, calm: number) => {
  const stitch = abs(fract(x * 2.2) - 0.5)
  const row = fract(y * 2.6 + stitch * 0.9)
  const stripe = smoothstep(0.2, 0.14, abs(fract(x / 3.1) - 0.5))
  const base = mix(deep, pale, stripe)
  const lines = smoothstep(0.3, 0, row) * 0.35 + smoothstep(0.12, 0, stitch) * 0.12
  // Dark on the pale stripes, the stitches would flicker when they sweep past.
  return mix(base, vec3(0.1, 0.18, 0.26), lines * mix(1, mix(0.12, 1, calm), stripe))
}

// Its front is laid in tiles, a terminal cell across and half a row tall: each a little
// lighter or darker than the next, bright along the top and left, dark below and right.
// What sweeps past fast flickers if it differs much in lightness, so then the seams go a
// little softer and the tiles differ in hue instead, rosy next to golden: the pattern
// stays whole. Answers lightness (x) and hue (y).
const tiles = (x: number, y: number, calm: number) => {
  const cx = x + BODY_X
  const cy = y / (ROW / 2)
  const tone = fract(sin(floor(cx) * 12.99 + floor(cy) * 78.23) * 437.58) - 0.5
  const fx = fract(cx)
  const fy = fract(cy)
  const light = max(smoothstep(0.76, 0.86, fy), smoothstep(0.2, 0.12, fx))
  const dark = max(smoothstep(0.2, 0.1, fy), smoothstep(0.84, 0.92, fx))
  const seam = light * 0.18 - dark * 0.2
  return vec2(tone * mix(0.15, 0.5, calm) + seam * mix(0.55, 1, calm), tone * (1 - calm))
}

// Rosier or more golden, just as bright.
const tinted = (c: vec3, hue: number) => vec3(c.x + hue * 0.08, c.y - hue * 0.045, c.z + hue * 0.045)

const BADGE_X = -2.4
const BADGE_Y = 3.3 * ROW

// Where the arrow of the prompt on its belly is pressed into the clay: 1 inside. The specks
// of `faceSpeck` lie in it.
const badge = (x: number, y: number) => {
  const by = abs(y - BADGE_Y)
  const arrow = abs(by + (x - BADGE_X) * 0.95 + 0.35) + max(0, by - 1.05) * 3
  return smoothstep(0.42, 0.3, arrow)
}

// 1 with its eyes open, near 0 in a blink.
const eyesOpen = () => {
  const beat = fract(time * 0.17)
  return 1 - 0.92 * smoothstep(0.955, 0.97, beat) * smoothstep(1, 0.985, beat)
}

// Two slots for eyes: they follow the pointer, blink now and then, and shut into two glad
// arches when it is played with. Under 0 is inside one.
const eyeAt = (x: number, y: number, him: Pose) => {
  const ox = abs(abs(x - him.lookX * 0.42) - 4)
  const oy = y - 7 * ROW - him.lookY * 0.35 - him.glad * (0.5 - ox * 1.25)
  return max(ox - mix(0.5, 1, him.glad), abs(oy) - mix(ROW * eyesOpen(), 0.36, him.glad))
}

// A warm blush under each eye.
const blush = (x: number, y: number) => {
  const ox = (abs(x) - 5.35) / 0.8
  const oy = (y - 6.25 * ROW) / 0.62
  return smoothstep(1.1, 0.5, sqrt(ox * ox + oy * oy))
}

// `h` is a speck's own chance: a lighter or darker grain, and in fast motion a rosier or more golden one.
const clayTone = (shade: number, h: number, calm: number) =>
  tinted(
    mix(vec3(0.68, 0.32, 0.22), vec3(0.985, 0.68, 0.535), clamp(shade + (h - 0.5) * 0.4 * mix(0.2, 1, calm), 0, 1)),
    (h - 0.5) * 0.8 * (1 - calm),
  )
// All of it at one spot of the front: the clay, then what lies on it.
const frontTone = (shade: number, x: number, y: number, h: number, calm: number) => {
  const relief = tiles(x, y, calm)
  // Darker close under the scarf and the snow, where little light gets in.
  const under = smoothstep(1.1, 0, SCARF_Y - SCARF_H - y) * (y < SCARF_Y ? 1 : 0) * 0.3
  const hood = smoothstep(1.3, 0.2, 10 * ROW - y - snowEdge(x)) * 0.32
  const clay = tinted(clayTone(shade + relief.x * 0.8 - under - hood, h, calm), relief.y)
  const cheeks = mix(clay, vec3(0.93, 0.36, 0.3), blush(x, y) * 0.6)
  const frost = h > 0.965 ? mix(0.12, 0.75, calm) : 0
  return mix(mix(cheeks, vec3(1, 1, 1), frost), vec3(0.95, 0.76, 0.64), badge(x, y) * 0.6)
}

const creatureFill = behindSnow(
  { count: 4, instances: 24, cover: 0.08, draw: 'strip' },
  (i, face) => {
    const him = pose()
    const f = blockFace(i, face, him, yawFor(him), pitchFor(him))
    const at = stand(f.at, him)
    return {
      at: onScreen(at.x, at.y),
      a: f.a,
      b: f.b,
      hide: f.hide,
    }
  },
  s => {
    const x = s.a.x
    const y = s.a.y
    const isFront = s.a.z > 1.5
    const isTop = s.a.z > 0.5 && s.a.z < 1.5
    const isBody = s.a.w > 0.5 && s.a.w < 1.5
    const isLeg = s.a.w > 1.5 && s.a.w < 2.5
    const isScarf = s.a.w > 2.5
    const soft = px / col()
    const him = pose()

    const clay = vec3(0.843, 0.467, 0.341)
    const dark = vec3(0.62, 0.31, 0.21)
    // Lit from the upper left, darker underneath, with a thin bright edge like a cut block.
    const height = y / s.b.y
    let c = isFront
      ? mix(clay, vec3(0.9, 0.55, 0.42), clamp(0.28 + height * 0.3 - (x / s.b.x) * 0.22, 0, 1))
      : mix(dark, clay, isTop ? 0.9 : 0.35 + height * 0.2)
    const rim = min(s.b.x - abs(x), s.b.y - abs(y))
    c = mix(c, vec3(0.97, 0.7, 0.57), isFront ? smoothstep(0.22, 0.1, rim) * smoothstep(-0.4, 1, height - x / s.b.x) * 0.7 : 0)
    // A shade under the specks, so each one stands out from the block.
    c = mix(c, dark, 0.16)
    c = mix(c, dark, smoothstep(-0.55, -1, height) * (isBody ? 0.35 : 0.2))
    c = mix(c, dark, isLeg ? smoothstep(-0.1, 1, height) * 0.75 : 0)

    c = isFront && isBody ? mix(c, frontTone(0.52 + height * 0.16 - (x / s.b.x) * 0.12, x, y + 6 * ROW, 0.5, him.calm), 0.85) : c

    // Dark hollows for the eyes. The eyes themselves are specks, laid in them by `faceSpeck`.
    const eye = isFront && isBody ? smoothstep(0.14, -0.14, eyeAt(x, y + 6 * ROW, him)) : 0
    c = mix(c, vec3(0.33, 0.16, 0.12), eye * 0.8)

    // Fresh snow on the head and the arms, blue where it turns under.
    const drop = s.b.y - y
    const edge = isBody ? snowEdge(x) : 0.32 + 0.12 * sin(x * 4 + 1)
    const cap = isLeg || isScarf ? 0 : isFront ? smoothstep(edge + soft, edge - soft, drop) : isTop ? 1 : smoothstep(0.75 + soft, 0.75 - soft, drop)
    const white = mix(vec3(1, 1, 1), vec3(0.74, 0.84, 0.92), isTop ? 0.12 : smoothstep(edge * 0.35, edge, drop) * 0.8)
    c = mix(c, vec3(0.52, 0.25, 0.18), isFront && !isLeg ? smoothstep(edge + 0.42, edge, drop) * (1 - cap) * 0.4 * (1 - eye) : 0)
    c = mix(c, white, cap)
    if (isScarf) {
      const wool = knit(isFront ? x : x + 1.4, y, vec3(0.17, 0.42, 0.56), vec3(0.93, 0.95, 0.93), him.calm)
      c = mix(wool, vec3(0.08, 0.2, 0.3), isFront ? smoothstep(-0.2, -1, height) * 0.35 : isTop ? 0.1 : 0.32)
    }

    const a = shown()
    return vec4(c.x * a, c.y * a, c.z * a, a)
  },
)

// Where the pointer rests, the specks swell like under a lens. They grow as much as they
// part, so the surface stays whole. A press that finds it on the ground sends one ripple
// through them from where it struck. The shift is xy, the growth z, the lens alone w.
const lens = (on: vec2) => {
  const touch = recall(TOUCH)
  const ox = on.x - touch.x
  const oy = on.y - touch.y
  const near = exp(-(ox * ox + oy * oy) / 480) * touch.z

  const struck = recall(RIPPLE)
  const rx = on.x - struck.x
  const ry = on.y - struck.y
  const far = sqrt(rx * rx + ry * ry) + 0.001
  const crest = far - (1 - struck.z) * 210
  const push = exp(-(crest * crest) / 260) * struck.z
  return vec4(ox * near * 0.24 + (rx / far) * push * 6, oy * near * 0.24 + (ry / far) * push * 6, max(near, push), near)
}

// `on` is where it lies on the screen, in points, and `l` what the pointer does to it there.
const speck = (on: vec2, l: vec4, tone: vec3, points: number, alpha: number, hide: boolean) => ({
  at: onScreen(on.x + l.x, on.y + l.y),
  size: clamp((points * (1 + l.z * 0.32) * col()) / px + 0.3, 1, 24),
  a: vec4(mix(tone, vec3(1, 0.8, 0.68), l.w * 0.5), alpha * shown()),
  hide,
})

const snowTone = (h: number, calm: number) => mix(mix(vec3(0.87, 0.93, 0.97), vec3(0.8, 0.88, 0.95), calm), vec3(1, 1, 1), smoothstep(0, 0.45, h))

// The specks on its body: a side, the top and the front, each an even weave.
const FRONT_ACROSS = BODY_X * 2 * DOTS
const DEEP = BODY_Z * 2 * DOTS
const bodySpecks = (count: number, faces: number, first: number, cover: number) => drawn(
  { count, instances: faces, cover, draw: 'points' },
  (i, n) => {
    const face = first + n
    const him = pose()
    const yaw = yawFor(him)
    const pitch = pitchFor(him)
    const h = hash(i, 11 + face)
    const isFront = face > 1.5
    const isSide = face < 0.5
    const across = isSide ? DEEP : FRONT_ACROSS
    const row = floor(i / across)
    // Each is shaken loose from its place, or the weave would look like bricks.
    const shakeX = (hash(i, 61 + face) - 0.5) * 1.3
    const shakeY = (hash(i, 67 + face) - 0.5) * 1.3
    const u = clamp(((i % across) + 0.5 + shakeX) / across, 0, 1) * 2 - 1
    const v = clamp((row + 0.5 + shakeY) / (isFront || isSide ? ROWS : DEEP), 0, 1) * 2 - 1

    // In fast motion they keep inside the block, or its rough edge would flicker.
    const hem = 0.13 * (1 - him.calm)
    const x = isSide ? (yaw < 0 ? BODY_X : -BODY_X) : u * (BODY_X - hem)
    const y = 6 * ROW + (isFront || isSide ? v * (4 * ROW - hem) : 4 * ROW)
    const z = isFront ? BODY_Z : isSide ? u * (BODY_Z - hem) : v * BODY_Z
    const at = turned(x, y + him.ride, z, yaw, pitch)

    // One in eight floats just off the surface and drifts back.
    const loose = smoothstep(0.87, 0.9, h) * (0.5 + 0.5 * sin(time * 0.9 + h * 900)) * him.calm
    const on = stand(vec3(at.x + loose * (at.x * 0.07 + 0.25), at.y + loose * (0.35 + (y / 16) * 0.5), at.z), him)
    const l = lens(on)

    const drop = 10 * ROW - y
    const isSnow = !(isFront || isSide) || drop < (isFront ? snowEdge(x) : 0.75)
    // Pushed aside by the pointer it must not lie over the eyes, the badge or the scarf either.
    const pushedX = x + l.x / col() + loose * (at.x * 0.07 + 0.25)
    const pushedY = y + l.y / col() + loose * (0.35 + (y / 16) * 0.5)
    const isOnFace = isFront && (eyeAt(pushedX, pushedY, him) < 0.16 || max(badge(x, y), badge(pushedX, pushedY)) > 0.1)
    const isUnderScarf = abs(pushedY - SCARF_Y) <= SCARF_H + 0.12
    // The near arm covers this side from its own front backwards, and a little above for its top.
    const armAt = y - 5 * ROW - armLift(yaw < 0 ? 1 : -1, him) + (ARM_Z - z) * pitch
    const isUnderArm = isSide && z < ARM_Z + 0.2 && armAt > -ROW - 0.2 && armAt < ROW + 0.85
    const shade = isFront ? 0.56 + v * 0.18 - u * 0.14 : 0.22 + v * 0.1
    const points = 0.15 + 0.12 * hash(i, 73)
    return speck(on, l, isSnow
        ? snowTone(h, him.calm)
        : isFront
          ? frontTone(shade, x, y, h, him.calm)
          : clayTone(shade + tiles(z - 0.5, y, him.calm).x * 0.5, h, him.calm),
      points, isSnow ? 0.95 : 0.92, isOnFace || isUnderScarf || isUnderArm)
  },
  roundSpeck,
)

// The specks on its arms and legs.
const limbSpecks = behindSnow(
  { count: 224, instances: 18, cover: 0.058, draw: 'points' },
  (i, face) => {
    const him = pose()
    const yaw = yawFor(him)
    const pitch = pitchFor(him)
    const slot = floor(face / 3)
    const kind = face - slot * 3
    const h = hash(i, 21 + face)
    const l = limb(slot, yaw, him)
    const isArm = slot < 0.5 || slot > 4.5
    const isFront = kind > 1.5
    const isSide = kind < 0.5
    const across = floor((isSide ? l.w : l.z) * 2 * DOTS)
    const rows = isFront || isSide ? 16 : floor(l.w * 2 * DOTS)
    const u = clamp(((i % across) + 0.5 + (hash(i, 71 + face) - 0.5) * 1.3) / across, 0, 1) * 2 - 1
    const v = clamp((floor(i / across) + 0.5 + (h - 0.5) * 1.3) / rows, 0, 1) * 2 - 1

    const x = l.x + (isSide ? (yaw < 0 ? l.z : -l.z) : u * l.z)
    const y = l.y + (isFront || isSide ? v * ROW : ROW)
    const z = isFront ? l.w : isSide ? u * l.w : v * l.w
    const at = turned(x, y, z, yaw, pitch)

    const isSnow = isArm && (!(isFront || isSide) || (1 - v) * ROW < (isSide ? 0.75 : 0.32))
    const shade = isArm ? (isFront ? 0.52 : 0.22) + v * 0.16 : 0.34 - v * 0.24
    const on = stand(at, him)
    return speck(
      on,
      lens(on),
      isSnow ? snowTone(h, him.calm) : clayTone(shade, h, him.calm),
      0.15 + 0.075 * h,
      isSnow ? 0.95 : 0.92,
      i >= across * rows || isBehindFront(at, yaw, pitch, him.ride) || (!isArm && !isFront && !isSide),
    )
  },
  roundSpeck,
)

// The scarf's two loose ends: a long one out on the wind and a short one hanging.
const scarfEnds = drawn(
  { count: 32, instances: 2, cover: 0.03, draw: 'strip' },
  (i, end) => {
    const him = pose()
    const s = floor(i / 2) / 15
    const v = (i % 2) * 2 - 1
    const isLong = end > 0.5
    // A hop pulls it taut, so it waves less then.
    const wind = sin(s * 5.5 - time * 2.6) * s * mix(1, 0.2, recall(WILL).w)
    // Both trail behind a hop: down on the way up, high in the air on the way down.
    const x = isLong ? 3.6 + s * (10 + mood.busy * 1.2) - v * wind * 0.2 : 4.5 + v * 0.8 + s * (0.35 * sin(time * 1.5) + him.scarf * 0.25)
    const y = isLong
      ? SCARF_Y + wind * 1.15 + s * (0.9 + mood.busy) + s * s * him.scarf * 1.8 + v * 0.74
      : SCARF_Y - 0.2 - s * (4.1 - max(him.scarf, 0) * 0.6)
    const on = stand(turned(x, y + him.ride, BODY_Z + 0.35 + (isLong ? 0.12 : 0), yawFor(him), pitchFor(him)), him)
    return {
      at: onScreen(on.x, on.y),
      a: vec4(s * (isLong ? 9.5 : 4.1), v * 0.74, s, isLong ? cos(s * 5.5 - time * 2.6) * s : 0),
    }
  },
  s => {
    const calm = 1 - recall(WILL).w
    const wool = knit(s.a.x, s.a.y, vec3(0.17, 0.42, 0.56), vec3(0.82, 0.87, 0.88), calm)
    const fold = mix(wool, vec3(0.08, 0.2, 0.3), clamp(0.12 - s.a.w * 0.3, 0, 0.45))
    // A fringe at the tip, closed while it whips about.
    const tooth = max(smoothstep(0.28, 0.2, abs(fract(s.a.y * 2.7) - 0.5)), 1 - calm)
    const a = mix(1, tooth, smoothstep(0.9, 0.915, s.a.z)) * shown()
    return vec4(fold.x * a, fold.y * a, fold.z * a, a)
  },
)

// Its twin, built from snow: the same blocks, smaller, with coal eyes and a clay-coloured scarf.
const TWIN = 0.46
// It never jumps or looks about; it only jogs along while Claude works.
const TWIN_POSE: Pose = { height: 0, squash: 0, cap: 0, scarf: 0, lookX: 0, lookY: 0, near: 0, glad: 0, ride: 0, calm: 1 }
const twinX = () => centerX() - unit() * 1.72
const twinY = () => groundY() - unit() * 0.2
const twin = drawn(
  { count: 4, instances: 24, cover: 0.03, draw: 'strip' },
  (i, face) => {
    const f = blockFace(i, face, TWIN_POSE, 0.3, 0.17)
    return { at: onScreen(twinX() + f.at.x * col() * TWIN, twinY() + f.at.y * col() * TWIN), a: f.a, b: f.b, hide: f.hide }
  },
  s => {
    const x = s.a.x
    const y = s.a.y
    const isFront = s.a.z > 1.5
    const isTop = s.a.z > 0.5 && s.a.z < 1.5
    const height = y / s.b.y
    // Pressed together from the same particles as everything else.
    const lit = clamp((isFront ? 0.6 : isTop ? 0.98 : 0.16) + height * 0.22, 0, 1)
    let c = mix(vec3(0.58, 0.71, 0.84), vec3(0.97, 0.985, 1), lit)
    const wide = 0.52 * col() * TWIN
    const g = grain(x / 0.52 + 40, y / 0.52 + 40, wide, wide, 0, 0.7)
    c = mix(c, mix(vec3(0.7, 0.81, 0.91), vec3(1, 1, 1), g.y > 0.35 ? 1 : 0), g.x * 0.85)
    // Eyes of crumbled coal: each crumb is there if its own place is inside the oval.
    const bit = 0.36
    const crumb = grain(x / bit + 60, y / bit + 60, bit * col() * TWIN, bit * col() * TWIN, 0, 0.31)
    const bitX = (floor(x / bit) + 0.5) * bit
    const bitY = (floor(y / bit) + 0.5) * bit
    const oval = sqrt(pow(abs(abs(bitX) - 4) / 0.85, 2) + pow(abs(bitY - ROW) / 1.4, 2))
    const isCoal = isFront && s.a.w > 0.5 && s.a.w < 1.5 && oval < 1
    c = mix(c, mix(vec3(0.3, 0.33, 0.41), vec3(0.09, 0.09, 0.13), clamp(crumb.x * 1.3, 0, 1)), isCoal ? 0.95 : 0)
    c = s.a.w > 2.5 ? mix(knit(x, y, vec3(0.84, 0.45, 0.33), vec3(0.97, 0.9, 0.85), 1), vec3(0.45, 0.2, 0.14), isFront ? 0 : 0.25) : c
    const a = shown()
    return vec4(c.x * a, c.y * a, c.z * a, a)
  },
)

// While Claude works, little pieces of code rise off its head: > < _ + /
// A click or a finished job throws a handful of them. Each is made of the same specks as
// everything else: they fly up out of the snow, gather into the sign, and come apart again.
const SIGNS = 10
const SIGN_SPECKS = 90
const HANDFUL = 3
const THROWN_SPECKS = 64

// A place on the stroke of a sign, t from 0 to 1 along it, about -1 to 1 each way.
const signStroke = (kind: number, t: number) => {
  const isSecond = t > 0.5
  const half = fract(t * 2) * 2 - 1
  const whole = t * 2 - 1
  const arrow = vec2(0.42 - abs(whole) * 0.84, whole * 0.72)
  return kind < 0.5
    ? arrow
    : kind < 1.5
      ? vec2(-arrow.x, arrow.y)
      : kind < 2.5
        ? vec2(whole * 0.72, -0.55)
        : kind < 3.5
          ? vec2(isSecond ? 0 : half * 0.68, isSecond ? half * 0.68 : 0)
          : vec2(whole * 0.4, whole * 0.85)
}

const signTone = (isClay: boolean, h1: number, h2: number) =>
  mix(
    isClay ? clayTone(0.36, h1, 1) : mix(vec3(0.12, 0.3, 0.56), vec3(0.31, 0.51, 0.77), h1),
    vec3(1, 1, 1),
    h2 > 0.93 ? 0.85 : 0,
  )

const signSpeck = (x: number, y: number, tone: vec3, h: number, alpha: number) => ({
  at: onScreen(centerX() + x * col(), groundY() + y * col()),
  size: clamp(((0.17 + 0.1 * h) * col()) / px + 0.3, 1, 16),
  a: vec4(tone, alpha * shown()),
  hide: alpha <= 0,
})

const risingSign = (i: number) => {
  const sign = floor(i / SIGN_SPECKS)
  const h1 = hash(i, 83)
  const h2 = hash(i, 84)
  const h3 = hash(i, 85)

  // Five lanes, taken two apart in turn, so no sign rises into another. Each time round
  // a lane brings a different sign.
  const turnAt = time * 0.105 + sign / SIGNS
  const life = fract(turnAt)
  const round = floor(turnAt)
  const lane = (sign * 2) % 5
  const kind = (sign * 3 + floor(sign / 5) + round * 2) % 5
  const reach = 1.4 + 0.12 * ((sign * 3) % 5)
  const stroke = signStroke(kind, (i % SIGN_SPECKS) / (SIGN_SPECKS - 1))
  const lean = 0.12 * sin(time * 0.6 + sign)
  const signX = (lane - 2) * 3 + life * 2.2 + sin(time * 0.7 + sign * 2) * life * 0.7 + stroke.x * reach + stroke.y * lean
  const signY = 11.6 * ROW + life * 15 + stroke.y * reach

  // Each speck comes and goes in its own time.
  const gathered = smoothstep(0.02 + h3 * 0.09, 0.14 + h3 * 0.1, life)
  const loose = smoothstep(0.56 + h1 * 0.22, 1.02, life)
  const x = mix((lane - 2) * 2.4 + (h1 - 0.5) * 6, signX + (h1 - 0.5) * 0.46, gathered)
  const y = mix((9.9 + 0.9 * h2) * ROW + pose().height, signY + (h2 - 0.5) * 0.46, gathered)
  const alpha = smoothstep(0.01 + h3 * 0.06, 0.06 + h3 * 0.08, life) * mix(0.3, 1, gathered) * (1 - loose) * mood.busy
  return signSpeck(
    x + loose * (2 + 6 * h2) + sin(h3 * 40 + time) * loose * 0.8,
    y + loose * (h3 * 5 - 1.2),
    signTone((sign + round) % 2 < 0.5, h2, h3),
    h2,
    alpha,
  )
}

const thrownSign = (i: number, hand: number) => {
  const sign = floor(i / THROWN_SPECKS)
  const h1 = hash(i + hand * 211, 86)
  const h2 = hash(i + hand * 211, 87)
  const h3 = hash(i + hand * 211, 88)
  const cheers = recall(CHEERS)
  const age = 1 - (hand < 0.5 ? cheers.x : hand < 1.5 ? cheers.y : hand < 2.5 ? cheers.z : cheers.w)

  // Thrown out in a fan, each slows in the air and sinks a little.
  const angle = (sign / (HANDFUL - 1)) * 1.5 - 0.75 + ((hand % 2) - 0.5) * 0.4 + (hash(sign + hand * 7, 89) - 0.5) * 0.2
  const flown = 1 - exp(-age * 3.4)
  const stroke = signStroke((sign * 2 + hand) % 5, (i % THROWN_SPECKS) / (THROWN_SPECKS - 1))
  const gathered = smoothstep(0.02, 0.2 + h3 * 0.08, age)
  const loose = smoothstep(0.55 + h1 * 0.15, 1, age)
  const x = angle * (2.5 + flown * 9.5) + (stroke.x * 1.6 + (h1 - 0.5) * 0.45) * gathered + (h1 - 0.5) * loose * 6
  const y =
    10.8 * ROW +
    pose().height * (1 - flown) +
    flown * (8 - abs(angle) * 4 + (hand % 2) * 3.5) -
    age * age * 4 +
    (stroke.y * 1.6 + (h2 - 0.5) * 0.45) * gathered -
    loose * h2 * 3
  return signSpeck(x, y, signTone((sign + hand) % 2 < 0.5, h2, h3), h2, smoothstep(0.02, 0.1, age) * (1 - loose))
}

const RISING = SIGNS * SIGN_SPECKS
const THROWN = HANDFUL * THROWN_SPECKS
const signs = drawn(
  { count: RISING + THROWN * 4, cover: 0.05, draw: 'points' },
  i => (i < RISING ? risingSign(i) : thrownSign((i - RISING) % THROWN, floor((i - RISING) / THROWN))),
  roundSpeck,
)

// Its face and the prompt on its belly, each a handful of specks that hold a shape. When it
// is glad the specks of an eye run together into an arch, and back again after.
const EYE_ACROSS = 5
const EYE_SPECKS = EYE_ACROSS * 14
const ARROW_SPECKS = 64
const CURSOR_SPECKS = 34
const FACE = EYE_SPECKS * 2 + ARROW_SPECKS + CURSOR_SPECKS

const faceSpeck = (i: number, him: Pose) => {
  const h1 = hash(i, 111)
  const h2 = hash(i, 112)
  const h3 = hash(i, 113)
  const isEye = i < EYE_SPECKS * 2
  const isArrow = i < EYE_SPECKS * 2 + ARROW_SPECKS

  // An eye: a slot of rows, or an arch. Each speck changes over in its own time.
  const n = i % EYE_SPECKS
  const slotX = ((n % EYE_ACROSS) + 0.5) / EYE_ACROSS - 0.5 + (h1 - 0.5) * 0.24
  const slotY = (((floor(n / EYE_ACROSS) + 0.5) / 14) * 2 - 1 + (h2 - 0.5) * 0.16) * ROW
  const archX = (n / (EYE_SPECKS - 1)) * 2 - 1
  const archY = 0.5 - abs(archX) * 1.25 + (h2 - 0.5) * 0.62
  const over = smoothstep(h3 * 0.35, 0.65 + h3 * 0.35, him.glad)
  const eyeX = mix(slotX, archX, over) + sin(over * 3.1416) * (h1 - 0.5) * 0.9 + him.lookX * 0.42
  const eyeY = mix(slotY * eyesOpen(), archY, over) + him.lookY * 0.35
  const isSpark = n % EYE_ACROSS > 0.5 && n % EYE_ACROSS < 2.5 && slotY > ROW * 0.52 && slotY < ROW * 0.84 && over < 0.5

  // The prompt: an arrow, then a cursor whose specks go out and come back one by one.
  const along = ((i - EYE_SPECKS * 2) / (ARROW_SPECKS - 1)) * 2.4 - 1.2
  const arrowX = (-0.35 - abs(along)) / 0.95 + (h1 - 0.5) * 0.6
  const cursorX = 1.75 + (h1 - 0.5) * 1.8
  const cursorY = -0.95 + (h2 - 0.5) * 0.5
  const lit = isEye || isArrow ? 1 : smoothstep(-0.25, 0.25, sin(time * 2.6 + (h3 - 0.5) * 1.3))

  const x = isEye ? eyeX + (i < EYE_SPECKS ? -4 : 4) : BADGE_X + (isArrow ? arrowX : cursorX)
  const y = isEye ? eyeY + 7 * ROW : BADGE_Y + (isArrow ? along + (h2 - 0.5) * 0.16 : cursorY)
  const ink = mix(vec3(0.05, 0.035, 0.045), vec3(0.2, 0.14, 0.14), h3 * h3)
  const thread = mix(vec3(0.96, 0.86, 0.76), vec3(1, 0.98, 0.94), h3)
  const on = stand(turned(x, y + him.ride, BODY_Z, yawFor(him), pitchFor(him)), him)
  return speck(
    on,
    lens(on),
    isEye ? (isSpark ? vec3(0.95, 0.98, 1) : ink) : thread,
    0.2 + 0.08 * h2,
    lit,
    lit <= 0,
  )
}

// Snow heaped on its head, flecks of clay that leave on the wind, and over them its face.
const HEAP = 1100
const DUST = 1500
const heapDustAndFace = drawn(
  { count: HEAP + DUST + FACE, cover: 0.13, draw: 'points' },
  i => {
    const him = pose()
    if (i >= HEAP + DUST) {
      return faceSpeck(i - HEAP - DUST, him)
    }
    const h1 = hash(i, 31)
    const h2 = hash(i, 32)
    const h3 = hash(i, 33)
    const isDust = i >= HEAP
    const u = h1 * 2 - 1
    const mound = (1 - u * u * u * u) * (0.95 + 0.4 * sin(u * 5 + 1) + 0.18 * sin(u * 13))
    // Loose snow: pressed flat on the way up, it hangs back in the air on the way down, the top of it most.
    const loft = him.cap > 0 ? him.cap * (0.6 + 0.5 * h2 * h2) : him.cap * 0.7 * h2 * mound
    const heap = turned(
      u * (BODY_X + 0.1) * (1 + max(loft, 0) * 0.05),
      10 * ROW + him.ride + h2 * mound - 0.1 + loft,
      (h3 * 2 - 1) * BODY_Z,
      yawFor(him),
      pitchFor(him),
    )

    const life = fract(h1 + time * (0.034 + 0.03 * h2))
    const gust = vec3(
      BODY_X * (0.96 + h3 * 0.1) + life * (7 + 13 * h2),
      ROW * (2 + 8 * hash(i, 34)) + life * life * 7 + sin(time * 0.8 + h1 * 30 + life * 4) * life,
      0,
    )
    const isPale = h3 > 0.6
    // The flecks are on the wind already: they do not jump with it.
    const on = isDust ? vec2(centerX() + gust.x * col(), groundY() + gust.y * col()) : stand(heap, him)
    return speck(
      on,
      lens(on),
      isDust ? mix(vec3(0.84, 0.47, 0.34), vec3(0.97, 0.83, 0.75), isPale ? 1 : 0) : snowTone(h2, him.calm),
      isDust ? 0.1 + 0.13 * h2 : 0.24 + 0.14 * h3,
      isDust ? smoothstep(0, 0.1, life) * smoothstep(1, 0.3, life) * 0.85 : 0.95,
      false,
    )
  },
  roundSpeck,
)

// Cool shadows on the snow, the creature's and its twin's. The first pales and shrinks while
// the creature is in the air.
const shadows = drawn(
  { count: 4, instances: 2, cover: 0.05, draw: 'strip' },
  (i, who) => {
    const u = (i % 2) * 2 - 1
    const v = floor(i / 2) * 2 - 1
    const isTwin = who > 0.5
    const him = pose()
    const x = isTwin ? twinX() + (u * 5.2 + 0.6) * col() : centerX() + (u * 11 * breadth(him) + 1) * col()
    const y = isTwin ? twinY() + v * 1.1 * col() : groundY() + (v * 1.9 - 0.5) * col()
    return { at: onScreen(x, y), a: vec4(u, v, isTwin ? 0 : him.height / 2.7, isTwin ? 0.32 : 0.42) }
  },
  s => {
    const d = sqrt(s.a.x * s.a.x + s.a.y * s.a.y) * (1 + s.a.z * 0.35)
    const a = smoothstep(1, 0.1, d) * s.a.w * max(0.3, 1 - s.a.z * 0.4) * shown()
    return vec4(0.36 * a, 0.45 * a, 0.6 * a, a)
  },
)

// Snow thrown up at its feet when it leaps and when it lands, and shaken off its head.
const CRUMBS = 16 // of each puff, from the head
const puffs = drawn(
  { count: 540, cover: 0.04, draw: 'points' },
  i => {
    const both = recall(PUFFS)
    const isSecond = i % 2 > 0.5
    const life = 1 - (isSecond ? both.z : both.x)
    const power = isSecond ? both.w : both.y
    const h1 = hash(i, 101)
    const h2 = hash(i, 102)
    const h3 = hash(i, 103)
    const isCrumb = i < CRUMBS * 2
    // The crumbs only shake loose when it lands hard, one after the other.
    const late = isCrumb ? h2 * 0.16 : 0
    const age = max(life * PUFF_LIFE - late, 0)

    // A ring around the feet that opens fast and stops soon, as snow does.
    const angle = h1 * 6.2831
    const out = 3 + 4 * sqrt(fract(h1 * 91.7)) + (1 - exp(-age * 6)) * (1 + 8 * h3) * power
    const ringY = sin(angle) * out * 0.2 - 0.3
    const x = isCrumb ? (h1 * 2 - 1) * (BODY_X + 0.6) * (1 + age * 0.5) : cos(angle) * out
    const y = isCrumb
      ? 10 * ROW - snowEdge(x) + 0.3 - age * age * (18 + 16 * h3)
      : ringY + max(0, (age * (6 + 16 * h2) - age * age * 28) * power) * smoothstep(5, 10, abs(x))
    // Fine grains, blue or white, in a few soft clouds of powder.
    const isCloud = !isCrumb && fract(h1 * 17.3) > 0.9
    const grains = 0.13 + 0.24 * fract(h3 * 37.3)
    const tint = mix(vec3(0.62, 0.74, 0.86), vec3(1, 1, 1), h2 > 0.45 || isCrumb || isCloud ? 1 : 0)
    const fade = smoothstep(1, 0.35, life) * (isCrumb ? smoothstep(0.5, 0.8, power) * smoothstep(0, 0.05, age) : smoothstep(0, 0.04, age))
    return {
      at: onScreen(centerX() + x * col(), groundY() + y * col()),
      size: clamp(((isCloud ? 1.5 + 2 * life : isCrumb ? grains * 1.3 : grains) * col()) / px, 1, 64),
      a: vec4(tint, fade * (isCloud ? 0.4 : 0.9) * shown()),
      b: vec4(isCloud ? 1 : 0, 0, 0, 0),
      // A small puff is fewer of them.
      hide: !isCrumb && fract(h2 * 53.7) > power,
    }
  },
  s => {
    const ox = s.coord.x - 0.5
    const oy = s.coord.y - 0.5
    const a = smoothstep(1, mix(0.6, 0, s.b.x), sqrt(ox * ox + oy * oy) * 2) * s.a.w
    return vec4(s.a.x * a, s.a.y * a, s.a.z * a, a)
  },
)

// ---------------------------------------------------------- the falling snow

const flakes = drawn(
  { count: 3600, cover: 0.155, draw: 'points' },
  i => {
    const h1 = hash(i, 31)
    const h2 = hash(i, 32)
    const h3 = hash(i, 33)
    const near = h3 * h3 * h3
    const fall = mix(0.022, 0.06, near)
    const sway = sin(time * (0.35 + 0.4 * h2) + h1 * 40) * mix(8, 26, near)
    let sx = (fract(h1 + time * mix(0.004, 0.012, near)) * 1.1 - 0.05) * size.x + sway
    let sy = (1.05 - fract(h2 + time * fall) * 1.1) * size.y

    // The cursor draws them along a little way as it goes by.
    const air = wake.sample(vec2(sx / size.x, sy / size.y))
    sx += air.y * 14
    sy += air.z * 14

    return {
      at: vec2((sx / size.x) * 2 - 1, (sy / size.y) * 2 - 1),
      size: clamp(mix(2, 10, near) / px, 1, 24),
      // A third of the flakes fall only while Claude works.
      a: vec4(mix(0.6, 0.95, h2) * (hash(i, 34) > 0.66 ? mood.busy : 1), near, 0, 0),
    }
  },
  s => {
    const ox = s.coord.x - 0.5
    const oy = s.coord.y - 0.5
    const d = sqrt(ox * ox + oy * oy) * 2
    const a = smoothstep(1, mix(0.55, 0.15, s.a.y), d) * s.a.x
    // White in the middle, a breath of blue at the rim, to show on a light sky.
    const c = mix(vec3(1, 1, 1), vec3(0.72, 0.83, 0.92), smoothstep(0.45, 1, d))
    return vec4(c.x * a, c.y * a, c.z * a, a)
  },
)

// Where the glitter shows: it passes behind the creature, never over its face.
const besideCreature = (sx: number, sy: number) => {
  const ox = abs(sx - centerX()) / unit()
  const oy = abs(sy - groundY() - unit() * 1.2) / unit()
  return 1 - smoothstep(1.05, 0.85, ox) * smoothstep(1.1, 0.85, oy) * shown()
}

// The cursor's glitter: two loose strands of ice with a few embers in them, and a small burst
// where it is pressed.
const SHED = 160 // grains a frame at most, two to a point of the way
const PRESSED = 110
const glitter = drawn(
  { count: SHED, instances: RING, cover: 0.5, draw: 'points' },
  (i, row) => {
    const path = shed.at(vec2(WAY, row))
    const pace = shed.at(vec2(PACE, row))
    const press = shed.at(vec2(PRESS, row))
    // The lot shuffles the row each time round, so no pattern ever comes back.
    const h = (seed: number) => fract(hash(i + row * SHED, seed) + pace.w)
    const h1 = h(101)
    const h2 = h(102)
    const h3 = h(103)
    const h4 = h(104)
    const h5 = h(105)
    // A press takes the first grains of its row; the way the cursor came keeps the rest.
    const taken = press.z > 0.5 ? PRESSED : 0
    const isBurst = i < taken
    const nth = isBurst ? i : i - taken

    const mx = path.x - path.z
    const my = path.y - path.w
    const many = isBurst ? PRESSED : min(sqrt(mx * mx + my * my) * 2 * press.w, SHED - taken)
    // Mist is drawn first, then the powder, then embers, and the stars over all of it.
    const kind = (nth + h5) / max(many, 0.001)
    const isMist = kind < 0.24
    const isEmber = kind > 0.86 && kind < 0.94
    const isStar = kind > 0.94

    const x0 = isBurst ? press.x : path.z + mx * h1
    const y0 = isBurst ? press.y : path.w + my * h1
    const snowy = smoothstep(HORIZON + 0.03, HORIZON - 0.06, y0 / size.y)

    // Shed early in the frame, it is a little older.
    const age = pace.x + (isBurst ? 0 : (1 - h1) / 30)
    const life = isBurst ? 0.45 + 0.45 * h2 : isMist ? 0.8 + 0.5 * h2 : 0.8 + 0.75 * h2
    const spent = clamp(age / life, 0, 1)
    const slowed = 1 - exp(-age * 3.2)

    // The strands wind about each other as they open, each frayed at its edges.
    const speed = sqrt(pace.y * pace.y + pace.z * pace.z)
    const strand = sin(x0 * 0.034 - y0 * 0.021 + (h3 > 0.5 ? 3.1416 : 0) + age * 1.4) * 13 * slowed
    const fray = 5 + 15 * slowed * h5
    const angle = h3 * 6.2832
    const reach = (4 + 34 * slowed) * sqrt(h4)
    const ox = isBurst ? cos(angle) * reach : (h3 + h4 - 1) * fray - (pace.z / (speed + 60)) * strand
    const oy = isBurst ? sin(angle) * reach : (fract(h3 * 7.3) + fract(h4 * 5.7) - 1) * fray + (pace.y / (speed + 60)) * strand

    // Some of the cursor's speed carries it on. Then the ice sinks as powder and the embers rise;
    // off the snow it all hops up and lands again.
    const carry = isBurst ? 0 : (55 * h4 * slowed) / (speed + 300)
    const drift = (isEmber ? 20 : -24) * (age - (1 - exp(-age * 2)) / 2)
    const hop = 4 * spent * (1 - spent) * (4 + 24 * h2 * h2)
    const sx = x0 + pace.y * carry + ox
    const sy = y0 + pace.z * carry + oy + mix(drift, hop, snowy)

    const ice = mix(mix(vec3(0.2, 0.42, 0.7), vec3(0.42, 0.42, 0.74), h3), vec3(0.4, 0.64, 0.84), h5)
    const powder = h4 > mix(0.72, 0.5, snowy) ? vec3(1, 1, 1) : ice
    const mist = mix(vec3(0.64, 0.76, 0.89), vec3(1, 1, 1), snowy)
    const tint = isMist ? mist : isEmber ? vec3(0.87, 0.44, 0.3) : isStar ? vec3(0.27, 0.5, 0.8) : powder
    const twinkle = 0.6 + 0.4 * sin(age * 6 + h1 * 6.2832)
    const points = isMist ? 20 + 12 * h2 : isStar ? 13 + 13 * h2 : 1.2 + 2.4 * h2 * h2 * h2 + (isEmber ? 0.7 : 0)
    const alpha = isMist ? mix(0.13, 0.17, snowy) * (isBurst ? 0.45 : 1) : isStar ? twinkle : 0.92
    return {
      at: vec2((sx / size.x) * 2 - 1, (sy / size.y) * 2 - 1),
      size: clamp((points * mix(1, 0.7, spent)) / px, 1, 64),
      a: vec4(tint, alpha * smoothstep(1, 0.45, spent) * besideCreature(sx, sy)),
      b: vec4(isStar ? 1 : 0, isMist ? 1 : 0, isMist || isStar ? 0 : smoothstep(1.6, 3, points), 0),
      hide: spent >= 1 || nth + h5 > many,
    }
  },
  s => {
    const ox = s.coord.x * 2 - 1
    const oy = s.coord.y * 2 - 1
    const d = sqrt(ox * ox + oy * oy)
    const star = clamp(0.08 / (abs(ox * oy) * 9 + 0.08) - 0.1, 0, 1) * smoothstep(1, 0.2, d)
    const a = (s.b.x > 0.5 ? star : smoothstep(1, mix(0.6, 0, s.b.y), d)) * s.a.w
    // A star is white at its heart and blue along its arms, to show on a light sky. A larger
    // grain has a wet spark on its upper left.
    const spark = smoothstep(0.7, 0.1, sqrt((ox + 0.3) * (ox + 0.3) + (oy - 0.3) * (oy - 0.3)))
    const c = mix(vec3(s.a.x, s.a.y, s.a.z), vec3(1, 1, 1), max(s.b.x * smoothstep(0.3, 0.05, d), s.b.z * spark * 0.8))
    return vec4(c.x * a, c.y * a, c.z * a, a)
  },
)

// ------------------------------------------------------- the sky and the snow

const sky = picture(p => {
  const x = p.uv.x
  const y = p.uv.y
  const up = clamp((y - HORIZON) / (1 - HORIZON), 0, 1)
  const down = clamp((HORIZON - y) / HORIZON, 0, 1)
  const air = mix(vec3(0.945, 0.945, 0.94), vec3(0.79, 0.865, 0.925), smoothstep(0, 0.85, up))
  const snow = mix(vec3(0.94, 0.955, 0.968), vec3(0.8, 0.868, 0.92), smoothstep(0, 1, down))
  const base = mix(snow, air, smoothstep(-0.03, 0.03, y - HORIZON))

  // A low winter sun behind the left bank.
  const ox = (x - 0.2) * (size.x / size.y)
  const oy = y - HORIZON - 0.03
  const sun = exp(-(ox * ox * 2.2 + oy * oy * 11))
  const lightOnAir = mix(base, vec3(1, 0.925, 0.86), sun * 0.75)
  let c = lightOnAir
  if (y < LAND_TOP) {
    const ground = snowAt(p.uv, land.sample(vec2(x, y / LAND_TOP)))
    c = mix(c, vec3(ground.x, ground.y, ground.z), ground.w)
  }
  // A noise too fine to see, so the long gradient has no steps.
  const noise = (fract(sin(p.pixel.x * 0.129898 + p.pixel.y * 0.78233) * 43758.5) - 0.5) / 160
  return risen(vec4(c.x + noise, c.y + noise, c.z + noise, 1))
})

export default shader({
  fps: 30,
  passes: [
    memory,
    shed,
    wake,
    ridges,
    land,
    sky,
    dunes(CREATURE_DEPTH, 15, 8000, 0.165, 0, behindSnow),
    pines,
    spindrift,
    creatureFill,
    limbSpecks,
    bodySpecks(DEEP * ROWS, 2, 0, 0.145),
    bodySpecks(FRONT_ACROSS * ROWS, 1, 2, 0.145),
    heapDustAndFace,
    scarfEnds,
    signs,
    shadows,
    twin,
    puffs,
    dunes(0.42, CREATURE_DEPTH, 9000, 0.068, 5, drawn),
    glints,
    flakes,
    glitter,
  ],
})
