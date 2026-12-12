import React from 'react'
import { Screen } from '../../shell/Screen'
import { useApp } from '../../shell/AppData'
import { PlanGate } from './PlanGate'
import { ProgressView } from '../progress'

export default function ProgressScreen() {
  const { store, openLog } = useApp()
  return (
    <Screen>
      <PlanGate>{(plan) => <ProgressView plan={plan} entries={store.entries} onLog={() => openLog(null)} />}</PlanGate>
    </Screen>
  )
}
