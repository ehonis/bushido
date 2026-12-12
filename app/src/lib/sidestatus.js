import { useCallback, useEffect, useState } from 'react'
import { getPersonEntry } from './peopleapi.js'
import { localIso } from './dates.js'
import { isDone } from './store.js'
import { planShown } from './shared.js'
import { isLiftOnly, itemProgress, planProgress } from './prescription.js'

// A workout can count for today before the first set. Each lifter's own
// set count tells them where they left off without opening both logs.
export function sideStatusOf(entry, today = localIso()) {
  const done = isDone(entry, today)
  const pres = planShown(entry)
  if (entry?.deleted || entry?.date !== today || !isLiftOnly(pres)) return { done }
  const { done: logged, total } = planProgress(pres)
  if (!total) return { done }
  const exercises = pres.blocks.flatMap(b => b.items || []).filter(it => it.exercise).map(it => {
    const progress = itemProgress(it)
    return `${it.exercise} (${progress.done}/${progress.total} sets logged)`
  })
  return { done, exercises, sets: `${logged}/${total} ${total === 1 ? 'set' : 'sets'}` }
}

// In the active editor, show changes in flight with an ellipsis. Only
// confirmed counts feed the other tabs or an exercise request.
export function visibleSets(sets, side, copy) {
  if (!side || !copy) return sets
  const current = sideStatusOf(copy).sets
  return current && current !== sets[side] ? { ...sets, [side]: `${current}…` } : sets
}

// Keep the latest confirmed counts, including edits acknowledged after a
// switch. A late read cannot roll a newer save back.
export function useSideStatus(on, sideId, ownerEntry) {
  const [read, setRead] = useState({})
  const revision = ownerEntry?.data?.syncBase?.rev
  const key = on.map(p => `${p.id}:${p.entryId}`).join(',')
  const remember = useCallback((id, entryId, entry) => {
    const status = entry && !entry.deleted ? sideStatusOf(entry) : null
    setRead(prev => {
      const last = prev[id]
      if (last?.entryId === entryId && entry && last.updatedAt > entry.updatedAt) return prev
      return { ...prev, [id]: { entryId, status, updatedAt: entry?.updatedAt } }
    })
  }, [])
  useEffect(() => {
    const inactive = on.filter(p => p.id !== sideId)
    if (!inactive.length) return
    let live = true
    const refresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      for (const p of inactive) {
        getPersonEntry(p.id, p.entryId)
          .then(e => { if (live) remember(p.id, p.entryId, e) })
          .catch(() => { /* offline: keep the last confirmed counts */ })
      }
    }
    // A new server revision includes the carry to synced copies. Poll for
    // edits made on the other phone too, just as the open side does.
    refresh()
    const interval = setInterval(refresh, 10000)
    return () => { live = false; clearInterval(interval) }
  }, [key, sideId, revision, remember]) // eslint-disable-line react-hooks/exhaustive-deps -- the key identifies the people and their copies
  /** @type {Record<string, boolean>} */
  const done = {}
  /** @type {Record<string, string>} */
  const sets = {}
  if (on.length) {
    const own = sideStatusOf(ownerEntry)
    done[''] = own.done
    if (own.sets) sets[''] = own.sets
  }
  const partners = []
  for (const p of on) {
    const saved = read[p.id]
    const status = saved?.entryId === p.entryId && saved.status
    if (!status) continue
    if (p.sync && status.exercises?.length) partners.push(status.exercises.join(', '))
    done[p.id] = status.done
    if (status.sets) sets[p.id] = status.sets
  }
  return { done, sets, partners, remember }
}
