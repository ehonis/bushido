/* A searchable log, newest first. An open sheet follows its entry id so
   it stays current when edits change which rows match the search. */
import { useState } from 'react'
import { Icon } from './lib/icons.jsx'
import { SessionSheet } from './sheet.jsx'
import { localIso, dayWords } from './lib/dates.js'
import { sessionOps } from './lib/sessionops.js'
import { useLogFeed } from './lib/feed.js'
import { pushToast } from './lib/toast.js'
import { ToastHost } from './toast.jsx'
import { Undo2 } from 'lucide-react'
import { ScreenTitle, SubFilter, subFilterLabel } from './filters.jsx'
import { Explain } from './blurb.jsx'

export { statsOf, rowName } from './lib/feed.js'
export { dayWords as dayLabel } from './lib/dates.js'

export function LogTab({ plan, entries, upsertEntry, deleteEntry, onLog }) {
  const [openId, setOpenId] = useState(null)
  const ops = sessionOps({ plan, entries, upsertEntry, deleteEntry, toast: pushToast, undoIcon: Undo2 })
  const { today, workouts, acts, within, cats, bands, filter, change, pickActivity,
    narrowed, hasShared, everything, days, showMore } = useLogFeed(plan, entries)
  const open = openId ? workouts.find(w => w.entry.id === openId) : null

  return (
    <>
      <ToastHost />
      <div className="log-title">
        <ScreenTitle>Log</ScreenTitle>
        {hasShared && (
          <button type="button" className="log-shared" aria-pressed={filter.shared}
            onClick={() => change({ shared: !filter.shared })}>
            <Icon name="Users" size={18} /> Shared
            {filter.shared && <Icon name="Check" size={16} />}
          </button>
        )}
      </div>
      {workouts.length > 0 && (
        <div className="log-find">
          <Icon name="Search" size={18} />
          <input type="search" aria-label="Search your log" placeholder="Workout, exercise or person"
            value={filter.query} onChange={e => change({ query: e.target.value })} />
          {filter.query && (
            <button type="button" className="iconbtn" aria-label="Clear search" onClick={() => change({ query: '' })}>
              <Icon name="X" size={18} />
            </button>
          )}
        </div>
      )}
      {acts.length > 1 && (
        <div className="filters logfilters" role="group" aria-label="Show">
          <button className={`chip ${!narrowed ? 'on' : ''}`} aria-pressed={!narrowed}
            onClick={() => pickActivity(null)}>All</button>
          {acts.map(a => (
            <button key={a.key} className={`chip ${filter.activity === a.key ? 'on' : ''}`}
              aria-pressed={filter.activity === a.key} onClick={() => pickActivity(a.key)}>{a.name}</button>
          ))}
        </div>
      )}
      {/* Inside it, the plan's categories (Fun, Fingers, Endurance…). */}
      {cats.length > 1 && (
        <SubFilter className="logfilters logcats" label={subFilterLabel(acts.find(a => a.key === within)?.name)}>
          {cats.map(c => (
            <button key={c.key} className={`chip sub ${filter.category === c.key ? 'on' : ''}`}
              aria-pressed={filter.category === c.key}
              onClick={() => change({ category: filter.category === c.key ? null : c.key })}>{c.name}</button>
          ))}
        </SubFilter>
      )}
      {/* Under Climbing, one whole grade: the sessions that touched it, sent or not. */}
      {bands.length > 0 && (
        <div className="card list progpick loggrade">
          <label className="list-row progpick-row">
            <span className="list-row-main"><span className="list-row-title">Grade</span></span>
            <span className={`progpick-value ${filter.band ? 'on' : ''}`}>
              {bands.find(b => b.value === filter.band)?.label || 'Any grade'}
            </span>
            <Icon name="ChevronRight" size={16} className="list-row-chev" />
            <select className="progpick-sel" aria-label="Grade" value={filter.band || ''}
              onChange={e => change({ band: e.target.value || null })}>
              <option value="">Any grade</option>
              {bands.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
          </label>
        </div>
      )}
      {!days.length && workouts.length > 0 && (
        <div className="empty">
          <span>Nothing logged for that</span>
          <button type="button" className="btn secondary"
            onClick={everything}>Show everything</button>
        </div>
      )}

      {!workouts.length && (
        <div className="empty">
          <Icon name="NotebookPen" size={24} />
          <span>Nothing logged yet</span>
          <Explain><span className="sub">Workouts you log show up here, newest first.</span></Explain>
          {/* The one way to fill it, when the shell hands it over (App.jsx's openLog). */}
          {onLog && <button type="button" className="btn" onClick={() => onLog()}>Log a workout</button>}
        </div>
      )}

      {days.map(([date, list]) => (
        <section className="logday" key={date} aria-label={dayWords(date, today)}>
          <div className="section-head"><h3>{dayWords(date, today)}</h3></div>
          <div className="card list logday-list">
            {list.map(w => (
              <button key={w.entry.id} type="button"
                className={`list-row logrow ${w.rest ? 'rest' : ''}`}
                disabled={!w.opt} onClick={() => setOpenId(w.entry.id)}>
                <Icon name={w.icon} size={20} />
                <span className="list-row-main">
                  <span className="list-row-title">{w.name}</span>
                  {w.meta && <span className="list-row-meta">{w.meta}</span>}
                  {w.people && <span className="list-row-meta logrow-who">{w.people}</span>}
                  {w.detail.map((line, i) => <span key={i} className="log-match">{line}</span>)}
                </span>
                <Icon name="ChevronRight" size={16} className="list-row-chev" />
              </button>
            ))}
          </div>
        </section>
      ))}
      {showMore && (
        <div className="log-earlier">
          <button type="button" className="btn secondary" onClick={showMore}>Show earlier days</button>
        </div>
      )}

      {open?.opt && (
        <LogSheet opt={open.opt} entry={open.entry} entries={entries} ops={ops} upsertEntry={upsertEntry}
          rest={open.rest} discipline={open.discipline} onClose={() => setOpenId(null)} />
      )}
    </>
  )
}


/**
 * A workout opened from the Log: THE SAME SHEET as Today's (#79, G F1), not a
 * second composition of it. The Log mounted a bare form, so a planned workout
 * opened from here showed "What did you lift?" and none of its exercises, its
 * done chip or its sharing, while the same entry from Today showed all of them.
 * What differs is a parameter: the day is the entry's own, and nothing is run
 * from history (no Start; the runner is Today's). The writes are Today's too
 * (lib/sessionops.js, #76): the name, the load level, the minutes and the test
 * result follow the out, and a removal takes the result with it, with Undo.
 */
export function LogSheet({ opt, entry, entries, ops, upsertEntry, rest = false, discipline = null, onClose }) {
  // Only where the question makes sense: a commute is a ride, not a set of
  // max hangs. Driven by the discipline rather than by a list.
  const onTraining = ['bike', 'run', 'swim', 'other'].includes(discipline) ? ops.setTraining(entry, opt) : null
  return (
    <SessionSheet opt={opt} entry={entry} tone={rest ? 'rest' : null} entries={entries}
      isFuture={Boolean(entry?.date) && entry.date > localIso()}
      onLog={null}
      onSave={(e, out) => ops.saveOutputs(e, out)}
      onSavePlan={(e, pres) => ops.savePlan(e, pres)}
      // Closed on removal, so an Undo puts the workout back in the feed.
      onRemove={(e) => { onClose(); ops.removeSession(e) }}
      onSetDone={(e, v) => ops.setDone(e, v)}
      onSaveEntry={upsertEntry}
      onStartWorkout={null}
      onTraining={onTraining}
      onClose={onClose} />
  )
}
