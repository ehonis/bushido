/*
 * Lifting, logged the way lifting actually happens.
 *
 * A typical session: dumbbell bent-over row, seated dumbbell shoulder press,
 * cable tricep extension, bench press, straight-legged deadlift, and seated
 * external shoulder rotation. Six exercises, each with its own implement, each with its own sets and reps and
 * load. That is not a shape the existing set log can hold, and the difference is
 * the whole design problem:
 *
 *   `logSpec.exercises` — the climbing sessions — is a list the PLAN declares.
 *   Max hangs are three sets of one seven-second rep before the user touches the app,
 *   so the rows arrive pre-filled and the user confirms them.
 *
 *   A lift session's exercises are chosen AT LOG TIME, out of a catalog of two
 *   hundred, and nothing knows which six until the user says. So they are their own
 *   list on the entry (`out.lifts`), and nothing is ever pre-filled.
 *
 * Everything here is pure so it can be tested as arithmetic — `app/lifts.test.js`
 * — rather than through a rendered table. The screen is `liftlog.jsx`.
 *
 * THE CATALOG IS CONTENT. Exercises, implements, and which implements a movement
 * can be done with all live on the field's own spec in plan.json, exactly as the
 * per-climb detail carries its `styles` vocabulary. Adding an exercise is an edit
 * to that file and needs no rebuild — which is the point, because "every kind of
 * lift you can think of" is a list that will be wrong the day it ships.
 *
 * WHAT IS STORED IS SELF-DESCRIBING. Each logged exercise keeps its own `name`
 * and `implement` label alongside the catalog keys, for the reason a WHOOP
 * snapshot keeps its numbers: renaming or dropping an exercise from the catalog
 * must not turn a session the user did into a row of blanks. The keys are what a
 * future chart would group by; the names are what the log reads back as.
 */

import { localIso, dayWords } from './dates.js'
import { isDone } from './store.js'
import { before } from './order.js'

export const LIFT_FIELD = 'lifts'

/** The `type: "lifts"` field on a session card, or null. */
export const liftFieldIn = (opt) => (opt?.outputs || []).find(f => f?.type === 'lifts') || null

/**
 * The plan's `type: "lifts"` field, which carries the exercise catalog: the first
 * one on any card. Lived in planner.jsx until #73, which made the runner, the
 * timer and Today import the planner for six lines.
 */
export function liftFieldOf(plan) {
  for (const opt of plan?.dailyMenu || []) {
    for (const f of opt.outputs || []) if (f.type === 'lifts') return f
  }
  return null
}

const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/* ------------------------------------------------------------- the catalog */

/** The catalog off a `type: "lifts"` field. Empty rather than undefined. */
export function catalogOf(field) {
  return {
    implements: field?.implements || [],
    exercises: field?.exercises || [],
    groups: field?.groups || [],
  }
}

/** One exercise by key, or null. */
export function exerciseOf(field, key) {
  return catalogOf(field).exercises.find(e => e.key === key) || null
}

/* ---------------------------------------------------- reps, or held for time */

/*
 * How a movement's sets are counted (issue #63). Most are reps; a hold or a
 * stretch is SECONDS (`measure: "time"` in the catalog), and its sets are
 * `{ seconds, weight }` instead of `{ reps, weight }`. Time sets have no
 * volume: forty-five seconds under a plate is not a number to multiply.
 */

/** The catalog's answer for a movement: 'time' or 'reps'. */
export const measureFor = (field, key) => (exerciseOf(field, key)?.measure === 'time' ? 'time' : 'reps')

/**
 * How one LOGGED row is counted, read off the row's own sets before the
 * catalog: a Plank logged as reps before the catalog called it a hold has
 * `reps` on its sets and stays reps, whatever the catalog says now. Only a row
 * with no sets to read falls back to the catalog.
 */
export function liftMeasure(row, field = null) {
  const sets = (Array.isArray(row?.sets) ? row.sets : []).filter(r => r && typeof r === 'object')
  if (sets.some(r => 'seconds' in r)) return 'time'
  if (sets.some(r => 'reps' in r)) return 'reps'
  return measureFor(field, row?.key)
}

/* ------------------------------------------------------------ muscles, in words */

/*
 * The body map's vocabulary (react-body-highlighter) in the words people use,
 * for the detail sheet and for search: nobody types "gluteal". The first word
 * is what is shown; the rest are only searched.
 */
const MUSCLE_WORDS = {
  'front-deltoids': ['front delts', 'shoulders', 'deltoids'],
  'back-deltoids': ['rear delts', 'shoulders', 'deltoids'],
  gluteal: ['glutes', 'gluteal', 'butt'],
  quadriceps: ['quads', 'quadriceps', 'thighs'],
  hamstring: ['hamstrings'],
  adductor: ['adductors', 'inner thighs'],
  abductors: ['abductors', 'outer hips'],
  trapezius: ['traps', 'trapezius'],
  forearm: ['forearms', 'grip'],
  abs: ['abs', 'core'],
  obliques: ['obliques', 'core'],
  'upper-back': ['upper back'],
  'lower-back': ['lower back'],
}

/** "front delts" for "front-deltoids"; the vocabulary's word, de-hyphenated, otherwise. */
export const muscleName = (m) => MUSCLE_WORDS[m]?.[0] || String(m || '').replace(/-/g, ' ')

/**
 * The implements this movement can be loaded with.
 *
 * An exercise may name its own list — a pull-up is bodyweight, a band or a belt,
 * and offering "Smith machine" for one is the catalog being unhelpful. Most name
 * nothing and get the whole list, because most lifts genuinely can be done with
 * most things and a catalog that guesses at that is a catalog that argues with
 * them about their own gym.
 */
export function implementsFor(field, key) {
  const { implements: all } = catalogOf(field)
  const only = exerciseOf(field, key)?.implements
  if (!Array.isArray(only) || !only.length) return all
  const set = new Set(only)
  return all.filter(i => set.has(i.value))
}

/**
 * What a lift's card offers before "Other…" (#79): the implements its exercise
 * declares, plus the one it has now when that is not among them. An exercise
 * that declares none offers only what it has. A squat showed all nineteen
 * implements (med ball, sled, rings…) because `implementsFor` falls back to
 * every one; that fallback stays for picking, and the card leads with these.
 * `more` says whether "Other…" holds anything else.
 */
export function implementChoices(field, key, current = null) {
  const { implements: all } = catalogOf(field)
  const only = exerciseOf(field, key)?.implements
  const declared = Array.isArray(only) && only.length ? implementsFor(field, key) : []
  const own = current && !declared.some(i => i.value === current) ? all.filter(i => i.value === current) : []
  const shown = [...own, ...declared]
  return { shown, more: all.some(i => !shown.some(s => s.value === i.value)) }
}

const implementOf = (field, value) => catalogOf(field).implements.find(i => i.value === value) || null

/** "Dumbbell", or the raw value if the catalog no longer knows it. */
export function implementLabel(field, value) {
  if (!value) return ''
  return implementOf(field, value)?.label || String(value)
}

/**
 * What the weight column MEANS for this implement, which is not the same
 * question as how much it was.
 *
 * A pair of 30s is "30 lb per hand" and a bar with two 45s on it is "135 lb
 * total", and a log that calls both of them "lb" is a log you cannot read back in
 * six weeks. Declared per implement in plan.json; falls back to plain pounds.
 */
export function weightLabelFor(field, value) {
  return implementOf(field, value)?.weightLabel || 'lb'
}

/* ------------------------------------------------------ what the weight means */

/*
 * The other things the weight can mean, by implement (issue #58).
 *
 * The implement alone does not settle it. A Bulgarian split squat holding ONE
 * dumbbell is "25 lb, one dumbbell", and the app insisting on "lb per hand"
 * left no way to say so; a loaded bar is counted on the bar or per side
 * depending on the gym. So a lift row may carry a `weightMode`, switched on the
 * label beside the weight box, and the label says which.
 *
 * In code, because the owner's plan file is not in the repository and must keep
 * working unchanged; an implement may override them with its own `weightModes`
 * (`[{ value, label }]`, the first being the default, `[]` for no switch).
 * Anything not listed here has its declared label and no switch: a cable stack
 * or a band has one honest meaning, and offering another would be the app
 * inventing a choice. A mode is `{ value, label, short, box, partial }`: `short`
 * is the words a card's header uses ("one dumbbell"), `box` the few under the
 * weight box itself ("1 DB", so it fits one line beside the reps), and `partial`
 * marks a number that is not the whole load (per side), which `liftsLine` says
 * out loud. Summaries and "last time" use the full `label`.
 */
const PER_HAND = { value: 'pair', label: 'lb per hand', short: 'per hand', box: 'per hand' }
const ONE = (what, box) => ({ value: 'one', label: `lb · one ${what}`, short: `one ${what}`, box })
const BAR = [
  { value: 'total', label: 'lb on the bar', short: 'on the bar', box: 'on the bar' },
  { value: 'side', label: 'lb per side', short: 'per side', box: 'per side', partial: true },
]
const WEIGHT_MODES = {
  dumbbell: [PER_HAND, ONE('dumbbell', '1 DB')],
  kettlebell: [PER_HAND, ONE('kettlebell', '1 KB')],
  barbell: BAR, 'ez-bar': BAR, 'trap-bar': BAR, smith: BAR, landmine: BAR,
}

/**
 * The meanings on offer for an implement, default first; empty when there is
 * nothing to switch. The default reads as the plan file declares it, so a row
 * that never had a mode keeps the label it always had.
 */
export function weightModesFor(field, implement) {
  if (!implement) return []
  const impl = implementOf(field, implement)
  if (Array.isArray(impl?.weightModes)) {
    const own = impl.weightModes
      .filter(m => m?.value && m?.label)
      .map(m => ({
        value: String(m.value), label: String(m.label), short: String(m.short || m.label),
        box: String(m.box || m.short || m.label), partial: Boolean(m.partial),
      }))
    return own.length > 1 ? own : []
  }
  const coded = WEIGHT_MODES[implement]
  if (!coded) return []
  return [{ ...coded[0], label: impl?.weightLabel || coded[0].label }, ...coded.slice(1)]
}

/**
 * A row's mode when it is one its implement offers and NOT the default, else
 * null. Only a departure from the default is stored, so a row with no mode (every
 * row logged before #58) reads exactly as it did.
 */
export function weightModeOf(field, row) {
  const mode = row?.weightMode
  if (!mode) return null
  return weightModesFor(field, row.implement).slice(1).some(m => m.value === mode) ? mode : null
}

/** The row's mode as defined for its implement, when it is not the default; else null. */
const modeOf = (field, row) => {
  const mode = weightModeOf(field, row)
  return mode ? weightModesFor(field, row.implement).find(m => m.value === mode) : null
}

/**
 * The label of a row's mode when it is not the default, else null. A mode its
 * implement does not offer (one dumbbell stored on a barbell row) is no mode.
 * The row's own stored label stands only where neither the catalog nor the
 * coded modes know the implement any more, so history still reads back what
 * was meant.
 */
function modeLabel(field, row) {
  const mode = modeOf(field, row)
  if (mode) return mode.label
  const known = implementOf(field, row?.implement) || WEIGHT_MODES[row?.implement]
  if (row?.weightMode && row?.weightLabel && !known) return String(row.weightLabel)
  return null
}

/** What the weight on this row means. */
export function weightLabelOf(field, row) {
  return modeLabel(field, row) || weightLabelFor(field, row?.implement)
}

/** The words under the weight box for a row's mode, the default's included ("per hand", "1 DB"); null with no switch. */
export function weightBoxOf(field, row) {
  const modes = weightModesFor(field, row?.implement)
  if (modes.length < 2) return null
  return (modeOf(field, row) || modes[0]).box
}

/** A card header's words for a row's mode when it is not the default ("one dumbbell"), else null. */
export function weightModeWords(field, row) {
  return modeOf(field, row)?.short || null
}

/** `{ weightMode, weightLabel }` for an implement in a mode; an invalid or default mode is null. */
export function weightPatch(field, implement, mode = null) {
  const weightMode = weightModeOf(field, { implement, weightMode: mode })
  return { weightMode, weightLabel: weightLabelOf(field, { implement, weightMode }) }
}

/**
 * The mode one tap on the label moves to: the next one round, back to the
 * default after the last. Two meanings is a toggle, which is every coded case.
 */
export function nextWeightMode(field, row) {
  const modes = weightModesFor(field, row?.implement)
  if (modes.length < 2) return null
  const at = Math.max(0, modes.findIndex(m => m.value === (weightModeOf(field, row) || modes[0].value)))
  const next = modes[(at + 1) % modes.length].value
  return next === modes[0].value ? null : next
}

/**
 * The mode this exercise was last LOGGED in with this implement, or null for the
 * default (issue #58: a new Bulgarian split squat starts as "one dumbbell" if
 * that is how the last one was done). Per implement, because a mode belongs to one.
 *
 * THE RULE, the result of two rounds of review in which every heuristic opened
 * a new case:
 *
 *   - Memory is READ one way only: from what was lifted (`liftsDone`: logged
 *     rows, or a done plan's lift items, D11) with a number on them, on entries
 *     that are done (not marked undone) and dated on or before `today`. The
 *     newest decides; a row with no mode was lifted in the default, and going
 *     back to the default is a choice too. A plan still to be done is not a
 *     choice; one done is, because its boxes are where the sets were done.
 *   - Memory is APPLIED once, when an exercise is created, and never again: a new
 *     row in the lift log (`addLift`, or picking its implement), a new exercise in
 *     the editor (`appendLift`), each lift of a model's FIRST draft
 *     (server/drafts.js). On a revision, an exercise the model kept keeps exactly
 *     what it had, a deliberate default included; only one new in the revision
 *     gets memory (`reviseWeightModes`, and server/drafts.js for a draft).
 *   - A mode is per person: whatever copies a lift to someone else strips it
 *     (lib/shared.js, server/sharedsync.js).
 *
 * `undone` and `done` are read as `isDone` (lib/store.js) reads them for a day
 * that has arrived. server/drafts.js `rememberedModes` is the same rule for a
 * whole log, and server/drafts.test.js holds the two to the same answers.
 *
 * @param {any} field @param {any[]} [entries] @param {string} key @param {string | null | undefined} implement
 * @param {string | null} [excludeId] @param {string} [today]
 */
export function rememberedWeightMode(field, entries = [], key, implement, excludeId = null, today = localIso()) {
  if (!key || !implement) return null
  let best = null
  for (const e of entries) {
    if (e?.deleted || e?.kind !== 'daily' || e.id === excludeId || !(String(e.date || '') <= today)) continue
    if (e.data?.done === false && e.data?.undone === true) continue
    const row = liftsDone(e, today).find(l => l?.key === key && l.implement === implement
      && (l.sets || []).some(r => num(r?.reps) !== null || num(r?.seconds) !== null || num(r?.weight) !== null))
    if (!row) continue
    const at = `${e.date || ''}|${e.updatedAt || ''}`
    if (!best || at > best.at) best = { at, row }
  }
  return best ? weightModeOf(field, best.row) : null
}

/* -------------------------------------------------------------- the search */

/*
 * What a search reads off one exercise, worked out once per exercise object
 * (the catalog is about five hundred of them, searched on every keystroke).
 * `name` … `base` are what the search has always matched; `about` is the words
 * of its description (issue #63): tags, muscles in words, equipment, the gist
 * and the steps.
 */
const searchable = new WeakMap()
function searchText(ex) {
  let t = searchable.get(ex)
  if (t) return t
  const name = String(ex.name || '').toLowerCase()
  const group = String(ex.group || '').toLowerCase()
  const aka = (ex.aka || []).map(a => String(a).toLowerCase())
  const muscles = [...(ex.muscles?.primary || []), ...(ex.muscles?.secondary || [])]
    .flatMap(m => [String(m).replace(/-/g, ' '), ...(MUSCLE_WORDS[m] || [])])
  const split = (text) => String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const words = (list) => split(list.join(' '))
  const tags = Array.isArray(ex.tags) ? ex.tags : []
  t = {
    name, group, aka,
    // Each tag as its own words, for phrases ("lower abs"), and the places a
    // word can be said about the movement, for counting how many say it.
    tags: tags.map(split),
    places: [words(tags), words(muscles), split(ex.equipment || '')],
    base: [name, group, String(ex.key || '').replace(/-/g, ' '), ...aka].join(' '),
    // Tags, muscles and equipment are said ABOUT the movement; the gist and
    // the steps only mention things, so they rank last.
    about: words([...(Array.isArray(ex.tags) ? ex.tags : []), ...muscles, String(ex.equipment || '')]),
    how: words([String(ex.how?.gist || ''), ...(Array.isArray(ex.how?.steps) ? ex.how.steps : [])]),
  }
  searchable.set(ex, t)
  return t
}

/**
 * The catalog, filtered and ranked for a typed query.
 *
 * A search box rather than a select, because two hundred options in an OS picker
 * is a scroll wheel you cannot aim — and because the user knows what the movement is
 * called. Ranking, best first:
 *
 *   0  the name starts with the query          "bench" → Bench press
 *   1  a WORD of the name starts with it       "press" → Bench press, Leg press
 *   2  an alias starts with it                 "rdl"   → Romanian deadlift
 *   3  the name contains it anywhere           "row"   → Pendlay row
 *   4  the muscle group matches                "back"  → everything for backs
 *   5  its tags, muscles or equipment          "lower abs no equipment" → Dead bug
 *   6  its gist or steps                       "wall" → Couch stretch
 *
 * Within 5 and 6, where a whole catalog of beginner core work lands together,
 * the better match comes first rather than the first in the alphabet
 * (`aboutScore`): words that sit together in the query AND in one tag ("lower
 * abs", not "lower" from "lower back" and "abs" from somewhere else), then how
 * many words a tag says, then in how many places (tags, muscles, equipment) the
 * words are said: "no equipment" in a tag AND "None" as the equipment beats a
 * tag alone with a mat. Then the alphabet.
 *
 * Multi-word queries have to match every word somewhere ("db bent row"), which is
 * how a half-remembered name still finds the exercise. A word matches the name,
 * group, key or an alias anywhere in it, as it always has, or the START of a word
 * in the description, so "abs" does not find everything with "tabs" in a step.
 * With no query at all it returns the catalog in its own order, so the list is
 * browsable rather than only searchable.
 *
 * `group` is a picker's group chip: exactly that group, in catalog order, and
 * nothing that merely mentions it ("Triceps" is not a bench press). Description
 * matching is for words someone typed.
 *
 * @param {any} field @param {string} [query]
 * @param {{ limit?: number, group?: string | null }} [opts]
 */
export function searchExercises(field, query = '', { limit = 60, group = null } = {}) {
  const { exercises } = catalogOf(field)
  if (group) return exercises.filter(ex => ex.group === group).slice(0, limit)
  const q = String(query || '').trim().toLowerCase()
  if (!q) return exercises.slice(0, limit)
  const words = q.split(/\s+/).filter(Boolean)
  const starts = (list, w) => list.some(x => x.startsWith(w))

  const scored = []
  for (const ex of exercises) {
    const t = searchText(ex)
    // Every word has to be in there somewhere, or "bent row" would match
    // anything with "row" in it and the ranking below would be sorting noise.
    let rank
    if (words.every(w => t.base.includes(w))) {
      rank = t.name.startsWith(q) ? 0
        : t.name.split(/[\s-]+/).some(part => part.startsWith(q)) ? 1
        : t.aka.some(a => a.startsWith(q)) ? 2
        : t.name.includes(q) ? 3
        : 4
    } else if (words.every(w => t.base.includes(w) || starts(t.about, w))) {
      rank = 5
    } else if (words.every(w => t.base.includes(w) || starts(t.about, w) || starts(t.how, w))) {
      rank = 6
    } else continue
    scored.push({ ex, rank })
  }
  for (const s of scored) if (s.rank >= 5) s.score = aboutScore(searchText(s.ex), words)
  const better = (a, b) => {
    if (a.rank < 5) return 0
    for (let i = 0; i < 3; i += 1) if (a.score[i] !== b.score[i]) return b.score[i] - a.score[i]
    return 0
  }
  return scored
    .sort((a, b) => a.rank - b.rank || better(a, b) || String(a.ex.name).localeCompare(String(b.ex.name)))
    .slice(0, limit)
    .map(s => s.ex)
}

/**
 * How well what is said about a movement answers the query, for ordering one
 * rank (see `searchExercises`): `[phrase, tagged, said]`, each higher is
 * better.
 *
 *   phrase  query words covered by runs of two or more neighbouring query words
 *           found together, in order, in one tag
 *   tagged  query words that start a word of some tag
 *   said    (query word, place) pairs: a word in the tags, the muscles and the
 *           equipment counts three times
 */
function aboutScore(t, words) {
  const covered = new Set()
  for (const tag of t.tags) {
    for (let i = 0; i < words.length - 1; i += 1) {
      for (let j = 0; j + 1 < tag.length; j += 1) {
        let n = 0
        while (i + n < words.length && j + n < tag.length && tag[j + n].startsWith(words[i + n])) n += 1
        if (n >= 2) for (let k = 0; k < n; k += 1) covered.add(i + k)
      }
    }
  }
  const tagged = words.filter(w => t.tags.some(tag => tag.some(x => x.startsWith(w)))).length
  const said = words.reduce((n, w) => n + t.places.filter(place => place.some(x => x.startsWith(w))).length, 0)
  return [covered.size, tagged, said]
}

/* -------------------------------------------------------- the logged list */

/** Every exercise logged on this entry. */
export function liftsIn(out) {
  return Array.isArray(out?.[LIFT_FIELD]) ? out[LIFT_FIELD] : []
}

/**
 * What was LIFTED on an entry (D11, #74): the one reader every lift history
 * goes through ("last time", the session history, weight memory, volume, the
 * Progress lift charts).
 *
 * Its logged rows (`out.lifts`), and on a planned workout that is done
 * (`isDone`) and dated on or before `today`, each of the plan's lift items that
 * no logged row stands for, as the row it stands for. Most planned lifting is
 * done on the sheet, set by set in the plan's own boxes, never through the
 * runner that writes `out.lifts`, so for those the plan IS the log; a run left
 * after one exercise, or one extra lift logged by hand, covers only what it
 * logged. A logged row stands for an item by its uid (the runner writes the
 * item's id; a sync may carry its uid), else, on a row without one, by exercise.
 *
 * Which of an item's sets count: from the next day on, every set with a number
 * (done as written: the only honest reading of a plan from before sets said
 * they were typed, and how §4 reads a planned day that has passed). On its own
 * day, only the sets typed into (`typed`, prescription.js `patchSet`): a plan
 * done today by one set is not every target lifted yet (D10). Read, never
 * written: nothing stored changes.
 */
export function liftsDone(entry, today = localIso()) {
  const logged = liftsIn(entry?.data?.out)
  const plan = entry?.data?.plan
  if (!Array.isArray(plan?.blocks)) return logged
  if (!(String(entry.date || '') <= today) || !isDone(entry, today)) return logged
  const typedOnly = entry.date === today
  const used = new Set()
  const rows = []
  for (const b of plan.blocks) {
    for (const it of Array.isArray(b?.items) ? b.items : []) {
      if (it?.kind !== 'lift') continue
      // A row with a number logged for an item is that item's log.
      const by = logged.find(l => !used.has(l) && (l?.sets || []).some(numbered) && standsFor(l, it))
      if (by) {
        used.add(by)
        // A mixed workout may be logged partly in the runner and partly
        // on the sheet. Only add explicitly entered sets the run lacks.
        const marks = entry.data.run?.sets
        const fromRunner = !b.circuit && marks && it.sets?.some(s => marks[s.id])
        const extra = fromRunner && itemRow(b, { ...it, sets: it.sets.filter(s => !marks[s.id]) }, true)
        rows.push(extra ? { ...by, sets: [...by.sets, ...extra.sets] } : by)
        continue
      }
      const row = itemRow(b, it, typedOnly)
      // A BLANK row for it (a circuit's counted exercise, written `{ reps: '' }`
      // a round for them to fill in, §6.5) hides nothing the plan says, but it
      // is still this item, never a second exercise (#111, D F2: 3 exercises × 2
      // rounds read "4 exercises · 8 sets"). The item is read once: its sets
      // where they count, else the blank row, as before.
      const blankBy = logged.find(l => !used.has(l) && standsFor(l, it))
      if (blankBy) used.add(blankBy)
      if (row || blankBy) rows.push(row || blankBy)
    }
  }
  return [...rows, ...logged.filter(l => !used.has(l))]
}

const hasUid = (l) => l?.uid !== undefined && l?.uid !== null && l?.uid !== ''
/** Does this logged row stand for that plan item? Its uid, else (no uid) its exercise. */
const standsFor = (l, it) => (hasUid(l)
  ? l.uid === it.id || (Boolean(it.uid) && l.uid === it.uid)
  : Boolean(l?.key) && l.key === it.exercise)

const blankOr = (v) => (v === null || v === undefined ? '' : v)
const numbered = (s) => num(s?.reps) !== null || num(s?.seconds) !== null || num(s?.weight) !== null

/*
 * A plan item as it is READ (prescription.js `measureOfItem`, repeated here
 * because prescription.js imports this file): what its sets carry, then its word.
 */
function heldItem(it) {
  const sets = Array.isArray(it?.sets) ? it.sets : []
  const has = (f) => sets.some(s => s?.[f] !== null && s?.[f] !== undefined)
  if (has('seconds') && !has('reps')) return true
  if (has('reps') && !has('seconds')) return false
  return it?.measure === 'time'
}

/**
 * A plan's lift items as logged rows, in the shape the runner writes them
 * (prescription.js `runOutputs`): `{ seconds, weight }` sets for a hold,
 * `{ reps, weight }` otherwise, the weight's mode and label carried. Only sets
 * with a number on them. A circuit's item is its one timing set once a round
 * (reps, its own seconds, or the circuit's work).
 */
export function planLifts(plan) {
  const rows = []
  for (const b of Array.isArray(plan?.blocks) ? plan.blocks : []) {
    for (const it of Array.isArray(b?.items) ? b.items : []) {
      const row = it?.kind === 'lift' ? itemRow(b, it) : null
      if (row) rows.push(row)
    }
  }
  return rows
}

/** One plan item as a lifted row, or null when nothing on it counts. `typedOnly`: only sets typed into. */
function itemRow(b, it, typedOnly = false) {
  const held = heldItem(it)
  let sets
  if (b.circuit) {
    const s = it.sets?.[0] || {}
    const reps = num(s.reps)
    const seconds = num(s.seconds) > 0 && !(reps > 1) ? num(s.seconds) : null
    const one = typedOnly && s.typed !== true ? null
      : seconds !== null ? { seconds, weight: blankOr(s.weight) }
        : reps > 0 ? { reps, weight: blankOr(s.weight) }
          : num(b.circuit.work) > 0 ? { seconds: num(b.circuit.work), weight: blankOr(s.weight) } : null
    sets = one ? Array.from({ length: Math.max(1, num(b.circuit.rounds) || 1) }, () => ({ ...one })) : []
  } else {
    sets = (Array.isArray(it.sets) ? it.sets : []).filter(x => numbered(x) && (!typedOnly || x.typed === true)).map(x => ({
      ...(held ? { seconds: blankOr(x.seconds), weight: blankOr(x.weight) } : { reps: blankOr(x.reps), weight: blankOr(x.weight) }),
      ...(isDropSet(x) ? { drop: true } : {}),
    }))
  }
  if (!sets.length) return null
  return {
    uid: it.uid || it.id || null,
    key: it.exercise || null,
    name: it.name || '',
    group: it.group || null,
    implement: it.implement || '',
    implementLabel: it.implementLabel || null,
    ...(it.weightMode ? { weightMode: it.weightMode, weightLabel: it.weightLabel || null } : {}),
    sets,
  }
}

/** Which exercise a logged row is: `key`, or `exercise` on rows from before keys. */
export const liftKeyOf = (row) => row?.key || row?.exercise || null

/**
 * A fresh uid for an exercise that may legitimately appear twice.
 *
 * Supersets and second blocks are real — two goes at the same movement in one
 * session is not a mistake to dedupe — so identity is per ROW rather than per
 * exercise. `max + 1` rather than `count + 1`, or removing the first of two rows
 * would mint an id that collides with the surviving one.
 */
function nextUid(list, key) {
  const used = list
    .filter(l => l?.key === key)
    .map(l => Number(String(l.uid || '').replace(`${key}-`, '')))
    .filter(Number.isFinite)
  return `${key}-${(used.length ? Math.max(...used) : 0) + 1}`
}

/**
 * Add an exercise, with one blank set.
 *
 * One set and not three, and blank rather than seeded: there is no prescription
 * here to confirm, so any number in the box would be the app's invention. The
 * implement is `defaultImplement`'s (the one last lifted with, else what the
 * catalog says), and starts in the weight mode the exercise was last logged in
 * with it (`rememberedWeightMode`, from `entries`).
 */
export function addLift(field, list, key, { entries = [], excludeId = null } = {}) {
  const ex = exerciseOf(field, key)
  if (!ex) return list
  const rows = liftsIn({ [LIFT_FIELD]: list })
  const implement = defaultImplement(field, key, { entries, excludeId })
  return [...rows, withWeightMode(field, {
    uid: nextUid(rows, key),
    key,
    name: ex.name,
    group: ex.group || null,
    implement,
    sets: [blankSet(measureFor(field, key))],
  }, rememberedWeightMode(field, entries, key, implement, excludeId))]
}

/**
 * A row in a mode: `weightMode` and its label stored only for a departure from
 * the implement's default, and taken off otherwise, so a default row is the
 * shape every row had before modes existed.
 */
function withWeightMode(field, row, mode) {
  const { weightMode, weightLabel } = weightPatch(field, row.implement, mode)
  const { weightMode: _m, ...rest } = row
  if (weightMode) return { ...rest, weightMode, weightLabel }
  return 'weightLabel' in rest ? { ...rest, weightLabel } : rest
}

/** One empty set: `{ reps, weight }`, or `{ seconds, weight }` for a movement held for time. */
export const blankSet = (measure = 'reps') => (measure === 'time' ? { seconds: '', weight: '' } : { reps: '', weight: '' })

/*
 * DROP SETS. A drop set is the weight stripped straight after a set and the
 * lift carried on: one more run of reps, lighter, with no rest. It is stored as
 * an ordinary set marked `drop: true`, in the order it was done, on a logged row
 * (`out.lifts[].sets`) and on a plan item alike. So every reader that adds sets
 * up (volume, "last time", the Progress charts, `liftsDone`) reads it as the
 * reps and weight it was, which is what it was, and an app from before the flag
 * reads it as one more set. Only a drop carries the key; a set without it is a
 * working set, which every set before drops existed was. What drops change is
 * how a set is NAMED: a drop has no number of its own (`setNumbers`), it belongs
 * to the working set before it.
 */

/** Is this set a drop set? */
export const isDropSet = (s) => s?.drop === true

/** Each set's number as the screen says it: working sets 1, 2, 3; a drop set is null (it has none). */
export function setNumbers(sets = []) {
  let n = 0
  return (Array.isArray(sets) ? sets : []).map(s => (isDropSet(s) ? null : ++n))
}

/** How many working sets (sets that are not drops). */
export const workingSets = (sets = []) => (Array.isArray(sets) ? sets : []).filter(s => !isDropSet(s)).length

/**
 * Is a drop set offered on this card: a lift counted in reps (a hold is not
 * dropped), not in a circuit (one set a round, timed by the circuit).
 */
export const canDrop = (item, { circuit = false } = {}) => item?.kind === 'lift' && !circuit && !heldItem(item)

/* An exercise's own note (`memo`): what is worth remembering about it ("seat at
 * 4", "left shoulder pinched on the last rep"), on a logged row and on a plan
 * item alike. It is the person's, never the planner's: a plan item's `note` is
 * the model's cue and stays read-only, and shared sync never carries a memo to
 * anyone else (lib/shared.js, server/sharedsync.js), as it never carries a
 * weight. Trimmed and bounded when it is written. */
export const MEMO_MAX = 500
export const memoText = (v) => String(v ?? '').trim().slice(0, MEMO_MAX)

const mapLift = (list, uid, fn) => liftsIn({ [LIFT_FIELD]: list }).map(l => (l.uid === uid ? fn(l) : l))

export function removeLift(list, uid) {
  return liftsIn({ [LIFT_FIELD]: list }).filter(l => l.uid !== uid)
}

/**
 * Whether a row is counted in reps or held for seconds can be switched while
 * it has no count on it yet (issue #63: someone may count a hold in reps). The
 * row's own sets ARE its measure (`liftMeasure`), so switching renames the
 * blank count on each set and keeps the weights; nothing else is stored.
 */
export function canSwitchMeasure(field, row) {
  if (measureFor(field, row?.key) !== 'time') return false
  return (Array.isArray(row?.sets) ? row.sets : []).every(r => num(r?.reps) === null && num(r?.seconds) === null)
}

function withMeasure(row, measure) {
  const sets = (Array.isArray(row.sets) ? row.sets : []).map(r => {
    const { reps: _r, seconds: _s, ...rest } = r || {}
    return measure === 'time' ? { seconds: '', ...rest } : { reps: '', ...rest }
  })
  return { ...row, sets: sets.length ? sets : [blankSet(measure)] }
}

/** Change the implement (or anything else) on one logged exercise. `measure` switches reps and seconds. */
export function patchLift(field, list, uid, patch) {
  return mapLift(list, uid, l => {
    if ('measure' in patch) {
      const { measure, ...rest } = patch
      const switched = canSwitchMeasure(field, l) ? withMeasure(l, measure === 'time' ? 'time' : 'reps') : l
      return Object.keys(rest).length ? patchLift(field, [switched], uid, rest)[0] : switched
    }
    const next = { ...l, ...patch }
    // The label travels with the value for the same reason the exercise name
    // does — the log has to read back without the catalog.
    if ('implement' in patch) next.implementLabel = implementLabel(field, patch.implement) || null
    // A new implement starts in the mode it is given, else its default: one
    // dumbbell means nothing on a barbell.
    if ('implement' in patch || 'weightMode' in patch) return withWeightMode(field, next, patch.weightMode ?? null)
    return next
  })
}

/**
 * A new set, carrying the previous one's numbers forward.
 *
 * This is copying what the user TYPED, which is a different thing from pre-filling
 * what the plan guessed: three sets of ten at thirty is one set entered and two
 * confirmed, and the second set of a lift is the same as the first far more often
 * than it is not. Everything stays editable, so a set that dropped off reads as
 * the drop-off it was.
 */
export function addLiftSet(list, uid, { drop = false } = {}) {
  return mapLift(list, uid, l => {
    const rows = Array.isArray(l.sets) ? l.sets : []
    // A drop is lighter by definition and its reps are whatever was left, so
    // nothing is carried: copying the set before it would be a guess (§6.4).
    if (drop) return { ...l, sets: [...rows, { ...blankSet(liftMeasure(l)), drop: true }] }
    // Another working set copies the last working set, never a drop.
    const last = [...rows].reverse().find(r => !isDropSet(r)) || rows.at(-1)
    const { drop: _d, ...copy } = last || {}
    return { ...l, sets: [...rows, last ? copy : blankSet(liftMeasure(l))] }
  })
}

export function removeLiftSet(list, uid, i) {
  return mapLift(list, uid, l => {
    const rows = (Array.isArray(l.sets) ? l.sets : []).filter((_, j) => j !== i)
    // Never zero rows: an exercise with no sets is an exercise the user did not do,
    // and the way to say that is to remove the exercise.
    return { ...l, sets: rows.length ? rows : [blankSet(liftMeasure(l))] }
  })
}

/**
 * Move one logged exercise up or down the list.
 *
 * The log's counterpart to `moveItem` on a prescription, added 2026-09-21 when
 * the two screens became one component. Simpler than that one in exactly one
 * way: a logged lift's identity is its `uid` and uids are minted rather than
 * positional, so a move renumbers nothing and there is no landing id to hand
 * back — the row keeps the id it had, which is what the glow follows.
 *
 * A move off either end is a no-op that still answers, so no caller has to
 * special-case the first and last rows.
 */
export function moveLift(list, uid, dir) {
  const rows = liftsIn({ [LIFT_FIELD]: list })
  const at = rows.findIndex(l => l.uid === uid)
  const to = at + (dir === 'up' ? -1 : 1)
  if (at < 0 || to < 0 || to >= rows.length) return rows
  const next = [...rows]
  ;[next[at], next[to]] = [next[to], next[at]]
  return next
}

export function setLiftSet(list, uid, i, patch) {
  return mapLift(list, uid, l => ({
    ...l,
    sets: (Array.isArray(l.sets) ? l.sets : []).map((r, j) => (j === i ? { ...r, ...patch } : r)),
  }))
}

/* ------------------------------------------------------------ what it adds up to */

export const liftSets = (out) => liftsIn(out).reduce((n, l) => n + (l.sets?.length || 0), 0)

export const liftReps = (out) =>
  liftsIn(out).reduce((n, l) => n + (l.sets || []).reduce((m, r) => m + (num(r.reps) || 0), 0), 0)

/**
 * Total tonnage — reps × load, summed.
 *
 * As ENTERED, whatever the weight means (`weightLabelOf`): per hand is not
 * doubled and one dumbbell is not halved. Doubling here would be the app
 * deciding that two 30s is 60, which is true of the tonnage and false of the
 * number the user will compare against next week, and the weight column already
 * says which it is. "Per side" is counted as entered too, which makes the sum
 * plainly not the load moved, so `liftsLine` says "as entered" whenever a set
 * in it was per side rather than present it as the total. Only sets with both
 * numbers count; a set logged as reps alone contributes nothing rather than
 * zero-weight noise. A row held for time has no volume at all (`liftMeasure`).
 */
export function liftVolume(out) {
  let total = 0
  for (const l of liftsIn(out)) {
    if (liftMeasure(l) === 'time') continue
    for (const r of l.sets || []) {
      const reps = num(r.reps)
      const w = num(r.weight)
      if (reps !== null && w !== null) total += reps * w
    }
  }
  return Math.round(total)
}

/**
 * "3 × 10 @ 30 lb", or "3 × 10" where no load was logged. Collapses equal sets.
 * A row in a mode other than its default says so ("3 × 8 @ 25 lb · one
 * dumbbell"), unless `mode: false` (a card's header, which says the mode under
 * the name instead). `field` is the catalog; without one, the coded modes.
 * A row held for time reads "3 × 45 s" (`liftMeasure`).
 */
export function liftSummary(lift, field = null, { mode = true } = {}) {
  const count = liftMeasure(lift, field) === 'time' ? 'seconds' : 'reps'
  const rows = (lift?.sets || []).filter(r => num(r?.[count]) !== null || num(r?.weight) !== null)
  if (!rows.length) return ''
  const same = rows.every(r => String(r[count]) === String(rows[0][count]) && String(r.weight) === String(rows[0].weight))
  const unit = (mode && modeLabel(field, lift)) || 'lb'
  const load = (r) => (num(r.weight) === null ? '' : ` @ ${num(r.weight)} ${unit}`)
  const each = (r) => {
    const n = num(r[count])
    if (n === null) return '—'
    return count === 'seconds' ? `${n} s` : `${n}`
  }
  const work = rows.filter(r => !isDropSet(r))
  const drops = rows.filter(r => isDropSet(r))
  if (!drops.length) {
    if (same) return `${rows.length} × ${each(rows[0])}${load(rows[0])}`
    return rows.map(r => `${each(r)}${load(r)}`).join(', ')
  }
  // Drop sets after the working sets: "3 × 10 @ 90 lb, drop 8 @ 70 lb".
  const sameWork = work.length > 1 && work.every(r => String(r[count]) === String(work[0][count]) && String(r.weight) === String(work[0].weight))
  const head = !work.length ? '' : sameWork ? `${work.length} × ${each(work[0])}${load(work[0])}` : work.map(r => `${each(r)}${load(r)}`).join(', ')
  const tail = `${drops.length === 1 ? 'drop' : 'drops'} ${drops.map(r => `${each(r)}${load(r)}`).join(', ')}`
  return [head, tail].filter(Boolean).join(', ')
}

/** One line for the whole session: "6 exercises · 18 sets · 4,120 lb". `field` as for `liftSummary`. */
export function liftsLine(out, field = null) {
  const n = liftsIn(out).length
  if (!n) return ''
  const sets = liftSets(out)
  const vol = liftVolume(out)
  // See `liftVolume`: a per-side set makes the sum something other than a total.
  const perSide = liftsIn(out).some(l => modeOf(field, l)?.partial
    && (l.sets || []).some(r => num(r.reps) !== null && num(r.weight) !== null))
  return [
    `${n} exercise${n === 1 ? '' : 's'}`,
    sets ? `${sets} set${sets === 1 ? '' : 's'}` : null,
    vol ? `${vol.toLocaleString()} lb${perSide ? ' as entered' : ''}` : null,
  ].filter(Boolean).join(' · ')
}

/** `liftsLine` for what was lifted on an entry (`liftsDone`): its logged rows or its done plan. */
export const liftedLine = (entry, field = null, today = localIso()) => liftsLine({ [LIFT_FIELD]: liftsDone(entry, today) }, field)

/**
 * Bubble a few actually lifted movements to the top of the picker. Respect
 * the same day boundary as Last time and the block's initial group. A typed
 * search still uses its own relevance order.
 *
 * @param {any} field @param {any[]} entries @param {string | null} [entryId]
 * @param {string | null} [group] @param {string} [today]
 */
export function recentExercises(field, entries, entryId = null, group = null, today = localIso()) {
  const current = entryId && entries.find(e => e?.id === entryId)
  const history = entries.filter(e => e?.kind === 'daily' && e.date <= today && isDone(e, today) &&
    e.id !== entryId && (!current || before(e, current)))
    .sort((a, b) => before(a, b) ? 1 : before(b, a) ? -1 : 0)
  const recent = new Map()
  for (const entry of history) {
    for (const row of liftsDone(entry, today)) {
      const key = liftKeyOf(row)
      if (!key || recent.has(key) || !row.sets?.some(numbered)) continue
      const exercise = exerciseOf(field, key)
      if (!exercise || (group && exercise.group !== group)) continue
      recent.set(key, exercise)
      if (recent.size === 4) return [...recent.values()]
    }
  }
  return [...recent.values()]
}

/**
 * The last time the user did this exercise, whatever session it was logged on.
 *
 * The lifting equivalent of `PriorNote`, and there for the same reason: what you
 * pressed last time is the number you are trying to beat, and looking it up in
 * the history tab mid-set is not something that happens. Newest first, the entry
 * being edited excluded. What was lifted is `liftsDone`: a done plan's sets count
 * as much as a logged row (D11). `measure` keeps a hold's last time to holds: sixty
 * reps of an old Plank is not a number to beat in seconds.
 *
 * BEFORE the entry being edited (#111, D F3), by the rule "The last 5 times you
 * did this" uses (lib/order.js `before`): a sheet opened on Nov 7 said "Last
 * time · Today", and its Use filled Nov 7's blanks from Nov 8. An entry not in
 * `entries` yet (nothing to compare) is not bounded, as there.
 *
 * @param {any[]} entries @param {string} key @param {string | null} [excludeId] @param {any} [field]
 * @param {'reps' | 'time' | null} [measure] @param {string} [today]
 */
export function lastLift(entries = [], key, excludeId = null, field = null, measure = null, today = localIso()) {
  const hits = []
  const me = excludeId ? entries.find(e => e?.id === excludeId) : null
  for (const e of entries) {
    if (e?.deleted || e?.kind !== 'daily' || e.id === excludeId) continue
    if (me?.date && !before(e, me)) continue
    for (const l of liftsDone(e, today)) {
      if (liftKeyOf(l) !== key) continue
      if (measure && liftMeasure(l, field) !== measure) continue
      const summary = liftSummary(l, field)
      if (summary) hits.push({ date: e.date, implement: l.implementLabel || l.implement || null, summary, row: l })
    }
  }
  return hits.sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null
}

/**
 * What an entry says about an exercise's note: the plan item's `memo` (the box
 * on a planned workout's sheet), else a logged row's, as stored ('' is a note
 * cleared), or null when neither said anything. Read off the entry as it is,
 * done or not: a note is not a set lifted.
 */
function memoOn(e, key) {
  for (const b of Array.isArray(e?.data?.plan?.blocks) ? e.data.plan.blocks : []) {
    for (const it of Array.isArray(b?.items) ? b.items : []) {
      if (it?.exercise === key && typeof it.memo === 'string') return it.memo
    }
  }
  const row = liftsIn(e?.data?.out).find(l => liftKeyOf(l) === key && typeof l?.memo === 'string')
  return row ? row.memo : null
}

/**
 * The newest note (`memo`) the person left on this exercise, on a session
 * before the entry being edited (lib/order.js `before`, as `lastLift`) and not
 * after today, as `{ date, memo }` or null. Not last time's row alone: a
 * setting written once ("seat at 4") is still there the session after it was
 * read and not retyped. The newest word decides, so a note CLEARED later
 * (`memo: ''`, what clearing the box or "Last note"'s Clear stores, on a log
 * row or a plan item alike) stays gone.
 */
export function lastMemo(entries = [], key, excludeId = null, today = localIso()) {
  let hit = null
  const me = excludeId ? entries.find(e => e?.id === excludeId) : null
  for (const e of entries) {
    if (e?.deleted || e?.kind !== 'daily' || e.id === excludeId) continue
    if (!(String(e.date || '') <= today)) continue
    if (me?.date && !before(e, me)) continue
    if (hit && !before(hit.entry, e)) continue
    const memo = memoOn(e, key)
    if (memo !== null) hit = { entry: e, memo: memo.trim() }
  }
  return hit?.memo ? { date: hit.entry.date, memo: hit.memo } : null
}

/**
 * When last time was, in the words every other date on the sheet uses
 * (`dayWords`: "Yesterday", "Fri, Nov 7"), never the raw "2026-11-07" (#93).
 */
export const lastTimeWhen = (prior, today = localIso()) => (prior?.date ? dayWords(prior.date, today) : '')

/**
 * What "use last time" writes (#93): last time's numbers into this exercise's
 * BLANK boxes, set by set (set 3 takes last time's set 3, or its last set when
 * it had fewer), as `[{ setId, patch }]`. It never overwrites a number, and
 * fills the weight only when it means the same thing as last time (the same
 * implement in the same mode): 90 lb per side is not 90 lb on the bar. Empty
 * when there is nothing to fill, which is when the line stops being a button.
 *
 * `grow` (#111, C F2): "Use" said "3 × 10 @ 95 lb" and wrote 1 × 10, because a
 * new exercise has one blank set. On a card where nothing is filled in yet
 * (no number, no mark on any set), it also adds the sets last time had more
 * of, as `{ add: true, patch }` fills after the others, in order; writers lay
 * them on with `withFills` (a plan) or `fillLift` (the log). The caller says
 * when adding a set is its to do: never on a synced workout, where a set added
 * is structure that crosses to the other person.
 *
 * `item` is the card's (exercises.jsx): `{ kind, implement, weightMode, sets: [{ id, … }] }`.
 *
 * @param {any} field @param {any} item @param {any} prior @param {{ grow?: boolean }} [opts]
 */
export function lastTimeFill(field, item, prior, { grow = false } = {}) {
  const rows = (prior?.row?.sets || []).filter(r => num(r?.reps) !== null || num(r?.seconds) !== null || num(r?.weight) !== null)
  if (item?.kind !== 'lift' || !rows.length) return []
  const row = prior.row
  const sameLoad = (item.implement || '') === (row.implement || '')
    && weightModeOf(field, item) === weightModeOf(field, row)
  const count = liftMeasure(row, field) === 'time' ? 'seconds' : 'reps'
  const blank = (v) => v === null || v === undefined || v === ''
  const sets = item.sets || []
  /* Like with like: a working set takes last time's working set in its place
     (or its last), a drop set last time's drop in its place; a drop with no
     drop last time to take is left blank. */
  const work = rows.filter(r => !isDropSet(r))
  const drops = rows.filter(r => isDropSet(r))
  const nth = setNumbers(sets)
  const fills = sets.flatMap((s, i) => {
    const dropAt = sets.slice(0, i).filter(x => isDropSet(x)).length
    const from = isDropSet(s) ? (drops[dropAt] || drops.at(-1)) : (work[nth[i] - 1] || work.at(-1))
    if (!from) return []
    const patch = {}
    if (count in s && blank(s[count]) && num(from[count]) !== null) patch[count] = num(from[count])
    if ('weight' in s && blank(s.weight) && sameLoad && num(from.weight) !== null) patch.weight = num(from.weight)
    return Object.keys(patch).length ? [{ setId: s.id, patch }] : []
  })
  const untouched = sets.length > 0 && sets.every(s => !holdsNumber(s) && s?.typed !== true && s?.ticked !== true)
  if (!grow || !untouched || rows.length <= sets.length) return fills
  const added = rows.slice(sets.length).flatMap(from => {
    const patch = {}
    if (num(from[count]) !== null) patch[count] = num(from[count])
    if (sameLoad && num(from.weight) !== null) patch.weight = num(from.weight)
    if (Object.keys(patch).length && isDropSet(from)) patch.drop = true
    return Object.keys(patch).length ? [{ setId: null, add: true, patch }] : []
  })
  return [...fills, ...added]
}

/** "Use last time"'s fills (`lastTimeFill`) on a logged lift row (`out.lifts`), added sets included. */
export function fillLift(list, uid, fills = []) {
  return fills.reduce((l, f) => {
    if (!f.add) return setLiftSet(l, uid, Number(f.setId), f.patch)
    // A drop grows blank (`addLiftSet`), so a weight it is not given is not a copy of the working set's.
    const grown = addLiftSet(l, uid, { drop: f.patch?.drop === true })
    const n = liftsIn({ [LIFT_FIELD]: grown }).find(x => x.uid === uid)?.sets?.length || 0
    return setLiftSet(grown, uid, n - 1, f.patch)
  }, list)
}

/**
 * Fills (`lastTimeFill`, `copyDownFills`) laid onto a list of sets (by `id`): one
 * write for the whole exercise. A filled set is NOT typed: it holds a target,
 * not something done, so it counts as lifted only once its ✓ is ticked (D10,
 * D11). Any old mark on it goes; a patch that says `typed` (an Undo putting a
 * set back exactly) keeps its own.
 */
export const withFills = (sets = [], fills = []) => {
  const now = sets.map(s => {
    const f = fills.find(x => !x.add && x.setId === s.id)
    if (!f) return s
    const { typed: _t, ticked: _k, ...rest } = s
    return { ...rest, ...f.patch }
  })
  // Sets "Use" adds (`grow`): the last set's shape, blank as it was, holding the patch; ids are the writer's.
  const { id: _i, typed: _t, ticked: _k, drop: _d, ...shape } = sets.at(-1) || {}
  return [...now, ...fills.filter(f => f.add).map(f => ({ ...shape, note: '', ...f.patch }))]
}

const COPIED = ['reps', 'seconds', 'weight', 'distance']
const holdsNumber = (s) => COPIED.some(f => num(s?.[f]) !== null)

/**
 * COPY DOWN (#93, the owner's ask): one set's numbers into every EMPTY set below
 * it in the same exercise, as `[{ setId, patch }]`. Empty is no reps, seconds,
 * weight or distance; a set below with any number is left exactly as it is. It
 * never adds or removes a set, so on a synced workout the structure the sync
 * carries is untouched and nothing reaches the other person (numbers never
 * cross, AGENTS.md §3); before this the way to get it was removing and adding
 * sets, which the sync does carry. What the weight means (its mode) is the
 * exercise's, one per exercise, so the copied number means the same thing.
 */
export function copyDownFills(sets = [], setId) {
  const at = sets.findIndex(s => s?.id === setId)
  const from = sets[at]
  if (at < 0 || !holdsNumber(from)) return []
  const patch = Object.fromEntries(COPIED.filter(f => num(from[f]) !== null).map(f => [f, num(from[f])]))
  // Like with like: a working set's numbers into working sets, a drop's into drops.
  return sets.slice(at + 1).filter(s => !holdsNumber(s) && isDropSet(s) === isDropSet(from)).map(s => ({ setId: s.id, patch: { ...patch } }))
}

/** Is Copy down offered on set `i`: it has a number and the set right under it, of the same kind, has none. */
export const canCopyDown = (sets = [], i) => holdsNumber(sets[i]) && i + 1 < sets.length && !holdsNumber(sets[i + 1])
  && isDropSet(sets[i]) === isDropSet(sets[i + 1])

/**
 * What Copy down's Undo writes (#93 review): the copied sets put back exactly as
 * they were BEFORE (`sets`), but only those that `now` still shows untouched,
 * holding exactly the copied numbers and not ticked. A set typed into or ticked
 * since the copy is the person's own work and stays: an Undo that wrote the old
 * blanks over it took a 95 typed into set 3, untyped a ticked set 2, and put a
 * workout for today back to Not done. `now` defaults to just after the copy.
 */
export const unfills = (sets = [], fills = [], now = withFills(sets, fills)) => fills.flatMap(f => {
  const s = sets.find(x => x.id === f.setId)
  const cur = now.find(x => x.id === f.setId)
  if (!s || !cur || cur.typed === true || cur.ticked === true) return []
  if (Object.keys(f.patch).some(k => num(cur[k]) !== num(f.patch[k]))) return []
  const patch = Object.fromEntries(Object.keys(f.patch).map(k => [k, s[k]]))
  const marks = { ...(s.typed === true ? { typed: true } : {}), ...(s.ticked === true ? { ticked: true } : {}) }
  return [{ setId: f.setId, patch: { ...patch, ...marks } }]
})

/**
 * Who an exercise card is (#93): its `uid` (minted by the server, never changed),
 * else what it is. A positional id (`b0i1`) is a place, not an exercise: keyed by
 * it, the next exercise took a removed card's state, Edit and all.
 */
export const cardIdentity = (item) => item?.uid || `${item?.exercise || ''}|${item?.name || ''}|${item?.kind || ''}`

/** The React key of an exercise card: its `uid` where it has one, so its state goes with it, else its id. */
export const cardKey = (item) => (item?.uid ? `u:${item.uid}` : `i:${item?.id}`)

/**
 * The implement this exercise was last LIFTED with, or null: the same reading
 * as `rememberedWeightMode` (what was lifted, with a number, on an entry done
 * and dated on or before `today`; the newest decides), for a new exercise to
 * start on (#93, C N2).
 */
export function rememberedImplement(field, entries = [], key, excludeId = null, today = localIso()) {
  if (!key) return null
  let best = null
  for (const e of entries) {
    if (e?.deleted || e?.kind !== 'daily' || e.id === excludeId || !(String(e.date || '') <= today)) continue
    if (e.data?.done === false && e.data?.undone === true) continue
    const row = liftsDone(e, today).find(l => liftKeyOf(l) === key && l.implement
      && (l.sets || []).some(r => num(r?.reps) !== null || num(r?.seconds) !== null || num(r?.weight) !== null))
    if (!row) continue
    const at = `${e.date || ''}|${e.updatedAt || ''}`
    if (!best || at > best.at) best = { at, implement: row.implement }
  }
  return best && implementOf(field, best.implement) ? best.implement : null
}

/**
 * What a NEW exercise is done with (#93, C N2): a squat added by hand had no
 * implement, so its card read "No equipment picked", its weight a bare "lb",
 * and weight-mode memory (which needs an implement) never ran. In order:
 *
 *   1. the one it was last lifted with (`rememberedImplement`);
 *   2. the only one the catalog offers it;
 *   3. the first it declares;
 *   4. the one implement its library `equipment` line names, when it names
 *      exactly one ("Bench, barbell and rack" is a barbell);
 *
 * else none, and the card asks. One tap on the card changes it either way.
 */
export function defaultImplement(field, key, { entries = [], excludeId = null, today = localIso() } = {}) {
  const remembered = rememberedImplement(field, entries, key, excludeId, today)
  if (remembered) return remembered
  const offered = implementsFor(field, key)
  if (offered.length === 1) return offered[0].value
  const declared = exerciseOf(field, key)?.implements
  if (Array.isArray(declared) && declared.length && implementOf(field, declared[0])) return declared[0]
  const said = String(exerciseOf(field, key)?.equipment || '').toLowerCase()
  if (!said) return ''
  const named = catalogOf(field).implements.filter(i => {
    const word = String(i.label || '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return word && new RegExp(`(^|[^a-z])${word}s?([^a-z]|$)`).test(said)
  })
  return named.length === 1 ? named[0].value : ''
}

/**
 * The unit a weight box says under its number (#93): "lb", or the label's own
 * last word where it has no pounds in it ("level"). What the number MEANS
 * ("on the bar", "of assistance") is said once on the card (`weightMeaning`),
 * so the box's label is one short word that never wraps.
 */
export function weightUnit(label) {
  const words = String(label || 'lb').trim().split(/\s+/)
  return words.find(w => /^(lb|lbs|kg)$/i.test(w)) || words.at(-1) || 'lb'
}

/**
 * What a lift's weight means, for the card to say once (#93): with a choice of
 * meanings, the one it is in now (`{ words: 'on the bar', modes: 2 }`, the
 * switch's words); with one, the implement's label when it says more than the
 * unit (`{ words: 'lb of assistance', modes: 1 }`); else null.
 */
export function weightMeaning(field, row) {
  const modes = weightModesFor(field, row?.implement)
  if (modes.length > 1) return { words: (modeOf(field, row) || modes[0]).short, modes: modes.length }
  const label = row?.weightLabel || weightLabelFor(field, row?.implement)
  return label && label.trim() !== weightUnit(label) ? { words: label.trim(), modes: 1 } : null
}

/**
 * Which group the exercise picker opens on (#93, C N11): the group most of the
 * block's exercises are in, else the catalog group the block is named for
 * ("Core"), else none (the whole catalog, as before). A Legs block opened on
 * Bench press.
 */
export function pickerGroupFor(field, items = [], title = '') {
  const { groups } = catalogOf(field)
  const counts = new Map()
  for (const it of items) {
    const g = it?.group || exerciseOf(field, it?.exercise)?.group
    if (g && groups.includes(g)) counts.set(g, (counts.get(g) || 0) + 1)
  }
  if (counts.size) return [...counts].sort((a, b) => b[1] - a[1])[0][0]
  const t = String(title || '').toLowerCase()
  return groups.find(g => t && t.split(/[^a-z&]+/).includes(g.toLowerCase())) || null
}
