import { Icon } from './lib/icons.jsx'

export function NextExercise({ suggestion, onAdd }) {
  if (!suggestion) return null
  const { ask, dismiss, pick, busy, error } = suggestion
  if (!busy && !pick && !error) {
    return (
      <button type="button" className="btn quiet next-ask" onClick={ask}>
        <Icon name="Sparkles" size={16} /> Suggest next exercise
      </button>
    )
  }

  return (
    <section className="next-exercise" aria-label="Next exercise">
      <div className="next-exercise-head">
        <span role="status" className={pick ? 'next-exercise-name' : 'sub'}>
          {busy ? 'Choosing an exercise…' : error || pick.name}
        </span>
        <button type="button" className="iconbtn" aria-label={busy ? 'Cancel suggestion' : 'Dismiss suggestion'} onClick={dismiss}>
          <Icon name="X" size={18} />
        </button>
      </div>
      {pick && <p>{pick.why}</p>}
      {!busy && (
        <div className="next-exercise-actions">
          {pick && (
            <button type="button" className="btn" onClick={() => { dismiss(); onAdd(pick.key) }}>
              <Icon name="Plus" size={16} /> Add exercise
            </button>
          )}
          <button type="button" className="btn quiet" onClick={ask}>
            <Icon name="RotateCw" size={16} /> {pick ? 'Another' : 'Try again'}
          </button>
        </div>
      )}
    </section>
  )
}
