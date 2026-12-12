/* Lift logging, and the fields a card asks for:
 *   node app/lifts.test.js
 *
 * Two pure modules that landed together on 2026-09-10 and are two halves of one
 * complaint — *Log a workout* was one fixed form for everything, so a lifting
 * day was logged against boxes asking for its distance and incline, and there
 * was nowhere at all to put six exercises with their own sets and load.
 *
 * `lib/outputs.js` decides which fields are questions, and — the part worth
 * testing hardest — what happens to an answer when it stops being one.
 * `lib/lifts.js` is the shape of a logged lift and the arithmetic over it.
 *
 * Run against the REAL plan.json, because the catalog and the gates are content
 * and a case written against a fixture would pass while the shipped card asked
 * a runner for its sets.
 */

import { readFileSync, existsSync } from 'node:fs'
import {
  fieldVisible, visibleOutputs, pruneHidden, pruneAttached, derivedValue, filledBy,
} from './src/lib/outputs.js'
import {
  catalogOf, exerciseOf, implementsFor, implementLabel, weightLabelFor, searchExercises, recentExercises,
  addLift, removeLift, patchLift, addLiftSet, removeLiftSet, setLiftSet, moveLift,
  liftsIn, liftSets, liftReps, liftVolume, liftSummary, liftsLine, lastLift, LIFT_FIELD,
  weightModesFor, weightModeOf, weightLabelOf, weightPatch, nextWeightMode, rememberedWeightMode,
  weightModeWords, liftFieldIn, weightBoxOf, liftMeasure, measureFor, muscleName, blankSet, canSwitchMeasure,
  liftsDone, planLifts, liftedLine, implementChoices,
  lastTimeFill, fillLift, lastTimeWhen, withFills, copyDownFills, canCopyDown, unfills, cardKey, cardIdentity, rememberedImplement, defaultImplement, weightUnit, weightMeaning, pickerGroupFor,
  isDropSet, setNumbers, workingSets, canDrop, memoText, MEMO_MAX, lastMemo,
} from './src/lib/lifts.js'
import { removalWords } from './src/lib/removal.js'
import { isRepeatable, extraEntryId } from './src/lib/store.js'
import { gateResolver, catalogOf as activityCatalog } from './src/lib/activities.js'
import { levelFor } from './src/lib/level.js'
import { minutesFor } from './src/lib/minutes.js'
import { acceptNumberText, numOrNull } from './src/lib/numtext.js'
import { createRequire } from 'node:module'

const plan = JSON.parse(readFileSync(new URL('../test/fixtures/plan.json', import.meta.url), 'utf8'))
const other = plan.dailyMenu.find(m => m.id === 'log-workout')
const liftField = other.outputs.find(f => f.key === 'lifts')

let failed = 0
const check = (name, fn) => {
  try {
    fn()
    console.log(`  PASS  ${name}`)
  } catch (err) {
    failed++
    console.error(`  FAIL  ${name}\n        ${err.message}`)
  }
}
const eq = (got, want, what = '') => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what || 'value'}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)
  }
}
const ok = (cond, msg) => { if (!cond) throw new Error(msg) }
// What "last time" says, without the row it read (`row`, which "use last time" fills from, #93).
const said = (p) => (p ? { date: p.date, implement: p.implement, summary: p.summary } : p)
// Since 2026-09-14 a field may gate on what the CATALOG says about the activity
// (`shape`, `elevation`, `incline`) rather than on a list of activity keys, so
// the card needs its resolver to be asked what is on screen. See outputs.js.
const derive = gateResolver(other)
const keys = (out) => visibleOutputs(other, out, derive).map(f => f.key)

/* ============================================================ the gates === */

check('an empty card is ONE question', () => {
  // Not seven. The activity is what makes the rest of them mean anything, and a
  // form that shows everything until told otherwise is the thing being fixed.
  eq(keys({}), ['activity'])
})

check('a run asks about distance, and a lift does not', () => {
  // The full shape matrix across all four form shapes lives in quota.test.js.
  // What this file is about is the distinction it was written for: a lift form
  // and a cardio form are not the same form.
  const run = keys({ activity: 'run' })
  ok(run.includes('distance'), 'a run has no distance field')
  ok(run.includes('speed') && run.includes('elevation'),
    'an outdoor run should record its pace and its elevation')
  ok(!run.includes('incline'), 'incline is a treadmill setting, not a road')
  ok(!run.includes('lifts'), 'a run is being asked for its exercises')

  const lift = keys({ activity: 'lift' })
  eq(lift, ['activity', 'lifts', 'duration', 'rpe'], 'the lift form')
  for (const k of ['distance', 'speed', 'elevation', 'incline']) {
    ok(!lift.includes(k), `a lift is still being asked for its ${k}`)
  }
})

check('every activity keeps the two fields that count', () => {
  // Duration and effort are declared `{ activity: "*" }` rather than as a list
  // of every option, so adding an activity to the card cannot silently drop
  // them. Effort in particular sets the day's load level.
  for (const a of activityCatalog(other.outputs.find(f => f.key === 'activity')).activities) {
    const shown = keys({ activity: a.key })
    ok(shown.includes('duration'), `${a.key} does not ask how long it took`)
    ok(shown.includes('rpe'), `${a.key} does not ask how hard it was`)
  }
})

check('a swim is counted the way a pool is counted', () => {
  // Changed on 2026-09-14: a swim used to share the running form and be measured
  // in miles. It now has its own shape — yards and laps — because that is how a
  // pool session is actually read back, and half-iron training turns on it.
  const swim = keys({ activity: 'swim' })
  ok(swim.includes('poolDistance') && swim.includes('laps'), 'a swim is counted in yards and laps')
  ok(!swim.includes('distance'), 'and not in miles')
  ok(!swim.includes('incline') && !swim.includes('elevation'), 'a swim is climbing hills')
})

check('an unanswered gate hides, and "*" needs an answer too', () => {
  eq(fieldVisible({ when: { activity: ['run'] } }, {}), false, 'unanswered list gate')
  eq(fieldVisible({ when: { activity: '*' } }, {}), false, 'unanswered wildcard')
  eq(fieldVisible({ when: { activity: '*' } }, { activity: 'lift' }), true, 'answered wildcard')
  eq(fieldVisible({ when: { activity: '*' } }, { activity: '' }), false, 'blank string is not an answer')
  eq(fieldVisible({}, {}), true, 'an ungated field')
})

check('every gate a gate can be satisfied', () => {
  // All of a `when` block has to pass, not any of it.
  const f = { when: { activity: ['lift'], mood: ['good'] } }
  eq(fieldVisible(f, { activity: 'lift' }), false, 'one of two')
  eq(fieldVisible(f, { activity: 'lift', mood: 'good' }), true, 'both')
})

/* ====================================================== dropping answers === */

check('correcting a run to a lift takes the miles with it', () => {
  // Hidden data that still charts is a log that disagrees with itself: a
  // distance on a bench-press day reaches the day's stats line and the coach's
  // digest with nothing on screen to explain it. Same rule as the per-climb
  // detail in lib/grades.js.
  const run = { activity: 'run', duration: 38, distance: 3.1, speed: 4.9, elevation: 210, rpe: 6 }
  const fixed = pruneHidden(other, { ...run, activity: 'lift' }, derive)
  eq(fixed, { activity: 'lift', duration: 38, rpe: 6 })
})

check('clearing the activity clears everything that hung off it', () => {
  const out = { activity: 'run', duration: 38, distance: 3.1, rpe: 6 }
  const { activity, ...rest } = out
  eq(pruneHidden(other, rest, derive), {})
})

check('the app-level fields are not the plan\'s to prune', () => {
  // Time spent, the note, an attached workout and the sets belong to the app and
  // declare no gate. Pruning one because the plan does not mention it would
  // delete a correction the user typed.
  const out = {
    activity: 'lift', minutesSpent: 52, improve: 'start with the row',
    elapsedMin: 50, startedAt: '2026-09-09T18:00:00.000Z', sets: { x: [{ reps: 3 }] },
  }
  eq(pruneHidden(other, out, derive), out)
})

check('a session with no gates is returned untouched', () => {
  const board = plan.dailyMenu.find(m => m.id === 'board')
  const out = { angle: 25, problems: 9, rpe: 8 }
  ok(pruneHidden(board, out) === out, 'an ungated session was rebuilt for nothing')
})

/* ================================================= what a service filled === */

check('a pruned fill stops claiming credit for itself', () => {
  // The fill works off the fields the card DECLARES, because picking the
  // activity is what turns the rest into questions. So a workout labelled as a
  // lift can still fill a distance — and pruning has to take the `filled` note
  // with the value, or detaching would try to give back a blank it never took.
  const out = {
    activity: 'lift', duration: 45, distance: 3.1,
    whoop: { id: 'w1', sport: 'weightlifting', minutes: 45, filled: { activity: 'lift', duration: 45, distance: 3.1 } },
  }
  const next = pruneAttached(other, out, derive)
  eq(next.distance, undefined, 'the distance survived a lift day')
  eq(next.whoop.filled, { activity: 'lift', duration: 45 }, 'the filled note')
})

check('a fill that survives whole keeps its snapshot as it was', () => {
  const out = {
    activity: 'run', duration: 38, distance: 3.1,
    strava: { id: 1, filled: { activity: 'run', duration: 38, distance: 3.1 } },
  }
  eq(pruneAttached(other, out, derive).strava.filled, { activity: 'run', duration: 38, distance: 3.1 })
})

check('the tag names the service, and only while the value is still its own', () => {
  const out = { duration: 38, whoop: { filled: { duration: 38 } } }
  eq(filledBy(out, 'duration'), 'WHOOP')
  eq(filledBy({ ...out, duration: 40 }, 'duration'), null, 'a number he typed over')
  eq(filledBy({ duration: 38 }, 'duration'), null, 'a number he typed himself')
  eq(filledBy({ distance: 3, strava: { filled: { distance: 3 } } }, 'distance'), 'Strava')
})

check('average speed is worked out, not asked for', () => {
  const f = { derive: 'speed' }
  eq(derivedValue(f, { distance: 3.1, duration: 38 }), 4.9)
  eq(derivedValue(f, { distance: 3.1 }), null, 'half the inputs is no answer')
  eq(derivedValue(f, { distance: 0, duration: 38 }), null, 'nothing out of a zero distance')
  eq(derivedValue({}, { distance: 3.1, duration: 38 }), null, 'an undeclared field')
  // The card's speed field declares it, or nothing above is reachable.
  eq(other.outputs.find(f2 => f2.key === 'speed').derive, 'speed')
})

/* ================================================== more than one a day === */

check('the two container cards are the repeatable ones, and the only ones', () => {
  ok(isRepeatable(other), 'log-workout cannot be logged twice')
  // `planned` joined it on 2026-09-17. Both are CONTAINERS — a card whose
  // identity comes from what the user put in it rather than from a protocol — and a
  // day with a planned swim and a planned lift on it is two of them. Every other
  // card in the menu is one specific session, and tapping "add" twice on the hip
  // block is a double tap rather than a second session.
  const repeatable = plan.dailyMenu.filter(m => isRepeatable(m)).map(m => m.id).sort()
  eq(repeatable, ['log-workout', 'planned'], 'something else claims to be repeatable')
})

check('a second one of it is a second entry; a double tap is not', () => {
  const iso = '2026-09-09'
  const day = []
  const first = extraEntryId(iso, 'log-workout', day, { fresh: true })
  eq(first, `daily-${iso}-log-workout`, 'the first one keeps the id it always had')
  day.push({ id: first })

  // The ordinary path is idempotent on purpose: tapping "add" twice on the hip
  // block writes one entry, and every device computes the same id for it.
  eq(extraEntryId(iso, 'hips', [{ id: `daily-${iso}-hips` }]), `daily-${iso}-hips`)

  const second = extraEntryId(iso, 'log-workout', day, { fresh: true })
  eq(second, `daily-${iso}-log-workout-2`)
  day.push({ id: second })
  eq(extraEntryId(iso, 'log-workout', day, { fresh: true }), `daily-${iso}-log-workout-3`)
})

check('the run and the lift are two different days-worth of numbers', () => {
  // Which is the point of them being two entries: one card, two workouts, and
  // the level and the length come off each one separately.
  const run = { activity: 'run', duration: 38, rpe: 8 }
  const lift = { activity: 'lift', duration: 52, rpe: 5 }
  eq(minutesFor(other, run), 38)
  eq(minutesFor(other, lift), 52)
  eq(levelFor(other, run), 4, 'a hard run')
  eq(levelFor(other, lift), 2, 'a steady lift')
})

/* ========================================================== the catalog === */

check('the catalog is content, and it is not small', () => {
  const cat = catalogOf(liftField)
  ok(cat.exercises.length >= 150, `only ${cat.exercises.length} exercises in the catalog`)
  ok(cat.implements.length >= 10, 'too few implements to describe a gym')
  ok(cat.groups.length >= 8, 'too few muscle groups to browse by')
  // Every exercise resolves, is in a declared group, and names only implements
  // that exist — a typo here is a movement the user cannot log or a blank dropdown.
  const impl = new Set(cat.implements.map(i => i.value))
  const seen = new Set()
  for (const ex of cat.exercises) {
    ok(ex.key && ex.name, `an exercise with no key or name: ${JSON.stringify(ex)}`)
    ok(!seen.has(ex.key), `duplicate exercise key ${ex.key}`)
    seen.add(ex.key)
    ok(cat.groups.includes(ex.group), `${ex.key} is in undeclared group ${ex.group}`)
    for (const i of ex.implements || []) ok(impl.has(i), `${ex.key} names unknown implement ${i}`)
    ok(implementsFor(liftField, ex.key).length > 0, `${ex.key} can be loaded with nothing`)
  }
})

check('every implement says what its weight column MEANS', () => {
  // "Row 30 lb" is a dumbbell in one hand or a bar on the floor, and a log that
  // calls both of them "lb" is one you cannot read back in six weeks.
  for (const i of catalogOf(liftField).implements) {
    ok(i.value && i.label && i.weightLabel, `implement missing a field: ${JSON.stringify(i)}`)
  }
  eq(weightLabelFor(liftField, 'dumbbell'), 'lb per hand')
  eq(weightLabelFor(liftField, 'barbell'), 'lb on the bar')
  eq(weightLabelFor(liftField, 'bodyweight'), 'added lb')
  eq(weightLabelFor(liftField, undefined), 'lb', 'an unanswered implement still labels the column')
})

check('the six exercises he described are all in there', () => {
  // Six common accessory lifts, each findable by the phrasing a user would type:
  // dumbbell bent-over row, seated dumbbell shoulder press, cable triceps
  // extension, bench press, straight-legged deadlift, seated external rotation.
  const wanted = [
    ['bent over row', 'bent-over-row'],
    ['seated shoulder press', 'seated-shoulder-press'],
    ['tricep extension', 'triceps-extension'],
    ['bench press', 'bench-press'],
    ['straight legged deadlift', 'stiff-leg-deadlift'],
    ['seated external rotation', 'external-rotation'],
  ]
  for (const [typed, key] of wanted) {
    const hits = searchExercises(liftField, typed).map(e => e.key)
    ok(hits.includes(key), `searching "${typed}" does not find ${key} (got ${hits.slice(0, 4)})`)
  }
  // And each of them can be loaded with the implement named above.
  const can = (key, value) => implementsFor(liftField, key).some(i => i.value === value)
  ok(can('bent-over-row', 'dumbbell'), 'no dumbbell bent-over row')
  ok(can('seated-shoulder-press', 'dumbbell'), 'no dumbbell seated press')
  ok(can('triceps-extension', 'cable'), 'no cable triceps extension')
  ok(can('bench-press', 'barbell'), 'no barbell bench press')
  ok(can('external-rotation', 'cable'), 'no cable external rotation')
})

check('the search ranks the exact thing first', () => {
  eq(searchExercises(liftField, 'bench')[0].key, 'bench-press')
  eq(searchExercises(liftField, 'deadlift')[0].key, 'deadlift')
  eq(searchExercises(liftField, 'rdl')[0].key, 'romanian-deadlift', 'an alias')
  eq(searchExercises(liftField, 'ohp')[0].key, 'overhead-press', 'an alias')
})

check('a multi-word search has to match every word', () => {
  const hits = searchExercises(liftField, 'bent row').map(e => e.key)
  ok(hits.includes('bent-over-row'), 'the obvious answer is missing')
  ok(!hits.includes('seated-cable-row'), '"bent row" matched a row that is not bent')
})

check('a muscle group is a way in, and no query browses', () => {
  // The picker's chip: that group and only that group (#63 review).
  const back = searchExercises(liftField, '', { group: 'Back' })
  ok(back.length > 10, 'a group chip finds almost nothing')
  ok(back.every(e => e.group === 'Back'), 'a group chip returned something from elsewhere')
  // The same word TYPED is a search: the group (and names with the word) first;
  // since #63 anything after them matched on what it works ("lower back").
  const typed = searchExercises(liftField, 'Back')
  const named = (e) => e.group === 'Back' || e.name.toLowerCase().includes('back')
  const firstOther = typed.findIndex(e => !named(e))
  ok(firstOther === -1 || typed.slice(firstOther).every(e => !named(e)),
    'a description match ranked ahead of the group')
  eq(searchExercises(liftField, '').length, 60, 'an empty query returns the catalog, capped')
  eq(searchExercises(liftField, 'zzzz'), [], 'a miss is a miss, not everything')
})

/* ================================================ typing a weight, key by key === */

check('a half-typed decimal stays in the box and the number keeps up with it', () => {
  eq(acceptNumberText('37'), { text: '37', emit: true, value: 37 })
  eq(acceptNumberText('37.'), { text: '37.', emit: true, value: 37 }, 'the dot survives; the number is still 37')
  eq(acceptNumberText('37.5'), { text: '37.5', emit: true, value: 37.5 })
  eq(acceptNumberText('.'), { text: '.', emit: false, value: null }, 'not a number yet — wait, do not clear')
  eq(acceptNumberText('.5'), { text: '.5', emit: true, value: 0.5 })
  eq(acceptNumberText(''), { text: '', emit: true, value: null }, 'an emptied box is an answer')
  eq(acceptNumberText('37,5'), { text: '37.5', emit: true, value: 37.5 }, 'a comma keyboard is a dot keyboard')
})

check('what is not a weight is refused rather than mangled', () => {
  eq(acceptNumberText('37a'), null)
  eq(acceptNumberText('37.5.'), null, 'one dot')
  eq(acceptNumberText('-5'), null, 'nothing weighs less than nothing')
  eq(acceptNumberText('1e3'), null)
  eq(acceptNumberText('12.', { decimal: false }), null, 'reps have no halves')
  eq(acceptNumberText('12', { decimal: false }), { text: '12', emit: true, value: 12 })
  eq(numOrNull(''), null); eq(numOrNull(null), null); eq(numOrNull('37.5'), 37.5); eq(numOrNull('x'), null)
})

/* ======================================================== the logged set === */

const session = () => {
  let list = []
  list = addLift(liftField, list, 'bent-over-row')
  list = patchLift(liftField, list, 'bent-over-row-1', { implement: 'dumbbell' })
  list = setLiftSet(list, 'bent-over-row-1', 0, { reps: 10, weight: 30 })
  list = addLiftSet(list, 'bent-over-row-1')
  list = addLiftSet(list, 'bent-over-row-1')
  return list
}

check('an exercise arrives with one blank set and nothing invented', () => {
  const list = addLift(liftField, [], 'bench-press')
  eq(list.length, 1)
  eq(list[0].key, 'bench-press')
  eq(list[0].name, 'Bench press', 'the name is stored, so the log survives the catalog')
  eq(list[0].sets, [{ reps: '', weight: '' }])
  // There is no prescription here to confirm, so a number in the box would be
  // the app's invention. Same rule as the card's own duration estimate.
  eq(list[0].implement, '', 'an implement it guessed at')
  eq(addLift(liftField, [], 'no-such-lift'), [], 'an unknown key adds nothing')
})

check('reordering moves one exercise and leaves every uid alone', () => {
  /*
   * The log's counterpart to `moveItem` on a prescription, added 2026-09-21 when
   * the two screens became one component. Simpler in one way that matters: a uid
   * is minted rather than positional, so a move renumbers NOTHING — which is why
   * this needs no equivalent of the prescription's landing id.
   */
  let list = addLift(liftField, [], 'bench-press')
  list = addLift(liftField, list, 'pec-deck')
  list = addLift(liftField, list, 'bent-over-row')
  const names = (l) => l.map(x => x.key)

  const down = moveLift(list, 'bench-press-1', 'down')
  eq(names(down), ['pec-deck', 'bench-press', 'bent-over-row'])
  eq(down.map(x => x.uid).sort(), list.map(x => x.uid).sort(), 'a move must not re-mint an id')

  const up = moveLift(down, 'bench-press-1', 'up')
  eq(names(up), names(list), 'and back again')

  // Off either end is a no-op that still answers, so no row special-cases itself.
  eq(names(moveLift(list, 'bench-press-1', 'up')), names(list))
  eq(names(moveLift(list, 'bent-over-row-1', 'down')), names(list))
  eq(names(moveLift(list, 'no-such-uid', 'down')), names(list))
})

check('a movement with one honest implement does not ask', () => {
  eq(addLift(liftField, [], 'pec-deck')[0].implement, 'machine')
})

check('the implement label travels with the value', () => {
  const list = patchLift(liftField, addLift(liftField, [], 'bench-press'), 'bench-press-1', { implement: 'cable' })
  eq(list[0].implement, 'cable')
  eq(list[0].implementLabel, 'Cable', 'the label has to survive a catalog edit too')
  eq(implementLabel(liftField, 'nonsense'), 'nonsense', 'an unknown value reads as itself')
})

check('a new set carries the last one forward, not the plan\'s guess', () => {
  // Copying what the user TYPED is a different thing from pre-filling what the plan
  // guessed: three sets of ten at thirty is one set entered and two confirmed.
  const list = session()
  eq(list[0].sets, [{ reps: 10, weight: 30 }, { reps: 10, weight: 30 }, { reps: 10, weight: 30 }])
  eq(setLiftSet(list, 'bent-over-row-1', 2, { reps: 7 })[0].sets[2], { reps: 7, weight: 30 },
    'the third set could not drop off')
})

check('the same movement twice in a day is two rows', () => {
  // Supersets and second blocks are real; identity is per row, not per exercise.
  let list = addLift(liftField, session(), 'bent-over-row')
  eq(list.map(l => l.uid), ['bent-over-row-1', 'bent-over-row-2'])
  // And removing the first must not mint an id that collides with the survivor.
  list = removeLift(list, 'bent-over-row-1')
  list = addLift(liftField, list, 'bent-over-row')
  eq(list.map(l => l.uid), ['bent-over-row-2', 'bent-over-row-3'])
})

check('an exercise never drops to zero sets', () => {
  // An exercise with no sets is one the user did not do, and the way to say that is to
  // remove the exercise.
  let list = addLift(liftField, [], 'bench-press')
  list = removeLiftSet(list, 'bench-press-1', 0)
  eq(list[0].sets, [{ reps: '', weight: '' }])
  eq(removeLift(list, 'bench-press-1'), [])
})

check('the totals add up, and a half-logged set does not fake a zero', () => {
  const out = { [LIFT_FIELD]: session() }
  eq(liftsIn(out).length, 1)
  eq(liftSets(out), 3)
  eq(liftReps(out), 30)
  eq(liftVolume(out), 900)
  // Reps with no load contribute nothing rather than zero-weight noise.
  const pressups = setLiftSet(addLift(liftField, [], 'push-up'), 'push-up-1', 0, { reps: 20 })
  eq(liftReps({ [LIFT_FIELD]: pressups }), 20, 'the reps still count')
  eq(liftVolume({ [LIFT_FIELD]: pressups }), 0, 'and they are not tonnage')
  eq(liftsIn({}), [], 'nothing logged is an empty list, not a crash')
  eq(liftSets({}), 0)
})

check('a set list reads back as a sentence', () => {
  eq(liftSummary(session()[0]), '3 × 10 @ 30 lb')
  const dropped = setLiftSet(session(), 'bent-over-row-1', 2, { reps: 7, weight: 25 })
  eq(liftSummary(dropped[0]), '10 @ 30 lb, 10 @ 30 lb, 7 @ 25 lb', 'a drop-off has to show')
  eq(liftSummary({ sets: [{ reps: 12, weight: '' }] }), '1 × 12', 'no load, no "@"')
  eq(liftSummary({ sets: [{ reps: '', weight: '' }] }), '', 'an untouched exercise says nothing')
  eq(liftSummary(null), '')
})

check('the session line is what the day list shows', () => {
  const out = { [LIFT_FIELD]: addLift(liftField, session(), 'bench-press') }
  eq(liftsLine(out), '2 exercises · 4 sets · 900 lb')
  eq(liftsLine({}), '', 'a card with no lifts on it says nothing at all')
})

check('what he lifted last time is findable, newest first', () => {
  const entries = [
    { id: 'a', kind: 'daily', date: '2026-09-01',
      data: { out: { [LIFT_FIELD]: [{ uid: 'bench-press-1', key: 'bench-press', implementLabel: 'Barbell', sets: [{ reps: 5, weight: 165 }] }] } } },
    { id: 'b', kind: 'daily', date: '2026-09-08',
      data: { out: { [LIFT_FIELD]: [{ uid: 'bench-press-1', key: 'bench-press', implementLabel: 'Barbell', sets: [{ reps: 5, weight: 175 }] }] } } },
    { id: 'c', kind: 'daily', date: '2026-09-09', deleted: true,
      data: { out: { [LIFT_FIELD]: [{ uid: 'bench-press-1', key: 'bench-press', sets: [{ reps: 5, weight: 999 }] }] } } },
  ]
  eq(said(lastLift(entries, 'bench-press')), { date: '2026-09-08', implement: 'Barbell', summary: '1 × 5 @ 175 lb' })
  eq(lastLift(entries, 'bench-press', 'b').date, '2026-09-01', 'the entry being edited is not its own history')
  eq(lastLift(entries, 'deadlift'), null, 'a movement he has never done')
  eq(lastLift([], 'bench-press'), null)
})

/* ================================================ what the weight means === */
// Issue #58: a Bulgarian split squat with ONE dumbbell, while the box insisted
// on "lb per hand".

const BSS = 'bulgarian-split-squat'
const day = (id, date, lifts) => ({ id, kind: 'daily', date, updatedAt: `${date}T10:00:00.000Z`, data: { out: { [LIFT_FIELD]: lifts } } })
check('picker recents: unique, on this side before this session, scoped to its group', () => {
  const lifted = key => ({ key, sets: [{ reps: 8 }] })
  const field = { exercises: [{ key: 'row', group: 'Back' }, { key: 'squat', group: 'Legs' }, { key: 'curl', group: 'Arms' }] }
  const history = [
    day('a', '2026-09-01', [lifted('squat'), lifted('row')]),
    day('b', '2026-09-02', [lifted('row'), lifted('old'), { key: 'curl', sets: [{}] }]),
    { ...day('c', '2026-09-02', [lifted('curl')]), deleted: true },
    day('d', '2026-09-03', [lifted('curl')]),
    day('e', '2026-09-04', [lifted('curl')]),
  ]
  const picks = (group = null) => recentExercises(field, history, 'd', group, '2026-09-05').map(e => e.key)
  eq(picks(), ['row', 'squat'])
  eq(picks('Legs'), ['squat'])
  eq(picks('Arms'), [])
})


check('weight modes: offered where they apply, nowhere else, the default first', () => {
  eq(weightModesFor(liftField, 'dumbbell'), [
    { value: 'pair', label: 'lb per hand', short: 'per hand', box: 'per hand' },
    { value: 'one', label: 'lb · one dumbbell', short: 'one dumbbell', box: '1 DB' },
  ])
  eq(weightModesFor(liftField, 'barbell').map(m => Boolean(m.partial)), [false, true], 'per side is the partial one')
  eq(weightModesFor(liftField, 'kettlebell').map(m => m.label), ['lb per hand', 'lb · one kettlebell'])
  for (const bar of ['barbell', 'ez-bar', 'trap-bar', 'smith', 'landmine']) {
    eq(weightModesFor(liftField, bar).map(m => m.value), ['total', 'side'], bar)
  }
  for (const one of ['machine', 'cable', 'bodyweight', 'band', 'assisted', '', undefined]) {
    eq(weightModesFor(liftField, one), [], `${one} has one meaning`)
  }
  // The default reads as the plan file declares it, whatever the code says.
  const own = { implements: [{ value: 'dumbbell', label: 'DB', weightLabel: 'lb each' }] }
  eq(weightModesFor(own, 'dumbbell')[0].label, 'lb each')
  // And content may replace the choices, or turn the switch off.
  const custom = { implements: [
    { value: 'dumbbell', label: 'DB', weightLabel: 'lb', weightModes: [{ value: 'a', label: 'lb A' }, { value: 'b', label: 'lb B' }] },
    { value: 'barbell', label: 'Bar', weightLabel: 'lb', weightModes: [] },
  ] }
  eq(weightModesFor(custom, 'dumbbell').map(m => m.value), ['a', 'b'])
  eq(weightModesFor(custom, 'barbell'), [])
})

check('weight modes: a new row is in the default and stores nothing new', () => {
  const [row] = addLift(liftField, [], 'bench-press')
  ok(!('weightMode' in row) && !('weightLabel' in row), `a fresh row grew mode keys: ${JSON.stringify(row)}`)
  const db = patchLift(liftField, addLift(liftField, [], BSS), `${BSS}-1`, { implement: 'dumbbell' })[0]
  ok(!('weightMode' in db), 'the default is not stored')
  eq(weightLabelOf(liftField, db), 'lb per hand')
  eq(nextWeightMode(liftField, db), 'one')
})

check('weight modes: one tap switches, the row says so, and a second tap comes back', () => {
  let list = patchLift(liftField, addLift(liftField, [], BSS), `${BSS}-1`, { implement: 'dumbbell' })
  list = patchLift(liftField, list, `${BSS}-1`, { weightMode: nextWeightMode(liftField, list[0]) })
  eq([list[0].weightMode, list[0].weightLabel], ['one', 'lb · one dumbbell'])
  eq(weightLabelOf(liftField, list[0]), 'lb · one dumbbell')
  list = setLiftSet(list, `${BSS}-1`, 0, { reps: 8, weight: 25 })
  eq(liftSummary(list[0]), '1 × 8 @ 25 lb · one dumbbell', 'the summary says the meaning when it is not the default')
  eq(nextWeightMode(liftField, list[0]), null, 'two meanings is a toggle')
  list = patchLift(liftField, list, `${BSS}-1`, { weightMode: null })
  ok(!('weightMode' in list[0]), 'back to the default leaves no mode behind')
  eq(list[0].weightLabel, 'lb per hand')
  eq(liftSummary(list[0]), '1 × 8 @ 25 lb')
  // A mode the implement does not have is not a mode.
  eq(patchLift(liftField, list, `${BSS}-1`, { weightMode: 'side' })[0].weightMode, undefined)
  eq(weightPatch(liftField, 'machine', 'one'), { weightMode: null, weightLabel: 'lb' })
})

check('weight modes: legacy rows read exactly as before', () => {
  // Every row logged before #58: no mode, sometimes no label at all.
  const old = { uid: 'x-1', key: BSS, name: 'Bulgarian split squat', implement: 'dumbbell', implementLabel: 'Dumbbell', sets: [{ reps: '10', weight: '30' }] }
  eq(weightModeOf(liftField, old), null)
  eq(weightLabelOf(liftField, old), 'lb per hand')
  eq(liftSummary(old), '1 × 10 @ 30 lb')
  eq(weightLabelOf(liftField, { ...old, implement: 'barbell' }), 'lb on the bar')
  eq(weightLabelOf(liftField, { ...old, implement: '' }), 'lb')
  // A stored mode the catalog has since dropped still reads as what was meant.
  eq(weightLabelOf({ implements: [] }, { ...old, weightMode: 'one', weightLabel: 'lb · one dumbbell' }), 'lb · one dumbbell')
  eq(liftVolume({ [LIFT_FIELD]: [old] }), 300)
})

check('weight modes, the rule: memory is read from LOGGED rows only, done and on or before today', () => {
  const TODAY = '2026-10-28'
  const rm = (es, o = {}) => rememberedWeightMode(liftField, es, o.key || BSS, o.implement || 'dumbbell', o.exclude ?? null, TODAY)
  const one = { uid: `${BSS}-1`, key: BSS, implement: 'dumbbell', weightMode: 'one', weightLabel: 'lb · one dumbbell', sets: [{ reps: 8, weight: 25 }] }
  const plain = { uid: `${BSS}-1`, key: BSS, implement: 'dumbbell', sets: [{ reps: 8, weight: 25 }] }
  // The tap test: one dumbbell yesterday, a new BSS today starts there.
  const log = [day('a', '2026-10-25', [one])]
  eq(rm(log), 'one')
  const [fresh] = patchLift(liftField, addLift(liftField, [], BSS), `${BSS}-1`,
    { implement: 'dumbbell', ...weightPatch(liftField, 'dumbbell', rm(log)) })
  eq([fresh.weightMode, weightLabelOf(liftField, fresh)], ['one', 'lb · one dumbbell'])
  // Per exercise and implement; never the entry being edited, never a deleted one.
  eq(rm(log, { key: 'split-squat' }), null)
  eq(rm(log, { implement: 'kettlebell' }), null)
  eq(rm(log, { exclude: 'a' }), null)
  eq(rm([{ ...log[0], deleted: true }]), null)
  // The newest logged row decides, and logging in the default again is a choice.
  eq(rm([...log, day('b', '2026-10-26', [plain])]), null)
  eq(rm([day('b', '2026-10-20', [plain]), ...log]), 'one')
  // Plan items are never choices: neither a model's default nor a switched one.
  const planned = (date, item) => ({ id: `p-${date}`, kind: 'daily', date, updatedAt: `${date}T09:00:00.000Z`,
    data: { plan: { blocks: [{ items: [{ kind: 'lift', exercise: BSS, implement: 'dumbbell', sets: [{ id: 'b0i0s0' }], ...item }] }] } } })
  eq(rm([...log, planned('2026-10-27', {})]), 'one', 'an untouched plan reset the memory')
  eq(rm([planned('2026-10-27', { weightMode: 'one' })]), null, 'a plan item counted as a choice')
  // Not after today, not on an entry marked undone, not a row with no number on it.
  eq(rm([...log, day('f', '2026-10-30', [plain])]), 'one', 'a future row reset the memory')
  const undone = { ...day('u', '2026-10-26', [plain]), data: { done: false, undone: true, out: { [LIFT_FIELD]: [plain] } } }
  eq(rm([...log, undone]), 'one', 'an entry marked undone reset the memory')
  eq(rm([...log, { ...undone, data: { ...undone.data, undone: undefined } }]), null, 'a past entry not marked undone is done (isDone)')
  eq(rm([...log, day('e', '2026-10-26', [{ ...plain, sets: [{ reps: '', weight: '' }] }])]), 'one', 'a blank row reset the memory')
  // A carried, implement-less row is nobody's choice either.
  eq(rm([...log, day('c', '2026-10-26', [{ ...plain, implement: '' }])]), 'one')
  // addLift applies it when the catalog picks the implement itself.
  const solo = { ...liftField, exercises: [{ key: 'solo', name: 'Solo', implements: ['dumbbell'] }] }
  const remembered = addLift(solo, [], 'solo', { entries: [day('a', '2026-10-25', [{ ...one, key: 'solo' }])] })[0]
  eq([remembered.implement, remembered.weightMode, remembered.weightLabel], ['dumbbell', 'one', 'lb · one dumbbell'])
})

check('weight modes: the box says it in a word or two, summaries in full', () => {
  const one = { key: BSS, implement: 'dumbbell', weightMode: 'one', sets: [{ reps: 8, weight: 25 }] }
  eq(weightBoxOf(liftField, one), '1 DB')
  eq(weightBoxOf(liftField, { ...one, weightMode: undefined }), 'per hand')
  eq(weightBoxOf(liftField, { ...one, implement: 'kettlebell' }), '1 KB')
  eq(weightBoxOf(liftField, { ...one, implement: 'barbell', weightMode: 'side' }), 'per side')
  eq(weightBoxOf(liftField, { ...one, implement: 'barbell', weightMode: undefined }), 'on the bar')
  eq(weightBoxOf(liftField, { ...one, implement: 'machine' }), null, 'no switch, no box words')
  eq(liftSummary(one, liftField), '1 × 8 @ 25 lb · one dumbbell')
})

check('weight modes: a new implement resets to its own default or remembered mode', () => {
  let list = patchLift(liftField, addLift(liftField, [], BSS), `${BSS}-1`, { implement: 'dumbbell', weightMode: 'one' })
  eq(list[0].weightMode, 'one')
  list = patchLift(liftField, list, `${BSS}-1`, { implement: 'barbell' })
  ok(!('weightMode' in list[0]), 'one dumbbell does not mean anything on a bar')
  eq(weightLabelOf(liftField, list[0]), 'lb on the bar')
  list = patchLift(liftField, list, `${BSS}-1`, { implement: 'smith', weightMode: 'side' })
  eq([list[0].weightMode, list[0].weightLabel], ['side', 'lb per side'])
  list = patchLift(liftField, list, `${BSS}-1`, { implement: 'bodyweight', weightMode: 'side' })
  ok(!('weightMode' in list[0]), 'bodyweight has no modes')
})

check('weight modes: a mode the implement does not offer reads as its default, and cycles from there', () => {
  const stale = { uid: 'r-1', key: 'bent-over-row', implement: 'barbell', weightMode: 'one', weightLabel: 'lb · one dumbbell', sets: [{ reps: 8, weight: 95 }] }
  eq(weightModeOf(liftField, stale), null)
  eq(weightLabelOf(liftField, stale), 'lb on the bar', 'a barbell row read as one dumbbell')
  eq(weightModeWords(liftField, stale), null)
  eq(nextWeightMode(liftField, stale), 'side')
  eq(liftSummary(stale, liftField), '1 × 8 @ 95 lb', 'the summary disagreed with the implement')
  eq(liftSummary(stale), '1 × 8 @ 95 lb', 'without a catalog the coded modes still apply')
  // Where the catalog no longer knows the implement at all, the stored label is what was meant.
  eq(weightLabelOf(liftField, { ...stale, implement: 'gone' }), 'lb · one dumbbell')
  // The header's words, and the summary without them.
  const one = { ...stale, implement: 'dumbbell' }
  eq(weightModeWords(liftField, one), 'one dumbbell')
  eq(liftSummary(one, liftField, { mode: false }), '1 × 8 @ 95 lb')
  eq(liftSummary(one, liftField), '1 × 8 @ 95 lb · one dumbbell')
  eq(lastLift([day('a', '2026-10-25', [stale])], 'bent-over-row', null, liftField).summary, '1 × 8 @ 95 lb')
})

check('weight modes: "as entered" follows what a mode means, not what it is called', () => {
  const custom = { ...liftField, implements: liftField.implements.map(i => (i.value === 'barbell'
    ? { ...i, weightModes: [{ value: 'bar', label: 'kg on the bar' }, { value: 'each', label: 'kg each side', short: 'each side', partial: true }] }
    : i)) }
  const each = { uid: 'z-1', key: 'deadlift', implement: 'barbell', weightMode: 'each', weightLabel: 'kg each side', sets: [{ reps: 5, weight: 60 }] }
  eq(liftsLine({ [LIFT_FIELD]: [each] }, custom), '1 exercise · 1 set · 300 lb as entered')
  eq(weightModeWords(custom, each), 'each side')
  // And a coded per side without the catalog to hand.
  eq(liftsLine({ [LIFT_FIELD]: [{ ...each, weightMode: 'side' }] }), '1 exercise · 1 set · 300 lb as entered')
  eq(liftFieldIn(other), liftField)
  eq(liftFieldIn(null), null)
})

check('weight modes: volume is as entered, and per side is not called a total', () => {
  const pair = { uid: 'a-1', key: 'a', implement: 'dumbbell', sets: [{ reps: 10, weight: 30 }] }
  const one = { uid: 'b-1', key: 'b', implement: 'dumbbell', weightMode: 'one', weightLabel: 'lb · one dumbbell', sets: [{ reps: 10, weight: 30 }] }
  const side = { uid: 'c-1', key: 'c', implement: 'barbell', weightMode: 'side', weightLabel: 'lb per side', sets: [{ reps: 5, weight: 45 }] }
  eq(liftVolume({ [LIFT_FIELD]: [pair, one] }), 600, 'per hand not doubled, one dumbbell not halved')
  eq(liftsLine({ [LIFT_FIELD]: [pair, one] }), '2 exercises · 2 sets · 600 lb')
  eq(liftVolume({ [LIFT_FIELD]: [pair, side] }), 525)
  eq(liftsLine({ [LIFT_FIELD]: [pair, side] }), '2 exercises · 2 sets · 525 lb as entered')
  eq(liftSummary(side), '1 × 5 @ 45 lb per side')
})

check('the catalog resolves by key', () => {
  eq(exerciseOf(liftField, 'bench-press').name, 'Bench press')
  eq(exerciseOf(liftField, 'nope'), null)
})

/* ======================================= the shared exercise library (#63) === */

// The fixture plan with the test library merged in, exactly as /api/content serves it.
const { mergeLibrary } = createRequire(import.meta.url)('../server/library.js')
const library = JSON.parse(readFileSync(new URL('../test/fixtures/exercises.json', import.meta.url), 'utf8'))
const merged = mergeLibrary(plan, library).dailyMenu.find(m => m.id === 'log-workout').outputs.find(f => f.key === 'lifts')
const keysOf = (list) => list.map(e => e.key)

check('search: what it works and needs finds it, every word somewhere', () => {
  const hits = keysOf(searchExercises(merged, 'lower abs no equipment'))
  ok(hits.includes('dead-bug') && hits.includes('reverse-crunch'), `missed: ${hits}`)
  ok(!hits.includes('plank'), 'a word that matches nothing on Plank still found it')
  ok(keysOf(searchExercises(merged, 'hip flexors')).includes('couch-stretch'), 'tags')
  ok(keysOf(searchExercises(merged, 'glutes', { limit: 1000 })).includes('wall-sit'), 'muscles in words: "glutes" for gluteal')
  // The plan names Dead bug's muscles (abs alone), so the library's are not read.
  ok(!keysOf(searchExercises(merged, 'obliques', { limit: 1000 })).includes('dead-bug'), 'the library\'s muscles beat the plan\'s')
  ok(keysOf(searchExercises(merged, 'wall')).includes('couch-stretch'), 'equipment')
  ok(keysOf(searchExercises(merged, 'shin')).includes('couch-stretch'), 'the steps')
  eq(searchExercises(merged, 'zzzz'), [], 'a miss is still a miss')
})

check('search: names still rank first, then what it works, then how it is done', () => {
  const plank = keysOf(searchExercises(merged, 'plank'))
  eq(plank[0], 'plank', 'the name no longer leads')
  const abs = searchExercises(merged, 'lower abs')
  ok(abs.every(e => !/lower abs/i.test(e.name)), 'precondition: nothing is CALLED lower abs')
  // "Crunch" names it; "lower abs" is said about it: a name match beats it.
  const crunch = keysOf(searchExercises(merged, 'crunch'))
  ok(crunch.indexOf('crunch') < crunch.indexOf('dead-bug') || !crunch.includes('dead-bug'), 'a description beat a name')
  // A step's word is the weakest evidence: tags rank above it.
  const hip = keysOf(searchExercises(merged, 'hip'))
  ok(hip.includes('couch-stretch'))
  // Description words match from their start: "abs" is not "tabs".
  const tabs = { exercises: [{ key: 'x', name: 'X', how: { gist: 'Hold the tabs.', steps: [] } }] }
  eq(searchExercises(tabs, 'abs'), [], 'matched inside a word')
})

check('search: fast enough over five hundred exercises', () => {
  const big = { ...merged, exercises: Array.from({ length: 5 }, (_, i) => merged.exercises.map(e => ({ ...e, key: `${e.key}-${i}` }))).flat().slice(0, 600) }
  searchExercises(big, 'warm')
  const t = Date.now()
  for (const q of ['l', 'lo', 'low', 'lowe', 'lower', 'lower a', 'lower ab', 'lower abs', 'lower abs no', 'lower abs no equipment']) searchExercises(big, q, { limit: 24 })
  ok(Date.now() - t < 200, `ten keystrokes took ${Date.now() - t} ms`)
})

check('muscles in words: the vocabulary people use', () => {
  eq(['gluteal', 'front-deltoids', 'quadriceps', 'lower-back', 'chest'].map(muscleName), ['glutes', 'front delts', 'quads', 'lower back', 'chest'])
})

check('a hold: a new one is seconds, summed as "3 × 45 s", with no volume', () => {
  eq(measureFor(merged, 'plank'), 'time')
  eq(measureFor(merged, 'dead-bug'), 'reps')
  eq(measureFor(liftField, 'plank'), 'reps', 'the plan alone has no holds')
  let list = addLift(merged, [], 'plank')
  eq(list[0].sets, [{ seconds: '', weight: '' }])
  eq(liftMeasure(list[0], merged), 'time')
  list = setLiftSet(list, list[0].uid, 0, { seconds: 45 })
  list = addLiftSet(addLiftSet(list, list[0].uid), list[0].uid)
  eq(list[0].sets, [{ seconds: 45, weight: '' }, { seconds: 45, weight: '' }, { seconds: 45, weight: '' }], 'a set carries the seconds forward')
  eq(liftSummary(list[0], merged), '3 × 45 s')
  list = setLiftSet(list, list[0].uid, 2, { seconds: 30, weight: 25 })
  eq(liftSummary(list[0], merged), '45 s, 45 s, 30 s @ 25 lb')
  eq(liftVolume({ lifts: list }), 0, 'seconds times a plate is not volume')
  eq(liftReps({ lifts: list }), 0)
  eq(liftsLine({ lifts: list }, merged), '1 exercise · 3 sets')
  const one = removeLiftSet(removeLiftSet(removeLiftSet(list, list[0].uid, 0), list[0].uid, 0), list[0].uid, 0)
  eq(one[0].sets, [{ seconds: '', weight: '' }], 'the last set out leaves a blank HOLD')
  eq(blankSet(), { reps: '', weight: '' }, 'the default is reps, as it always was')
})

check('a hold: a Plank logged as reps before the library reads exactly as before', () => {
  const old = { uid: 'plank-1', key: 'plank', name: 'Plank', group: 'Core', implement: 'bodyweight', sets: [{ reps: '60', weight: '' }, { reps: '45', weight: '' }] }
  eq(liftMeasure(old, merged), 'reps', 'the row\'s own sets decide, not the catalog')
  eq(liftSummary(old, merged), liftSummary(old, liftField), 'it reads differently once the catalog calls it a hold')
  eq(liftSummary(old, merged), '60, 45')
  eq(addLiftSet([old], 'plank-1')[0].sets.at(-1), { reps: '45', weight: '' })
  eq(removeLiftSet([{ ...old, sets: [old.sets[0]] }], 'plank-1', 0)[0].sets, [{ reps: '', weight: '' }])
  eq(liftVolume({ lifts: [old] }), 0)
  const entries = [{ id: 'a', kind: 'daily', date: '2026-10-01', data: { out: { lifts: [old] } } },
    { id: 'b', kind: 'daily', date: '2026-10-20', data: { out: { lifts: [{ ...old, uid: 'plank-2', sets: [{ seconds: '50', weight: '' }] }] } } }]
  eq(lastLift(entries, 'plank', null, merged).summary, '1 × 50 s', 'last time reads the newest, held')
  eq(lastLift(entries.slice(0, 1), 'plank', null, merged).summary, '60, 45')
  // A row with no sets at all to read falls back to the catalog.
  eq(liftMeasure({ key: 'plank', sets: [] }, merged), 'time')
})

/*
 * Ranking within a description match (#63 follow-up). The owner's own query
 * against the library's beginner core work: everything lands in one rank, and
 * the alphabet put Bird dog, Cat-cow and Cobra stretch first. A subset of #66's
 * entries (test/fixtures/exercises-search.json, from d3697f9) until it lands,
 * and the real file as well once it has.
 */
const topFor = (lib, q, n = 3) => {
  const f = mergeLibrary(plan, lib).dailyMenu.find(m => m.id === 'log-workout').outputs.find(o => o.key === 'lifts')
  return searchExercises(f, q, { limit: n }).map(e => e.key)
}
check('search: "lower abs no equipment" puts Dead bug and Reverse crunch in the top three', () => {
  const sets = [JSON.parse(readFileSync(new URL('../test/fixtures/exercises-search.json', import.meta.url), 'utf8'))]
  const real = new URL('../content/exercises.json', import.meta.url)
  if (existsSync(real)) sets.push(JSON.parse(readFileSync(real, 'utf8')))
  for (const lib of sets) {
    const top = topFor(lib, 'lower abs no equipment')
    ok(top.includes('dead-bug') && top.includes('reverse-crunch'), `top three: ${top.join(', ')}`)
  }
})

check('search: a phrase from one tag beats the same words from two, then more places saying it', () => {
  const ex = (key, name, extra) => ({ key, name, group: 'Core', ...extra })
  const lib = { version: 1, exercises: [
    ex('aa-split', 'Aa split', { tags: ['lower back', 'abs'], equipment: 'None' }),
    ex('zz-phrase', 'Zz phrase', { tags: ['lower abs'], equipment: 'Mat' }),
    ex('mm-mat', 'Mm mat', { tags: ['lower abs', 'no equipment'], equipment: 'Mat' }),
    ex('nn-none', 'Nn none', { tags: ['lower abs', 'no equipment'], equipment: 'None' }),
  ] }
  eq(topFor(lib, 'lower abs', 10).filter(k => /^(aa|zz|mm|nn)-/.test(k)).at(-1), 'aa-split', '"lower" from "lower back" ranked with the phrase')
  eq(topFor(lib, 'lower abs no equipment', 2), ['nn-none', 'mm-mat'], 'equipment "None" did not count for "no equipment"')
  // A name match still comes first, whatever the tags say.
  eq(searchExercises(merged, 'plank')[0].key, 'plank')
})

check('search: a library key joined to a plan exercise by another spelling still finds it', () => {
  const pushUp = (aka) => ({ dailyMenu: [{ id: 'log-workout', outputs: [{ key: 'lifts', type: 'lifts', exercises: [{ key: 'push-up', name: 'Push-up', group: 'Chest', ...aka }] }] }] })
  const field = (p, lib) => mergeLibrary(p, lib).dailyMenu[0].outputs[0]
  const viaSpelling = field(pushUp({}), { version: 1, exercises: [{ key: 'pushup', name: 'Pushup', group: 'Chest', aka: ['floor press-up'] }] })
  eq(keysOf(searchExercises(viaSpelling, 'pushup')), ['push-up'])
  eq(keysOf(searchExercises(viaSpelling, 'floor press')), ['push-up'], 'the library\'s own aliases were lost')
  const viaAlias = field(pushUp({ aka: ['press-up'] }), { version: 1, exercises: [{ key: 'pressup', tags: ['chest'] }] })
  eq(keysOf(searchExercises(viaAlias, 'pressup')), ['push-up'])
})

check('the picker\'s group chips stay exact once the library adds descriptions (#63 review)', () => {
  for (const g of ['Triceps', 'Chest', 'Core']) {
    const hits = searchExercises(merged, '', { group: g, limit: 1000 })
    ok(hits.length && hits.every(e => e.group === g), `the ${g} chip listed another group's exercise`)
  }
})

check('last time beside a hold is a hold; beside reps, reps (#63 review)', () => {
  const day = (id, date, sets) => ({ id, kind: 'daily', date, data: { out: { lifts: [{ uid: `${id}-1`, key: 'plank', name: 'Plank', sets }] } } })
  const entries = [day('a', '2026-10-20', [{ seconds: '45', weight: '' }]), day('b', '2026-10-24', [{ reps: '60', weight: '' }])]
  eq(lastLift(entries, 'plank', null, merged).summary, '1 × 60', 'with no measure, the newest of either')
  eq(lastLift(entries, 'plank', null, merged, 'time').summary, '1 × 45 s')
  eq(lastLift(entries, 'plank', null, merged, 'reps').summary, '1 × 60')
})

check('a new hold can be counted in reps instead, one tap, stored as the row\'s own sets (#63 review)', () => {
  let list = addLift(merged, [], 'plank')
  ok(canSwitchMeasure(merged, list[0]), 'a fresh hold offers no switch')
  list = patchLift(merged, list, list[0].uid, { measure: 'reps' })
  eq(list[0].sets, [{ reps: '', weight: '' }])
  eq(liftMeasure(list[0], merged), 'reps')
  ok(!('measure' in list[0]), 'the switch stored a field; the sets are the measure')
  list = setLiftSet(addLiftSet(list, list[0].uid), list[0].uid, 0, { weight: 10 })
  list = patchLift(merged, list, list[0].uid, { measure: 'time' })
  eq(list[0].sets, [{ seconds: '', weight: 10 }, { seconds: '', weight: '' }], 'a weight was lost on the way back')
  list = setLiftSet(list, list[0].uid, 0, { seconds: 30 })
  ok(!canSwitchMeasure(merged, list[0]), 'a switch offered with a count on the row')
  eq(patchLift(merged, list, list[0].uid, { measure: 'reps' }), list, 'a counted row was switched')
  ok(!canSwitchMeasure(merged, addLift(merged, [], 'dead-bug')[0]), 'a reps movement offers to be held')
})

check('a hold remembers its weight mode like any lift, from a row with seconds on it', () => {
  const row = { uid: 'w-1', key: 'wall-sit', name: 'Wall sit', implement: 'dumbbell', weightMode: 'one', weightLabel: 'lb · one dumbbell', sets: [{ seconds: '60', weight: '' }] }
  const entries = [{ id: 'a', kind: 'daily', date: '2026-10-01', updatedAt: '1', data: { done: true, out: { lifts: [row] } } }]
  eq(rememberedWeightMode(merged, entries, 'wall-sit', 'dumbbell', null, '2026-10-26'), 'one')
})

/*
 * D11 (#74): numbers on a planned workout ARE the log. The seed's shape: a plan
 * done on the sheet, its sets in the plan's own boxes, `out` with only the kind
 * on it, no run. Every lift reader goes through `liftsDone`.
 */
const D11_TODAY = '2026-11-08'
const pullPlan = (sets = [{ reps: 10, weight: 90 }, { reps: 10, weight: 90 }, { reps: 10, weight: 90 }], extra = {}) => ({
  v: 1, title: 'Pull', category: 'lift', activity: 'lift',
  blocks: [{ id: 'b0', name: 'Pull', category: 'lift', items: [{
    id: 'b0i0', uid: 'u-row', kind: 'lift', name: 'Bent-over row', exercise: 'bent-over-row', group: 'Back',
    implement: 'ez-bar', implementLabel: 'EZ bar', weightLabel: 'lb on the bar', ...extra,
    sets: sets.map((x, i) => ({ id: `b0i0s${i}`, reps: null, weight: null, seconds: null, distance: null, restSec: null, unit: null, note: '', ...x })),
  }] }],
})
const plannedOn = (date, data = {}) => ({ id: `daily-${date}`, kind: 'daily', date, updatedAt: `${date}T20:00:00Z`,
  data: { optId: 'planned', name: 'Pull', done: true, plan: pullPlan(), out: { activity: 'lift', category: 'lift' }, ...data } })
const freeRow = { id: 'daily-2026-09-09-other-training', kind: 'daily', date: '2026-09-09', updatedAt: 'a', data: { optId: 'log-workout', done: true,
  out: { lifts: [{ uid: 'bent-over-row-1', key: 'bent-over-row', name: 'Bent-over row', implement: 'dumbbell', implementLabel: 'Dumbbell',
    sets: [{ reps: 10, weight: 45 }, { reps: 10, weight: 45 }, { reps: 10, weight: 45 }] }] } } }

check('D11: a done plan with an empty out is what was lifted, in the runner’s row shape', () => {
  const rows = liftsDone(plannedOn('2026-11-07'), D11_TODAY)
  eq(rows, [{ uid: 'u-row', key: 'bent-over-row', name: 'Bent-over row', group: 'Back', implement: 'ez-bar', implementLabel: 'EZ bar',
    sets: [{ reps: 10, weight: 90 }, { reps: 10, weight: 90 }, { reps: 10, weight: 90 }] }])
  eq(liftsIn(plannedOn('2026-11-07').data.out), [], 'liftsDone read something into out')
})

check('D11: "last time" is the plan done yesterday, not the free-form log two months back', () => {
  const log = [freeRow, plannedOn('2026-10-20', { plan: pullPlan([{ reps: 10, weight: 85 }]) }), plannedOn('2026-11-07')]
  eq(said(lastLift(log, 'bent-over-row', 'daily-2026-11-08', liftField, null, D11_TODAY)),
    { date: '2026-11-07', implement: 'EZ bar', summary: '3 × 10 @ 90 lb' })
})

check('D11: a plan not done is not a log: still to come, untouched today (D10), or marked undone', () => {
  const later = plannedOn('2026-11-09', { done: false })
  const today = plannedOn(D11_TODAY, { done: false })
  const undone = plannedOn('2026-11-07', { done: false, undone: true })
  for (const [why, e] of [['a later day', later], ['today, untouched', today], ['marked undone', undone]]) {
    eq(liftsDone(e, D11_TODAY), [], why)
    eq(lastLift([freeRow, e], 'bent-over-row', null, liftField, null, D11_TODAY)?.date, '2026-09-09', why)
  }
  // Typed into today: done, and so lifted.
  const typed = plannedOn(D11_TODAY, { done: false, plan: pullPlan([{ reps: 8, weight: 95, typed: true }]) })
  eq(said(lastLift([freeRow, typed], 'bent-over-row', null, liftField, null, D11_TODAY)), { date: D11_TODAY, implement: 'EZ bar', summary: '1 × 8 @ 95 lb' })
})

check('D11: a run’s own row stands for its item; a blank logged row hides nothing', () => {
  const ran = plannedOn('2026-11-07', { out: { lifts: [{ uid: 'b0i0', key: 'bent-over-row', name: 'Bent-over row', implement: 'ez-bar', sets: [{ reps: 6, weight: 100 }] }] } })
  eq(liftsDone(ran, D11_TODAY).map(r => r.sets), [[{ reps: 6, weight: 100 }]], 'the item counted twice, or the run lost')
  const blank = plannedOn('2026-11-07', { out: { lifts: [{ uid: 'x', key: 'face-pull', name: 'Face pull', implement: '', sets: [{ reps: '', weight: '' }] }] } })
  eq(liftsDone(blank, D11_TODAY)[0].sets.length, 3, 'a blank row hid the plan')
})

// Review of #84: a logged row covers only what it logged.
const threeEx = () => {
  const p = pullPlan()
  const row = p.blocks[0].items[0]
  p.blocks[0].items = [row,
    { ...row, id: 'b0i1', uid: 'u-curl', name: 'Dumbbell curl', exercise: 'dumbbell-curl', implement: 'dumbbell', implementLabel: 'Dumbbell', sets: row.sets.map((x, i) => ({ ...x, id: `b0i1s${i}`, weight: 25 })) },
    { ...row, id: 'b0i2', uid: 'u-pull', name: 'Pull-up', exercise: 'pull-up', implement: 'bodyweight', implementLabel: 'Bodyweight', sets: row.sets.map((x, i) => ({ ...x, id: `b0i2s${i}`, weight: 0 })) }]
  return p
}

check('D11: one extra lift logged by hand on a planned workout: both it and the plan are lifted', () => {
  const extra = { uid: 'face-pull-1', key: 'face-pull', name: 'Face pull', implement: 'cable', sets: [{ reps: '15', weight: '30' }] }
  const e = plannedOn('2026-11-07', { out: { activity: 'lift', category: 'lift', lifts: [extra] } })
  eq(liftsDone(e, D11_TODAY).map(r => r.key), ['bent-over-row', 'face-pull'])
  eq(liftedLine(e, liftField, D11_TODAY), '2 exercises · 4 sets · 3,150 lb')
  eq(lastLift([freeRow, e], 'bent-over-row', 'daily-2026-11-08', liftField, null, D11_TODAY)?.summary, '3 × 10 @ 90 lb', 'the hand-logged lift hid the plan')
})

check('D11: a run that logged 1 of 3 exercises: that one from the run, the other two from the plan', () => {
  const run = { uid: 'b0i1', key: 'dumbbell-curl', name: 'Dumbbell curl', implement: 'dumbbell', sets: [{ reps: 12, weight: 30 }] }
  const e = plannedOn('2026-11-07', { plan: threeEx(), out: { activity: 'lift', lifts: [run] } })
  const rows = liftsDone(e, D11_TODAY)
  eq(rows.map(r => r.key), ['bent-over-row', 'dumbbell-curl', 'pull-up'])
  eq(rows[1].sets, [{ reps: 12, weight: 30 }], 'the run’s numbers were not the ones read')
  // A row without a uid stands for its item by exercise.
  const { uid: _u, ...noUid } = run
  eq(liftsDone({ ...e, data: { ...e.data, out: { lifts: [noUid] } } }, D11_TODAY).map(r => r.sets.length), [3, 1, 3])
})

check('D11: on its own day a plan counts only the sets typed into; from the next day, as written', () => {
  const p = threeEx()
  p.blocks[0].items[0].sets[0] = { ...p.blocks[0].items[0].sets[0], reps: 8, weight: 95, typed: true }
  const e = plannedOn(D11_TODAY, { done: false, plan: p })
  eq(liftsDone(e, D11_TODAY).map(r => [r.key, r.sets]), [['bent-over-row', [{ reps: 8, weight: 95 }]]], 'untouched targets counted as lifted today')
  eq(lastLift([e], 'dumbbell-curl', null, liftField, null, D11_TODAY), null, 'an untouched target is a last time today')
  eq(liftsDone(e, '2026-11-09').map(r => r.sets.length), [3, 3, 3], 'the day after, the plan is not read as written')
})

check('D11: sets with no number are left out; a hold reads as seconds; a circuit once a round', () => {
  eq(planLifts(pullPlan([{ reps: 10, weight: 90 }, {}])).flatMap(r => r.sets).length, 1, 'a blank set counted')
  eq(planLifts(pullPlan([{}])), [], 'an exercise with nothing on it counted')
  const plank = { blocks: [{ items: [{ kind: 'lift', exercise: 'plank', name: 'Plank', sets: [{ seconds: 45 }, { seconds: 45 }] }] }] }
  eq(planLifts(plank)[0].sets, [{ seconds: 45, weight: '' }, { seconds: 45, weight: '' }])
  const circuit = { blocks: [{ circuit: { work: 40, rest: 20, rounds: 3 }, items: [
    { kind: 'lift', exercise: 'crunch', name: 'Crunch', sets: [{ reps: 15 }] },
    { kind: 'lift', exercise: 'plank', name: 'Plank', sets: [{}] },
  ] }] }
  eq(planLifts(circuit).map(r => r.sets), [
    [{ reps: 15, weight: '' }, { reps: 15, weight: '' }, { reps: 15, weight: '' }],
    [{ seconds: 40, weight: '' }, { seconds: 40, weight: '' }, { seconds: 40, weight: '' }],
  ])
  eq(planLifts({ blocks: [{ items: [{ kind: 'interval', name: 'Row', sets: [{ distance: 500 }] }] }] }), [], 'an interval is not a lift')
})

check('D11: weight memory reads a done plan, the newest deciding', () => {
  const field = { ...liftField, implements: [...(liftField.implements || []), { value: 'ez-bar', label: 'EZ bar' }] }
  const old = { ...freeRow, data: { ...freeRow.data, out: { lifts: [{ ...freeRow.data.out.lifts[0], implement: 'ez-bar' }] } } }
  const side = plannedOn('2026-11-07', { plan: pullPlan(undefined, { weightMode: 'side', weightLabel: 'lb per side' }) })
  eq(rememberedWeightMode(field, [old, side], 'bent-over-row', 'ez-bar', null, D11_TODAY), 'side')
  eq(rememberedWeightMode(field, [old, plannedOn(D11_TODAY, { done: false, plan: pullPlan(undefined, { weightMode: 'side' }) })], 'bent-over-row', 'ez-bar', null, D11_TODAY),
    null, 'an untouched plan for today was read as a choice')
})

check('D11: the row line counts a done plan’s lifting', () => {
  eq(liftedLine(plannedOn('2026-11-07'), liftField, D11_TODAY), '1 exercise · 3 sets · 2,700 lb')
  eq(liftedLine(plannedOn(D11_TODAY, { done: false }), liftField, D11_TODAY), '', 'an untouched plan said what was lifted')
})

check('implementChoices: what the exercise declares, then Other… (#79)', () => {
  const all = catalogOf(liftField).implements
  const declares = liftField.exercises.find(e => Array.isArray(e.implements) && e.implements.length >= 2 && e.implements.length < all.length)
  const c = implementChoices(liftField, declares.key, declares.implements[0])
  eq(c.shown.map(i => i.value), implementsFor(liftField, declares.key).map(i => i.value), 'not the declared ones')
  ok(c.shown.length < all.length, 'every implement offered up front')
  ok(c.more, 'no Other… behind them')
  // The one it has now, even when the exercise does not declare it, stays visible.
  const odd = all.find(i => !declares.implements.includes(i.value))
  const kept = implementChoices(liftField, declares.key, odd.value)
  eq(kept.shown[0].value, odd.value, 'the implement it has went behind Other…')
  // An exercise that declares nothing offers what it has, and Other… for the rest.
  const none = { ...liftField, exercises: [{ key: 'thing', name: 'Thing', group: 'Other' }] }
  eq(implementChoices(none, 'thing', null).shown.length, 0, 'an undeclared exercise offered the whole list')
  eq(implementChoices(none, 'thing', all[0].value).shown.map(i => i.value), [all[0].value])
  ok(implementChoices(none, 'thing', null).more)
})

/* ===================================================== the set row (#93) === */

check('#93 last time in words, never the raw date', () => {
  eq(lastTimeWhen({ date: '2026-11-07' }, '2026-11-08'), 'Yesterday')
  ok(!/2026/.test(lastTimeWhen({ date: '2026-09-17' }, '2026-11-08')), 'an ISO date in the words')
  ok(/Sep/.test(lastTimeWhen({ date: '2026-09-17' }, '2026-11-08')) && /17/.test(lastTimeWhen({ date: '2026-09-17' }, '2026-11-08')), 'not "Thu, Sep 17"')
  eq(lastTimeWhen(null), '')
})

check('#93 use last time: blanks only, set by set, never adds a set, never overwrites', () => {
  const prior = lastLift([plannedOn('2026-11-07', { plan: pullPlan([{ reps: 10, weight: 90 }, { reps: 8, weight: 95 }]) })],
    'bent-over-row', null, liftField, null, D11_TODAY)
  const item = (sets, extra = {}) => ({ kind: 'lift', exercise: 'bent-over-row', implement: 'ez-bar', ...extra,
    sets: sets.map((x, i) => ({ id: `s${i}`, reps: null, weight: null, ...x })) })
  // Three blank sets: set 3 takes last time's last set.
  eq(lastTimeFill(liftField, item([{}, {}, {}]), prior), [
    { setId: 's0', patch: { reps: 10, weight: 90 } },
    { setId: 's1', patch: { reps: 8, weight: 95 } },
    { setId: 's2', patch: { reps: 8, weight: 95 } }])
  // A number typed stays; only its blank neighbour is filled.
  eq(lastTimeFill(liftField, item([{ reps: 12 }]), prior), [{ setId: 's0', patch: { weight: 90 } }])
  // Nothing blank: nothing to do, so the line is not a button.
  eq(lastTimeFill(liftField, item([{ reps: 5, weight: 100 }]), prior), [])
  // A different meaning: 90 on the bar is not 90 per side. Reps only.
  eq(lastTimeFill(liftField, item([{}], { weightMode: 'side' }), prior), [{ setId: 's0', patch: { reps: 10 } }])
  eq(lastTimeFill(liftField, item([{}], { implement: 'dumbbell' }), prior), [{ setId: 's0', patch: { reps: 10 } }])
  // The log's blank is '' and fills the same way.
  eq(lastTimeFill(liftField, { kind: 'lift', implement: 'ez-bar', sets: [{ id: '0', reps: '', weight: '' }] }, prior),
    [{ setId: '0', patch: { reps: 10, weight: 90 } }])
  eq(lastTimeFill(liftField, item([{}]), null), [], 'no last time, nothing to fill')
  eq(withFills([{ id: 'a', reps: null }, { id: 'b', reps: 3 }], [{ setId: 'a', patch: { reps: 9 } }]), [{ id: 'a', reps: 9 }, { id: 'b', reps: 3 }])
})

check('#93 a new exercise gets an implement: the one last lifted with, else what the catalog says', () => {
  const squatted = (date, implement, extra = {}) => ({ id: `d-${date}`, kind: 'daily', date, updatedAt: `${date}T10:00:00Z`,
    data: { optId: 'log-workout', done: true, ...extra, out: { lifts: [{ uid: 'back-squat-1', key: 'back-squat', name: 'Back squat',
      implement, sets: [{ reps: 5, weight: 185 }] }] } } })
  const undeclared = liftField.exercises.find(e => e.key === 'back-squat')
  ok(undeclared && !undeclared.implements, 'the fixture squat is meant to declare no implement')
  eq(rememberedImplement(liftField, [squatted('2026-10-01', 'barbell'), squatted('2026-11-01', 'smith')], 'back-squat', null, D11_TODAY), 'smith', 'not the newest')
  eq(rememberedImplement(liftField, [squatted('2026-11-01', 'smith', { done: false, undone: true })], 'back-squat', null, D11_TODAY), null, 'an undone day taught it')
  eq(rememberedImplement(liftField, [squatted('2026-11-09', 'smith')], 'back-squat', null, D11_TODAY), null, 'a later day taught it')
  eq(defaultImplement(liftField, 'back-squat', { entries: [squatted('2026-10-01', 'barbell')], today: D11_TODAY }), 'barbell')
  // Never lifted: what it declares first, else the one implement its equipment names.
  const goblet = liftField.exercises.find(e => Array.isArray(e.implements) && e.implements.length > 1)
  eq(defaultImplement(liftField, goblet.key, { today: D11_TODAY }), goblet.implements[0])
  const said = { ...liftField, exercises: [...liftField.exercises.filter(e => e.key !== 'back-squat'),
    { ...undeclared, equipment: 'Barbell and rack' }] }
  eq(defaultImplement(said, 'back-squat', { today: D11_TODAY }), 'barbell', 'the equipment line names a barbell')
  eq(defaultImplement({ ...said, exercises: [{ ...undeclared, equipment: 'Barbell or dumbbells' }] }, 'back-squat', { today: D11_TODAY }), '',
    'two named is still a question')
  eq(defaultImplement(liftField, 'back-squat', { today: D11_TODAY }), '', 'nothing says: still a question')
  // addLift uses it, and memory for the mode then works on it.
  const log = [squatted('2026-10-01', 'barbell')]
  log[0].data.out.lifts[0].weightMode = 'side'
  const [row] = addLift(liftField, [], 'back-squat', { entries: log })
  eq([row.implement, row.weightMode], ['barbell', 'side'], 'a hand-added squat starts on its bar, per side as last time')
})

check('#93 the box says one word; the card says what it means', () => {
  eq(['lb on the bar', 'lb per hand', 'added lb', 'lb of assistance', 'band or level', 'level', 'lb · one dumbbell', ''].map(weightUnit),
    ['lb', 'lb', 'lb', 'lb', 'level', 'level', 'lb', 'lb'])
  eq(weightMeaning(liftField, { implement: 'barbell' }), { words: 'on the bar', modes: 2 })
  eq(weightMeaning(liftField, { implement: 'barbell', weightMode: 'side' }), { words: 'per side', modes: 2 })
  eq(weightMeaning(liftField, { implement: 'dumbbell', weightMode: 'one' }), { words: 'one dumbbell', modes: 2 })
  eq(weightMeaning(liftField, { implement: 'assisted' }), { words: 'lb of assistance', modes: 1 })
  eq(weightMeaning(liftField, { implement: 'machine' }), null, 'plain pounds needs no words')
})

check('#93 the picker opens on the block’s group', () => {
  const bench = liftField.exercises.find(e => e.key === 'bench-press')
  const squat = liftField.exercises.find(e => e.key === 'back-squat')
  eq(pickerGroupFor(liftField, [{ exercise: 'back-squat' }, { exercise: 'back-squat' }, { exercise: 'bench-press' }], 'Main'), squat.group)
  eq(pickerGroupFor(liftField, [], 'Core finisher'), catalogOf(liftField).groups.includes('Core') ? 'Core' : null)
  eq(pickerGroupFor(liftField, [{ kind: 'interval', name: 'Zone 2' }], 'Ride'), null, 'a ride opens on everything')
  ok(bench.group !== squat.group, 'fixture')
})

check('#93 copy down: one set into every EMPTY set below it, nothing else, never typed', () => {
  const sets = [
    { id: 'a', reps: 10, weight: 90, typed: true },
    { id: 'b', reps: null, weight: null },
    { id: 'c', reps: 8, weight: null },          // has a number: left exactly as it is
    { id: 'd', reps: null, weight: null, typed: true }, // a stale mark on an empty set
  ]
  eq(copyDownFills(sets, 'a'), [{ setId: 'b', patch: { reps: 10, weight: 90 } }, { setId: 'd', patch: { reps: 10, weight: 90 } }])
  eq(copyDownFills(sets, 'b'), [], 'an empty set has nothing to copy')
  eq(copyDownFills(sets, 'd'), [], 'nothing below the last set')
  eq(copyDownFills(sets, 'nope'), [])
  // Above is never touched, and a set is never added or removed.
  eq(copyDownFills([{ id: 'x', reps: null }, { id: 'y', reps: 5, weight: 50 }, { id: 'z', reps: null, weight: null }], 'y'),
    [{ setId: 'z', patch: { reps: 5, weight: 50 } }])
  // A hold copies its seconds; the log's '' is empty too, and numbers come out as numbers.
  eq(copyDownFills([{ id: '0', seconds: '45', weight: '' }, { id: '1', seconds: '', weight: '' }], '0'), [{ setId: '1', patch: { seconds: 45 } }])
  // Laid on: the copied sets are NOT typed (filled, not done), even one that had a stale mark.
  const filled = withFills(sets, copyDownFills(sets, 'a'))
  eq(filled.map(x => [x.reps, x.weight, Boolean(x.typed)]), [[10, 90, true], [10, 90, false], [8, null, false], [10, 90, false]])
  eq(filled.length, sets.length, 'a set was added or removed')
  // Undo puts them back exactly, mark included.
  eq(withFills(filled, unfills(sets, copyDownFills(sets, 'a'))), sets)
  // ...but only the sets still as the copy left them (#93 review): a 95 typed into
  // set d and a ✓ on set b since the copy are the person's own, and stay.
  const fills = copyDownFills(sets, 'a')
  const later = filled.map(x => (x.id === 'd' ? { ...x, weight: 95, typed: true } : x.id === 'b' ? { ...x, typed: true } : x))
  eq(unfills(sets, fills, later), [], 'Undo wrote the old blanks over work done since')
  const oneLater = filled.map(x => (x.id === 'd' ? { ...x, weight: 95 } : x))
  eq(unfills(sets, fills, oneLater), [{ setId: 'b', patch: { reps: null, weight: null } }], 'an untouched copied set is not put back')
  eq(withFills(oneLater, unfills(sets, fills, oneLater)).map(x => [x.reps, x.weight]), [[10, 90], [null, null], [8, null], [10, 95]])
  // Offered on a set with a number whose next set is empty; hidden otherwise.
  eq(sets.map((_, i) => canCopyDown(sets, i)), [true, false, true, false])
  eq(canCopyDown([{ id: 'a', reps: 5 }, { id: 'b', reps: 5 }], 0), false, 'nothing empty under it')
})

check('#93 a card is its exercise: keyed by uid, so removing one moves no other card’s state', () => {
  const items = [{ id: 'b0i0', uid: 'u0', exercise: 'a' }, { id: 'b0i1', uid: 'u1', exercise: 'b' }]
  const renumbered = [{ ...items[1], id: 'b0i0' }]   // after removing the first: positional ids shift
  eq(cardKey(renumbered[0]), cardKey(items[1]), 'the key followed the place')
  eq(cardKey({ id: 'b0i0' }), 'i:b0i0', 'no uid yet: its id')
  ok(cardIdentity({ id: 'b0i0', exercise: 'a', name: 'A' }) !== cardIdentity({ id: 'b0i0', exercise: 'b', name: 'B' }), 'two exercises in one place read as one')
  eq(cardIdentity(items[0]), 'u0')
})

check('#93 copy down on a lift log row: the stored shape, nothing added', () => {
  let list = addLift(liftField, [], 'bench-press')
  const uid = list[0].uid
  list = setLiftSet(list, uid, 0, { reps: 5, weight: 135 })
  list = addLiftSet(list, uid); list = setLiftSet(list, uid, 1, { reps: '', weight: '' })
  list = addLiftSet(list, uid)
  const rows = list[0].sets.map((r, i) => ({ ...r, id: String(i) }))
  const fills = copyDownFills(rows, '0')
  const out = fills.reduce((l, f) => setLiftSet(l, uid, Number(f.setId), f.patch), list)
  eq(out[0].sets, [{ reps: 5, weight: 135 }, { reps: 5, weight: 135 }, { reps: 5, weight: 135 }])
  eq(fills.length, 2, 'both blank rows below set 1')
  eq(out[0].sets.length, 3, 'a row was added or removed')
})

check('#111 D F2: a circuit\'s counted exercise is one exercise in what was lifted, not two', () => {
  const blank = (n) => Array.from({ length: n }, () => ({ reps: '', weight: '' }))
  const e = { id: 'c', kind: 'daily', date: '2026-11-07', data: { done: true, plan: { blocks: [{ name: 'C', circuit: { work: 30, rest: 10, rounds: 2 }, items: [
    { id: 'b0i0', uid: 'u0', kind: 'lift', name: 'Bench press', exercise: 'bench-press', sets: [{ id: 'b0i0s0', reps: 10 }] },
    { id: 'b0i1', uid: 'u1', kind: 'lift', name: 'Plank', exercise: 'plank', sets: [{ id: 'b0i1s0', seconds: 30 }] },
    { id: 'b0i2', uid: 'u2', kind: 'lift', name: 'Bent-over row', exercise: 'bent-over-row', sets: [{ id: 'b0i2s0', reps: 8 }] }] }] },
  out: { lifts: [{ uid: 'b0i0', key: 'bench-press', name: 'Bench press', sets: blank(2) },
    { uid: 'b0i1', key: 'plank', name: 'Plank', sets: [{ seconds: 30, weight: '' }, { seconds: 30, weight: '' }] },
    { uid: 'b0i2', key: 'bent-over-row', name: 'Bent-over row', sets: blank(2) }] } } }
  const rows = liftsDone(e, '2026-11-08')
  eq(rows.map(r => r.key), ['bench-press', 'plank', 'bent-over-row'], 'a counted exercise was listed twice')
  eq(rows.reduce((n, r) => n + r.sets.length, 0), 6, '3 exercises × 2 rounds is 6 sets')
  eq(rows[0].sets[0].reps, 10, 'the plan\'s count is read, done as written, the next day')
  // On its own day, untyped, the blank row is what there is: once, not dropped, not doubled.
  const today = liftsDone({ ...e, date: '2026-11-08' }, '2026-11-08')
  eq(today.filter(r => r.key === 'bench-press').length, 1)
})

check('#111 D F3: "last time" on an earlier day\'s sheet is never a later session', () => {
  const lifted = (id, date, weight, extra = {}) => ({ id, kind: 'daily', date, ...extra, data: { done: true, out: { lifts: [{ uid: `${id}-1`, key: 'bent-over-row', name: 'Bent-over row', sets: [{ reps: 10, weight }] }] } } })
  const entries = [lifted('nov8', '2026-11-08', 40), lifted('nov7', '2026-11-07', 90), lifted('nov5', '2026-11-05', 85)]
  eq(lastLift(entries, 'bent-over-row', 'nov7', liftField, null, '2026-11-08').date, '2026-11-05', 'Nov 7 said last time was Nov 8')
  eq(lastLift(entries, 'bent-over-row', 'nov8', liftField, null, '2026-11-08').date, '2026-11-07', 'today\'s last time is the newest before it')
  eq(lastLift(entries, 'bent-over-row', null, liftField, null, '2026-11-08').date, '2026-11-08', 'no entry, no bound')
  // The same day: the session that came first is the last time of the one after it, never the reverse.
  const am = lifted('daily-2026-11-08', '2026-11-08', 50, {})
  const pm = { ...lifted('daily-2026-11-08-planned', '2026-11-08', 60), data: { ...lifted('x', '2026-11-08', 60).data, slot: 'extra' } }
  eq(lastLift([am, pm], 'bent-over-row', 'daily-2026-11-08', liftField, null, '2026-11-08'), null, 'the morning took the evening as its last time')
  eq(lastLift([am, pm], 'bent-over-row', 'daily-2026-11-08-planned', liftField, null, '2026-11-08').date, '2026-11-08')
})

check('#111 C F2: "Use" on an untouched card rebuilds last time\'s sets, and only where it may add one', () => {
  const prior = { date: '2026-11-01', row: { implement: 'barbell', sets: [{ reps: 10, weight: 95 }, { reps: 10, weight: 95 }, { reps: 8, weight: 100 }] } }
  const card = (sets) => ({ kind: 'lift', implement: 'barbell', sets })
  const blank = [{ id: 's0', reps: null, weight: null }]
  eq(lastTimeFill(liftField, card(blank), prior).length, 1, 'without grow, a fill never adds a set (a synced workout)')
  const fills = lastTimeFill(liftField, card(blank), prior, { grow: true })
  eq(fills.map(f => [f.setId, Boolean(f.add), f.patch.reps, f.patch.weight]), [['s0', false, 10, 95], [null, true, 10, 95], [null, true, 8, 100]])
  // Laid onto a plan's sets: three sets, the numbers as targets, no marks.
  const sets = withFills([{ id: 's0', reps: null, weight: null, unit: null, note: '' }], fills)
  eq(sets.map(x => [x.reps, x.weight, x.typed ?? null]), [[10, 95, null], [10, 95, null], [8, 100, null]])
  eq(sets.slice(1).every(x => !('id' in x)), true, 'an added set took another set\'s id')
  // Laid onto a logged row: three sets too.
  const list = [{ uid: 'u1', key: 'back-squat', implement: 'barbell', sets: [{ reps: '', weight: '' }] }]
  eq(fillLift(list, 'u1', fills.map((f, i) => (f.add ? f : { ...f, setId: String(i) })))[0].sets, [{ reps: 10, weight: 95 }, { reps: 10, weight: 95 }, { reps: 8, weight: 100 }])
  // Anything already on the card: blanks only, no set added.
  eq(lastTimeFill(liftField, card([{ id: 's0', reps: 12, weight: null }, { id: 's1', reps: null, weight: null }]), prior, { grow: true }).some(f => f.add), false)
  eq(lastTimeFill(liftField, card([{ id: 's0', reps: null, weight: null, typed: true }]), prior, { grow: true }).some(f => f.add), false)
  // As many sets as last time already: nothing to add.
  eq(lastTimeFill(liftField, card([{ id: 'a' }, { id: 'b' }, { id: 'c' }].map(x => ({ ...x, reps: null, weight: null }))), prior, { grow: true }).some(f => f.add), false)
})

/* ------------------------------------------------------------ drop sets and an exercise's own note */

check('a drop set is a set marked drop: numbered as nothing, the working sets 1, 2', () => {
  const sets = [{ reps: 10, weight: 90 }, { reps: 10, weight: 90 }, { reps: 8, weight: 70, drop: true }, { reps: 6, weight: 50, drop: true }]
  eq(setNumbers(sets), [1, 2, null, null])
  eq(workingSets(sets), 2)
  eq(sets.map(isDropSet), [false, false, true, true])
  eq(removalWords({ name: 'Curl', sets }, 2, { lastTakesItem: false }), 'Removed a drop set of Curl')
  eq(removalWords({ name: 'Curl', sets: [sets[0], sets[2], sets[1]] }, 2, { lastTakesItem: false }), 'Removed set 2 of Curl')
  eq(removalWords({ name: 'Curl', sets: sets.slice(0, 2) }, 1, { lastTakesItem: false }), 'Removed set 2 of Curl', 'a list with no drops reads as before')
})

check('adding a drop set: blank, marked; adding a set after one copies the last WORKING set', () => {
  const list = [{ uid: 'c1', key: 'curl', sets: [{ reps: '10', weight: '30' }] }]
  const dropped = addLiftSet(list, 'c1', { drop: true })
  eq(dropped[0].sets, [{ reps: '10', weight: '30' }, { reps: '', weight: '', drop: true }])
  eq(addLiftSet(dropped, 'c1')[0].sets.at(-1), { reps: '10', weight: '30' }, 'a new working set copied the drop')
  eq(addLiftSet(list, 'c1')[0].sets, [{ reps: '10', weight: '30' }, { reps: '10', weight: '30' }], 'a plain add is as it was')
})

check('volume and sets count a drop set as what it was; the summary says it after the working sets', () => {
  const row = { uid: 'c1', key: 'curl', sets: [{ reps: 10, weight: 30 }, { reps: 10, weight: 30 }, { reps: 8, weight: 20, drop: true }] }
  eq(liftVolume({ lifts: [row] }), 760)
  eq(liftSets({ lifts: [row] }), 3)
  eq(liftSummary(row), '2 × 10 @ 30 lb, drop 8 @ 20 lb')
  eq(liftSummary({ ...row, sets: [...row.sets, { reps: 6, weight: 10, drop: true }] }), '2 × 10 @ 30 lb, drops 8 @ 20 lb, 6 @ 10 lb')
  eq(liftSummary({ ...row, sets: row.sets.slice(0, 2) }), '2 × 10 @ 30 lb', 'no drops reads as before')
})

check('copy down and last time go like with like: working sets to working sets, drops to drops', () => {
  const sets = [{ id: 'a', reps: 10, weight: 90 }, { id: 'b', reps: null, weight: null }, { id: 'c', reps: null, weight: null, drop: true }]
  eq(copyDownFills(sets, 'a').map(f => f.setId), ['b'], 'a working set copied into a drop')
  eq(canCopyDown([sets[0], sets[2]], 0), false, 'Copy down offered over a drop')
  const prior = { row: { implement: 'barbell', sets: [{ reps: 10, weight: 95 }, { reps: 8, weight: 95 }, { reps: 7, weight: 65, drop: true }] } }
  const card = { kind: 'lift', implement: 'barbell', sets: [{ id: 's0', reps: null, weight: null }, { id: 's1', reps: null, weight: null, drop: true }] }
  eq(lastTimeFill(liftField, card, prior).map(f => [f.setId, f.patch.reps, f.patch.weight]), [['s0', 10, 95], ['s1', 7, 65]])
  // No drop last time: a drop is left blank, never handed a working set's numbers.
  const plain = { row: { implement: 'barbell', sets: [{ reps: 10, weight: 95 }] } }
  eq(lastTimeFill(liftField, card, plain).map(f => f.setId), ['s0'])
  // Grown from an untouched card, a drop stays a drop and an added set takes no mark of the last.
  const grown = lastTimeFill(liftField, { kind: 'lift', implement: 'barbell', sets: [{ id: 's0', reps: null, weight: null }] }, prior, { grow: true })
  eq(withFills([{ id: 's0', reps: null, weight: null, drop: true }], grown.filter(f => f.add)).map(x => x.drop === true), [true, false, true])
})

check('a done plan reads its drop sets as the log does (liftsDone); its note is read by lastMemo', () => {
  const entry = { id: 'p1', kind: 'daily', date: '2026-11-01', data: { done: true, plan: { blocks: [{ id: 'b0', items: [
    { id: 'b0i0', uid: 'U', kind: 'lift', name: 'Curl', exercise: 'curl', memo: 'slow down', implement: '', sets: [
      { id: 's0', reps: 10, weight: 30 }, { id: 's1', reps: 8, weight: 20, drop: true }] },
  ] }] } } }
  const [row] = liftsDone(entry, '2026-11-08')
  eq(row.sets, [{ reps: 10, weight: 30 }, { reps: 8, weight: 20, drop: true }])
  eq(lastMemo([entry], 'curl', null, '2026-11-08')?.memo, 'slow down', 'a plan\'s note is not read')
})

check('the last note stays on screen until it is changed, not only the session after it was written', () => {
  const day = (date, memo) => ({ id: `d-${date}`, kind: 'daily', date, data: { done: true, out: { lifts: [
    { uid: 'u', key: 'leg-press', name: 'Leg press', ...(memo === undefined ? {} : { memo }), sets: [{ reps: 10, weight: 200 }] }] } } })
  const log = [day('2026-11-03', 'seat at 4'), day('2026-11-05'), day('2026-11-07')]
  eq(lastMemo(log, 'leg-press', null, '2026-11-08'), { date: '2026-11-03', memo: 'seat at 4' }, 'two sessions on, the note was gone')
  eq(lastMemo([...log, day('2026-11-08', 'seat at 5')], 'leg-press', 'd-2026-11-08', '2026-11-08')?.memo, 'seat at 4', 'the entry being edited read as its own last note')
  eq(lastMemo([...log, day('2026-11-06', 'seat at 5')], 'leg-press', null, '2026-11-08')?.memo, 'seat at 5', 'not the newest note')
  eq(lastMemo(log, 'squat', null, '2026-11-08'), null)
  // Cleared in a later session (the box emptied stores ''): it stays gone.
  eq(lastMemo([...log, day('2026-11-06', '')], 'leg-press', null, '2026-11-08'), null, 'a cleared note came back')
  // On a PLANNED workout, done or not, typed or not: the plan item's '' stays gone too (#120 council R3).
  const planned = (date, memo, done) => ({ id: `p-${date}`, kind: 'daily', date, data: { done, plan: { blocks: [{ id: 'b0', items: [
    { id: 'b0i0', kind: 'lift', name: 'Leg press', exercise: 'leg-press', memo, sets: [{ id: 's0', reps: null, weight: null }] }] }] } } })
  eq(lastMemo([...log, planned('2026-11-06', '', false)], 'leg-press', null, '2026-11-08'), null, 'Clear on an untouched plan did not stick')
  eq(lastMemo([...log, planned('2026-11-06', 'seat at 5', false)], 'leg-press', null, '2026-11-08')?.memo, 'seat at 5')
  eq(lastMemo([...log, planned('2026-11-09', 'later', false)], 'leg-press', null, '2026-11-08')?.memo, 'seat at 4', 'a plan for a later day was read')
  // A run's logged row with no note, on a plan whose item has one: the item's.
  const ran = { ...planned('2026-11-06', 'from the plan', true), data: { ...planned('2026-11-06', 'from the plan', true).data, out: { lifts: [{ uid: 'b0i0', key: 'leg-press', sets: [{ reps: 10, weight: 200 }] }] } } }
  eq(lastMemo([...log, ran], 'leg-press', null, '2026-11-08')?.memo, 'from the plan')
})

check('"Use last time" grows a drop blank where the weight means something else, never with a working set\'s weight', () => {
  const list = [{ uid: 'u', key: 'curl', implement: 'dumbbell', sets: [{ reps: '', weight: '' }] }]
  const fills = [{ setId: '0', patch: { reps: 10 } }, { setId: null, add: true, patch: { reps: 8, drop: true } }]
  eq(fillLift(list, 'u', fills)[0].sets, [{ reps: 10, weight: '' }, { reps: 8, weight: '', drop: true }])
})

check('a drop set is offered on a lift counted in reps, never on a hold, a piece or in a circuit', () => {
  eq(canDrop({ kind: 'lift', sets: [{ reps: 10, weight: 30 }] }), true)
  eq(canDrop({ kind: 'lift', sets: [{ reps: '', weight: '' }] }), true)
  eq(canDrop({ kind: 'lift', sets: [{ seconds: 45, weight: null, reps: null }] }), false)
  eq(canDrop({ kind: 'lift', measure: 'time', sets: [{ seconds: '', weight: '' }] }), false)
  eq(canDrop({ kind: 'interval', sets: [{ reps: 4 }] }), false)
  eq(canDrop({ kind: 'lift', sets: [{ reps: 10 }] }, { circuit: true }), false)
})

check('an exercise\'s own note is trimmed and bounded, and patched like anything else on the row', () => {
  eq(memoText('  seat at 4  '), 'seat at 4')
  eq(memoText('x'.repeat(MEMO_MAX + 20)).length, MEMO_MAX)
  eq(memoText(null), '')
  const list = [{ uid: 'c1', key: 'curl', sets: [{ reps: '10', weight: '30' }] }]
  eq(patchLift(liftField, list, 'c1', { memo: 'seat at 4' })[0], { uid: 'c1', key: 'curl', sets: [{ reps: '10', weight: '30' }], memo: 'seat at 4' })
})

console.log(failed ? `\n${failed} lift/output test(s) failed` : '\nall lift and output tests pass')
process.exit(failed ? 1 : 0)
