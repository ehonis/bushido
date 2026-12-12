/**
 * A number box that lets them type a decimal.
 *
 * See `lib/numtext.js` for why this exists. The box owns its TEXT; the parent
 * owns the NUMBER. A keystroke updates the text and, when it reads as a number,
 * the parent too. A change that did not come from this box — a thumb button, a
 * set carried forward, a different set on screen — replaces the text, because
 * then the number really has moved. One that did leaves the text alone, because
 * "12." and 12 are the same number and different text, and clobbering the text
 * with the number is the bug.
 *
 * `blank` is what an emptied box hands out — `null` everywhere except the lift
 * log, whose rows have always used '' for "not typed yet".
 */
import { useEffect, useRef, useState } from 'react'
import { acceptNumberText, numOrNull } from './lib/numtext.js'

/**
 * A tap on a number box selects what is in it (#111, B F2), as the phone's
 * boxes do (`selectTextOnFocus`): tapping "0" and typing 2 stored 20, and 90 →
 * 95 meant tap, delete, type. iOS Safari puts the caret back after focus, so
 * the selection is made again once the tap has landed. The box's own `onFocus`
 * still runs.
 */
export const selectOnFocus = (onFocus) => (e) => {
  const el = e.currentTarget
  el.select?.()
  setTimeout(() => { if (el.ownerDocument?.activeElement === el) el.setSelectionRange?.(0, el.value.length) }, 0)
  onFocus?.(e)
}

export function NumInput({ value, onChange, decimal = true, blank = null, onFocus, ...rest }) {
  const shown = value === '' || value === null || value === undefined ? '' : String(value)
  const [text, setText] = useState(shown)
  const last = useRef(numOrNull(value))

  useEffect(() => {
    const v = numOrNull(value)
    if (v !== last.current) { last.current = v; setText(shown) }
  }, [value, shown])

  const change = (e) => {
    const r = acceptNumberText(e.target.value, { decimal })
    if (!r) return
    setText(r.text)
    if (!r.emit) return
    last.current = r.value
    onChange(r.value === null ? blank : r.value)
  }

  // React's change event skips retyping the same selected value. The
  // input event still reports it, so matching the target logs the set.
  return (
    <input type="text" inputMode={decimal ? 'decimal' : 'numeric'} value={text}
      onInput={change} onBlur={() => setText(shown)} onFocus={selectOnFocus(onFocus)} {...rest} />
  )
}
