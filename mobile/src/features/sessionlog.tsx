/*
 * Post-session capture. Appears once you've logged a session.
 *
 * Kept deliberately short — six fields at most, sliders default to sensible
 * values, and it saves on every change rather than behind a submit button. A
 * form you skip because it's tedious produces worse data than no form.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { colors, font, mix, radius, space, TAP, leading } from '../theme'
import { T } from '../ui/Text'
import { Btn, Chip, Input, Press, Row, Toggle } from '../ui/kit'
import { Modal } from '../ui/Sheet'
import { Fold } from '../ui/Fold'
import { success, tap, warn } from '../ui/haptics'
import { Icon } from '../lib/icons'
import { NumInput } from './numinput'
import { SetLog, GradeSelect, RangeSlider, totalSets, totalReps } from './setlog'
import { LiftLog } from './liftlog'
import { ActivityPicker } from './activitypicker'
import { liftsLine, liftsDone, liftFieldIn } from '../lib/lifts.js'
import { priorSessions } from '../lib/history.js'
import { climbLine, mootHardest } from '../lib/grades.js'
import { formOut } from '../lib/category.js'
import { asksItsOwnDuration, minutesFor, minutesSourceOf } from '../lib/minutes.js'
import { visibleOutputs, pruneHidden, derivedValue, filledBy } from '../lib/outputs.js'
import { gateResolver, activityOf, activityLabel } from '../lib/activities.js'
import { usePlan } from '../lib/planctx.jsx'
import { quickNames, titleOf, nameFor, rename, titleFor } from '../lib/naming.js'
import { GearPicker } from './gearpicker'
import { WhoopWorkouts } from './whoop'
import { StravaActivities } from './strava'
import { dayWords, localIso } from '../lib/dates.js'
import { isSharedEntry } from '../lib/shared.js'

/* --------------------------------------------------------------- notes --- */

/*
 * Which earlier entries are this workout (by card, or for a planned or
 * free-form workout by what it is) lives in lib/history.js, the web's own (#74).
 */
export { priorSessions, priorIdsOf } from '../lib/history.js'

/* One date format on the sheet (#94, A F6): the day in words, as the header and
   "last time" say it ("Yesterday", "Sat, Oct 24"), never "2026-10-20" beside "yesterday". */
const dayLabel = (iso: string) => dayWords(iso)

/**
 * What the two note boxes say while they are empty (#94, A F5, B F13): a hint,
 * short and about no sport in particular, never a warm-up row and a climbing
 * problem written out as if logged, on a lift workout too.
 */
export const NOTE_HINTS = { notes: 'Anything worth remembering', improve: 'One thing to change' }

/** "3 sets, 21 reps · 5.10+" — what the session itself was, off what was logged. */
function priorWork(entry: any, field: any = null, session: any = null) {
  // What was lifted (`liftsDone`): on a planned workout done on the sheet, the plan's sets (D11).
  const out = entry?.data?.out || {}
  const bits: string[] = []
  // A climbing session answers "what did I climb last time" first, in the line
  // every list uses (lib/grades.js `climbLine`, #97 F2), not "1 set, 5 reps".
  const climbed = session ? (climbLine as any)(session, out) : ''
  if (climbed) bits.push(climbed)
  const sets = climbed ? 0 : totalSets(out)
  const reps = totalReps(out)
  if (sets) bits.push(`${sets} set${sets === 1 ? '' : 's'}${reps ? `, ${reps} reps` : ''}`)
  const lifting = (liftsLine as any)({ lifts: (liftsDone as any)(entry) }, field)
  if (lifting) bits.push(lifting)
  if (Number(out?.distance) > 0) bits.push(`${out.distance} mi`)
  if (Number(out?.minutesSpent) > 0) bits.push(`${out.minutesSpent} min`)
  return bits.join(' · ')
}

/**
 * The last time you did this, surfaced BEFORE you do it again.
 *
 * A SESSION WITH NOTHING WRITTEN ON IT IS STILL A SESSION: what the user looks
 * for before a hangboard session is what they hung last time, and that is on the
 * entry whether or not they also had something to say.
 */
/** "Last time you did this", "The last 5 times Sam did this": plain words, no "sessions" (#55). */
export const priorTitle = (n: number, whose: string | null = null) =>
  n === 1 ? `Last time ${whose || 'you'} did this` : `The last ${n} times ${whose || 'you'} did this`

export function PriorNote({ entries, session, excludeId, entry = null, all = false, style, whose = null }: any) {
  const prior: any[] = (priorSessions as any)(entries, session, excludeId, entry)
  if (!prior.length) return null
  const shown = all ? prior.slice(0, 5) : prior.slice(0, 1)

  return (
    <View style={[st.prior, style]}>
      <View style={st.priorHead}>
        <Icon name="Repeat" size={13} color={colors.load3} />
        <T size={font.label} weight={600} color={colors.load3} style={{ flex: 1 }}>
          {/* `whose`: someone else's log, on their side of a shared workout (sharedwith.tsx). */}
          {all
            ? priorTitle(shown.length, whose)
            : priorTitle(1, whose)}
        </T>
      </View>
      {shown.map((e, i) => {
        const o = e.data?.out
        const work = priorWork(e, liftFieldIn(session), session)
        return (
          <View key={e.id} style={i > 0 ? st.priorNext : null}>
            <T size={font.caption} faint tabular style={{ marginBottom: space[1] }}>
              {dayLabel(e.date)
                + (Number.isFinite(o?.rpe) ? ` · how hard ${o.rpe}` : '')
                + (Number.isFinite(o?.fingers) ? ` · fingers ${o.fingers}/5` : '')}
            </T>
            {work ? <T size={font.label} dim style={{ marginTop: 2 }}>{work}</T> : null}
            {o?.notes ? <T size={font.label} dim>{o.notes}</T> : null}
            {o?.improve ? (
              <T size={font.label} style={{ marginTop: space[1] }}>
                <T size={font.label} weight={600} color={colors.load3}>To improve:</T>{` ${o.improve}`}
              </T>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/**
 * Free text saves on a timer rather than per keystroke — the store rewrites its
 * whole localStorage cache on every commit, and a season of entries is not
 * something you want re-serialised once per letter.
 */
function NoteField({ label, hint, value, onCommit }: {
  label: string
  hint: string
  value: any
  onCommit: (v: string) => void
}) {
  const [draft, setDraft] = useState(value ?? '')
  const commit = useRef(onCommit)
  commit.current = onCommit

  useEffect(() => {
    if (draft === (value ?? '')) return
    const t = setTimeout(() => commit.current(draft), 400)
    return () => clearTimeout(t)
  }, [draft, value])

  return (
    <View style={{ marginBottom: space[3] }}>
      <T size={font.label} dim style={{ marginBottom: space[1] }}>{label}</T>
      <Input multiline value={draft} placeholder={hint} onChangeText={setDraft}
        onBlur={() => { if (draft !== (value ?? '')) commit.current(draft) }}
        style={{ minHeight: 76, lineHeight: leading.body }} />
    </View>
  )
}

/**
 * The owner's own answer, beside a field on someone else's copy of a shared
 * workout (sharedwith.tsx). A reference, never a value (AGENTS.md §6.4).
 */
function Yours({ value }: { value: any }) {
  if (value === undefined || value === null || value === '') return null
  return <T size={font.caption} faint style={{ marginLeft: space[2] }}>{`you: ${typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value)}`}</T>
}

function Slider({ field, value, onChange, yours }: any) {
  const v = value ?? field.default
  const scale: string[] | null = field.scale || null
  return (
    <View style={st.field}>
      <View style={st.label}>
        <T size={font.label} dim>{field.label}</T>
        <Yours value={yours} />
        <View style={{ flex: 1 }} />
        {/* Unanswered, the number reads as a placeholder: a guess is never shown
            as an answer (AGENTS.md §6.4). */}
        <T size={font.title} weight={value == null ? 500 : 600} tabular align="right" style={{ minWidth: 24 }}
          color={value == null ? colors.inkFaint : colors.ink}>{v == null ? '' : String(v)}</T>
      </View>
      <RangeSlider min={field.min} max={field.max} step={field.step ?? 1} value={v} label={field.label} onChange={onChange}
        unset={value == null} />
      {/* On a phone only the two ends of the scale have room. */}
      {scale && scale.length > 0 && (
        <View style={st.scale}>
          <T size={font.label} faint>{scale[0]}</T>
          {scale.length > 1 ? <T size={font.label} faint align="right">{scale[scale.length - 1]}</T> : null}
        </View>
      )}
    </View>
  )
}

/**
 * Rename this one workout — mostly by tapping.
 *
 * **Blank is not nameless.** The box is EMPTY until the user names it and the
 * session's current name is its placeholder, so clearing the box is how you get
 * the default back. **Tapping the live chip clears it.** **The overflow is a
 * fold, not a slice**, so every declared name is in the page and one tap away.
 * **It is app-level**, like gear, time spent and the notes.
 */
const NAMES_SHOWN = 6

export function NameField({ session, out, plan: pres = null, onChange }: any) {
  const plan = usePlan()
  const mine = titleOf(out)
  const [draft, setDraft] = useState(mine || '')
  const commit = useRef(onChange)
  commit.current = onChange

  // Typed text commits on a pause, not per keystroke. Same reason as NoteField.
  useEffect(() => {
    if (draft === (mine || '')) return
    const t = setTimeout(() => commit.current(draft), 400)
    return () => clearTimeout(t)
  }, [draft, mine])

  // A name that arrived from somewhere else — a chip, or "just miles" writing
  // "Commute" — belongs in the box the user is looking at.
  useEffect(() => { setDraft(mine || '') }, [mine])

  const names: string[] = quickNames(plan, session, out)
  // What the sheet's header calls it without a name of its own: a planned workout
  // is its plan's title ("Pull"), never the card's "Planned workout" (#94, A F9).
  const otherwise = (titleFor as any)(session, { ...out, title: undefined }, pres) || nameFor(session, { ...out, title: undefined }) || session?.name || ''
  const pick = (name: string) => { setDraft(name === mine ? '' : name); commit.current(name === mine ? '' : name) }

  const chip = (name: string) => (
    <Chip key={name} out label={name} on={name === mine} onPress={() => pick(name)} />
  )

  return (
    <View style={st.field}>
      <View style={st.label}>
        <T size={font.label} dim>Name</T>
        {mine && otherwise ? (
          <Press onPress={() => { tap(); pick(mine) }} hitSlop={10}>
            <T size={font.label} faint style={{ textDecorationLine: 'underline' }}>{`use “${otherwise}”`}</T>
          </Press>
        ) : null}
      </View>
      <Input value={draft} placeholder={otherwise} maxLength={60} returnKeyType="done"
        onChangeText={setDraft}
        onBlur={() => { if (draft !== (mine || '')) commit.current(draft) }}
        style={{ marginTop: 1 }} />
      {names.length > 0 && (
        <>
          <View style={st.choices}>{names.slice(0, NAMES_SHOWN).map(chip)}</View>
          {names.length > NAMES_SHOWN && (
            <Fold summary={`${names.length - NAMES_SHOWN} more`} style={{ marginTop: 2 }} headStyle={{ minHeight: TAP }}>
              <View style={st.choices}>{names.slice(NAMES_SHOWN).map(chip)}</View>
            </Fold>
          )}
        </>
      )}
    </View>
  )
}

/**
 * Pick one of a fixed set. Tapping the selected chip again clears it, because a
 * card whose whole point is being open-ended must not force an answer.
 */
function Choice({ field, value, onChange, yours }: any) {
  const theirs = (field.options || []).find((o: any) => o.value === yours)?.label ?? yours
  return (
    <View style={st.field}>
      <View style={st.label}><T size={font.label} dim>{field.label}</T><Yours value={theirs} /></View>
      <View style={st.choices}>
        {(field.options || []).map((o: any) => {
          const on = value === o.value
          return <Chip key={o.value} out icon={o.icon} label={o.label} on={on} onPress={() => onChange(on ? undefined : o.value)} />
        })}
      </View>
    </View>
  )
}

/**
 * How long it actually took.
 *
 * Never PRE-FILLED with a number the user did not give — a pre-filled 150 is a
 * number you confirm without reading. Whatever source is winning is the
 * placeholder and is named underneath; typing over it wins, clearing hands it
 * back. The order lives in lib/minutes.js and is read here, not restated.
 */
function TimeSpent({ session, out, onChange }: any) {
  const value = out?.minutesSpent
  const source = minutesSourceOf(session, out)
  const inUse = Number(minutesFor(session, out))
  const measured = Number(out?.elapsedMin)

  const hint = ({
    typed: null,
    whoop: `Using the ${inUse} min WHOOP recorded. Type to change it.`,
    strava: `Using the ${inUse} min moving on Strava. Type to change it.`,
    timer: `Using the ${inUse} min the workout timer measured. Type to change it.`,
    estimate: Number.isFinite(inUse) ? `Left blank, it counts as about ${inUse} min.` : null,
  } as Record<string, string | null>)[source]

  return (
    <View style={st.field}>
      <View style={st.label}>
        <T size={font.label} dim>Time spent</T>
        <T size={font.title} weight={600} tabular>min</T>
      </View>
      <View style={st.spentRow}>
        <NumInput
          decimal={false}
          placeholder={Number.isFinite(inUse) ? String(inUse) : ''}
          placeholderTextColor={colors.inkFaint}
          accessibilityLabel="Time spent, in minutes"
          value={value ?? ''}
          onChange={(v: any) => onChange(v == null || v === '' ? undefined : v)}
          keyboardAppearance="dark" selectionColor={colors.accent} returnKeyType="done"
          style={[st.box, { width: 92, textAlign: 'center', fontVariant: ['tabular-nums'] }]}
        />
        {/* The one number that is measured but NOT winning, offered as a tap. */}
        {(source === 'whoop' || source === 'strava') && Number.isFinite(measured) && measured > 0 && Math.round(measured) !== inUse && (
          <Press haptic onPress={() => onChange(Math.round(measured))} style={st.spentUse} accessibilityRole="button">
            <T size={font.label} dim>{`use ${Math.round(measured)} from the timer instead`}</T>
          </Press>
        )}
      </View>
      {hint ? <T size={font.caption} faint style={{ marginTop: 0 }}>{hint}</T> : null}
    </View>
  )
}

/** A checkbox row, as a native switch: the label, and the switch on the right. */
function ToggleRow({ value, onChange, children }: { value: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <Press onPress={() => { tap(); onChange(!value) }} style={st.toggle} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      <Toggle value={value} onChange={onChange} />
    </Press>
  )
}

/**
 * WHAT THIS SESSION WAS, as opposed to how it went: its name, what it was done
 * on, whether it was training at all, and how long it took. Each is set once and
 * then left, so they live behind the pencil rather than between the measurements
 * and the note. A PANEL and not a screen, so both sheets that have one open the
 * same thing. `onTraining` is absent where the question is nonsense.
 */
export function SessionDetails({ session, entry, entries, onSave, training, onTraining = null, future = false }: any) {
  const out = entry?.data?.out || {}
  // Pruned on the way in exactly as the form does it. See lib/outputs.js.
  const derive = useMemo(() => gateResolver(session), [session])
  const set = (key: string, value: any) => onSave((pruneHidden as any)(session, { ...out, [key]: value }, derive))

  return (
    <View style={{ gap: space[4] }}>
      {/* Blank is not nameless: see NameField. */}
      <NameField session={session} out={out} plan={entry?.data?.plan || null} onChange={(v: string) => onSave(rename(out, v))} />

      {/* A day still to come has a name and nothing done on it yet. */}
      {!future && (<>

      {/* What it was done on. App-level; renders nothing for a session whose
          discipline uses no gear. */}
      <GearPicker session={session} out={out} entries={entries} onChange={(v: any) => set('gear', v)} />

      {/* Training, or just activity? `training: false` keeps the miles, the gear
          and the streak, and takes it out of the training load. */}
      {onTraining && (
        <ToggleRow value={training === false} onChange={(v) => onTraining(!v)}>
          <T size={font.label}>Just miles, not a workout</T>
          <T size={font.caption} faint style={{ marginTop: 2 }}>Counts the miles and the streak, not the effort charts.</T>
        </ToggleRow>
      )}

      {/* The number the weekly load chart multiplies RPE by. A session that asks
          for its own duration does not also get this box. */}
      {!asksItsOwnDuration(session) && (
        <TimeSpent session={session} out={out} onChange={(v: any) => set('minutesSpent', v)} />
      )}
      </>)}
    </View>
  )
}

/**
 * What this session WAS, on its own layer, opened by the pencil beside the X.
 * A page sheet over the session sheet.
 */
/*
 * NO FOOTER (#94, A F9, D N7): its "Done" was Close in a footer (everything here
 * saves as it is typed; the header X closes), and the second control called
 * Done on the sheet, beside the chip that marks the workout done.
 *
 * REMOVE LIVES HERE (#94, C N13): the bin sat in the sheet's header beside the
 * pencil and the X, and on a day still to come right beside the X. It is set-once
 * like the rest of this panel, so it is a worded button at its foot, two layers
 * and a question away from the X. The web's DetailsSheet, the same.
 */
export function DetailsSheet({
  session, entry, entries, onSave, onClose, training, onTraining = null, planTalk = null,
  onRemove = null, future = false,
}: any) {
  const [confirming, setConfirming] = useState(false)
  return (
    <Modal title="Edit this workout"
      sub={titleFor(session, entry?.data?.out, entry?.data?.plan)}
      icon="Pencil" onClose={onClose}>
      {confirming ? (
        <View style={st.confirm}>
          <Icon name="TriangleAlert" size={34} color={colors.vizCrit} />
          <T size={font.title} weight={600} align="center" style={{ marginTop: space[2], marginBottom: space[2] }}>Remove workout?</T>
          <T size={font.label} dim align="center">It comes off the day and out of your training load. Anything you logged on it goes with it.</T>
          <View style={{ flexDirection: 'row', gap: space[2], marginTop: space[6], alignSelf: 'stretch' }}>
            <Btn kind="secondary" title="Keep it" flex onPress={() => setConfirming(false)} />
            <Btn kind="destructive" icon="Trash2" title="Remove" flex
              onPress={() => { setConfirming(false); onClose(); onRemove(entry) }} />
          </View>
        </View>
      ) : (<>
        {/* Asking the model to change a planned workout (#79): planning, so here,
            one layer up from the sets, while the workout is being done. */}
        {planTalk}
        <SessionDetails session={session} entry={entry} entries={entries} onSave={onSave}
          training={training} onTraining={onTraining} future={future} />
        {onRemove ? (
          <View style={st.remove}>
            <Btn kind="secondary" onPress={() => { warn(); setConfirming(true) }}>
              <Icon name="Trash2" size={16} color={colors.bad} />
              <T size={font.body} weight={600} color={colors.bad}>Remove workout</T>
            </Btn>
          </View>
        ) : null}
      </>)}
    </Modal>
  )
}

/**
 * `bare` drops the collapse header — the log feed's sheet is already the form.
 * `hints` (the owner's own out, placeholders only) and `measured: false` (no
 * WHOOP or Strava) are for someone else's copy of a shared workout.
 */
/**
 * The activity, once picked: a row that says what it is and opens the picker
 * (docs/DESIGN.md "Session sheet"). It replaced a "Change" link inside a box.
 */
function ActivityRow({ field, value, out, onChange }: any) {
  const [changing, setChanging] = useState(false)
  if (!value) return <ActivityPicker field={field} value={value} out={out} onChange={onChange} />
  if (changing) {
    return (
      <View style={{ gap: space[2] }}>
        <ActivityPicker field={field} value={null} out={null}
          onChange={(v: any) => { setChanging(false); if (v && v !== value) onChange(v) }} />
        <Btn kind="quiet" title={`Keep ${(activityLabel as any)(field, value)}`} onPress={() => setChanging(false)}
          style={{ alignSelf: 'flex-start' }} />
      </View>
    )
  }
  const picked: any = (activityOf as any)(field, value)
  // Which service chose it, if one did.
  const source = filledBy(out, field.key)
  return (
    <Row icon={picked?.icon || 'Sparkles'} label={picked?.name || (activityLabel as any)(field, value)}
      value={`${picked ? 'Activity' : 'No longer in the catalog'}${source ? ` · from ${source}` : ''}`}
      onPress={() => { tap(); setChanging(true) }} />
  )
}

function WorkoutDetails({ fold, children }: { fold: boolean; children: React.ReactNode }) {
  // Keep the fields mounted while closed so a pending note can finish saving.
  const [open, setOpen] = useState(false)
  if (!fold) return <>{children}</>
  return (
    <View>
      <Fold summary="Workout details" isOpen={open} onToggle={setOpen} />
      <View style={[st.body, open ? { marginTop: space[2] } : { display: 'none' }]}>{children}</View>
    </View>
  )
}

/**
 * Keep the actual set rows in reach. On workouts with exercises, fold the
 * optional measurements, notes and tools together beneath them.
 */
export function SessionLog({
  session, entry, entries, onSave, bare = false,
  hints = null, measured = true, whose = null, children = null,
}: any) {
  const declared = session?.outputs || []
  const hasSets = Boolean(session?.logSpec?.exercises?.length)
  // An older copy names no activity; its plan does: the form shows that one (#96, category.js `formOut`).
  const out = formOut(entry, session)

  // The catalog resolver, so a field may gate on what the CATALOG says about the
  // picked activity rather than on a list of ninety-one keys. See lib/outputs.js.
  const derive = useMemo(() => gateResolver(session), [session])
  /*
   * ONE EDITOR (#79, D11). A planned workout's exercises are its plan, and the
   * sets typed or ticked there are the log (`liftsDone`). The form's own "What
   * did you lift?" under it was a second, empty list for the same workout. On an
   * entry with a plan the lift field is left out, unless it already holds rows
   * (a run of a mixed plan writes them): those are the log and still show.
   */
  const planHolds = Boolean(entry?.data?.plan?.blocks?.length)
  const fields: any[] = ((visibleOutputs as any)(session, out, derive) as any[])
    .filter((f: any) => !(f.type === 'lifts' && planHolds && !(Array.isArray(out[f.key]) && out[f.key].length)))
    // A typed "hardest" under a list of graded climbs is moot (lib/grades.js, #97 F9b).
    .filter((f: any) => !(mootHardest as any)(session, out, f))

  // Pruned on the way in, so what is stored and what is on screen can never
  // disagree — correcting a run to a lift takes its distance with it.
  const set = (key: string, value: any) => onSave((pruneHidden as any)(session, { ...out, [key]: value }, derive))

  // Notes are app-level, not plan-level: every session gets them, including the
  // ones with no measurable outputs at all.
  if (!declared.length && !hasSets && !entry) return null

  const lifts = fields.filter(f => f.type === 'lifts')
  const fold = !session?.writesTest && Boolean(entry?.data?.plan || lifts.length || hasSets)
  return (
    <View style={bare ? null : st.outlog}>
      <View style={st.body}>
        {hasSets && <SetLog session={session} out={out} onSave={onSave} hints={hints} />}
        {lifts.map(f => (
          <LiftLog key={f.key} field={f} out={out} entries={entries} entryId={entry?.id}
            onSave={onSave} hints={hints} grow={!isSharedEntry(entry)} showLogged={entry?.date <= localIso()} />
        ))}
        <WorkoutDetails fold={fold}>
          {fields.filter(f => f.type !== 'lifts').map((f) => {
            if (f.type === 'slider') {
              return <Slider key={f.key} field={f} value={out[f.key]} onChange={(v: any) => set(f.key, v)} yours={hints?.[f.key]} />
            }
            if (f.type === 'choice') {
              return <Choice key={f.key} field={f} value={out[f.key]} onChange={(v: any) => set(f.key, v)} yours={hints?.[f.key]} />
            }
            // What you did, out of ninety-one sports. It decides what the rest of
            // this form means, so it is always first. See lib/activities.js.
            if (f.type === 'activity') {
              return <ActivityRow key={f.key} field={f} value={out[f.key]} out={out} onChange={(v: any) => set(f.key, v)} />
            }
            // A grade is a fixed ladder, not a number you type: see lib/grades.js.
            if (f.type === 'grade') {
              return (
                <View key={f.key} style={st.field}>
                  <View style={st.label}><T size={font.label} dim>{f.label}</T><Yours value={hints?.[f.key]} /></View>
                  <GradeSelect value={out[f.key]} label={f.label} style={{ alignSelf: 'flex-start', marginTop: 1 }}
                    onChange={(v: any) => set(f.key, v === '' ? undefined : v)} />
                </View>
              )
            }
            if (f.type === 'toggle') {
              return (
                <ToggleRow key={f.key} value={Boolean(out[f.key])} onChange={(v) => set(f.key, v)}>
                  <T size={font.label}>{f.label}</T><Yours value={hints?.[f.key]} />
                </ToggleRow>
              )
            }
            // A number the app can work out is a PLACEHOLDER, and one a service
            // measured says which service: a value the user did not type must
            // never look like one the user did. The card's example number (`hint`)
            // is not shown: in a number box it read as a guess the app had made.
            const derived = (derivedValue as any)(f, out)
            const source = filledBy(out, f.key)
            return (
              <View key={f.key} style={{ gap: space[1] }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <T size={font.label} dim>{`${f.label}${f.unit && !f.label.includes(`(${f.unit})`) ? ` (${f.unit})` : ''}`}</T>
                  {source ? <T size={font.caption} dim style={{ marginLeft: space[2] }}>{`from ${source}`}</T> : null}
                </View>
                <NumInput
                  placeholder={derived != null ? String(derived)
                    : hints?.[f.key] != null ? String(hints[f.key]) : ''}
                  placeholderTextColor={colors.inkFaint}
                  accessibilityLabel={f.label}
                  value={out[f.key] ?? ''}
                  onChange={(v: any) => set(f.key, v == null || v === '' ? undefined : v)}
                  keyboardAppearance="dark" selectionColor={colors.accent} returnKeyType="done"
                  style={st.box}
                />
                {derived != null && out[f.key] === undefined && (
                  <T size={font.caption} faint>Worked out from your distance and time</T>
                )}
              </View>
            )
          })}

          {/* What the band recorded, if anything. Renders nothing when there is
              no WHOOP. Above time spent, because attaching fills it in. */}
          {measured && <WhoopWorkouts session={session} entry={entry} entries={entries} onSave={onSave} />}

          {/* What Strava recorded. Same rules as WHOOP: suggest, never apply. */}
          {measured && <StravaActivities session={session} entry={entry} entries={entries} onSave={onSave} />}

          {/*
            * Name, gear, "just miles" and time spent moved out on 2026-09-21:
            * they are `SessionDetails` now, behind the pencil. What stayed is
            * what the form is FOR.
            */}

          <View style={st.notes}>
            {/*
              * A PLAIN NOTES BOX, back since 2026-09-21, under the same key as
              * the retired "how did it feel?", so the notes written before read
              * back in the same box rather than beside a second one.
              */}
            <NoteField
              key={`notes-${entry?.id}`}
              label="Notes"
              hint={NOTE_HINTS.notes}
              value={out.notes}
              onCommit={(v) => set('notes', v.trim() || undefined)}
            />
            <NoteField
              key={`improve-${entry?.id}`}
              label="What to improve next time"
              hint={NOTE_HINTS.improve}
              value={out.improve}
              onCommit={(v) => set('improve', v.trim() || undefined)}
            />
            <PriorNote entries={entries} session={session} excludeId={entry?.id} entry={entry} all whose={whose} style={{ marginBottom: 0 }} />
          </View>
          {children}
        </WorkoutDetails>
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  // Edit this workout: Remove at its foot, apart from everything (#94).
  remove: { marginTop: space[6], paddingTop: space[4], borderTopWidth: 1, borderTopColor: colors.line },
  confirm: { paddingTop: space[4], paddingHorizontal: space[1], paddingBottom: space[2], alignItems: 'center' },
  outlog: { marginTop: space[4], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[4] },
  body: { gap: space[4] },
  field: { gap: space[2] },
  label: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[2] },
  scale: { flexDirection: 'row', justifyContent: 'space-between', gap: space[2] },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: 1 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: TAP },
  box: {
    backgroundColor: colors.panel2, borderWidth: 1, borderColor: colors.line, borderRadius: radius.control,
    paddingHorizontal: space[2], paddingVertical: space[2], minHeight: TAP, color: colors.ink, fontSize: font.body,
  },
  spentRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2], marginTop: 1 },
  spentUse: {
    backgroundColor: colors.panel2, borderWidth: 1, borderColor: colors.line, borderRadius: radius.pill,
    paddingHorizontal: space[3], minHeight: TAP, justifyContent: 'center',
  },
  notes: { marginTop: space[4], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[4] },
  prior: {
    backgroundColor: mix(colors.series1, 7, colors.panel2),
    borderWidth: 1, borderColor: mix(colors.series1, 26, colors.line),
    borderRadius: radius.card, padding: space[3], marginVertical: space[3],
  },
  priorHead: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginBottom: space[2] },
  priorNext: { marginTop: space[3], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[3] },
})
