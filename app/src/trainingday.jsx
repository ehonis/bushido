import { Icon } from './lib/icons.jsx'
import { BodyMap, musclesAcross } from './lib/bodymap.jsx'
import { aiOffered } from './lib/plannerapi.js'
import { currentMe } from './lib/whoami.js'
import { pushError } from './lib/toast.js'
import { trainingWeek, useFirstExercise } from './lib/trainingday.js'
import { rememberSide } from './sharedwith.jsx'
import { MetaLine } from './metaline.jsx'
import { ExercisePicker } from './exercises.jsx'
import { Modal } from './modal.jsx'
import { openTimer } from './timerbus.js'

export function WeekStrip({ entries, value, onChange }) {
  return (
    <div className="training-week" role="group" aria-label="Week">
      {trainingWeek(entries, value).map(d => (
        <button type="button" key={d.date} disabled={d.disabled} aria-label={d.label}
          aria-pressed={d.selected} onClick={() => onChange(d.date)}>
          <span>{d.day}</span>
          <strong>{d.number}</strong>
          <span className="day-marks">
            {d.logged > 0 && <i />}
            {d.planned > 0 && <i className="planned" />}
          </span>
        </button>
      ))}
    </div>
  )
}

export function WorkoutFocus({ focus, field, onOpen }) {
  const { row, action, progress, keys, next, sides } = focus
  const muscles = musclesAcross(field, keys)
  return (
    <div className="workout-focus">
      <span className="focus-head">
        <span className="focus-text">
          <strong>{row.name}</strong>
          <span className="focus-meta"><MetaLine bits={row.meta} /></span>
        </span>
        {muscles && <BodyMap {...muscles} size={48} />}
      </span>
      {progress?.total > 0 && progress.done > 0 && (
        <span className="focus-track" aria-hidden="true">
          <span style={{ width: `${100 * progress.done / progress.total}%` }} />
        </span>
      )}
      {next && <span className="focus-next">{sides.length > 1 ? 'Your next exercise' : progress.done ? 'Next' : 'First'} · {next}</span>}
      {sides.length > 1 ? (
        <div className="focus-sides">
          {sides.map(side => (
            <button key={side.id || 'me'} type="button" className="focus-action" data-tone={side.tone}
              onClick={() => { rememberSide(row.entry.id, side.id); onOpen(row.key) }}>
              {side.id ? `${side.name}’s sets` : 'My sets'}
              <Icon name="ChevronRight" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="focus-action" onClick={() => onOpen(row.key)}>
          <Icon name="Play" size={18} />{action}
        </button>
      )}
    </div>
  )
}

export function StartWorkout({ plan, entries, date, save, onOpen, onPlan, compact }) {
  const me = currentMe()
  const start = useFirstExercise({ plan, entries, date, me, save, onOpen, onError: pushError })
  const { partner, people } = start
  return (
    <div className={`start-workout${compact ? ' compact' : ''}`}>
      {start.available && (
        <button type="button" className="start-lifting" onClick={start.start}>
          <Icon name="Dumbbell" size={compact ? 18 : 28} />
          <span>
            <strong>Start lifting</strong>
            {!compact && <span>Pick your first exercise</span>}
          </span>
          {!compact && <Icon name="ChevronRight" size={24} />}
        </button>
      )}
      {onPlan && (
        <button type="button" onClick={onPlan}>
          <Icon name={aiOffered(me.features) ? 'Sparkles' : 'NotebookPen'} size={18} />
          Plan a workout
        </button>
      )}
      {!compact && <button type="button" onClick={() => openTimer()}><Icon name="Timer" size={18} />Timer</button>}
      {start.picking && (
        <Modal title="First exercise" onClose={start.close}>
          <div className="first-exercise">
            {people.length > 0 && (
              <div className="start-partner" role="group" aria-label="Training partner">
                {people.map(person => (
                  <button key={person.id} type="button" aria-pressed={partner?.id === person.id}
                    onClick={() => start.toggle(person)}>
                    <Icon name={partner?.id === person.id ? 'Check' : 'UserPlus'} size={16} />
                    With {person.name}
                  </button>
                ))}
              </div>
            )}
            <ExercisePicker field={start.field} entries={entries} onPick={start.pick} />
          </div>
        </Modal>
      )}
    </div>
  )
}
