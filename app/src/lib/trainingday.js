import { useEffect, useRef, useState } from 'react'
import { dayLong, fromIso, isoShift, localIso, mondayOf, weekDays } from './dates.js'
import { catalogOf, liftFieldOf } from './lifts.js'
import { isDone } from './store.js'
import { isLiftOnly, blankPrescription, appendLift, planProgress, splitPrescription, firstUnlogged } from './prescription.js'
import { filedFor } from './planflow.js'
import { placeEntries, plannedItems, workoutSides } from './trainer.js'
import { sharePeople, shareSourceOf, sharedWithOf, addPerson, withSharedPerson, tombstoneOf } from './shared.js'
import { optFor } from './menu.js'
import * as peopleApi from './peopleapi.js'

export function trainingWeek(entries, selected, today = localIso()) {
  const limit = isoShift(today, 14)
  return weekDays(mondayOf(selected)).map(date => {
    const day = entries.filter(e => e.kind === 'daily' && !e.deleted && e.date === date)
    const logged = day.filter(e => isDone(e, today)).length
    const planned = day.filter(e => !isDone(e, today) && !e.data?.undone).length
    const label = [dayLong(date, today), logged && `${logged} logged`, planned && `${planned} planned`]
      .filter(Boolean).join(', ')
    return {
      date, label, day: label.slice(0, 3), number: fromIso(date).getDate(),
      logged, planned, selected: selected === date, disabled: date > limit,
    }
  })
}

// A clock in progress takes precedence over a partly logged sheet. A completed
// lift stays easy to reopen for one more exercise, below the unfinished work.
export function focusWorkout(rows, me) {
  const candidates = rows.filter(r => r.entry?.data?.plan && !r.entry.data.undone)
  const running = candidates.find(r => r.state === 'running')
  if (running) return { row: running, action: 'Resume workout', sides: [], keys: [], progress: null, next: null }
  const lifts = candidates.filter(r => !r.entry.data.run?.endedAt).map(row => {
    const pres = row.entry.data.plan
    const progress = planProgress(pres)
    const items = (pres.blocks || []).flatMap(b => b.items || [])
    const keys = items.map(it => it.exercise).filter(Boolean)
    const nextId = firstUnlogged(pres)
    const next = items.find(it => it.id === nextId)?.name
    const action = !progress.done && !isDone(row.entry) ? 'Open workout'
      : next ? 'Continue workout' : 'View workout'
    const sides = isLiftOnly(pres) ? workoutSides(row.entry, me) : []
    return { row, action, keys, progress, next, sides }
  })
  return lifts.find(f => f.next && f.progress.done) || lifts.find(f => f.next) || lifts.at(-1)
}

// Starting is the same write as keeping a hand-built workout with one lift.
// Picking a movement creates a blank set. Just opening the picker writes nothing.
export function firstExercise({ plan, entries, key, date }) {
  const field = liftFieldOf(plan)
  const blank = blankPrescription({ title: 'Strength training', blocks: [{ name: 'Exercises' }] })
  const added = appendLift(blank, field, key, { entries })
  if (added === blank) return null
  const pres = filedFor(added, plan, field)
  const items = plannedItems(splitPrescription(pres))
  return placeEntries({ menu: plan.dailyMenu, onDay: entries, items, date })[0] || null
}

// A lost create reply followed by an offline read can outlive the sheet.
// Keep only IDs and the original stamp on this device, never a partner log.
const pendingKey = 'bushido:pending-starts'
function pendingStarts() {
  try {
    const list = JSON.parse(localStorage.getItem(pendingKey) || '[]')
    return Array.isArray(list) ? list.filter(r => r?.source && r.id && r.copyId && r.personId && r.updatedAt) : []
  } catch { return [] }
}

function noteStart(receipt, keep) {
  const list = pendingStarts().filter(r => r.source !== receipt.source || r.personId !== receipt.personId)
  if (keep) list.push(receipt)
  try {
    if (list.length) localStorage.setItem(pendingKey, JSON.stringify(list))
    else localStorage.removeItem(pendingKey)
  } catch { /* storage is unavailable */ }
}

async function finishShare(receipt, copy, save, created) {
  const { id, source, personId } = receipt
  let removed = false
  save({ id }, current => {
    if (!current) return null
    if (current.deleted || shareSourceOf(current) !== source) {
      removed = true
      return null
    }
    if (sharedWithOf(current).some(link => link.id === personId)) return null
    return withSharedPerson(current, personId, copy.id)
  })
  if (removed && created) {
    await peopleApi.putPersonEntry(personId, tombstoneOf(copy), { discardVersion: copy.updatedAt })
  }
}

async function retryStarts(people, save) {
  for (const receipt of pendingStarts()) {
    const { personId, copyId, source, updatedAt } = receipt
    if (!people.some(person => person.id === personId)) {
      noteStart(receipt, false)
      continue
    }
    try {
      const copy = await peopleApi.getPersonEntry(personId, copyId)
      if (copy && !copy.deleted && copy.data?.sharedSource === source && copy.updatedAt === updatedAt) {
        await finishShare(receipt, copy, save, true)
      }
      noteStart(receipt, false)
    } catch (error) {
      // A conflict means someone else changed or linked this copy.
      if (error.status === 409) noteStart(receipt, false)
    }
  }
}

export function useFirstExercise({ plan, entries, date, me, save, onOpen, onError }) {
  const [picking, setPicking] = useState(false)
  const [partnerId, setPartnerId] = useState(null)
  const locked = useRef(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const people = sharePeople(me)
    if (!save || !people.length || !pendingStarts().length) return
    let stopped = false
    let timer
    const reconcile = async () => {
      await retryStarts(people, save)
      if (!stopped && pendingStarts().length) timer = setTimeout(reconcile, 20000)
    }
    void reconcile()
    return () => { stopped = true; clearTimeout(timer) }
  }, [me, save, retry])
  const field = liftFieldOf(plan)
  const people = sharePeople(me)
  const partner = people.find(person => person.id === partnerId)
  const available = Boolean(save && onOpen && catalogOf(field).exercises.length &&
    plan?.dailyMenu?.some(o => o.id === 'planned' && !o.retired))

  const pick = async key => {
    if (locked.current) return
    const entry = firstExercise({ plan, entries, key, date })
    if (!entry) {
      onError('That exercise is unavailable. Choose another one.')
      return
    }
    locked.current = true
    save(entry)
    setPicking(false)
    onOpen(entry.id)
    if (!partner) return
    const receipt = { id: entry.id, source: shareSourceOf(entry), personId: partner.id }
    let createdCopy
    try {
      const { copy, created } = await addPerson({
        ownerEntry: entry, person: partner, session: optFor(plan.dailyMenu, entry.data.optId),
        owner: me.real, api: peopleApi,
      })
      if (created) createdCopy = { copyId: copy.id, updatedAt: copy.updatedAt }
      await finishShare(receipt, copy, save, created)
    } catch (error) {
      const uncertain = error.unconfirmed || createdCopy
      if (uncertain && error.status !== 409) {
        noteStart({ ...receipt, ...uncertain }, true)
        setRetry(n => n + 1)
      }
      onError(`Couldn’t confirm sharing. Check ${partner.name}’s day.`)
    }
  }
  return {
    available, field, people, partner, picking, pick,
    toggle: person => setPartnerId(partnerId === person.id ? null : person.id),
    start: () => { locked.current = false; setPartnerId(null); setPicking(true) },
    close: () => { if (!locked.current) setPicking(false) },
  }
}
