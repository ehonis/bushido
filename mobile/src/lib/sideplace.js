import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cardKey } from './lifts.js'
import { doingFocus, firstUnlogged } from './prescription.js'

// Only the visible editor is mounted. Keep its place in the parent sheet until
// Close. A loading or missing copy must never replace a person's saved place.
export const SidePlace = createContext(null)

export function useSidePlace(entryId, person, copy, history) {
  const [places] = useState(() => new Map())
  const key = !entryId || (person && (!copy || copy.deleted)) ? null
    : JSON.stringify([entryId, person?.id, person?.entryId])
  const place = useMemo(() => {
    if (!key) return null
    return places.get(key) || { key, y: 0, cards: new Map(), folded: new Set() }
  }, [places, key])
  useLayoutEffect(() => {
    if (place) places.set(key, place)
  }, [places, key, place])
  // The shorter body can clamp the offset until "Last time" rows arrive.
  // Restore again with the full height, without remounting the editor.
  const waiting = Boolean(person && !history.ready && !history.error)
  const scrollPlace = useMemo(() => {
    if (!place) return null
    let protectOffset = waiting && place.y > 0
    return {
      y: place.y,
      startDrag() { protectOffset = false },
      record(y) { if (!protectOffset) place.y = y },
    }
  }, [waiting, place])
  return { place, scrollPlace }
}

const blockPosition = block => JSON.stringify([block.id, block.name])
const cardPosition = item => JSON.stringify([item.id, item.exercise, item.name, item.kind])

export function useEditorPlace(pres, doing, asWritten) {
  const blocks = useMemo(() => pres.blocks || [], [pres.blocks])
  const place = useContext(SidePlace)
  const [shut, setShut] = useState(() => new Set(
    blocks.filter(b => place?.folded.has(b.uid) || place?.folded.has(blockPosition(b))).map(b => b.id)
  ))
  useLayoutEffect(() => {
    if (place) place.folded = new Set(blocks.filter(b => shut.has(b.id)).map(b => b.uid || blockPosition(b)))
  }, [place, blocks, shut])

  // Adding a lift can put focus past an earlier unfinished exercise.
  const [focused, setFocused] = useState(() => {
    if (!doing) return null
    const saved = place?.focus
    const item = saved && blocks.flatMap(b => b.items || []).find(it =>
      saved.uid ? it.uid === saved.uid : cardPosition(it) === saved.position)
    return item?.id ?? firstUnlogged(pres, asWritten)
  })
  const next = doing ? doingFocus(pres, focused, asWritten) : null
  if (next !== focused) setFocused(next)
  useLayoutEffect(() => {
    if (!place) return
    const item = next && blocks.flatMap(b => b.items || []).find(it => it.id === next)
    place.focus = item ? { uid: item.uid, position: cardPosition(item) } : null
  }, [place, blocks, next])
  return { shut, setShut, next, setFocused }
}

export function useCardOpen(item, defaultOpen, doing = false) {
  const place = useContext(SidePlace)
  // Sync can assign a uid while the other side is open. Adopt the temporary
  // key once, matching both the exercise and its position for repeated lifts.
  const pending = item ? cardPosition(item) : 'liftlog'
  const key = item?.uid ? cardKey(item) : pending
  const [saved] = useState(() => {
    const previous = place?.cards.get(key) ?? place?.cards.get(pending)
    // The next exercise may have advanced while this block was folded.
    if (doing && defaultOpen && !previous?.defaultOpen) return undefined
    return previous?.open
  })
  const [open, setOpen] = useState(() => Boolean(saved ?? defaultOpen))
  useLayoutEffect(() => {
    if (key !== pending) place?.cards.delete(pending)
    place?.cards.set(key, { open, defaultOpen })
  }, [place, key, pending, open, defaultOpen])

  const wasNext = useRef(doing && defaultOpen)
  useEffect(() => {
    if (doing && defaultOpen && !wasNext.current) setOpen(true)
    wasNext.current = doing && defaultOpen
  }, [doing, defaultOpen])
  return { open, setOpen, restored: saved !== undefined }
}
