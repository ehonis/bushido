import React, { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { colors, font, height, radius, space, TAP } from '../theme'
import { toneColor } from '../ui/Person'
import { rememberSide } from './sharedwith'
import { T } from '../ui/Text'
import { Chip, IconBtn, Press } from '../ui/kit'
import { Popover } from '../ui/Sheet'
import { BodyMap, musclesAcross } from '../lib/bodymap'
import { Icon } from '../lib/icons'
import { aiOffered } from '../lib/plannerapi.js'
import { currentMe } from '../lib/whoami.js'
import { pushError } from '../lib/toast'
import { trainingWeek, useFirstExercise } from '../lib/trainingday.js'
import { ExercisePicker } from './exercises'
import { openTimer } from './timer'

export function WeekStrip({ entries, value, onChange }: {
  entries: any[]; value: string; onChange: (date: string) => void
}) {
  return (
    <View style={s.week}>
      {trainingWeek(entries, value).map(d => {
        const ink = d.selected ? colors.onAccent : colors.ink
        return (
          <Press key={d.date} accessibilityLabel={d.label} accessibilityRole="button" haptic
            accessibilityState={{ selected: d.selected, disabled: d.disabled }} disabled={d.disabled}
            onPress={() => onChange(d.date)} style={[s.day, d.selected && s.selected]}>
            <T size={font.caption} color={d.selected ? ink : colors.inkDim}>{d.day}</T>
            <T size={font.title} weight={600} tabular color={ink}>{d.number}</T>
            <View style={s.marks}>
              {d.logged > 0 && <View style={[s.dot, { backgroundColor: d.selected ? ink : colors.accent }]} />}
              {d.planned > 0 && <View style={[s.dot, { borderWidth: 1, borderColor: ink }]} />}
            </View>
          </Press>
        )
      })}
    </View>
  )
}

export function WorkoutFocus({ focus, field, onOpen }: {
  focus: any; field: any; onOpen: (key: string) => void
}) {
  const { row, action, progress, keys, next, sides } = focus
  const muscles = musclesAcross(field, keys)
  return (
    <View style={s.focus}>
      <View style={s.head}>
        <View style={s.words}>
          <T size={font.screen} weight={600}>{row.name}</T>
          {row.meta ? <T size={font.label} tabular dim>{row.meta}</T> : null}
        </View>
        {muscles && <BodyMap {...muscles} size={48} />}
      </View>
      {progress?.total > 0 && progress.done > 0 && (
        <View style={s.track}>
          <View style={[s.selected, { height: '100%', width: `${100 * progress.done / progress.total}%` }]} />
        </View>
      )}
      {next ? <T size={font.body} weight={500}>{sides.length > 1 ? 'Your next exercise' : progress.done ? 'Next' : 'First'} · {next}</T> : null}
      {sides.length > 1 ? (
        <View style={s.sides}>
          {sides.map((side: { id: string | null; name: string; tone: number }) => (
            <Press key={side.id || 'me'} accessibilityRole="button" haptic
              style={[s.action, s.side, { backgroundColor: toneColor(side.tone) }]}
              onPress={() => { rememberSide(row.entry.id, side.id); onOpen(row.key) }}>
              <T weight={600} color={colors.onAccent} style={{ flexShrink: 1 }}>
                {side.id ? `${side.name}’s sets` : 'My sets'}
              </T>
              <Icon name="ChevronRight" size={16} color={colors.onAccent} />
            </Press>
          ))}
        </View>
      ) : (
        <Press accessibilityRole="button" style={[s.action, s.selected]} onPress={() => onOpen(row.key)}>
          <Icon name="Play" size={18} color={colors.onAccent} />
          <T weight={600} color={colors.onAccent}>{action}</T>
        </Press>
      )}
    </View>
  )
}

export function StartWorkout({ plan, entries, date, save, onOpen, onPlan, compact }: {
  plan: any; entries: any[]; date: string; save: (e: any) => void; onOpen: (id: string) => void
  onPlan: (() => void) | null; compact: boolean
}) {
  const me = currentMe()
  // Present the workout only after iOS has finished dismissing the picker.
  const [opening, setOpening] = useState<string | null>(null)
  const start = useFirstExercise({ plan, entries, date, me, save, onOpen: setOpening, onError: pushError })
  const dismissed = () => {
    if (!opening) return
    setOpening(null)
    onOpen(opening)
  }
  const partner: { id: string; name: string } | null = start.partner
  const ink = compact ? colors.ink : colors.onAccent
  return (
    <View style={s.actions}>
      {start.available && (
        <Press accessibilityRole="button" haptic disabled={Boolean(opening)} onPress={start.start}
          style={[s.action, !compact && s.lift]}>
          <Icon name="Dumbbell" size={compact ? 18 : 28} color={ink} />
          <View style={!compact && s.words}>
            <T size={compact ? font.label : font.screen} weight={600} color={ink}>Start lifting</T>
            {!compact && <T size={font.label} color={ink}>Pick your first exercise</T>}
          </View>
          {!compact && <Icon name="ChevronRight" size={24} color={ink} />}
        </Press>
      )}
      {onPlan && (
        <Press accessibilityRole="button" haptic onPress={onPlan} style={[s.action, !compact && { flexGrow: 2 }]}>
          <Icon name={aiOffered(me.features) ? 'Sparkles' : 'NotebookPen'} size={18} color={colors.inkDim} />
          <T size={font.label} weight={600}>Plan a workout</T>
        </Press>
      )}
      {!compact && (
        <Press accessibilityRole="button" haptic onPress={() => openTimer()} style={s.action}>
          <Icon name="Timer" size={18} color={colors.inkDim} />
          <T size={font.label} weight={600}>Timer</T>
        </Press>
      )}
      {(start.picking || opening) && (
        <Popover label="First exercise" visible={start.picking} onClose={start.close} onDismiss={dismissed}>
          <View style={s.pickerHead}>
            <T size={font.screen} weight={600} accessibilityRole="header">First exercise</T>
            <IconBtn icon="X" label="Close" onPress={start.close} />
          </View>
          {start.people.length > 0 && (
            <ScrollView horizontal keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={s.partners}>
              {start.people.map((person: { id: string; name: string }) => (
                <Chip key={person.id} label={`With ${person.name}`} on={partner?.id === person.id}
                  icon={partner?.id === person.id ? 'Check' : 'UserPlus'} onPress={() => start.toggle(person)} />
              ))}
            </ScrollView>
          )}
          <ExercisePicker field={start.field} entries={entries} onPick={start.pick} />
        </Popover>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  week: { flexDirection: 'row', marginBottom: space[4] },
  day: { flex: 1, alignItems: 'center', gap: space[1], paddingVertical: space[2], borderRadius: radius.control },
  selected: { backgroundColor: colors.accent },
  marks: { flexDirection: 'row', height: space[1], gap: space[1] },
  dot: { width: space[1], height: space[1], borderRadius: radius.pill },
  focus: {
    backgroundColor: colors.panel, borderRadius: radius.sheet, gap: space[3], padding: space[4],
    borderWidth: 1, borderColor: colors.lineStrong, marginBottom: space[3],
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  words: { flex: 1, gap: space[1] },
  track: { height: space[1], borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.panel3 },
  sides: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  side: { flexBasis: 118 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[4] },
  action: {
    flexDirection: 'row', flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: space[2],
    paddingHorizontal: space[2], minHeight: height.control, borderRadius: radius.control, backgroundColor: colors.panel2,
  },
  lift: {
    width: '100%', padding: space[4], paddingHorizontal: space[4], gap: space[4],
    borderRadius: radius.card, backgroundColor: colors.accent,
  },
  pickerHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingTop: space[3], paddingLeft: space[4], paddingRight: space[2],
  },
  partners: { gap: space[2], paddingHorizontal: space[4], minHeight: TAP, alignItems: 'center' },
})
