import type { Handoff, PickupPlan, Snapshot } from './types'
import { meta } from './workspace'

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  const text = JSON.stringify({ workspace: meta.title, run, handoff: handoff ?? null }, null, 2)
  download(text, meta.slug + '-' + run.id.slice(0, 8) + '.json')
}

export function exportPickup(plan: PickupPlan, run?: Snapshot, handoff?: Handoff) {
  const text = JSON.stringify({ workspace: meta.title, plan, run: run ?? null, handoff: handoff ?? null }, null, 2)
  download(text, meta.slug + '-pickup-' + plan.runId.slice(0, 8) + '.json')
}
