// The footer policy in a real DOM (happy-dom), for EACH layer that has a footer:
// the session sheet (`Modal`) and the planner (`FullScreen`'s sticky bar). The
// owner's bug class (#77) and its sequel (C N1, reproduced by the G regrade in
// both): a box that has focus is REMOVED, as the exercise picker's search box
// is when an exercise is picked, and on iOS the row tapped takes no focus, so
// no blur reaches React and the footer stayed hidden with nothing saying why.
// Bundled by esbuild (JSX) and run in node.
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'

const win = new Window({ url: 'http://localhost/' })
// A finger, not a mouse: the footer only hides on a touch screen.
win.matchMedia = (q) => ({ matches: /coarse/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
for (const k of ['window', 'document', 'localStorage', 'navigator', 'MutationObserver', 'HTMLElement', 'HTMLIFrameElement', 'Node', 'Event', 'getComputedStyle']) {
  const value = k === 'window' ? win : k === 'getComputedStyle' ? win.getComputedStyle.bind(win) : win[k]
  Object.defineProperty(globalThis, k, { value, configurable: true, writable: true })
}
win.scrollTo = () => {}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { act, useState } = await import('react')
const { createRoot } = await import('react-dom/client')
const { Modal, FullScreen, Popover, EDIT_SETTLE_MS } = await import('./src/modal.jsx')
const { NumInput } = await import('./src/numinput.jsx')
const { TimeInput, Stepper } = await import('./src/exercises.jsx')

const tests = []
const test = (name, fn) => tests.push([name, fn])
const wait = (ms) => act(() => new Promise(r => setTimeout(r, ms)))

/** The picker's shape: a search box, and a row that takes it away when tapped (no focus moves). */
function Picker() {
  const [open, setOpen] = useState(true)
  return (
    <>
      {open && <input type="search" aria-label="Search exercises" />}
      <button type="button" className="row" onClick={() => setOpen(false)}>Goblet squat</button>
      <input type="number" aria-label="Weight" />
    </>
  )
}

async function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => root.render(el))
  return { host, done: () => act(() => root.unmount()) }
}

const focusOn = (el) => act(() => { el.focus() })
const tapRow = (host) => act(() => { host.querySelector('.row').dispatchEvent(new win.MouseEvent('click', { bubbles: true })) })

test('the session sheet: its footer comes back after the focused search box is removed', async () => {
  const { host, done } = await mount(
    <Modal title="Back squat" onClose={() => {}} footer={<button type="button">Start workout</button>}><Picker /></Modal>)
  assert.ok(host.querySelector('.modal-foot'), 'a sheet at rest has its footer')
  await focusOn(host.querySelector('input[type=search]'))
  assert.equal(host.querySelector('.modal-foot'), null, 'the footer stays up while a box has focus')
  await tapRow(host)
  assert.equal(host.querySelector('input[type=search]'), null)
  await wait(EDIT_SETTLE_MS + 150)
  assert.ok(host.querySelector('.modal-foot'), 'the sheet’s footer stayed hidden after the focused box went (C N1)')
  await done()
})

test('the planner: its sticky bar comes back after the focused search box is removed', async () => {
  const { host, done } = await mount(
    <FullScreen title="Workout" onBack={() => {}}><Picker /><div className="plan-actions sticky"><button type="button">Add to Today</button></div></FullScreen>)
  const fs = () => host.querySelector('.fs')
  await focusOn(host.querySelector('input[type=search]'))
  assert.ok(fs().hasAttribute('data-editing'), 'the bar stays up while a box has focus')
  await tapRow(host)
  await wait(EDIT_SETTLE_MS + 150)
  assert.equal(fs().hasAttribute('data-editing'), false, 'the planner’s keep bar stayed hidden after the focused box went (C N1)')
  await done()
})

/** A block's ⋯ (editor.jsx BlockMenu): a popover portalled to the body, its name box focused. */
function WithMenu() {
  const [open, setOpen] = useState(true)
  return (
    <>
      {open && <Popover label="Main: block options" onClose={() => setOpen(false)} over><input aria-label="Block name" /></Popover>}
      <button type="button" className="row" onClick={() => setOpen(false)}>Close</button>
    </>
  )
}

test('the planner: a focused box in a popover over it, closed by its X, brings the bar back', async () => {
  const { host, done } = await mount(
    <FullScreen title="Workout" onBack={() => {}}><WithMenu /><div className="plan-actions sticky" /></FullScreen>)
  await focusOn(document.querySelector('input[aria-label="Block name"]'))
  assert.ok(host.querySelector('.fs').hasAttribute('data-editing'))
  await tapRow(host)
  assert.equal(document.querySelector('input[aria-label="Block name"]'), null)
  await wait(EDIT_SETTLE_MS + 150)
  assert.equal(host.querySelector('.fs').hasAttribute('data-editing'), false, 'a box closed away in a portal left the bar hidden')
  await done()
})

test('both layers: a box still focused after the change keeps the footer hidden', async () => {
  const { host, done } = await mount(
    <Modal title="Back squat" onClose={() => {}} footer={<button type="button">Start workout</button>}><Picker /></Modal>)
  await focusOn(host.querySelector('input[type=number]'))
  await tapRow(host)  // the search box goes; the weight box still has focus
  await wait(EDIT_SETTLE_MS + 150)
  assert.equal(host.querySelector('.modal-foot'), null, 'the footer came back under a box still being typed in')
  await done()
})

test('#111 B F2: a tap on a number box selects it, so typing replaces the number (as the phone does)', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  let got = null
  let focused = 0
  function Boxes() {
    const [v, setV] = useState(0)
    got = v
    return (
      <>
        <NumInput aria-label="rest" value={v} onChange={setV} onFocus={() => { focused += 1 }} />
        <TimeInput aria-label="time" value={90} onChange={() => {}} />
        <Stepper label="lb" value={95} step={5} onChange={() => {}} />
      </>
    )
  }
  await act(async () => root.render(<Boxes />))
  for (const label of ['rest', 'time', 'lb']) {
    const box = host.querySelector(`input[aria-label="${label}"]`)
    await act(async () => { box.focus() })
    await wait(5)
    assert.equal(box.selectionStart, 0, `${label}: the caret is not at the start`)
    assert.equal(box.selectionEnd, box.value.length, `${label}: "${box.value}" is not selected, so typing appends to it`)
  }
  assert.equal(focused, 1, 'the box\'s own onFocus no longer runs')
  // "0", tapped, then 2: the box holds 2, not 20.
  const rest = host.querySelector('input[aria-label="rest"]')
  await act(async () => { rest.focus() })
  await wait(5)
  await act(async () => {
    const v = rest.value.slice(0, rest.selectionStart) + '2' + rest.value.slice(rest.selectionEnd)
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(rest, v)
    rest.dispatchEvent(new win.Event('input', { bubbles: true }))
  })
  assert.equal(got, 2, 'tapping 0 and typing 2 stored 20')
  await act(() => root.unmount())
  host.remove()
})

for (const loseRead of [false, true]) test(`a first set opens immediately and a lost share reply survives deletion (offline read: ${loseRead})`, async () => {
  const { useFirstExercise } = await import('./src/lib/trainingday.js')
  const { useStore } = await import('./src/lib/store.js')
  const { liftFieldOf } = await import('./src/lib/lifts.js')
  const { createRequire } = await import('node:module')
  const plan = createRequire(import.meta.url)('../test/fixtures/plan.json')
  const partner = { id: 'sam', name: 'Sam' }
  const me = { real: { id: 'owner', admin: true }, people: [partner] }
  const original = globalThis.fetch
  localStorage.clear()
  let start, store, opened, copy, loseReply, pending, discarded
  let offline = loseRead
  const errors = []
  const reply = body => ({ ok: true, json: async () => body })
  globalThis.fetch = async (url, init) => {
    if (url === '/api/state') return reply({ version: 0, state: { entries: {} } })
    if (copy && offline) throw new Error('offline')
    if (init.method !== 'POST') return reply({ entries: [], entry: copy })
    const body = JSON.parse(init.body)
    if (body.createOnly) {
      copy = body.entry
      return new Promise((_, reject) => { loseReply = () => reject(new Error('lost response')) })
    }
    discarded = body.discardVersion
    copy = body.entry
    return reply({ entry: copy })
  }
  function Today() {
    store = useStore()
    start = useFirstExercise({ plan, entries: store.entries, date: '2026-11-12', me, save: store.upsertEntry,
      onOpen: id => { opened = id }, onError: message => errors.push(message) })
    return null
  }
  let screen = await mount(<Today />)
  try {
    await act(async () => start.start())
    await act(async () => start.toggle(partner))
    await act(async () => { pending = start.pick(liftFieldOf(plan).exercises[0].key) })
    assert.equal(opened, 'daily-2026-11-12')
    assert.equal(start.picking, false)
    assert.equal(store.entries[0].id, opened)
    const createdAt = copy.updatedAt
    await act(async () => store.deleteEntry(opened))
    await act(async () => { loseReply(); await pending })
    if (loseRead) {
      assert.equal(errors.length, 1)
      assert.ok(localStorage.getItem('bushido:pending-starts'))
      await screen.done()
      offline = false
      screen = await mount(<Today />)
      assert.equal(localStorage.getItem('bushido:pending-starts'), null)
    } else assert.deepEqual(errors, [])
    assert.deepEqual(store.entries, [])
    assert.equal(discarded, createdAt)
    assert.equal(copy.deleted, true)
  } finally {
    globalThis.fetch = original
    await screen.done()
    localStorage.clear()
  }
})

test('a partner save that lands after switching sides updates the counts even when the next read fails', async () => {
  const { useSideStatus } = await import('./src/lib/sidestatus.js')
  const { usePersonCopy } = await import('./src/sharedwith.jsx')
  const { localIso } = await import('./src/lib/dates.js')
  const { exerciseAsk } = await import('./src/lib/nextexercise.js')
  const item = { kind: 'lift', exercise: 'squat', sets: [{ reps: null }] }
  const plan = { blocks: [{ items: [item] }] }
  const copy = { kind: 'daily', id: 'daily', date: localIso(), data: { plan, sharedFrom: {} } }
  const people = [{ id: 'sam', entryId: copy.id, sync: true }]
  const original = globalThis.fetch
  let release, switchBack, update, sides
  globalThis.fetch = async (_, init) => {
    if (init.method === 'POST') return new Promise(resolve => {
      release = () => resolve({ ok: true, json: async () => JSON.parse(init.body) })
    })
    if (release) throw new Error('offline')
    return { ok: true, json: async () => ({ entry: copy }) }
  }
  function Pair() {
    const [side, setSide] = useState('sam')
    sides = useSideStatus(people, side, copy)
    const person = usePersonCopy(side, side && copy.id, 'Sam', sides.remember)
    update = person.update
    switchBack = () => setSide(null)
    return null
  }
  const { done } = await mount(<Pair />)
  try {
    assert.equal(sides.sets.sam, '0/1 set')
    const logged = { ...item, sets: [{ weight: 143, reps: 5, typed: true }] }
    await act(async () => {
      void update(e => ({ ...e, data: { ...e.data, plan: { blocks: [{ items: [logged] }] } } }))
      switchBack()
    })
    assert.equal(sides.sets.sam, '0/1 set')
    await act(async () => release())
    assert.equal(sides.sets.sam, '1/1 set')
    const { context } = exerciseAsk({ pres: plan, entries: [copy], entry: copy, partners: sides.partners })
    assert.match(context, /Training partner in this session: squat \(1\/1 sets logged\)/)
    assert.doesNotMatch(context, /143|Sam/)
  } finally {
    globalThis.fetch = original
    await done()
  }
})

test('switching lifters restores each scroll position, folded block and open exercise after loading', async () => {
  const { SessionSheet } = await import('./src/sheet.jsx')
  const { PlanProvider } = await import('./src/lib/planctx.jsx')
  const { localIso } = await import('./src/lib/dates.js')
  const { createRequire } = await import('node:module')
  const plan = createRequire(import.meta.url)('../test/fixtures/plan.json')
  const opt = plan.dailyMenu.find(m => m.id === 'planned')
  const me = { real: { id: 'owner', admin: true }, people: [{ id: 'sam', name: 'Sam' }] }
  const items = ['Row', 'Curl', 'Press'].map((name, i) => ({
    id: 'b0i' + i, name, kind: 'lift', sets: [{ id: 's' + i, reps: 8, ticked: i === 0 }],
  }))
  const pres = { title: 'Lift', blocks: [{ id: 'b0', name: 'Main', items }, { id: 'b1', name: 'Cool down', items: [] }] }
  const entry = { id: 'daily', kind: 'daily', date: localIso(),
    data: { optId: opt.id, plan: pres, out: {}, sharedWith: [{ id: 'sam', entryId: 'daily' }] } }
  const copy = { ...entry, data: { optId: opt.id, plan: pres, out: {}, sharedFrom: {} } }
  const original = globalThis.fetch
  const scrollIntoView = win.HTMLElement.prototype.scrollIntoView
  let reveals = 0
  win.HTMLElement.prototype.scrollIntoView = () => { reveals++ }
  localStorage.clear()
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ entry: copy }) })
  const { host, done } = await mount(<PlanProvider plan={plan}>
    <SessionSheet opt={opt} entry={entry} entries={[]} me={me} onSaveEntry={() => {}} onClose={() => {}} />
  </PlanProvider>)
  const body = () => host.querySelector('.modal-body')
  const click = (selector, index) => act(async () => host.querySelectorAll(selector)[index].click())
  const scroll = y => {
    body().scrollTop = y
    body().dispatchEvent(new win.Event('scroll'))
  }
  const check = (y, cards, folded) => {
    assert.equal(body().scrollTop, y)
    assert.deepEqual([...host.querySelectorAll('.presc-item')].map(el => el.dataset.open === 'true'), cards)
    assert.equal(Boolean(host.querySelector('.presc-block.shut')), folded)
  }
  try {
    check(0, [false, true, false], false)
    await click('.presc-itemhead', 1)
    await click('.presc-itemhead', 2)
    await click('.presc-blocktoggle', 1)
    scroll(420)
    await click('.personbar-btn', 1)
    check(0, [false, true, false], false)
    await click('.presc-itemhead', 0)
    scroll(135)
    reveals = 0
    await click('.personbar-btn', 0)
    check(420, [false, false, true], true)
    // Sync can assign stable ids while this side is away.
    copy.data.plan = { ...pres, blocks: [
      { ...pres.blocks[0], items: items.map(item => ({ ...item, uid: item.name })) },
      pres.blocks[1],
    ] }
    let finishHistory
    const fetchCopy = globalThis.fetch
    globalThis.fetch = url => url.endsWith('/state')
      ? new Promise(resolve => { finishHistory = () => resolve({ ok: true, json: async () => ({ state: { entries: {} } }) }) })
      : fetchCopy(url)
    await click('.personbar-btn', 1)
    check(135, [true, true, false], false)
    scroll(100) // The shorter layout clamps the scroll while history loads.
    await act(async () => finishHistory())
    check(135, [true, true, false], false)
    await wait(100)
    assert.equal(reveals, 0, 'the first unfinished exercise stole the restored scroll')
    await click('.personbar-btn', 0)
    await click('.personbar-btn', 1)
    body().dispatchEvent(new win.Event('touchmove', { bubbles: true }))
    scroll(75)
    await act(async () => finishHistory())
    check(75, [true, true, false], false)
  } finally {
    await done()
    globalThis.fetch = original
    win.HTMLElement.prototype.scrollIntoView = scrollIntoView
    localStorage.clear()
  }
})

test('an exercise that became next while its block was folded opens when unfolded', async () => {
  const { PrescriptionEditor } = await import('./src/editor.jsx')
  const { SidePlace } = await import('./src/lib/sideplace.js')
  const place = { cards: new Map(), folded: new Set() }
  const blocks = ['Row', 'Curl'].map((name, i) => ({
    id: 'b' + i, name, items: [{ id: 'b' + i + 'i0', name, kind: 'lift', sets: [{ id: 's' + i, reps: 8 }] }],
  }))
  function Workout() {
    const [pres, setPres] = useState({ blocks })
    return <SidePlace.Provider value={place}><PrescriptionEditor pres={pres} doing onChange={setPres} /></SidePlace.Provider>
  }
  const { host, done } = await mount(<Workout />)
  const fold = () => act(async () => host.querySelectorAll('.presc-blocktoggle')[1].click())
  try {
    await fold()
    await act(async () => host.querySelector('.presc-tick[data-current]').click())
    await fold()
    assert.equal(host.querySelectorAll('.presc-item')[1].dataset.open, 'true')
  } finally {
    await done()
  }
})

test('entering a set checks it immediately and keeps both fields editable', async () => {
  const { PrescriptionEditor } = await import('./src/editor.jsx')
  const { liftFieldOf } = await import('./src/lib/lifts.js')
  const { appendLift, blankPrescription, planProgress } = await import('./src/lib/prescription.js')
  const { createRequire } = await import('node:module')
  const field = liftFieldOf(createRequire(import.meta.url)('../test/fixtures/plan.json'))
  const first = appendLift(blankPrescription(), field, field.exercises[0].key)
  const start = appendLift(first, field, field.exercises[1].key)
  let progress
  function Workout() {
    const [pres, setPres] = useState(start)
    progress = planProgress(pres)
    return <PrescriptionEditor pres={pres} liftField={field} entries={[]} doing onChange={setPres} />
  }
  const { host, done } = await mount(<Workout />)
  const enter = async (input, value) => {
    await focusOn(input)
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new win.Event('input', { bubbles: true }))
    })
    assert.equal(document.activeElement, input)
  }
  try {
    const [reps, weight] = host.querySelectorAll('.presc-set input')
    assert.equal(progress.done, 0)
    const cards = host.querySelectorAll('.presc-item')
    assert.equal(cards[1].dataset.open, 'false')
    await enter(reps, '1')
    assert.equal(cards[1].dataset.open, 'true', 'the next exercise is ready without stealing focus')
    assert.ok(host.querySelector('[role="img"][aria-label="Set 1 done"]'))
    assert.ok(host.querySelector('[aria-label="All sets done"]'))
    assert.equal(progress.done, 1)
    await enter(reps, '12')
    await enter(weight, '95')
    assert.equal(reps.value, '12')
    assert.equal(weight.value, '95')
    await enter(weight, '')
    await enter(reps, '')
    assert.equal(progress.done, 0)
    assert.equal(host.querySelector('[aria-label="All sets done"]'), null)
    await act(async () => host.querySelector('.presc-set [aria-label^="more "]').click())
    assert.equal(progress.done, 1)
    await act(async () => host.querySelector('.presc-more-set').click())
    assert.deepEqual(progress, { done: 1, total: 3 })
    const target = host.querySelector('.presc-tick[data-current]')
    assert.equal(target.getAttribute('aria-label'), 'Set 2 done')
    await act(async () => target.click())
    assert.deepEqual(progress, { done: 2, total: 3 })
    assert.ok(host.querySelector('[aria-label="All sets done"]'))
    // Correcting an accepted target makes it an entered set too.
    const [, , secondReps, secondWeight] = cards[0].querySelectorAll('.presc-set input')
    await enter(secondWeight, '95')
    await enter(secondWeight, '')
    assert.ok(host.querySelector('[role="img"][aria-label="Set 2 done"]'))
    assert.deepEqual(progress, { done: 2, total: 3 })
    assert.ok(secondReps.value)
    const edit = () => act(async () => cards[0].querySelector('.presc-itemedit').click())
    await edit()
    const correction = [...cards[0].querySelectorAll('.presc-editrow')[1].querySelectorAll('button')]
      .find(button => button.textContent === 'Clear')
    await act(async () => correction.click())
    await edit()
    assert.deepEqual(progress, { done: 1, total: 3 })
    assert.equal(cards[0].querySelectorAll('.presc-set input')[2].value, '')
    assert.equal(cards[0].querySelectorAll('.presc-set input')[3].value, '')
  } finally {
    await done()
  }
})

test('re-entering the displayed target saves to lift history without a confirmation', async () => {
  const { SessionSheet } = await import('./src/sheet.jsx')
  const { PlanProvider } = await import('./src/lib/planctx.jsx')
  const { localIso } = await import('./src/lib/dates.js')
  const { optFor } = await import('./src/lib/menu.js')
  const { liftFieldOf, liftsDone } = await import('./src/lib/lifts.js')
  const { firstExercise } = await import('./src/lib/trainingday.js')
  const { isDone, markDone } = await import('./src/lib/store.js')
  const { applyPlan } = await import('./src/lib/trainer.js')
  const { patchSet } = await import('./src/lib/prescription.js')
  const { createRequire } = await import('node:module')
  const plan = createRequire(import.meta.url)('../test/fixtures/plan.json')
  const entry = firstExercise({ plan, entries: [], key: liftFieldOf(plan).exercises[0].key, date: localIso() })
  const item = entry.data.plan.blocks[0].items[0]
  Object.assign(item.sets[0], { reps: 8, weight: 95 })
  const opt = optFor(plan.dailyMenu, entry.data.optId)
  let saved
  const { host, done } = await mount(
    <PlanProvider plan={plan}>
      <SessionSheet opt={opt} entry={entry} entries={[entry]} onClose={() => {}}
        onSavePlan={(e, pres) => { saved = applyPlan(e, opt, pres) }} />
    </PlanProvider>)
  try {
    const box = host.querySelector('.presc-set input')
    await focusOn(box)
    assert.equal(saved, undefined)
    assert.equal(isDone(entry), false)
    await act(async () => box.dispatchEvent(new win.Event('input', { bubbles: true })))
  } finally {
    await done()
  }
  assert.ok(isDone(saved))
  assert.deepEqual(liftsDone(saved)[0].sets, [{ reps: 8, weight: 95 }])
  const skipped = markDone(saved, false)
  assert.equal(isDone(applyPlan(skipped, opt, { ...skipped.data.plan, title: 'Other' })), false)
  const edited = patchSet(skipped.data.plan, item.id, item.sets[0].id, { weight: 100 })
  assert.ok(isDone(applyPlan(skipped, opt, edited)))
})

test('a lift can be skipped directly before logging anything and stays skipped tomorrow', async () => {
  const { SessionSheet } = await import('./src/sheet.jsx')
  const { PlanProvider } = await import('./src/lib/planctx.jsx')
  const { localIso, isoShift } = await import('./src/lib/dates.js')
  const { optFor } = await import('./src/lib/menu.js')
  const { liftFieldOf } = await import('./src/lib/lifts.js')
  const { firstExercise } = await import('./src/lib/trainingday.js')
  const { isDone, markDone } = await import('./src/lib/store.js')
  const { createRequire } = await import('node:module')
  const plan = createRequire(import.meta.url)('../test/fixtures/plan.json')
  const date = localIso()
  const entry = firstExercise({ plan, entries: [], key: liftFieldOf(plan).exercises[0].key, date })
  let saved
  const { host, done } = await mount(
    <PlanProvider plan={plan}>
      <SessionSheet opt={optFor(plan.dailyMenu, entry.data.optId)} entry={entry} entries={[entry]}
        onSetDone={(e, v) => { saved = markDone(e, v) }} onClose={() => {}} />
    </PlanProvider>)
  try {
    assert.equal(host.querySelector('.done-chip'), null)
    const details = host.querySelector('.workout-details')
    assert.equal(details.open, false)
    assert.ok(details.querySelector('.notes'))
    assert.ok(details.querySelector('.sheet-tools'))
    assert.ok(!host.querySelector('.presc-set').closest('details'))
    await act(async () => details.querySelector('summary').click())
    assert.equal(details.open, true)
    const skip = [...details.querySelectorAll('button')].find(button => button.textContent === 'Skip workout')
    await act(async () => skip.click())
    assert.equal(saved.data.undone, true)
    assert.equal(isDone(saved, isoShift(date, 1)), false)
    const { applyPlan } = await import('./src/lib/trainer.js')
    const { patchSet, clearLiftSet } = await import('./src/lib/prescription.js')
    const { liftsDone } = await import('./src/lib/lifts.js')
    const opt = optFor(plan.dailyMenu, saved.data.optId)
    const renamed = applyPlan(saved, opt, { ...saved.data.plan, title: 'New title' })
    assert.equal(renamed.data.undone, true)
    const item = renamed.data.plan.blocks[0].items[0]
    const resumed = applyPlan(renamed, opt, patchSet(renamed.data.plan, item.id, item.sets[0].id, { reps: 8 }))
    assert.equal(isDone(resumed, date), true)
    assert.equal(liftsDone(resumed, date).length, 1)
    const cleared = applyPlan(resumed, opt, clearLiftSet(resumed.data.plan, item.id, item.sets[0].id))
    assert.equal(liftsDone(cleared, isoShift(date, 1)).length, 0)
  } finally {
    await done()
  }
})

test('the sheet only adds a suggested movement on Add, with blank sets, and ignores late replies', async () => {
  const { SessionSheet } = await import('./src/sheet.jsx')
  const { PlanProvider } = await import('./src/lib/planctx.jsx')
  const { localIso } = await import('./src/lib/dates.js')
  const { optFor } = await import('./src/lib/menu.js')
  const { liftFieldOf } = await import('./src/lib/lifts.js')
  const { appendLift, blankPrescription } = await import('./src/lib/prescription.js')
  const { createRequire } = await import('node:module')
  const plan = createRequire(import.meta.url)('../test/fixtures/plan.json')
  const field = liftFieldOf(plan)
  const [first, next] = field.exercises
  const start = appendLift(blankPrescription(), field, first.key)
  const entry = { id: 'daily', kind: 'daily', date: localIso(), data: { plan: start, optId: 'planned', out: {} } }
  const writes = []
  const requests = []
  const original = globalThis.fetch
  globalThis.fetch = (url, init) => new Promise(resolve => requests.push({ url, init, resolve }))
  const answer = { why: 'Complements the previous lift.', exercise: next.key }
  const reply = request => act(async () => request.resolve({ ok: true, json: async () => ({ plan: answer }) }))
  const { host, done } = await mount(
    <PlanProvider plan={plan}>
      <SessionSheet opt={optFor(plan.dailyMenu, entry.data.optId)} entry={entry} entries={[entry]}
        onSavePlan={(_, pres) => writes.push(pres)} onClose={() => {}} />
    </PlanProvider>)
  const tap = selector => act(async () => { host.querySelector(selector).click() })
  try {
    assert.equal(requests.length, 0)
    await tap('.next-ask')
    assert.equal(requests[0].url, '/api/plan/workout')
    assert.equal(JSON.parse(requests[0].init.body).nextExercise, true)
    await tap('[aria-label="Cancel suggestion"]')
    assert.equal(requests[0].init.signal.aborted, true)
    await tap('.next-ask')
    await reply(requests[0])
    assert.ok(host.querySelector('[aria-label="Cancel suggestion"]'))
    await reply(requests[1])
    assert.equal(host.querySelector('.next-exercise-name').textContent, next.name)
    assert.equal(writes.length, 0)
    await tap('.next-exercise-actions .btn')
    assert.equal(writes.length, 1)
    const items = writes[0].blocks[0].items
    assert.deepEqual(items.map(i => i.exercise), [first.key, next.key])
    assert.equal(items[1].sets[0].weight, null)
    assert.equal(items[1].sets[0].reps, null)
    await tap('.next-ask')
  } finally {
    globalThis.fetch = original
    await done()
  }
  assert.equal(requests[2].init.signal.aborted, true)
})

let failed = 0
for (const [name, fn] of tests) {
  try { await fn(); console.log(`  PASS  ${name}`) } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message}`) }
}
console.log(`editing (dom): ${tests.length - failed} passed${failed ? `, ${failed} failed` : ''}`)
await win.happyDOM.close()
process.exit(failed ? 1 : 0)
