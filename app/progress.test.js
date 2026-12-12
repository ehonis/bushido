/* The Progress filter and its charts:
 *   node app/progress.test.js
 *
 * The 2026-09-15 rebuild. The old page hardcoded ~20 charts and drew every one
 * every time; this one asks a question first and draws the charts that answer it.
 *
 * Tested as arithmetic rather than through a rendered page, because the claims
 * worth being sure of are claims about SETS — "filtering to running excludes
 * every finger session" is either true of the resolved entries or it is
 * not, and a screenshot on the day you tried it proves nothing about the day a
 * new category arrives.
 */

import { readFileSync } from 'node:fs'
import {
  EMPTY_SCOPE, resolveScope, scopeOptions, describeScope, weeksIn, activityScopeOf, ACTIVITY_SCOPES,
} from './src/lib/scope.js'
import {
  metricsFor, totalsFor, METRICS, declaredMetrics, pyramidOf, bodyweightSeries, volumeCard,
} from './src/lib/metrics.js'
import { logRows, logDays, liftHistory } from './src/lib/feed.js'
import { climbLine } from './src/lib/grades.js'
import { timeX, deltaBase } from './src/lib/vizscale.js'

const plan = JSON.parse(readFileSync(new URL('../test/fixtures/plan.json', import.meta.url), 'utf8'))

let failed = 0
const check = (name, fn) => {
  try { fn(); console.log(`  PASS  ${name}`) }
  catch (err) { failed++; console.error(`  FAIL  ${name}\n        ${err.message}`) }
}
const eq = (got, want, what = '') => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what || 'value'}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)
  }
}
const ok = (cond, msg) => { if (!cond) throw new Error(msg) }

const TODAY = '2026-09-15'
const ALL = { ...EMPTY_SCOPE, weeks: null }

const did = (date, optId, out = {}, extra = {}) => ({
  id: `daily-${date}-${optId}-${Math.random().toString(36).slice(2, 6)}`,
  kind: 'daily', date, data: { optId, level: 3, done: true, minutes: 60, out, ...extra },
})
const ride = (date, mi) => did(date, 'log-workout', { activity: 'bike', distance: mi, rpe: 6, speed: 15 })
const run = (date, mi) => did(date, 'log-workout', { activity: 'run', distance: mi, rpe: 7 })
const hangs = (date) => did(date, 'max-hangs', { rpe: 8, fingers: 3, hardFingers: true }, { level: 4 })
const lift = (date, exercise, sets) =>
  did(date, 'log-workout', { activity: 'lift', rpe: 6, lifts: [{ exercise, name: exercise, sets }] })

const LOG = [
  ride('2026-09-01', 18), ride('2026-09-08', 24.2), ride('2026-09-12', 31),
  run('2026-09-03', 3.1), run('2026-09-10', 5),
  hangs('2026-09-02'), hangs('2026-09-07'), hangs('2026-09-14'),
  did('2026-09-05', 'board', { rpe: 8, fingers: 3, hardFingers: true }, { level: 4 }),
  did('2026-09-09', 'off', {}, { level: 0 }),
  lift('2026-09-04', 'bench-press', [{ reps: 8, weight: 135 }, { reps: 8, weight: 155 }]),
  lift('2026-09-11', 'bench-press', [{ reps: 8, weight: 145 }, { reps: 6, weight: 165 }]),
  lift('2026-09-11', 'deadlift', [{ reps: 5, weight: 275 }]),
]

const res = (scope) => resolveScope({ plan, entries: LOG, scope: { ...ALL, ...scope }, today: TODAY })

check('Log searches movements and partners together, including a shared plan and typed sets', () => {
  const shared = did(TODAY, 'planned', { activity: 'lift' }, {
    sharedFrom: { id: 'coach', name: 'René' },
    plan: {
      title: 'Push day', why: 'internal-only',
      blocks: [{ items: [
        { kind: 'lift', exercise: 'bench-press', name: 'Bench press', sets: [{ reps: 6, weight: 90, typed: true }, { reps: 8, weight: 120 }] },
        { kind: 'lift', exercise: 'overhead-press', name: 'Overhead press', sets: [{ reps: 6, weight: 55, typed: true }] },
        { kind: 'lift', exercise: 'squat', name: 'Squat', sets: [{ reps: 5, weight: 130 }] },
      ] }],
    },
  })
  const rows = logRows(plan, [shared, ...LOG, { ...shared, deleted: true }, { ...shared, kind: 'journal' }], TODAY)
  const days = logDays(rows, { query: '  RENE bench-press ' })
  eq(days.length, 1)
  eq(days[0][1].length, 1)
  const row = days[0][1][0]
  eq(row.entry, shared)
  eq(row.detail, ['Bench press · 1 × 6 @ 90 lb'])
  eq(logDays(rows, { query: 'benchpress rene' })[0][1][0].detail, row.detail)
  eq(logDays(rows, { query: 'bench overhead' })[0][1][0].detail.length, 2)
  eq(logDays(rows, { shared: true }).length, 1)
  eq(logDays(rows, { query: 'internal-only' }).length, 0)
  eq(logDays(rows, { query: 'squat' })[0][1][0].detail, [], 'find the plan without reporting an untyped set')
  eq(logDays(rows, { activity: 'run', query: 'bench' }).length, 0)
  eq(logDays(rows, { query: 'push day' }).length, 1)
})

check('Progress groups a lift by workout, even with multiple rows of it, then shows each actual set', () => {
  const both = lift('2026-09-14', 'bench-press', [{ reps: 5, weight: 165 }])
  both.data.out.lifts.push({ key: 'bench-press', name: 'Bench press', sets: [{ reps: 6, weight: 120 }] })
  const entries = [...LOG, both]
  const rows = liftHistory(plan, { entries }, TODAY)
  eq(rows[0].key, 'bench-press')
  eq(rows[0].count, 3)
  const detail = liftHistory(plan, { entries, exercise: 'bench-press' }, TODAY)
  eq(detail.length, 3)
  eq(detail[0].date, 'Yesterday')
  eq(detail[0].sets, ['1 × 5 @ 165 lb', '1 × 6 @ 120 lb'])
})

/* ================================================================= scoping === */

check('an empty scope is everything, honestly', () => {
  const r = res({})
  // Eleven workouts; the rest day is set aside rather than counted or dropped.
  eq(r.entries.length, 12)
  eq(r.rests.length, 1)
  ok(!r.isEmpty)
})

check('a workout without a saved level counts in both views, while explicit rest still rests', () => {
  const entries = [
    did(TODAY, 'log-workout', { activity: 'lift' }, { level: undefined }),
    did(TODAY, 'log-workout', { activity: 'lift' }, { level: 0 }),
    did(TODAY, 'off', {}, { level: undefined }),
  ]
  const scope = resolveScope({ plan, entries, today: TODAY })
  eq(scope.entries.length, 1)
  eq(scope.rests.length, 2)
  eq(logRows(plan, entries, TODAY).filter(w => !w.rest).length, 1)
})

check('a rest day is not a workout, and not a gap either', () => {
  // It has no distance, no grade and no exercises, so counting it would drag
  // every average toward zero — but a week of five sessions and two rests is a
  // different week from five sessions and two unexplained gaps.
  const r = res({})
  ok(!r.entries.some(e => e.data.optId === 'off'), 'a rest day is in the workout set')
  eq(r.rests[0].data.optId, 'off')
})

check('the achievement filter is gone; an old scope naming one is ignored, not obeyed', () => {
  // Achievements were removed on 2026-10-25 (issue #31). A stray `achievement` key
  // must not narrow anything, or a remembered filter would empty the page.
  ok(!('achievement' in EMPTY_SCOPE), 'EMPTY_SCOPE still carries an achievement')
  eq(res({ achievement: 'half-iron' }).entries.length, res({}).entries.length)
  ok(!('achievements' in scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null })),
    'the options still offer achievements')
})

check('filtering to a category', () => {
  const r = res({ category: 'bike' })
  eq(r.entries.length, 3)
  eq([...r.disciplines], ['bike'])
})

check('"just one thing" matches the ACTIVITY, not the card it was logged on', () => {
  // Nine rides and two runs share one card. Filtering by `log-workout` would be
  // filtering by an implementation detail the user should never have to know about.
  const r = res({ session: 'bike' })
  eq(r.entries.length, 3)
  ok(r.entries.every(e => e.data.out.activity === 'bike'))
})

check('...and still matches a climbing card by its own id', () => {
  eq(res({ session: 'max-hangs' }).entries.length, 3)
})

check('filtering to one lift exercise', () => {
  const r = res({ exercise: 'bench-press' })
  eq(r.entries.length, 2)
  eq(r.exercise, 'bench-press')
  // The deadlift session on the same day is excluded; the bench sessions are not.
  ok(r.entries.every(e => e.data.out.lifts.some(l => l.exercise === 'bench-press')))
})

check('filters compose rather than override', () => {
  eq(res({ category: 'run', session: 'run' }).entries.length, 2)
  eq(res({ category: 'bike', session: 'max-hangs' }).entries.length, 0,
    'a session outside the category yields nothing, rather than ignoring it')
})

check('a window is whole weeks, Monday to Sunday', () => {
  const r = resolveScope({ plan, entries: LOG, scope: { ...EMPTY_SCOPE, weeks: 2 }, today: TODAY })
  eq(r.from, '2026-09-07', 'two weeks back from the Monday of 2026-09-15')
  ok(r.entries.every(e => e.date >= '2026-09-07'))
})

check('an impossible filter says so rather than rendering an empty page', () => {
  const r = res({ category: 'swim' })
  eq(r.isEmpty, true)
  eq(r.entries.length, 0)
})

/* ================================================================ options === */

check('the filter only offers what he has actually logged', () => {
  // A dropdown offering eleven categories when the user has logged five mostly returns
  // empty charts, and a control that usually shows nothing teaches you not to
  // touch it.
  const o = scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null })
  eq(o.categories.map(c => c.value).sort(), ['bike', 'fingers', 'lift', 'pe', 'run'])
  ok(!o.categories.some(c => c.value === 'swim'), 'he has never swum')
  eq(o.exercises.map(e => e.value).sort(), ['bench-press', 'deadlift'])
})

check('options carry counts, and sort by them', () => {
  const o = scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null })
  eq(o.categories.find(c => c.value === 'bike').n, 3)
  eq(o.categories.find(c => c.value === 'run').n, 2)
  const ns = o.categories.map(c => c.n)
  eq(ns, [...ns].sort((a, b) => b - a), 'not sorted by count')
  // Bike and fingers both have three, so the tie breaks alphabetically by LABEL
  // — stable across renders, which a tie broken by insertion order would not be.
  eq(o.categories.slice(0, 2).map(c => c.value), ['bike', 'fingers'])
})

check('the exercise list names the movement, not its key', () => {
  const o = scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null })
  eq(o.exercises.find(e => e.value === 'bench-press').label, 'Bench press')
})

check('the page says what it is showing', () => {
  const o = scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null })
  eq(describeScope({ plan, scope: ALL, options: o }), 'Everything · all time')
  eq(describeScope({ plan, scope: { ...ALL, category: 'bike', weeks: 8 }, options: o }),
    'Bike · last 8 weeks')
  eq(describeScope({ plan, scope: { ...ALL, exercise: 'bench-press' }, options: o }),
    'Bench press · all time')
})

/* ================================================================ metrics === */

const labels = (r) => metricsFor(plan, r).flatMap(g => g.metrics.map(m => m.label))

check('THE POINT: a chart that means nothing here is not drawn', () => {
  const iron = labels(res({ category: 'run' }))
  ok(!iron.some(l => /finger/i.test(l)), `a finger chart under running: ${iron}`)
  ok(iron.some(l => /Miles/.test(l)), 'running should chart miles')

  const fingers = labels(res({ category: 'fingers' }))
  ok(!fingers.some(l => /Miles|speed/i.test(l)), `a distance chart under fingers: ${fingers}`)
  ok(fingers.some(l => /Hard finger days/.test(l)))
})

check('the universal charts are universal', () => {
  for (const scope of [{}, { category: 'run' }, { category: 'fingers' }, { exercise: 'bench-press' }]) {
    const l = labels(res(scope))
    ok(l.some(x => /Effort per week/.test(x)), `no effort chart for ${JSON.stringify(scope)}`)
    ok(l.some(x => /Workouts per week/.test(x)), `no session count for ${JSON.stringify(scope)}`)
  }
})

check('one lift gets the strength charts, and nothing else does', () => {
  const bench = labels(res({ exercise: 'bench-press' }))
  ok(bench.some(l => /Top set/.test(l)), `no top-set chart: ${bench}`)
  ok(!labels(res({})).some(l => /Top set/.test(l)),
    'a top-set chart with no exercise picked is a top set of what?')
})

check('the top set is the heaviest set, not the last one', () => {
  const r = res({ exercise: 'bench-press' })
  const m = metricsFor(plan, r).flatMap(g => g.metrics).find(x => x.key === 'topLoad')
  eq(m.points.map(p => p.y), [155, 165])
})

check('volume is load times reps, summed over the sets of THAT movement', () => {
  const r = res({ exercise: 'bench-press' })
  const m = metricsFor(plan, r).flatMap(g => g.metrics).find(x => x.key === 'exVolume')
  eq(m.points[0].y, 8 * 135 + 8 * 155)
})

check('a line needs two points before it is a trend', () => {
  // A line through one measurement is a dot with an axis, and the old page drew
  // several of them.
  const one = resolveScope({ plan, entries: [ride('2026-09-08', 20)], scope: ALL, today: TODAY })
  ok(!labels(one).some(l => /Average speed|Longest/.test(l)),
    'a one-point line was drawn')
})

check('a bar series is the same { x, y } shape as a line series', () => {
  // So a metric can change kind without its series changing shape — and so a
  // chart component never silently renders "nothing logged" for data it was given.
  const r = res({ category: 'bike' })
  const bars = metricsFor(plan, r).flatMap(g => g.metrics).find(m => m.key === 'miles').points
  ok(bars.every(b => 'x' in b && 'y' in b), `got ${JSON.stringify(bars[0])}`)
  ok(bars.every(b => Number.isFinite(b.y)), 'a non-finite bar renders as an empty chart')
})

check('a bar chart of one week is still a fact', () => {
  const one = resolveScope({ plan, entries: [ride('2026-09-08', 20)], scope: ALL, today: TODAY })
  ok(labels(one).some(l => /Miles per week/.test(l)))
})

check('climbing charts come after the general ones, never first', () => {
  // A workout log first (issue #31): with climbing in scope the Climbing group
  // still draws, but after Training, Distance, Strength and Effort.
  const names = metricsFor(plan, res({})).map(g => g.name)
  ok(names.includes('Climbing'), `no Climbing group: ${names}`)
  eq(names[0], 'Training')
  for (const g of ['Distance', 'Effort']) {
    if (names.includes(g)) ok(names.indexOf(g) < names.indexOf('Climbing'), `${g} after Climbing: ${names}`)
  }
  const hard = metricsFor(plan, res({ category: 'fingers' }))
    .flatMap(g => g.metrics).find(x => x.key === 'hardFingers')
  eq(hard.ref, undefined, 'the cap line went with the rule that enforced it')
  const ex = METRICS.map(m => m.group)
  eq(ex.indexOf('Climbing') > ex.lastIndexOf('Effort'), true, 'the registry orders Climbing last')
})

check("the plan's own specific charts survive, but only in their session's scope", () => {
  // Sixteen of these exist — CFmin, straddle reach, 4×4 rest. They are why the
  // old page was unreadable, and each is still a real number tied to a protocol.
  const entries = [
    did('2026-09-02', 'unilateral', { targetKg: 17, rpe: 5 }),
    did('2026-09-09', 'unilateral', { targetKg: 18, rpe: 5 }),
    ride('2026-09-03', 12),
  ]
  const inScope = resolveScope({ plan, entries, scope: { ...ALL, session: 'unilateral' }, today: TODAY })
  ok(labels(inScope).some(l => /Sub-threshold target/.test(l)), 'the declared chart is missing')

  const out = resolveScope({ plan, entries, scope: { ...ALL, category: 'bike' }, today: TODAY })
  ok(!labels(out).some(l => /Sub-threshold target/.test(l)),
    'a finger protocol chart appeared under a bike filter')
})

check('a declared chart with one point is not drawn either', () => {
  const entries = [did('2026-09-02', 'unilateral', { targetKg: 17 })]
  const r = resolveScope({ plan, entries, scope: ALL, today: TODAY })
  eq(declaredMetrics(plan, r), [])
})

check('every metric in the registry is renderable', () => {
  for (const m of METRICS) {
    ok(m.key && m.label && m.group, `${m.key}: missing key, label or group`)
    // 'pyramid' since #81: the grade pyramid, rows by whole grade.
    ok(['line', 'bar', 'pyramid'].includes(m.kind), `${m.key}: unknown kind ${m.kind}`)
    ok(typeof m.applies === 'function' && typeof m.series === 'function', `${m.key}: not a metric`)
  }
  const keys = METRICS.map(m => m.key)
  eq(keys.length, new Set(keys).size, 'duplicate metric keys')
})

/* ================================================================= totals === */

check('the totals add up what is in scope, and only that', () => {
  eq(totalsFor(plan, res({ category: 'bike' })).miles, 73.2)
  eq(totalsFor(plan, res({ category: 'run' })).miles, 8.1)
  eq(totalsFor(plan, res({ session: 'bike' })).miles + totalsFor(plan, res({ session: 'run' })).miles, 81.3)
  eq(totalsFor(plan, res({ category: 'fingers' })).miles, 0, 'hangboarding has no mileage')
})

check('A RENAMED CARD DOES NOT MAKE A BIKE RIDE A HARD FINGER DAY', () => {
  // `isHardEntry` falls through to "level 4 or more" for sessions whose finger
  // load is genuinely unknown in advance. An entry whose card has been renamed
  // used to resolve to NOTHING and hit that fallback — so the nine pre-pivot bike
  // rides became hard finger days the moment the card was renamed, inverting the
  // one thing this predicate exists to guarantee.
  const oldRide = {
    id: 'old-1', kind: 'daily', date: '2026-09-06',
    data: { optId: 'other-training', level: 4, done: true, minutes: 120,
            out: { activity: 'bike', distance: 40, rpe: 9 } },
  }
  const r = resolveScope({ plan, entries: [oldRide], scope: ALL, today: TODAY })
  eq(totalsFor(plan, r).hardFingerDays, 0, 'a savage ride costs the fingers nothing')
  eq(totalsFor(plan, r).miles, 40, 'and it is still a ride')
})

check('a commute adds miles and adds no load', () => {
  const commute = {
    id: 'c1', kind: 'daily', date: '2026-09-08',
    data: { optId: 'log-workout', level: 1, done: true, minutes: 9, training: false,
            out: { activity: 'bike', distance: 1.75, rpe: 3 } },
  }
  const withIt = totalsFor(plan, resolveScope({ plan, entries: [...LOG, commute], scope: ALL, today: TODAY }))
  const without = totalsFor(plan, res({}))
  // Absolute, not a difference: the totals are rounded to one decimal, and
  // subtracting two rounded numbers is how you get 1.7999999999999972.
  eq(without.miles, 81.3)
  eq(withIt.miles, 83.1, 'the miles count')
  eq(withIt.load, without.load, 'the load does not')
  eq(withIt.sessions, without.sessions + 1, 'and it is still a thing he did')
})

check('hard finger days are counted on what he LOGGED', () => {
  // lib/fingers.js: the logged answer, then the plan's declaration.
  eq(totalsFor(plan, res({})).hardFingerDays, 4)
  eq(totalsFor(plan, res({ category: 'run' })).hardFingerDays, 0)
})

check('the headline time is kept in minutes, so a short week is not rounded to nothing', () => {
  // Progress leads with workouts and time (issue #43). Rounded to whole hours,
  // two 20-minute runs read as "0"; the page formats the minutes itself.
  const short = (date) => did(date, 'log-workout', { activity: 'run', duration: 20 }, { minutes: 20 })
  const t = totalsFor(plan, resolveScope({ plan, entries: [short('2026-09-14'), short('2026-09-15')], scope: ALL, today: TODAY }))
  eq(t.minutes, 40)
  eq(t.hours, 1)
})

check('an empty scope totals to zero rather than to NaN', () => {
  const t = totalsFor(plan, res({ category: 'swim' }))
  eq(t, { sessions: 0, days: 0, rests: 1, minutes: 0, hours: 0, miles: 0, yards: 0, load: 0, hardFingerDays: 0 })
})

check('the week axis covers the window even where nothing was logged', () => {
  // A gap week has to be a visible zero rather than a missing bar, or a fortnight
  // off reads as a fortnight that never happened.
  const r = resolveScope({ plan, entries: [ride('2026-08-24', 10), ride('2026-09-14', 10)],
    scope: ALL, today: TODAY })
  const weeks = weeksIn(r, TODAY)
  eq(weeks, ['2026-08-24', '2026-08-31', '2026-09-07', '2026-09-14'])
  const bars = metricsFor(plan, r).flatMap(g => g.metrics).find(m => m.key === 'miles').points
  eq(bars.map(b => b.y), [10, 0, 0, 10])
})

/* ===================================================== planned lifting (#74) === */

// The shapes the app writes: a logged row names its exercise by `key`; a planned
// workout done on the sheet keeps its sets on the plan, its `out` empty.
const keyed = (date, key, sets) =>
  did(date, 'log-workout', { activity: 'lift', rpe: 6, lifts: [{ uid: `${key}-1`, key, name: key, sets }] })
const plannedLift = (date, key, sets, out = { activity: 'lift', category: 'lift' }) => did(date, 'planned', out, {
  plan: { title: 'Push', category: 'lift', blocks: [{ id: 'b0', name: 'Push', category: 'lift', items: [{
    id: 'b0i0', kind: 'lift', name: key, exercise: key, implement: 'barbell',
    sets: sets.map((x, i) => ({ id: `b0i0s${i}`, reps: null, weight: null, seconds: null, ...x })) }] }] },
})
const LIFTING = [
  keyed('2026-09-04', 'bench-press', [{ reps: '8', weight: '135' }]),
  plannedLift('2026-09-08', 'bench-press', [{ reps: 8, weight: 145 }, { reps: 8, weight: 150 }]),
  plannedLift('2026-09-12', 'bench-press', [{ reps: 5, weight: 160 }]),
]
const lres = (scope, entries = LIFTING) => resolveScope({ plan, entries, scope: { ...ALL, ...scope }, today: TODAY })

check('a logged row names its exercise by key, and the exercise filter and its charts find it', () => {
  const r = lres({ exercise: 'bench-press' }, [LIFTING[0], keyed('2026-09-11', 'bench-press', [{ reps: '6', weight: '150' }])])
  eq(r.entries.length, 2, 'rows written by the lift log were invisible to the filter')
  const m = metricsFor(plan, r).flatMap(g => g.metrics).find(x => x.key === 'topLoad')
  eq(m.points.map(p => p.y), [135, 150])
})

check('a planned workout done on the sheet is lifting: the filter, the top set and the volume see its sets', () => {
  const r = lres({ exercise: 'bench-press' })
  eq(r.entries.length, 3)
  ok(scopeOptions({ plan, entries: LIFTING, today: TODAY }).exercises.some(e => e.value === 'bench-press'), 'not offered as an exercise')
  const ms = metricsFor(plan, r).flatMap(g => g.metrics)
  eq(ms.find(x => x.key === 'topLoad').points.map(p => p.y), [135, 150, 160])
  eq(ms.find(x => x.key === 'exVolume').points.map(p => p.y), [8 * 135, 8 * 145 + 8 * 150, 5 * 160])
})

check('a shared copy with nothing in its out still files under its plan’s kind', () => {
  // Copies shared before #74 carried no activity; their plan says what they were.
  const copy = plannedLift('2026-09-10', 'bench-press', [{ reps: 8 }], {})
  eq(lres({ category: 'lift' }, [copy]).entries.length, 1, 'a copy with an empty out was not Lift')
})


/* ============================================ climbing and correctness (#81) === */

const metric = (r, key) => metricsFor(plan, r).flatMap(g => g.metrics).find(m => m.key === key)
const at = (entries, scope = {}) => resolveScope({ plan, entries, scope: { ...ALL, ...scope }, today: TODAY })

check('F5: two hard workouts on ONE date are one hard finger day, in the week and the total', () => {
  // A split night: max hangs, then repeaters. One exposure, not two.
  const r = at([hangs('2026-09-02'), did('2026-09-02', 'repeaters', { rpe: 8, hardFingers: true }, { level: 4 })])
  eq(totalsFor(plan, r).hardFingerDays, 1)
  eq(metric(r, 'hardFingers').points.find(p => p.x === '2026-08-31').y, 1)
})

check('F5: hard workouts on two dates are two', () => {
  const r = at([hangs('2026-09-02'), hangs('2026-09-03')])
  eq(totalsFor(plan, r).hardFingerDays, 2)
  eq(metric(r, 'hardFingers').points.find(p => p.x === '2026-08-31').y, 2)
})

check('F6: the doubled lead laps\' per-lap grades are routes on the chart', () => {
  const laps = (date, grades) => did(date, 'lead-laps', { rpe: 6, sets: { doubles: [{ reps: grades.length, grades }] } })
  const r = at([laps('2026-09-02', [10.1, 10.2]), laps('2026-09-09', [10.2, 10.3])])
  // They are routes, in the route pyramid. Lead laps are volume by declaration
  // (fingerLoad light), so they are not a hardest send (#97 review): see below.
  eq(pyramidOf(r, plan, 'yds'), [{ band: 10, label: '5.10', sent: 4, tried: 4 }])
  eq(metric(r, 'hardestRoute'), undefined, 'lead laps drew a hardest-sent line')
})

check('F6: an old integer route grade is not a boulder, and off-ladder is not plotted', () => {
  // hardestYds is the route field whatever number is in it: a 10 typed before the
  // ladder is an off-ladder route, never V10.
  // And a per-climb route grade typed as an integer (8, 9) is an off-ladder ROUTE:
  // the number guess read it as V8 and V9.
  const oldClimbs = (date, grade) => did(date, 'fun-sport', { sets: { routes: [{ reps: 1, climbs: [{ grade }] }] } })
  const r = at([
    did('2026-09-02', 'fun-sport', { hardestYds: 10 }),
    did('2026-09-09', 'fun-sport', { hardestYds: 10.4 }),
    did('2026-09-12', 'fun-sport', { hardestYds: 10.45 }),
    oldClimbs('2026-09-05', 8), oldClimbs('2026-09-06', 9),
    did('2026-09-03', 'fun-boulder', { hardest: 4 }),
    did('2026-09-10', 'fun-boulder', { hardest: 5 }),
  ])
  eq(metric(r, 'hardestBoulder').points.map(p => p.y), [4, 5], 'a route leaked into the boulders')
  eq(metric(r, 'hardestRoute'), undefined, 'an off-ladder route was plotted as a rung')
})

check('hardest SENT: a fall or a down-climb only is not the hardest send', () => {
  const sport = (date, climbs) => did(date, 'fun-sport', { sets: { routes: [{ reps: climbs.length, climbs }] } })
  const r = at([
    sport('2026-09-02', [{ grade: 10.3, fell: true }, { grade: 10.1 }]),
    sport('2026-09-09', [{ grade: 11.2, outcome: 'fell' }, { grade: 10.25, outcome: 'send' }, { grade: 12.1, down: 'only' }]),
  ])
  const m = metric(r, 'hardestRoute')
  eq(m.points.map(p => m.fmtY(p.y)), ['5.10−', '5.10c'])
})

check('the route axis is the ladder the log is written on', () => {
  // A plus/minus log's axis steps 5.10 → 5.10+ with no letter rung between
  // (the full ladder labelled its ticks 5.10c, 5.12b on a log that never used them).
  const sport = (date, grade) => did(date, 'fun-sport', { sets: { routes: [{ reps: 1, climbs: [{ grade }] }] } })
  const pm = metric(at([sport('2026-09-02', 10.2), sport('2026-09-09', 10.3)]), 'hardestRoute')
  eq(pm.points[1].y - pm.points[0].y, 1, 'one rung apart')
  eq(pm.points.map(p => pm.fmtY(p.y)), ['5.10', '5.10+'])
  ok(![0, 1, 2, 30].map(pm.fmtY).some(l => /[a-d]$/.test(l)), 'a letter tick on a plus/minus log')
  const letters = metric(at([sport('2026-09-02', 10.15), sport('2026-09-09', 11.05)]), 'hardestRoute')
  eq(letters.points.map(p => letters.fmtY(p.y)), ['5.10b', '5.11a'])
  eq(letters.points[1].y - letters.points[0].y, 3, '5.10b, c, d, 5.11a')
})

check('an open-ended session has no estimated minutes or load until time is recorded', () => {
  const workout = { plan: { blocks: [], minutes: null }, minutes: null }
  const totals = out => totalsFor(plan, at([did('2026-09-02', 'planned', out, workout)]))
  eq(totals({ rpe: 4 }).minutes, 0)
  eq(totals({ rpe: 4 }).load, 0)
  eq(totals({ rpe: 4, minutesSpent: 15 }).load, 60)
})

check('F7: a legacy typed correction is the time, not the card\'s estimate', () => {
  // fun-sport's card says 120 minutes; this one was corrected to 12 before minutesSpent existed.
  const e = did('2026-09-02', 'fun-sport', { rpe: 5 }, { minutes: 12, minutesSource: 'typed' })
  const r = at([e])
  eq(totalsFor(plan, r).minutes, 12)
  eq(totalsFor(plan, r).load, 60, 'effort is RPE × the corrected minutes')
  eq(metric(r, 'minutes').points.find(p => p.y > 0).y, 0.2)
})

check('F7: a time chart says when it leans on the card\'s estimate', () => {
  const guessed = did('2026-09-02', 'fun-sport', { rpe: 5 }, { minutes: undefined })
  const typed = did('2026-09-03', 'fun-sport', { rpe: 5, minutesSpent: 40 })
  ok(/1 workout uses the card's estimate/.test(metric(at([guessed, typed]), 'minutes').help || ''), 'no estimate note')
  eq(metric(at([typed]), 'minutes').help, undefined, 'a note over measured time')
})

check('F9: a run and a ride are not one speed line', () => {
  const r6 = did('2026-09-02', 'log-workout', { activity: 'run', distance: 3, speed: 6 })
  const b16 = did('2026-09-09', 'log-workout', { activity: 'bike', distance: 20, speed: 16 })
  eq(metric(at([r6, b16]), 'speed'), undefined, 'a sport switch drawn as a speed trend')
  ok(metric(at([ride('2026-09-01', 10), ride('2026-09-08', 12)]), 'speed'), 'two rides should still chart')
})

check('F9: the top set compares one implement and one weight meaning', () => {
  const row = (date, implement, weight, extra = {}) => did(date, 'log-workout', { activity: 'lift',
    lifts: [{ key: 'bench-press', name: 'Bench', implement, implementLabel: implement === 'db' ? 'Dumbbell' : 'Barbell', ...extra, sets: [{ reps: 8, weight }] }] })
  const r = at([row('2026-09-01', 'db', 50), row('2026-09-04', 'barbell', 135), row('2026-09-08', 'barbell', 145)],
    { exercise: 'bench-press' })
  const m = metric(r, 'topLoad')
  eq(m.points.map(p => p.y), [135, 145], 'the dumbbell set was compared with the bar')
  ok(/On the barbell/.test(m.help), `the chart does not say what it compares: ${m.help}`)
})

check('F9: a hold gets its seconds, and no weight × reps', () => {
  const plank = (date, seconds) => did(date, 'log-workout', { activity: 'lift',
    lifts: [{ key: 'plank', name: 'Plank', sets: [{ seconds, weight: '' }] }] })
  const r = at([plank('2026-09-01', 45), plank('2026-09-08', 60)], { exercise: 'plank' })
  eq(metric(r, 'exHold').points.map(p => p.y), [45, 60])
  eq(metric(r, 'exVolume'), undefined)
})

check('F10: two sessions on one date are one point, the better of the two', () => {
  const r = at([ride('2026-09-01', 10), did('2026-09-01', 'log-workout', { activity: 'bike', distance: 5, speed: 18 }), ride('2026-09-08', 12)])
  eq(metric(r, 'speed').points, [{ x: '2026-09-01', y: 18 }, { x: '2026-09-08', y: 15 }])
})

check('F10: a date line is spaced by time, not by record', () => {
  // Nov 1, Nov 2 and Dec 2: the third point is a month away, not one step.
  const xs = ['2026-11-01', '2026-11-02', '2026-12-02']
  const x = timeX(xs, 0, 310)
  eq(Math.round(x(0)), 0)
  eq(Math.round(x(2)), 310)
  ok(x(1) < 20, `Nov 2 sits ${x(1)} along, as if it were halfway`)
  eq(timeX(['2026-11-01'], 0, 100)(0), 50, 'one point is centred')
  eq(timeX(['a', 'b', 'c'], 0, 100)(1), 50, 'non-dates are still spaced by order')
})

check('F17: bodyweight keeps to the period', () => {
  const bw = (date, lb) => ({ id: `bw-${date}`, kind: 'bodyweight', date, data: { lb } })
  const all = [bw('2026-08-03', 186), bw('2026-09-08', 184), bw('2026-09-14', 183), bw('2026-09-14', 182)]
  eq(bodyweightSeries(all, '2026-09-07'), [{ x: '2026-09-08', y: 184 }, { x: '2026-09-14', y: 182 }])
  eq(bodyweightSeries(all, null).length, 3, 'all time is all of it, one point per date')
})

check('the pyramid: sends and tries per whole grade, letters and plus/minus in one row', () => {
  const sport = (date, climbs) => did(date, 'fun-sport', { sets: { routes: [{ reps: climbs.length, climbs }] } })
  const r = at([
    sport('2026-09-02', [{ grade: 10.05 }, { grade: 10.3, outcome: 'fell' }, { grade: 11.15, outcome: 'flash' }]),
    sport('2026-09-09', [{ grade: 10.1, fell: true }, { grade: 10.45 }]),
    did('2026-09-10', 'fun-sport', { hardestYds: 10.2 }),
  ])
  eq(pyramidOf(r, plan, 'yds'), [
    { band: 11, label: '5.11', sent: 1, tried: 1 },
    { band: 10, label: '5.10', sent: 2, tried: 4 },
  ])
  eq(pyramidOf(r, plan, 'v'), [], 'no boulders, no boulder rows')
  ok(metric(r, 'routePyramid'), 'no route pyramid drawn')
  eq(metric(r, 'boulderPyramid'), undefined, 'an empty pyramid was drawn')
})

check('climbing charts come last, the pyramid among them', () => {
  const r = at([...LOG, did('2026-09-03', 'fun-boulder', { hardest: 4, sets: { problems: [{ reps: 6 }] } })])
  const names = metricsFor(plan, r).map(g => g.name)
  eq(names.filter(n => n !== 'This session').at(-1), 'Climbing')
  const climbing = metricsFor(plan, r).find(g => g.name === 'Climbing').metrics.map(m => m.key)
  ok(climbing.includes('boulderPyramid') && climbing.includes('climbs'), `climbing charts: ${climbing}`)
  eq(metric(r, 'climbs').points.find(p => p.x === '2026-08-31').y, 6)
})

check('the first question is the activity: climbing, lift, run, bike, swim, other', () => {
  eq(ACTIVITY_SCOPES.map(a => a.key), ['climbing', 'lift', 'run', 'bike', 'swim', 'other'])
  eq(activityScopeOf(hangs('2026-09-02'), plan), 'climbing', 'a hangboard card is climbing')
  eq(activityScopeOf(ride('2026-09-02', 3), plan), 'bike')
  eq(activityScopeOf(lift('2026-09-02', 'bench-press', []), plan), 'lift')
  eq(activityScopeOf(did('2026-09-02', 'log-workout', { activity: 'kayak' }), plan), 'other')
  eq(activityScopeOf(did('2026-09-02', 'core', {}), plan), 'other', 'support work is not a sport of its own')
  // A planned workout that names only its category files by that category's discipline.
  eq(activityScopeOf(did('2026-09-02', 'planned', { category: 'lift' }), plan), 'lift')
})

check('the categories are the SECOND question, inside the activity picked', () => {
  const all = scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null })
  eq(all.activities.map(a => a.value), ['climbing', 'lift', 'run', 'bike'])
  const climbing = scopeOptions({ plan, entries: LOG, today: TODAY, weeks: null, activity: 'climbing' })
  eq(climbing.categories.map(c => c.value).sort(), ['fingers', 'pe'], 'Bike offered beside Fingers')
  eq(res({ activity: 'climbing' }).entries.length, 4)
  eq(res({ activity: 'climbing', category: 'pe' }).entries.length, 1)
})

check('a grade band narrows to the sessions that touched it', () => {
  const sport = (date, climbs) => did(date, 'fun-sport', { sets: { routes: [{ reps: climbs.length, climbs }] } })
  const entries = [sport('2026-09-02', [{ grade: 10.05 }]), sport('2026-09-09', [{ grade: 11.3 }]), did('2026-09-10', 'fun-boulder', { hardest: 4 })]
  const o = scopeOptions({ plan, entries, today: TODAY, weeks: null })
  // Boulders, then routes, each easiest first: a ladder, not a popularity list.
  eq(o.bands.map(b => b.label), ['V4', '5.10', '5.11'])
  eq(o.bands.map(b => b.value), ['v:4', 'yds:10', 'yds:11'])
  eq(at(entries, { band: 'yds:10' }).entries.length, 1)
  eq(describeScope({ plan, scope: { ...ALL, band: 'v:4' }, options: o }), 'V4 · all time')
})

check('a climbing row reads as its climbs: "8 routes · hardest 5.10+"', () => {
  const opt = plan.dailyMenu.find(m => m.id === 'fun-sport')
  eq(climbLine(opt, { sets: { routes: [{ reps: 8 }] }, hardestYds: 10.3 }), '8 routes · hardest 5.10+')
})

check('#97 F1: Climbs per week counts the climbs described, never the prefilled count', () => {
  // The regrade's week: 10 prefilled with 3 described, then 5 prefilled with 2: 5, not 15.
  const blank = { grade: '', fell: false, felt: '', style: '' }
  const night = (n, said) => Array.from({ length: n }, (_, i) => (i < said.length ? { ...blank, ...said[i] } : blank))
  const r = at([
    did('2026-09-02', 'fun-boulder', { sets: { problems: [{ reps: 10, climbs: night(10, [{ grade: 3, outcome: 'send' }, { grade: 4, outcome: 'fell' }, { grade: 4, outcome: 'fell' }]) }] } }),
    did('2026-09-03', 'fun-sport', { sets: { routes: [{ reps: 5, climbs: night(5, [{ grade: 10.2, outcome: 'send' }, { grade: 9.2 }]) }] } }),
  ])
  eq(metric(r, 'climbs').points.find(p => p.x === '2026-08-31').y, 5)
})

check('#97 F3: with Climbing picked, the Climbing charts lead; on the whole page they follow', () => {
  const entries = [...LOG, did('2026-09-03', 'fun-boulder', { hardest: 4, sets: { problems: [{ reps: 6 }] } })]
  const picked = metricsFor(plan, at(entries, { activity: 'climbing' })).map(g => g.name)
  eq(picked[0], 'Climbing', `groups: ${picked}`)
  const whole = metricsFor(plan, at(entries)).map(g => g.name)
  eq(whole.filter(n => n !== 'This session').at(-1), 'Climbing', 'the unfiltered page still ends on climbing')
  // Inside the group, what was climbed by grade comes first.
  const keys = metricsFor(plan, at(entries, { activity: 'climbing' }))[0].metrics.map(m => m.key)
  ok(keys.indexOf('boulderPyramid') < keys.indexOf('climbs') && keys.indexOf('climbs') >= 0, `climbing order: ${keys}`)
})

check('#97 review: ARC and other volume days are not a hardest send, so never a decline', () => {
  // The seed's Sep 14 and Sep 21: two ARC days, laps at 5.7 to 5.11−, then 5.7 to
  // 5.10. Per session they drew "▼ 5.11− → 5.9 since Sep 14". (Dated two weeks earlier
  // here, Aug 31 and Sep 7, so both fall before the suite's TODAY.)
  const arc = (date, rows) => did(date, 'arc', { rpe: 5, sets: { bout: rows.map(grades => ({
    reps: grades.length, seconds: null, climbs: grades.map(grade => ({ grade, outcome: 'send' })) })) } })
  const sep14 = arc('2026-08-31', [[7.2, 8.2, 10.2, 10.1, 11.1, 7.2, 8.2, 10.2, 7.2], [9.2, 10.3, 7.2, 8.2, 7.2, 10.2, 7.2, 8.2]])
  const sep21 = arc('2026-09-07', [[7.2, 8.2, 7.2, 8.2, 9.2, 7.2, 8.2, 7.2, 8.2, 7.2, 9.2, 10.2], [7.2, 8.2, 7.2, 8.2, 9.2, 7.2]])
  const opt = (id) => plan.dailyMenu.find(m => m.id === id)
  ok(volumeCard(opt('arc'), plan) && volumeCard(opt('lead-laps'), plan) && volumeCard(opt('economy'), plan), 'endurance cards are volume')
  ok(!volumeCard(opt('fun-sport'), plan) && !volumeCard(opt('board'), plan), 'a limit or a free day is not')
  ok(!volumeCard({ id: 'x', sched: {} }, plan), 'a card that declares nothing is kept')
  const r = at([sep14, sep21])
  eq(metric(r, 'hardestRoute'), undefined, 'two ARC days drew a hardest-sent line')
  // Their climbs still count where volume belongs.
  ok(pyramidOf(r, plan, 'yds').some(row => row.band === 11), 'the ARC 5.11- left the pyramid')
  ok(metric(r, 'climbs').points.some(p => p.y === 17), 'the ARC laps left Climbs per week')
  // With a free day beside them, the line is the free day alone.
  const sport = (date, grade) => did(date, 'fun-sport', { sets: { routes: [{ reps: 1, climbs: [{ grade, outcome: 'send' }] }] } })
  const mixed = metric(at([sep14, sport('2026-09-02', 10.2), sep21, sport('2026-09-09', 10.1)]), 'hardestRoute')
  eq(mixed.points.map(p => `${p.x} ${mixed.fmtY(p.y)} ${p.of}`), ['2026-09-02 5.10 fun-sport', '2026-09-09 5.10− fun-sport'])
})

check('#97 F7: the hardest sent is the best of each week, its change measured within one card', () => {
  const sport = (date, grade) => did(date, 'fun-sport', { sets: { routes: [{ reps: 1, climbs: [{ grade, outcome: 'send' }] }] } })
  const crag = (date, grade) => did(date, 'crag-day', { sets: { burns: [{ reps: 1, climbs: [{ grade, outcome: 'send' }] }] } })
  const m = metric(at([sport('2026-09-02', 11.1), crag('2026-09-09', 10.2)]), 'hardestRoute')
  eq(m.points.map(p => p.of), ['fun-sport', 'crag-day'])
  eq(deltaBase(m.points), null, 'no change is claimed between two different sessions')
  // Two sessions in one week: one point, the harder, on the day it was sent.
  const week = metric(at([sport('2026-09-01', 10.2), crag('2026-09-02', 9.2), sport('2026-09-09', 10.3)]), 'hardestRoute')
  eq(week.points.map(p => `${p.x} ${week.fmtY(p.y)}`), ['2026-09-01 5.10', '2026-09-09 5.10+'])
  // Like with like: the change is from the same card's earliest point.
  const like = metric(at([sport('2026-09-01', 10.2), crag('2026-09-09', 9.2), sport('2026-09-15', 10.3)]), 'hardestRoute')
  eq(deltaBase(like.points).x, '2026-09-01')
  // Points that say nothing about what they are of compare first to last, as before.
  eq(deltaBase([{ x: 'a', y: 1 }, { x: 'b', y: 2 }]).x, 'a')
  eq(deltaBase([{ x: 'a', y: 1 }]), null, 'one point is no change')
})

console.log(failed ? `\n${failed} progress test(s) failed` : '\nall progress tests pass')
process.exit(failed ? 1 : 0)
