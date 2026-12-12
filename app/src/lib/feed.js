/* The Log and the exercise shortcuts on Progress read the same sets as Last time.
   Search is local to the active log, including on a shared workout. */
import { useMemo, useState } from 'react'
import { loggedActivity } from './activities.js'
import { categoryOf, disciplineOf } from './category.js'
import { dateWords, dayWords, localIso } from './dates.js'
import { bandsOf, bandLabel, climbLine } from './grades.js'
import { exerciseOf, implementLabel, liftFieldOf, liftKeyOf, liftsDone, liftsLine, liftSummary } from './lifts.js'
import { metricsFor, totalsFor, bodyweightSeries, estimated } from './metrics.js'
import { optFor } from './menu.js'
import { loggedMinutes } from './minutes.js'
import { titleFor } from './naming.js'
import { before } from './order.js'
import { ACTIVITY_SCOPES, activityScopeOf, isRestEntry, EMPTY_SCOPE, resolveScope, scopeOptions } from './scope.js'
import { planShown, withLine } from './shared.js'
import { restStats } from './stats.js'
import { isDone, isTraining } from './store.js'
import { plannedLine } from './trainer.js'
import { currentMe } from './whoami.js'

export function rowName(opt, entry) {
  if (!opt) return entry.data?.name || 'Workout'
  const name = titleFor(opt, entry.data?.out, planShown(entry))
  return opt.categoryFrom === 'activity' && name === opt.name ? 'Workout' : name
}

export function statsOf(entry, opt, field = null, lifts = liftsDone(entry)) {
  const out = entry.data?.out || {}
  const mins = loggedMinutes(entry, opt)
  return [
    mins !== null && `${mins} min`,
    opt && climbLine(opt, out),
    Number(out.distance) > 0 && `${Math.round(Number(out.distance) * 10) / 10} mi`,
    Number(out.poolDistance) > 0 && `${Math.round(Number(out.poolDistance))} yd`,
    liftsLine({ lifts }, field),
  ].filter(Boolean)
}

const normalized = (s) => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[-_]/g, ' ')

function movement(row, field) {
  const key = liftKeyOf(row)
  const name = row?.name || exerciseOf(field, key)?.name || key
  const implement = row?.implementLabel || implementLabel(field, row?.implement)
  const summary = liftSummary(row, field)
  return { key, name, implement, summary }
}

/** Index only fields that are visible to this person. Include exercises still on
 * today's plan by name, with sets coming exclusively from liftsDone. */
export function logRows(plan, entries, today = localIso(), me = currentMe()) {
  const menu = plan?.dailyMenu || []
  const field = liftFieldOf(plan)
  const categories = new Map((plan?.quotaCategories || []).map(c => [c.key, c.name]))
  return entries.filter(e => e?.kind === 'daily' && !e.deleted && e.date && isDone(e, today))
    .map(entry => {
      const opt = optFor(menu, entry.data?.optId)
      const out = entry.data?.out
      const act = opt && loggedActivity(opt, out)
      const name = rowName(opt, entry)
      const category = categoryOf(entry, menu)
      const rest = isRestEntry(entry, opt)
      const activity = rest ? null : activityScopeOf(entry, plan)
      const cat = !rest && categories.get(category)
      const lifts = liftsDone(entry, today)
      const stats = rest ? restStats(entry, opt) : statsOf(entry, opt, field, lifts)
      const meta = [
        cat && cat.toLowerCase() !== name.toLowerCase() && cat,
        ...stats,
        !isTraining(entry) && 'just miles',
      ].filter(Boolean).join(' · ')
      const partner = withLine(entry, me.people)
      const people = [partner, plannedLine(entry, me)].filter(Boolean).join(' · ')
      const movements = lifts.map(row => {
        const m = movement(row, field)
        const text = normalized([m.name, m.key, m.implement].join(' '))
        return { ...m, text: text + ' ' + text.replace(/\s+/g, '') }
      })
      const blocks = planShown(entry)?.blocks
      const planned = Array.isArray(blocks) ? blocks.flatMap(block =>
        Array.isArray(block?.items) ? block.items.map(item => item?.name || item?.exercise) : []) : []
      const index = normalized([
        name, act?.name, activity, meta, people, entry.date, dateWords(entry.date, today),
        dayWords(entry.date, today), out?.notes, ...planned,
        ...movements.map(m => m.text),
      ].join(' '))
      return {
        entry, opt, name, category, activity, rest, people, meta, index, movements,
        shared: Boolean(partner), icon: act?.icon || opt?.icon || 'Activity',
        discipline: disciplineOf(entry, menu), bands: opt ? bandsOf(opt, out) : [],
      }
    }).sort((a, b) => String(b.entry.date).localeCompare(String(a.entry.date)) ||
      String(b.entry.id).localeCompare(String(a.entry.id)))
}

const EMPTY_FILTER = { activity: null, category: null, band: null, query: '', shared: false }
const PAGE_DAYS = 24

export function logDays(rows, filter) {
  const words = normalized(filter.query).split(/\s+/).filter(Boolean)
  const days = new Map()
  for (const w of rows) {
    if (filter.activity && w.activity !== filter.activity) continue
    if (filter.category && w.category !== filter.category) continue
    if (filter.band && !w.bands.includes(filter.band)) continue
    if (filter.shared && !w.shared) continue
    if (!words.every(word => w.index.includes(word))) continue

    // A partner and an exercise can be typed together. Show the matching
    // movement's numbers without making someone open each sheet to find them.
    const movementWords = words.filter(word => w.movements.some(m => m.text.includes(word)))
    const exact = movementWords.length
      ? w.movements.filter(m => movementWords.every(word => m.text.includes(word)))
      : []
    const matches = exact.length ? exact : w.movements.filter(m =>
      movementWords.some(word => !normalized(w.people).includes(word) && m.text.includes(word)))
    const detail = matches.map(m => [m.name, m.implement, m.summary].filter(Boolean).join(' · '))
    if (!days.has(w.entry.date)) days.set(w.entry.date, [])
    days.get(w.entry.date).push({ ...w, detail })
  }
  return [...days.entries()]
}

export function useLogFeed(plan, entries) {
  const today = localIso()
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [limit, setLimit] = useState(PAGE_DAYS)
  const workouts = useMemo(() => logRows(plan, entries, today), [plan, entries, today])
  const acts = useMemo(() => ACTIVITY_SCOPES.filter(a => workouts.some(w => w.activity === a.key)), [workouts])
  const within = filter.activity || (acts.length === 1 ? acts[0].key : null)
  const cats = useMemo(() => {
    if (!within) return []
    const live = new Set(workouts.filter(w => w.activity === within).map(w => w.category))
    return (plan?.quotaCategories || []).filter(c => live.has(c.key))
  }, [workouts, plan, within])
  const bands = useMemo(() => {
    if (within !== 'climbing') return []
    const keys = new Set(workouts.flatMap(w => w.bands))
    return [...keys].map(k => {
      const [scale, b] = k.split(':')
      return { value: k, scale, band: Number(b), label: bandLabel(scale, Number(b)) }
    }).sort((a, b) => a.scale.localeCompare(b.scale) || a.band - b.band)
  }, [workouts, within])

  const days = useMemo(() => logDays(workouts, filter), [workouts, filter])
  const change = patch => {
    setLimit(PAGE_DAYS)
    setFilter(f => ({ ...f, ...patch }))
  }
  const pickActivity = key => change({ activity: filter.activity === key ? null : key, category: null, band: null })
  return {
    today, workouts, acts, within, cats, bands, filter, change, pickActivity,
    narrowed: Boolean(filter.activity || filter.category || filter.band),
    hasShared: Boolean(workouts.length && (filter.shared || workouts.some(w => w.shared))),
    everything: () => change(EMPTY_FILTER),
    days: days.slice(0, limit),
    showMore: days.length > limit ? () => setLimit(n => n + PAGE_DAYS) : null,
  }
}

/** Most repeated movements within the current scope. Once one is selected,
 * the same rows become that movement's latest three sessions, even when
 * there aren't enough comparable sets for a trend line. */
export function liftHistory(plan, resolved, today = localIso()) {
  const field = liftFieldOf(plan)
  const rows = new Map()
  const entries = [...resolved.entries].sort((a, b) => before(a, b) ? 1 : before(b, a) ? -1 : 0)
  for (const entry of entries) {
    const recorded = new Map()
    for (const lift of liftsDone(entry, today)) {
      const key = liftKeyOf(lift)
      if (!key || (resolved.exercise && key !== resolved.exercise)) continue
      const { name, implement, summary } = movement(lift, field)
      if (!summary) continue
      if (!recorded.has(key)) recorded.set(key, { key, name, sets: [] })
      recorded.get(key).sets.push([implement, summary].filter(Boolean).join(' · '))
    }
    for (const { key, name, sets } of recorded.values()) {
      const id = resolved.exercise ? entry.id : key
      if (rows.has(id)) rows.get(id).count++
      else rows.set(id, { id, key, name, sets, count: 1, date: dayWords(entry.date, today) })
    }
  }
  return [...rows.values()].sort((a, b) => b.count - a.count).slice(0, 3)
}

export const RANGES = [
  { weeks: 4, label: '4 wk' },
  { weeks: 8, label: '8 wk' },
  { weeks: 26, label: '6 mo' },
  { weeks: null, label: 'All' },
]

export function timeLabel(minutes) {
  const m = Math.round(Number(minutes) || 0)
  if (m < 60) return { value: String(m), unit: 'min' }
  const h = m / 60
  return { value: String(h < 10 ? Math.round(h * 10) / 10 : Math.round(h)), unit: 'h' }
}

/** Put the charts that answer a specific question first. On the whole log,
 * training still leads, with climbing after the general charts. */
function chartGroups(plan, resolved) {
  const groups = metricsFor(plan, resolved)
  const { activity, exercise } = resolved.scope
  const lead = exercise ? 'Strength' : ['run', 'bike', 'swim'].includes(activity) ? 'Distance' : null
  const at = groups.findIndex(group => group.name === lead)
  if (at > 0) groups.unshift(...groups.splice(at, 1))
  return groups
}

export function useProgressFeed(plan, entries, initialScope = EMPTY_SCOPE) {
  const today = localIso()
  const [scope, setScope] = useState(initialScope)
  // Options span the whole log so a short period never hides the active filter.
  const options = useMemo(
    () => scopeOptions({ plan, entries, today, weeks: null, activity: scope.activity }),
    [plan, entries, today, scope.activity])
  const resolved = useMemo(
    () => resolveScope({ plan, entries, scope, today }),
    [plan, entries, scope, today])
  const groups = useMemo(() => chartGroups(plan, resolved), [plan, resolved])
  const totals = useMemo(() => totalsFor(plan, resolved), [plan, resolved])
  const lifts = useMemo(() => liftHistory(plan, resolved, today), [plan, resolved, today])
  const bw = useMemo(() => bodyweightSeries(entries, resolved.from), [entries, resolved.from])

  const set = patch => setScope(s => ({ ...s, ...patch }))
  const clear = () => setScope(s => ({ ...EMPTY_SCOPE, weeks: s.weeks }))
  const pickActivity = activity => setScope(s => ({
    ...EMPTY_SCOPE, weeks: s.weeks, activity: s.activity === activity ? null : activity,
  }))
  const within = scope.activity || (options.activities.length === 1 ? options.activities[0].value : null)
  const showCats = Boolean(within) && options.categories.length > 1
  const showBands = within === 'climbing' && options.bands.length > 0
  const named = (list, value) => list.find(o => o.value === value)?.label || value
  const narrowedTo = [
    scope.activity && named(options.activities, scope.activity),
    scope.category && named(options.categories, scope.category),
    scope.session && named(options.sessions, scope.session),
    scope.exercise && (lifts[0]?.name || named(options.exercises, scope.exercise)),
    scope.band && named(options.bands, scope.band),
  ].filter(Boolean).join(' · ')
  const extra = [
    `${totals.days} day${totals.days === 1 ? '' : 's'}`,
    totals.miles > 0 && `${totals.miles} mi`,
    totals.yards > 0 && `${totals.yards.toLocaleString()} yd swum`,
    resolved.entries.some(e => estimated(e, plan)) && 'Time includes estimates',
  ].filter(Boolean).join(' · ')
  const pickLabel = showBands
    ? (options.exercises.length ? 'Filter by workout, grade or exercise' : 'Filter by workout or grade')
    : (options.exercises.length ? 'Filter by workout or exercise' : 'Filter by workout')
  const liftTitle = scope.exercise ? 'Last sessions' : lifts[0]?.count > 1 ? 'Frequent exercises' : 'Exercises'
  return {
    scope, set, clear, pickActivity, within, showCats, showBands, pickLabel, options,
    resolved, groups, totals, lifts, liftTitle, bw, time: timeLabel(totals.minutes), extra,
    narrowed: Boolean(narrowedTo), narrowedTo, loggedAny: options.sessions.length > 0,
  }
}
