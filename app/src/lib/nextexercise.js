/* One movement while training. The planner can propose a whole prescription,
   but the only thing the editor accepts is a key from its own exercise picker. */
import { useEffect, useRef, useState } from 'react'
import { localIso } from './dates.js'
import { catalogOf, exerciseOf } from './lifts.js'
import { aiOffered, plannerContext, requestWorkout } from './plannerapi.js'
import { usePlan } from './planctx.jsx'
import { useWhoop, readinessFor } from './whoop.jsx'
import { isLogged, normalizePrescription, runOf, setLogged } from './prescription.js'
import { currentMe } from './whoami.js'

const movements = pres => (pres?.blocks || []).flatMap(b => b.items || [])

export function exerciseAsk({ pres, entries, entry, skip, plan, readiness, partners = [] }) {
  const run = runOf(entry)
  const work = movements(pres).map(item => {
    const sets = item.sets || []
    const logged = sets.filter(s => setLogged(s) || isLogged(run, s.id)).length
    return `${item.exercise || item.name} (${logged}/${sets.length} sets logged)`
  })
  const history = plannerContext({ plan, readiness, iso: entry.date, entries: entries.filter(e => e.id !== entry.id) })
  return {
    nextExercise: true,
    kinds: ['One additional strength exercise'],
    minutes: 10,
    goal: [
      'I am in the middle of a workout. Suggest exactly one new complementary movement from the exercise catalog.',
      'Return its exact exercise key. Skip warm-ups and circuits.',
      'Avoid every exercise already listed, including those with no logged sets.',
      skip?.length ? `I passed on ${skip}. Choose another exercise.` : '',
      'In why, give one short sentence explaining how this fits what I have done. Leave out weights.',
    ].filter(Boolean).join(' '),
    context: [`Current workout: ${pres.title || 'Strength'}. Exercises in order: ${work.join(', ')}.`,
      ...partners.map(work => `Training partner in this session: ${work}.`),
      history].join('\n'),
  }
}

export function exerciseSuggestion(raw, pres, liftField, skip = null) {
  // An older server can still answer with a full prescription. Accept it only
  // when it resolves to a single exercise in the current catalog.
  const legacy = raw?.blocks && movements(normalizePrescription(raw, { liftField }))
  const key = legacy ? (legacy.length === 1 ? legacy[0].exercise : null) : raw?.exercise
  const exercise = exerciseOf(liftField, key)
  if (!exercise || typeof raw?.why !== 'string' || !raw.why.trim()) return null
  const { name } = exercise
  const duplicate = movements(pres).some(i => i.exercise === key ||
    i.name?.trim().toLowerCase() === name.toLowerCase())
  const passed = Array.isArray(skip) ? skip.includes(key) : skip === key
  return duplicate || passed ? null : { key, name, why: raw.why.trim().slice(0, 1200) }
}

// The sheet keeps this hook mounted when the owner switches to a partner's sets.
// A request never captures the editor's write callback. Add uses the open block
// and the latest prescription, including edits made while the planner was working.
export function useNextExercise({ pres, liftField, entries, entryId, partners }) {
  const plan = usePlan()
  const { cache } = useWhoop()
  const [result, setResult] = useState(null)
  const pending = useRef(null)
  useEffect(() => {
    setResult(null)
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [entryId])

  if (!pres || !entryId || !aiOffered(currentMe().features) || !catalogOf(liftField).exercises.length) return null
  const entry = entries?.find(e => e.id === entryId && !e.deleted && e.kind === 'daily')
  if (!entry || entry.date !== localIso()) return null

  const pick = result?.pick && exerciseSuggestion(result.pick, pres, liftField)
  if (result?.pick && !pick) setResult(null)
  const dismiss = () => {
    pending.current?.abort()
    pending.current = null
    setResult(null)
  }

  const ask = async () => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    const skip = [...(result?.skip || [])]
    if (pick) skip.push(pick.key)
    setResult({ busy: true, skip })
    try {
      const readiness = currentMe().owner ? readinessFor(cache, entry.date) : null
      const brief = exerciseAsk({ pres, entries, entry, skip, plan, readiness, partners })
      const raw = await requestWorkout({ ...brief, signal: controller.signal })
      if (!controller.signal.aborted) {
        const suggestion = exerciseSuggestion(raw, pres, liftField, skip)
        setResult(suggestion
          ? { pick: raw, skip }
          : { skip, error: 'No new exercise matched your library.' })
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setResult({ skip, error: error.status ? 'The planner couldn’t suggest an exercise.' : 'Couldn’t reach the planner. Check your connection.' })
      }
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }

  return {
    ask, dismiss, pick, busy: Boolean(result?.busy), error: result?.error,
  }
}
