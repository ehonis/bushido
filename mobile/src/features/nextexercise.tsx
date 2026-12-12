import React from 'react'
import { StyleSheet, View } from 'react-native'
import type { useNextExercise } from '../lib/nextexercise.js'
import { colors, font, space } from '../theme'
import { T } from '../ui/Text'
import { Btn, IconBtn } from '../ui/kit'

type Props = {
  suggestion: ReturnType<typeof useNextExercise>
  onAdd: (key: string) => void
}

export function NextExercise({ suggestion, onAdd }: Props) {
  if (!suggestion) return null
  const { ask, dismiss, pick, busy, error } = suggestion
  if (!busy && !pick && !error) {
    return <Btn kind="quiet" icon="Sparkles" title="Suggest next exercise" onPress={ask} />
  }

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <T accessibilityLiveRegion="polite" weight={pick ? 600 : 400} size={pick ? font.title : font.label}
          dim={!pick} style={{ flex: 1 }}>
          {busy ? 'Choosing an exercise…' : error || pick.name}
        </T>
        <IconBtn icon="X" label={busy ? 'Cancel suggestion' : 'Dismiss suggestion'} onPress={dismiss} />
      </View>
      {pick ? <T dim size={font.label}>{pick.why}</T> : null}
      {!busy ? (
        <View style={styles.actions}>
          {pick ? <Btn icon="Plus" title="Add exercise" onPress={() => { dismiss(); onAdd(pick.key) }} /> : null}
          <Btn kind="quiet" icon="RotateCw" title={pick ? 'Another' : 'Try again'} onPress={ask} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.lineStrong, paddingTop: space[2] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[3] },
})
