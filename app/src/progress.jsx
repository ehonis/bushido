/* The period and filters describe every number below them. A movement
   opens its last three sessions and puts the strength charts first. */
import { LineChart, BarChart, Pyramid, SERIES } from './lib/viz.jsx'
import { Icon } from './lib/icons.jsx'
import { RANGES, useProgressFeed } from './lib/feed.js'
import { ScreenTitle, SubFilter, subFilterLabel } from './filters.jsx'
import { Explain } from './blurb.jsx'

export { RANGES, timeLabel } from './lib/feed.js'

export function ProgressView({ plan, entries, initialScope, onLog }) {
  const {
    scope, set, clear, pickActivity, within, showCats, showBands, pickLabel,
    options, resolved, groups, totals, lifts, liftTitle, bw, time, extra, narrowed, narrowedTo, loggedAny,
  } = useProgressFeed(plan, entries, initialScope)

  if (!loggedAny) {
    return (
      <div className="empty">
        <Icon name="Gauge" size={24} />
        <span>Nothing logged yet</span>
        <Explain><span className="sub">Log a workout and your weeks show up here.</span></Explain>
        {onLog && <button type="button" className="btn" onClick={onLog}>Log a workout</button>}
      </div>
    )
  }

  return (
    <>
      <ScreenTitle>Progress</ScreenTitle>
      <div className="prog-overview">
        <div className="prog-control">
          <div className="card proghead">
            {narrowed && (
              <div className="proghead-scope">
                <span className="proghead-scope-what">{narrowedTo}</span>
                <button type="button" className="btn quiet proghead-clear" onClick={clear}>
                  <Icon name="X" size={16} /> Clear
                </button>
              </div>
            )}
            <div className="proghead-nums">
              <div className="proghead-num">
                <span className="proghead-value">{totals.sessions}</span>
                <span className="proghead-label">{totals.sessions === 1 ? 'Workout' : 'Workouts'}</span>
              </div>
              <div className="proghead-num">
                <span className="proghead-value">{time.value}<span className="proghead-unit">{time.unit}</span></span>
                <span className="proghead-label">Time</span>
              </div>
            </div>
            {totals.sessions > 0 && <div className="sub proghead-sub">{extra}</div>}
            <div className="seg proghead-seg" role="group" aria-label="Period">
              {RANGES.map(r => (
                <button key={r.label} type="button" className={scope.weeks === r.weeks ? 'on' : ''}
                  aria-pressed={scope.weeks === r.weeks} onClick={() => set({ weeks: r.weeks })}>{r.label}</button>
              ))}
            </div>
          </div>

          {options.activities.length > 1 && (
            <div className="filters progacts" role="group" aria-label="Activity">
              {/* "All" is lit only when nothing is narrowed: with one workout picked
                  below, the page is not showing all of anything. */}
              <button type="button" className={`chip ${!narrowed ? 'on' : ''}`} aria-pressed={!narrowed}
                onClick={clear}>All</button>
              {options.activities.map(o => (
                <button key={o.value} type="button" className={`chip ${scope.activity === o.value ? 'on' : ''}`}
                  aria-pressed={scope.activity === o.value} onClick={() => pickActivity(o.value)}>
                  {o.label}
                </button>
              ))}
            </div>
          )}

          {showCats && (
            <SubFilter className="progcats" label={subFilterLabel(options.activities.find(a => a.value === within)?.label)}>
              {options.categories.map(o => (
                <button key={o.value} type="button" className={`chip sub ${scope.category === o.value ? 'on' : ''}`}
                  aria-pressed={scope.category === o.value}
                  onClick={() => set({ category: scope.category === o.value ? null : o.value, session: null, exercise: null })}>
                  {o.label}
                </button>
              ))}
            </SubFilter>
          )}

          <details className="progpick prog-fold">
            <summary><Icon name="ChevronRight" size={16} />{pickLabel}</summary>
            <ScopePick label="Workout" options={options.sessions} value={scope.session}
              onPick={v => set({ session: v, exercise: null })} all="Any workout" />
            {showBands && (
              <ScopePick label="Grade" options={options.bands} value={scope.band}
                onPick={v => set({ band: v })} all="Any grade" />
            )}
            {options.exercises.length > 0 && (
              <ScopePick label="Exercise" options={options.exercises} value={scope.exercise}
                onPick={v => set({ exercise: v })} all="Any exercise" />
            )}
          </details>
        </div>
        {lifts.length > 0 && (
          <section className="card prog-lifts">
            <div className="section-head">
              <h3>{liftTitle}</h3>
              {scope.exercise && (
                <button type="button" className="btn quiet" onClick={() => set({ exercise: null })}>
                  <Icon name="ChevronLeft" size={16} /> Exercises
                </button>
              )}
            </div>
            {lifts.map(lift => scope.exercise ? (
              <div key={lift.id} className="list-row prog-history">
                <span className="list-row-meta">{lift.date}</span>
                <span className="list-row-main">
                  {lift.sets.map((line, i) => <span key={i} className="list-row-title">{line}</span>)}
                </span>
              </div>
            ) : (
              <button key={lift.key} type="button" className="list-row"
                onClick={() => set({ exercise: lift.key })}>
                <span className="list-row-main">
                  <span className="list-row-title">{lift.name}</span>
                  <span className="list-row-meta prog-last">{lift.sets.join(' · ')}</span>
                </span>
                <span className="prog-count">{lift.count === 1 ? lift.date : `${lift.count} workouts`}</span>
                <Icon name="ChevronRight" size={16} className="list-row-chev" />
              </button>
            ))}
          </section>
        )}
      </div>

      {resolved.isEmpty ? (
        <div className="empty">
          <span>{narrowed ? 'Nothing logged for that' : 'Nothing logged in these weeks'}</span>
          {narrowed
            ? <button type="button" className="btn secondary" onClick={clear}>Show everything</button>
            : <button type="button" className="btn secondary"
                onClick={() => set({ weeks: null })}>Show all time</button>}
        </div>
      ) : (
        groups.map((g, i) => (
          <ChartGroup key={`${g.name}-${i === 0}`} title={g.name} open={i === 0}>
            {g.metrics.map(m => (
              <div className="metric" key={m.key}>
                {/* Every chart is one series, so every chart wears the first
                    series colour: a colour that changed from chart to chart
                    would claim a difference that is not there. */}
                {m.kind === 'pyramid'
                  ? <Pyramid rows={m.points} label={m.label} help={m.help} color={SERIES[0]} />
                  : m.kind === 'bar'
                  ? <BarChart bars={m.points} label={m.label} help={m.help} unit={m.unit || ''}
                      refLine={m.ref} refLabel={m.refLabel} color={SERIES[0]} />
                  : <LineChart points={m.points} label={m.label} help={m.help} unit={m.unit || ''}
                      fmtY={m.fmtY} noisePct={m.noisePct} color={SERIES[0]} />}
              </div>
            ))}
          </ChartGroup>
        ))
      )}

      {bw.length > 1 && !narrowed && (
        <ChartGroup title="Body">
          <LineChart points={bw} label="Bodyweight" unit=" lb" color={SERIES[0]} />
        </ChartGroup>
      )}
    </>
  )
}

function ChartGroup({ title, open = false, children }) {
  return (
    <details className="card prog-fold" open={open}>
      <summary><Icon name="ChevronRight" size={16} /><h2>{title}</h2></summary>
      <div className="progcard">{children}</div>
    </details>
  )
}

function ScopePick({ label, options, value, onPick, all }) {
  if (!options?.length) return null
  const cur = options.find(o => o.value === value)
  return (
    <label className="list-row progpick-row">
      <span className="list-row-main"><span className="list-row-title">{label}</span></span>
      <span className={`progpick-value ${cur ? 'on' : ''}`}>{cur ? cur.label : all}</span>
      <Icon name="ChevronRight" size={16} className="list-row-chev" />
      <select className="progpick-sel" aria-label={label} value={value || ''}
        onChange={e => onPick(e.target.value || null)}>
        <option value="">{all}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}
