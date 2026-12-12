/*
 * Logging a lift session: which movement, what you loaded it with, and the sets.
 *
 * THIS IS THE SAME SCREEN AS THE PLANNER'S EDITOR, since 2026-09-21. Planned
 * workouts and logged workouts should look exactly the same, and where the two
 * differed the planner's version won, because that is where the recent work had
 * gone.
 *
 * They were different for a reason that was never a decision. This file was
 * written on 2026-09-10 — a `<table>` of bare inputs under a native `<select>` —
 * and `PrescriptionEditor` on 2026-09-17, with everything learned in the week
 * between: thumb-sized steppers, the body map on the row, what the user lifted last
 * time, implement chips instead of an OS wheel, a fold so six exercises are not
 * four screens of scrolling. Logging a workout and planning one are the same act
 * against different numbers, so the card, the list, the picker and reorder mode
 * all come from `exercises.jsx` now and the two cannot drift apart again.
 *
 * WHAT IS LEFT HERE is the adapter, and it exists because of one real difference
 * in the stored shapes. A prescription's sets carry their own ids; a logged
 * lift's sets are POSITIONAL — `out.lifts[].sets[i]` — and that shape is what
 * hundreds of entries are written as. So the adapter uses the index AS the id on
 * the way out and reads it back with `Number()` on the way in. The alternative
 * was migrating their log to give every set an id, which is a rewrite of history to
 * suit a component.
 *
 * The rest of the decisions this screen has always made are unchanged, and all of
 * them are now shared rather than re-implemented:
 *
 * **The exercise is SEARCHED, not scrolled.** Two hundred movements in a native
 * picker is a wheel you cannot aim with one thumb. The muscle-group chips are the
 * other way in for when the user does not want to type at all — they search for the
 * group, so browsing and searching are the same mechanism rather than two. Those
 * chips MOVED INTO the shared picker rather than being lost to it; the planner
 * never had them and now does.
 *
 * **Nothing is pre-filled, but the previous set carries forward.** `addLiftSet`
 * copies what the user TYPED, which is a different thing from a prescription's target.
 *
 * **What the user lifted last time is on screen, not a tab away.** `lastLift`, the same
 * call the planner and the runner make.
 */

import { useRef } from 'react'
import { useCardOpen } from './lib/sideplace.js'
import {
  implementsFor, weightLabelOf, weightModeOf, liftsIn, liftSummary, liftsLine, liftMeasure,
  addLift, removeLift, patchLift, addLiftSet, removeLiftSet, setLiftSet, moveLift, fillLift,
  LIFT_FIELD, blankSet,
} from './lib/lifts.js'
import { removalWords } from './lib/removal.js'
import { ExerciseSection, useUndoable } from './exercises.jsx'

/**
 * A logged lift, in the shape `ExerciseCard` reads.
 *
 * `kind: 'lift'` is what makes `setFieldsFor` ask for reps and weight, and what
 * keeps the rest stepper off it — lifting has no programmed rest (rest between
 * sets is not prescribed), which was already true of a planned lift and is
 * now true of a logged one by construction rather than by coincidence.
 */
function asItem(field, lift) {
  const offered = implementsFor(field, lift.key)
  const chosen = offered.find(i => i.value === lift.implement) || null
  return {
    id: lift.uid,
    kind: 'lift',
    name: lift.name,
    group: lift.group || null,
    exercise: lift.key,
    note: '',
    // The person's own note on it (lib/lifts.js `memo`), as stored: '' is a note
    // cleared, which also hides the last one (`lastMemo`); no key is none written.
    memo: lift.memo,
    implement: lift.implement || '',
    implementLabel: chosen?.label || lift.implementLabel || null,
    // What the weight means: the row's own mode, else its implement's default.
    weightMode: weightModeOf(field, lift),
    weightLabel: weightLabelOf(field, lift),
    // The mode is said under the name (ExerciseCard), not in this line.
    line: liftSummary(lift, field, { mode: false }),
    // Held for time (issue #63) by the row's own sets, so a Plank logged as reps
    // before the catalog called it a hold still asks for reps.
    ...(liftMeasure(lift, field) === 'time' ? { measure: 'time' } : {}),
    // Positional ids. See the adapter note in the file header.
    sets: (Array.isArray(lift.sets) ? lift.sets : [])
      .map((r, i) => ({ ...r, id: String(i) })),
  }
}

/**
 * The whole block, rendered for a `type: "lifts"` output field.
 *
 * `field` carries its own catalog (see lib/lifts.js on why it is content), so
 * this needs nothing from the plan beyond the field it was handed — the same
 * contract every other output type has.
 */
/**
 * The owner's lift matching one of someone else's on a shared workout: the same
 * row if the list was started from the owner's, else the same exercise.
 */
const hintFor = (theirs, lift) => theirs.find(l => l.uid === lift.uid && l.key === lift.key)
  || theirs.find(l => l.key === lift.key) || null

export function LiftLog({ field, out, entries = [], entryId = null, onSave, hints = null, grow = false, showLogged = false }) {
  const list = liftsIn(out)
  // The out as of the latest render: an Undo lands seconds later, over whatever was logged since.
  const outNow = useRef(out)
  outNow.current = out
  // Every write; a removal through `remove`, which offers Undo (#77).
  const { change: write, remove } = useUndoable(list, (next) => onSave({ ...outNow.current, [LIFT_FIELD]: next }))
  const liftOf = (uid) => list.find(l => l.uid === uid)
  const line = liftsLine(out, field)
  // Open, because on the log side this section IS the form — unlike a plan, where
  // it is one block of several. Foldable all the same.
  const { open, setOpen } = useCardOpen(null, true)

  /*
   * Someone else's copy of a shared workout (SessionLog's `hints`): the owner's
   * weights and reps are each set's placeholder, never its value, and the
   * owner's exercise list can be the starting point, every number blank.
   */
  const yours = hints ? liftsIn(hints) : []
  const items = list.map(l => {
    const item = { ...asItem(field, l), showLogged }
    const mine = yours.length ? hintFor(yours, l) : null
    if (!mine) return item
    return { ...item, sets: item.sets.map((s, i) => ({ ...s, hint: mine.sets?.[i] || mine.sets?.at(-1) || null })) }
  })
  const startFromYours = () => write(yours.map(l => ({
    uid: l.uid, key: l.key, name: l.name, group: l.group || null,
    implement: l.implement || '', ...(l.implementLabel ? { implementLabel: l.implementLabel } : {}),
    sets: (l.sets?.length ? l.sets : [null]).map(() => blankSet(liftMeasure(l, field))),
  })))

  return (
    <div className="out-field liftlog">
      {!list.length && yours.length > 0 && (
        <button type="button" className="btn secondary liftlog-yours" onClick={startFromYours}>
          Same exercises as you ({yours.length}), numbers blank
        </button>
      )}
      <ExerciseSection
        title={field.label || 'What did you lift?'}
        count={line || null}
        items={items}
        liftField={field} entries={entries} entryId={entryId}
        firstOpenId={items[0]?.id || null}
        open={open} onToggle={() => setOpen(v => !v)}
        /*
         * A blank here is `''`, not `null`. The lift log's rows have used the
         * empty string since they existed and that is what is on disk; the
         * prescription uses null. One prop, rather than a migration of either.
         */
        blank=""
        addLabel="Add an exercise"
        onPatch={(uid, patch) => write(patchLift(field, list, uid, patch))}
        onPatchSet={(uid, setId, patch) => write(setLiftSet(list, uid, Number(setId), patch))}
        onFill={(uid, fills) => write(fillLift(list, uid, fills))}
        growFill={grow}
        onAddSet={(uid, opts) => write(addLiftSet(list, uid, opts))}
        onRemoveSet={(uid, setId) => remove(removeLiftSet(list, uid, Number(setId)),
          removalWords(liftOf(uid), Number(setId), { lastTakesItem: false }))}
        onRemove={(uid) => remove(removeLift(list, uid), removalWords(liftOf(uid)))}
        onMove={(uid, dir) => { write(moveLift(list, uid, dir)); return uid }}
        /* Hands back the new row's id so the card it just made opens — the user added
           it to type its sets in. See `added` in ExerciseSection. */
        onAdd={(key) => {
          const next = addLift(field, list, key, { entries, excludeId: entryId })
          write(next)
          return next.at(-1)?.uid || null
        }} />
    </div>
  )
}
