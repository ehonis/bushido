/* app/src/progress.jsx. A movement opens the latest sessions for it. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { colors, font, space } from '../theme'
import { T } from '../ui/Text'
import { Btn, Card, Chip, Divider, Empty, H2, Press, Row, Segmented, s as kit } from '../ui/kit'
import { Fold } from '../ui/Fold'
import { showMenu } from '../ui/menu'
import { Icon } from '../lib/icons'
import { LineChart, BarChart, Pyramid, SERIES } from '../lib/viz'
import { RANGES, useProgressFeed } from '../lib/feed.js'
import { ChipRow, ScreenTitle, SubFilter, SubChip, subFilterLabel } from './filters'
import { Explain } from './blurb'

const rangeKey = (weeks: number | null) => (weeks == null ? 'all' : String(weeks))

export function ProgressView({ plan, entries, initialScope, onLog }: any) {
  const {
    scope, set, clear, pickActivity, within, showCats, showBands, pickLabel,
    options, resolved, groups, totals, lifts, liftTitle, bw, time, extra, narrowed, narrowedTo, loggedAny,
  } = useProgressFeed(plan, entries, initialScope)

  if (!loggedAny) {
    return (
      <Empty icon="Gauge">
        <T size={font.body} dim align="center">Nothing logged yet</T>
        <Explain><T size={font.label} dim align="center">Log a workout and your weeks show up here.</T></Explain>
        {onLog && <Btn title="Log a workout" onPress={onLog} />}
      </Empty>
    )
  }

  return (
    <>
      <ScreenTitle>Progress</ScreenTitle>
      <Card>
        {narrowed ? (
          <View style={st.scope}>
            <T size={font.body} weight={600} numberOfLines={1} style={{ flex: 1 }}>{narrowedTo}</T>
            <Btn kind="quiet" small icon="X" title="Clear" onPress={clear} />
          </View>
        ) : null}
        <View style={st.nums}>
          <View style={st.num}>
            <T size={font.stat} weight={600} tabular>{String(totals.sessions)}</T>
            <T size={font.label} dim>{totals.sessions === 1 ? 'Workout' : 'Workouts'}</T>
          </View>
          <View style={st.num}>
            <T size={font.stat} weight={600} tabular>
              {time.value}<T size={font.body} dim>{` ${time.unit}`}</T>
            </T>
            <T size={font.label} dim>Time</T>
          </View>
        </View>
        {totals.sessions > 0 ? <T size={font.label} dim style={{ marginTop: space[2] }}>{extra}</T> : null}
        <Segmented
          style={st.seg}
          value={rangeKey(scope.weeks)}
          onChange={(v) => set({ weeks: RANGES.find(r => rangeKey(r.weeks) === v)!.weeks })}
          options={RANGES.map(r => ({ value: rangeKey(r.weeks), label: r.label }))}
        />
      </Card>

      {options.activities.length > 1 && (
        <ChipRow style={st.cats}>
          {/* "All" is lit only when nothing is narrowed. */}
          <Chip small label="All" on={!narrowed} onPress={clear} />
          {options.activities.map((o: any) => (
            <Chip key={o.value} small label={o.label} on={scope.activity === o.value}
              onPress={() => pickActivity(o.value)} />
          ))}
        </ChipRow>
      )}

      {showCats && (
        <SubFilter label={subFilterLabel(options.activities.find((a: any) => a.value === within)?.label)}>
          {options.categories.map((o: any) => (
            <SubChip key={o.value} label={o.label} on={scope.category === o.value}
              onPress={() => set({ category: scope.category === o.value ? null : o.value, session: null, exercise: null })} />
          ))}
        </SubFilter>
      )}

      <Fold summary={pickLabel} style={st.picks}>
        <ScopePick label="Workout" options={options.sessions} value={scope.session}
          onPick={(v: any) => set({ session: v, exercise: null })} all="Any workout" />
        {showBands && (
          <>
            <Divider />
            <ScopePick label="Grade" options={options.bands} value={scope.band}
              onPick={(v: any) => set({ band: v })} all="Any grade" />
          </>
        )}
        {options.exercises.length > 0 && (
          <>
            <Divider />
            <ScopePick label="Exercise" options={options.exercises} value={scope.exercise}
              onPick={(v: any) => set({ exercise: v })} all="Any exercise" />
          </>
        )}
      </Fold>

      {lifts.length > 0 && (
        <Card style={st.lifts}>
          <View style={st.liftTitle}>
            <T weight={600} accessibilityRole="header">{liftTitle}</T>
            {scope.exercise && (
              <Btn kind="quiet" small icon="ChevronLeft" title="Exercises" onPress={() => set({ exercise: null })} />
            )}
          </View>
          {lifts.map((lift, i) => (
            <React.Fragment key={lift.id}>
              {i > 0 && <Divider />}
              {scope.exercise ? (
                <View style={kit.row}>
                  <T size={font.label} dim>{lift.date}</T>
                  <View style={st.liftMain}>
                    {lift.sets.map((line: string, j: number) => <T key={j} weight={500} tabular align="right">{line}</T>)}
                  </View>
                </View>
              ) : (
                <Press haptic accessibilityRole="button" style={kit.row} onPress={() => set({ exercise: lift.key })}>
                  <View style={st.liftMain}>
                    <T weight={500}>{lift.name}</T>
                    <T size={font.label} dim tabular numberOfLines={1}>{lift.sets.join(' · ')}</T>
                  </View>
                  <T size={font.label} tabular color={colors.accent}>{lift.count === 1 ? lift.date : `${lift.count} workouts`}</T>
                  <Icon name="ChevronRight" size={16} color={colors.inkFaint} />
                </Press>
              )}
            </React.Fragment>
          ))}
        </Card>
      )}

      {resolved.isEmpty ? (
        <Empty>
          <T size={font.body} dim align="center">{narrowed ? 'Nothing logged for that' : 'Nothing logged in these weeks'}</T>
          {narrowed
            ? <Btn kind="secondary" title="Show everything" onPress={clear} />
            : <Btn kind="secondary" title="Show all time" onPress={() => set({ weeks: null })} />}
        </Empty>
      ) : (
        groups.map((g: any, i: number) => (
          <ChartGroup key={`${g.name}-${i === 0}`} title={g.name} open={i === 0}>
            {g.metrics.map((m: any, i: number) => (
              <View key={m.key} style={i > 0 ? st.metricNext : null}>
                {/* One series per chart, so one colour: a colour that changed from
                    chart to chart would claim a difference that is not there. */}
                {m.kind === 'pyramid'
                  ? <Pyramid rows={m.points} label={m.label} help={m.help} color={SERIES[0]} />
                  : m.kind === 'bar'
                  ? <BarChart bars={m.points} label={m.label} help={m.help} unit={m.unit || ''}
                      refLine={m.ref} refLabel={m.refLabel} color={SERIES[0]} />
                  : <LineChart points={m.points} label={m.label} help={m.help} unit={m.unit || ''}
                      fmtY={m.fmtY} noisePct={m.noisePct} color={SERIES[0]} />}
              </View>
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

function ChartGroup({ title, open = false, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <Card style={st.charts}>
      <Fold summary={<H2>{title}</H2>} open={open}>
        <View style={st.chartBody}>{children}</View>
      </Fold>
    </Card>
  )
}

function ScopePick({ label, options, value, onPick, all }: any) {
  if (!options?.length) return null
  const cur = options.find((o: any) => o.value === value)
  const open = () => showMenu([
    { label: all, onPress: () => onPick(null) },
    ...options.map((o: any) => ({ label: o.label, onPress: () => onPick(o.value) })),
  ], { title: label })
  return <Row label={label} value={cur ? cur.label : all} onPress={open} />
}

const st = StyleSheet.create({
  scope: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: -space[2], marginRight: -space[3], marginBottom: space[2] },
  nums: { flexDirection: 'row', gap: space[4] },
  num: { flex: 1, minWidth: 0, gap: 2 },
  seg: { marginTop: space[4], marginBottom: 0 },
  cats: { marginBottom: space[3] },
  picks: { marginBottom: space[3] },
  liftTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  lifts: { paddingBottom: space[1] },
  liftMain: { flex: 1, gap: 2 },
  charts: { paddingVertical: space[1] },
  chartBody: { paddingVertical: space[3] },
  metricNext: { marginTop: space[6], paddingTop: space[4], borderTopWidth: 1, borderTopColor: colors.line },
})
