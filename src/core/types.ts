export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type PickupSlot = { id: string; label: string; householdLimit: number; bagLimit: number }
export type PickupHousehold = { id: string; name: string; crop: string; member: string; bags: number; demand: number }
export type SnapshotHousehold = PickupHousehold
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result; households?: SnapshotHousehold[] }
export type Handoff = { runId: string; at: string; note: string }
export type PickupStatus = 'tentative' | 'confirmed' | 'picked' | 'cancelled'
export type PickupAppointment = { householdId: string; slotId: string; status: PickupStatus; at: string; pickedAt?: string; filled?: boolean }
export type PickupPlan = {
  runId: string
  createdAt: string
  updatedAt: string
  slots: PickupSlot[]
  households: PickupHousehold[]
  availability: Record<string, string[]>
  appointments: PickupAppointment[]
  queueOrder: string[]
  pendingFills: string[]
}
export type PickupResult = { error: string; note: string }

export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; plans: PickupPlan[]; role: Role }
