/* app/src/log.jsx. A row swipes to remove, a tap opens the same sheet as Today. */
import React, { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable'
import { colors, font, radius, space, TAP } from '../theme'
import { T } from '../ui/Text'
import { Btn, Chip, Divider, Empty, Input, Press, Row, s as kit } from '../ui/kit'
import { confirm, showMenu } from '../ui/menu'
import { impact, tap } from '../ui/haptics'
import { Icon } from '../lib/icons'
import { SessionSheet } from './sheet'
import { localIso, dayWords } from '../lib/dates.js'
import { sessionOps } from '../lib/sessionops.js'
import { pushToast } from '../lib/toast'
import { useLogFeed } from '../lib/feed.js'
import { ChipRow, ScreenTitle, SubFilter, SubChip, subFilterLabel } from './filters'
import { Explain } from './blurb'

// The copy of the sheet's delete confirmation, shared with the swipe so both
// ways out say the same thing.
const DELETE_LABEL = 'Delete this workout'
const DELETE_BODY = 'It goes out of the log, out of your training load and off the streak. The measurement it carries goes with it.'

export function LogTab({ plan, entries, upsertEntry, deleteEntry, onLog }: any) {
  const [openId, setOpenId] = useState<string | null>(null)
  const ops: any = (sessionOps as any)({ plan, entries, upsertEntry, deleteEntry, toast: pushToast, undoIcon: null })
  const { today, workouts, acts, within, cats, bands, filter, change, pickActivity,
    narrowed, hasShared, everything, days, showMore } = useLogFeed(plan, entries)
  const open = openId ? workouts.find((w: any) => w.entry.id === openId) : null
  const pickBand = () => showMenu([
    { label: 'Any grade', onPress: () => change({ band: null }) },
    ...bands.map(b => ({ label: b.label, onPress: () => change({ band: b.value }) })),
  ], { title: 'Grade' })

  return (
    <>
      <View style={st.title}>
        <ScreenTitle>Log</ScreenTitle>
        {hasShared && (
          <Press haptic onPress={() => change({ shared: !filter.shared })} style={st.shared}
            accessibilityRole="button" accessibilityState={{ selected: filter.shared }}>
            <Icon name="Users" size={18} color={filter.shared ? colors.accent : colors.inkDim} />
            <T size={font.label} weight={600} color={filter.shared ? colors.accent : colors.inkDim}>Shared</T>
            {filter.shared && <Icon name="Check" size={16} color={colors.accent} />}
          </Press>
        )}
      </View>
      {workouts.length > 0 && (
        <View style={st.search}>
          <Input value={filter.query} onChangeText={query => change({ query })} style={st.field}
            autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="always"
            accessibilityLabel="Search your log" placeholder="Workout, exercise or person" />
          <View pointerEvents="none" style={st.searchIcon}>
            <Icon name="Search" size={18} color={colors.inkDim} />
          </View>
        </View>
      )}
      {acts.length > 1 && (
        <ChipRow style={st.filters}>
          <Chip small label="All" on={!narrowed} onPress={() => pickActivity(null)} />
          {acts.map((a) => (
            <Chip key={a.key} small label={a.name} on={filter.activity === a.key} onPress={() => pickActivity(a.key)} />
          ))}
        </ChipRow>
      )}
      {/* Inside it, the plan's categories (Fun, Fingers, Endurance…). */}
      {cats.length > 1 && (
        <SubFilter label={subFilterLabel(acts.find((a: any) => a.key === within)?.name)}>
          {cats.map((c: any) => (
            <SubChip key={c.key} label={c.name} on={filter.category === c.key}
              onPress={() => change({ category: filter.category === c.key ? null : c.key })} />
          ))}
        </SubFilter>
      )}
      {/* Under Climbing, one whole grade: the sessions that touched it, sent or not. */}
      {bands.length > 0 && (
        <View style={st.gradeCard}>
          <Row label="Grade" value={bands.find((b) => b.value === filter.band)?.label || 'Any grade'} onPress={pickBand} />
        </View>
      )}
      {!days.length && workouts.length > 0 ? (
        <Empty>
          <T size={font.body} dim align="center">Nothing logged for that</T>
          <Btn kind="secondary" title="Show everything" onPress={everything} />
        </Empty>
      ) : null}

      {!workouts.length && (
        <Empty icon="NotebookPen">
          <T size={font.body} dim align="center">Nothing logged yet</T>
          <Explain><T size={font.label} dim align="center">Workouts you log show up here, newest first.</T></Explain>
          {onLog ? <Btn title="Log a workout" onPress={() => onLog()} /> : null}
        </Empty>
      )}

      {/* One card per day, its workouts as rows (wave 2): a row opens the sheet. */}
      {days.map(([date, list], di) => (
        <View key={date} style={di > 0 ? st.dayNext : null}>
          <T size={font.label} weight={600} dim accessibilityRole="header" style={st.dayHead}>{dayWords(date, today)}</T>
          <View style={st.dayCard}>
            {list.map((w: any, i: number) => (
              <React.Fragment key={w.entry.id}>
                {i > 0 ? <Divider /> : null}
                <LogRow w={w}
                  onOpen={() => { if (w.opt) setOpenId(w.entry.id) }}
                  onRemove={deleteEntry ? () => ops.removeSession(w.entry) : null} />
              </React.Fragment>
            ))}
          </View>
        </View>
      ))}

      {showMore && <Btn kind="secondary" title="Show earlier days" onPress={showMore} style={st.earlier} />}

      {open?.opt && (
        <LogSheet opt={open.opt} entry={open.entry} entries={entries} ops={ops} upsertEntry={upsertEntry}
          rest={open.rest} discipline={open.discipline} onClose={() => setOpenId(null)} />
      )}
    </>
  )
}

/**
 * A workout opened from the Log: THE SAME SHEET as Today's (#79, G F1), the
 * web's `LogSheet`. The Log mounted a bare form, so a planned workout opened
 * from here showed "What did you lift?" and none of its exercises, its done chip
 * or its sharing. What differs is a parameter: the day is the entry's own, and
 * nothing is run from history (no Start; the runner is Today's). The writes are
 * Today's (lib/sessionops.js, #76).
 */
export function LogSheet({ opt, entry, entries, ops, upsertEntry, rest = false, discipline = null, onClose }: any) {
  // Only where the question makes sense: a commute is a ride, not a set of max hangs.
  const onTraining = ['bike', 'run', 'swim', 'other'].includes(discipline) ? ops.setTraining(entry, opt) : null
  return (
    <SessionSheet opt={opt} entry={entry} tone={rest ? 'rest' : undefined} entries={entries}
      isFuture={Boolean(entry?.date) && entry.date > localIso()}
      onLog={null}
      onSave={(e: any, out: any) => ops.saveOutputs(e, out)}
      onSavePlan={(e: any, pres: any) => ops.savePlan(e, pres)}
      // Closed on removal, so an Undo puts the workout back in the feed.
      onRemove={(e: any) => { onClose(); ops.removeSession(e) }}
      onSetDone={(e: any, v: any) => ops.setDone(e, v)}
      onSaveEntry={upsertEntry}
      onStartWorkout={null}
      onTraining={onTraining}
      onClose={onClose} />
  )
}

/** One workout row; swipes left to reveal Remove. */
function LogRow({ w, onOpen, onRemove }: {
  w: any; onOpen: () => void; onRemove: (() => void) | null
}) {
  const ref = useRef<SwipeableMethods>(null)
  const { meta, people, detail } = w
  const remove = async () => {
    const ok = await confirm(`${DELETE_LABEL}?`, { message: DELETE_BODY, confirmLabel: 'Remove' })
    if (ok) { impact(); onRemove?.() } else ref.current?.close()
  }

  const row = (
    <Press onPress={() => { if (w.opt) { tap(); onOpen() } }} disabled={!w.opt} accessibilityRole="button"
      accessibilityLabel={[w.name, meta, people, ...detail].filter(Boolean).join(', ')} style={[kit.row, st.row]}>
      {/* The row's own ink, as the kit's Row: the accent is for the + on this screen. */}
      <Icon name={w.icon} size={20} color={colors.inkDim} />
      <View style={st.main}>
        <T size={font.body} weight={600} numberOfLines={2}>{w.name}</T>
        {meta ? <T size={font.label} dim tabular>{meta}</T> : null}
        {/* A workout done together, or one the owner planned for this person. */}
        {people ? <T size={font.label} dim>{people}</T> : null}
        {detail.map((line: string, i: number) => (
          <T key={i} size={font.label} tabular color={colors.accent}>{line}</T>
        ))}
      </View>
      {w.opt ? <Icon name="ChevronRight" size={16} color={colors.inkFaint} /> : null}
    </Press>
  )

  if (!onRemove) return row

  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={() => (
        <Press onPress={remove} accessibilityRole="button" accessibilityLabel={DELETE_LABEL} style={st.swipeDel}>
          <Icon name="Trash2" size={18} color={colors.bg} />
          <T size={font.label} weight={600} color={colors.bg}>Remove</T>
        </Press>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  )
}

const st = StyleSheet.create({
  title: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  shared: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: TAP, marginTop: -space[2] },
  search: { marginBottom: space[3], justifyContent: 'center' },
  field: { paddingLeft: space[8] + space[2] },
  searchIcon: { position: 'absolute', left: space[3] },
  earlier: { marginTop: space[4] },
  filters: { marginBottom: space[2] },
  gradeCard: {
    backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card,
    paddingHorizontal: space[4], marginBottom: space[3],
  },
  dayNext: { marginTop: space[4] },
  dayHead: { marginBottom: space[1] },
  dayCard: { backgroundColor: colors.panel, borderRadius: radius.card, paddingHorizontal: space[3] },
  row: { backgroundColor: colors.panel, paddingVertical: space[3] },
  main: { flex: 1, minWidth: 0, gap: 2 },
  swipeDel: {
    width: 88, marginLeft: space[2], marginVertical: space[1], borderRadius: radius.control, backgroundColor: colors.vizCrit,
    alignItems: 'center', justifyContent: 'center', gap: space[1],
  },
})
