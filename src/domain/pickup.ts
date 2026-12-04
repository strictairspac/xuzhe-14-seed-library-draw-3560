import type {
  PickupAppointment,
  PickupHousehold,
  PickupPlan,
  PickupSlot,
} from '../core/types'

const ACTIVE = new Set<PickupAppointment['status']>(['tentative', 'confirmed', 'picked'])

const nowIso = () => new Date().toISOString()

export function isActive(appointment: PickupAppointment) {
  return ACTIVE.has(appointment.status)
}

export function activeForHousehold(plan: PickupPlan, householdId: string) {
  return plan.appointments.find(appointment => appointment.householdId === householdId && isActive(appointment))
}

export function appointmentFor(plan: PickupPlan, householdId: string) {
  return plan.appointments.find(appointment => appointment.householdId === householdId && appointment.status !== 'cancelled')
}

export function householdOf(plan: PickupPlan, householdId: string) {
  return plan.households.find(household => household.id === householdId)
}

export function activeAppointments(plan: PickupPlan, slotId: string) {
  return plan.appointments.filter(appointment => appointment.slotId === slotId && isActive(appointment))
}

export function slotUsage(plan: PickupPlan, slotId: string) {
  const rows = activeAppointments(plan, slotId)
  return {
    households: rows.length,
    bags: rows.reduce((sum, appointment) => sum + (householdOf(plan, appointment.householdId)?.bags ?? 0), 0),
  }
}

export function slotLockedUsage(plan: PickupPlan, slotId: string) {
  const rows = plan.appointments.filter(appointment =>
    appointment.slotId === slotId && (appointment.status === 'confirmed' || appointment.status === 'picked'))
  return {
    households: rows.length,
    bags: rows.reduce((sum, appointment) => sum + (householdOf(plan, appointment.householdId)?.bags ?? 0), 0),
  }
}

export function dispatchable(plan: PickupPlan) {
  return plan.appointments
    .filter(appointment => appointment.status === 'confirmed')
    .map(appointment => ({ appointment, household: householdOf(plan, appointment.householdId) }))
}

type Capacity = { households: number; bags: number }

/** Remaining capacity after appointments that may never be moved. */
function lockedCapacity(plan: PickupPlan) {
  const capacity = new Map<string, Capacity>()
  for (const slot of plan.slots) {
    const used = slotLockedUsage(plan, slot.id)
    capacity.set(slot.id, { households: slot.householdLimit - used.households, bags: slot.bagLimit - used.bags })
  }
  return capacity
}

/** Remaining capacity counting every active appointment. */
function filledCapacity(plan: PickupPlan) {
  const capacity = new Map<string, Capacity>()
  for (const slot of plan.slots) {
    const used = slotUsage(plan, slot.id)
    capacity.set(slot.id, { households: slot.householdLimit - used.households, bags: slot.bagLimit - used.bags })
  }
  return capacity
}

function lockedAppointments(plan: PickupPlan) {
  return plan.appointments.filter(appointment =>
    (appointment.status === 'confirmed' || appointment.status === 'picked') && plan.slots.some(slot => slot.id === appointment.slotId))
}

type Candidate = {
  household: PickupHousehold
  prior: string | null
  options: string[]
}

type Solution = { count: number; slots: (string | null)[] }

function candidateOptions(plan: PickupPlan, household: PickupHousehold, prior: string | null) {
  const allowed = new Set(plan.availability[household.id] ?? [])
  const options: string[] = []
  if (prior && plan.slots.some(slot => slot.id === prior) && allowed.has(prior)) options.push(prior)
  for (const slot of plan.slots) {
    if (slot.id !== prior && allowed.has(slot.id)) options.push(slot.id)
  }
  return options
}

/**
 * Maximise the number of households placed next to the locked (confirmed /
 * picked) appointments. Ties favour households that have waited in the queue
 * longest, then cause the fewest changes to previously tentative times.
 */
function solve(plan: PickupPlan, candidates: Candidate[], queue: string[]) {
  const capacity = lockedCapacity(plan)
  const n = candidates.length
  let best: Solution | null = null
  let bestCount = -1
  let budget = 1200000
  let aborted = false

  const indexById = new Map<string, number>()
  candidates.forEach((candidate, index) => indexById.set(candidate.household.id, index))

  const placements = (slots: (string | null)[]) => queue.map(id => {
    const index = indexById.get(id)
    return index !== undefined && slots[index] !== null ? 1 : 0
  })

  const changes = (slots: (string | null)[]) => candidates.reduce((sum, candidate, index) => {
    if (candidate.prior === null) return sum
    return sum + (slots[index] !== candidate.prior ? 1 : 0)
  }, 0)

  const better = (slots: (string | null)[], count: number) => {
    if (!best) return true
    if (count !== best.count) return count > best.count
    const next = placements(slots)
    const prev = placements(best.slots)
    for (let index = 0; index < next.length; index += 1) {
      if (next[index] !== prev[index]) return next[index] > prev[index]
    }
    return changes(slots) < changes(best.slots)
  }

  // Greedy seed establishes a strong lower bound so the branch-and-bound prunes early.
  const seedSlots: (string | null)[] = new Array(n).fill(null)
  const seedCapacity = lockedCapacity(plan)
  for (let index = 0; index < n; index += 1) {
    const candidate = candidates[index]
    const bags = candidate.household.bags
    for (const slotId of candidate.options) {
      const remaining = seedCapacity.get(slotId)
      if (!remaining || remaining.households < 1 || remaining.bags < bags) continue
      remaining.households -= 1
      remaining.bags -= bags
      seedSlots[index] = slotId
      break
    }
  }
  const seedCount = seedSlots.filter(Boolean).length
  best = { count: seedCount, slots: seedSlots }
  bestCount = seedCount

  const slots: (string | null)[] = new Array(n).fill(null)

  const walk = (index: number, count: number) => {
    if (aborted) return
    budget -= 1
    if (budget <= 0) { aborted = true; return }
    // Nobody after this point can add more than one household each.
    if (count + (n - index) < bestCount) return
    if (index === n) {
      if (count >= bestCount && better(slots, count)) {
        best = { count, slots: [...slots] }
        bestCount = Math.max(bestCount, count)
      }
      return
    }
    const candidate = candidates[index]
    const bags = candidate.household.bags
    for (const slotId of candidate.options) {
      const remaining = capacity.get(slotId)
      if (!remaining || remaining.households < 1 || remaining.bags < bags) continue
      remaining.households -= 1
      remaining.bags -= bags
      slots[index] = slotId
      walk(index + 1, count + 1)
      remaining.households += 1
      remaining.bags += bags
    }
    slots[index] = null
    walk(index + 1, count)
    slots[index] = null
  }
  walk(0, 0)

  const chosen = best as Solution
  return { slots: chosen.slots, aborted }
}

function resolveQueue(candidates: Candidate[], chosen: (string | null)[], previous: string[]) {
  const unplaced = candidates.filter((_, index) => chosen[index] === null).map(candidate => candidate.household.id)
  const queue: string[] = []
  for (const id of previous) {
    if (unplaced.includes(id) && !queue.includes(id)) queue.push(id)
  }
  for (const id of unplaced) {
    if (!queue.includes(id)) queue.push(id)
  }
  return queue
}

/**
 * Give free seats in the named slots to the earliest waitlisted household that
 * reports availability and whose whole bag count fits. Households that already
 * hold a valid appointment are never placed twice.
 */
export function fillQueuedSeats(plan: PickupPlan, slotIds: string[], excluded: string[] = []): PickupPlan {
  const capacity = filledCapacity(plan)
  const queue = [...plan.queueOrder]
  const appointments = [...plan.appointments]
  const pending = new Set(plan.pendingFills)
  const blocked = new Set(excluded)
  for (const slotId of slotIds) {
    const remaining = capacity.get(slotId)
    if (!remaining) continue
    let placed = true
    while (placed && remaining.households > 0) {
      placed = false
      for (let index = 0; index < queue.length; index += 1) {
        const householdId = queue[index]
        const household = householdOf(plan, householdId)
        if (!household || plan.slots.every(slot => slot.id !== slotId)) { queue.splice(index, 1); index -= 1; continue }
        if (blocked.has(householdId)) continue
        if (appointments.some(row => row.householdId === householdId && isActive(row))) { queue.splice(index, 1); index -= 1; continue }
        if (!(plan.availability[householdId] ?? []).includes(slotId)) continue
        if (remaining.bags < household.bags) continue
        appointments.push({ householdId, slotId, status: 'tentative', at: nowIso() })
        queue.splice(index, 1)
        remaining.households -= 1
        remaining.bags -= household.bags
        placed = true
        break
      }
    }
    if (remaining.households > 0) pending.add(slotId)
    else pending.delete(slotId)
  }
  return { ...plan, appointments, queueOrder: queue, pendingFills: [...pending], updatedAt: nowIso() }
}

function retryPending(plan: PickupPlan): PickupPlan {
  const stale = plan.pendingFills.filter(slotId => plan.slots.some(slot => slot.id === slotId))
  if (!stale.length) return plan
  return fillQueuedSeats(plan, stale)
}

/** Recompute tentative assignments; confirmed / picked times never move. */
export function schedulePlan(plan: PickupPlan): PickupPlan {
  const locked = lockedAppointments(plan)
  const priorTimes = new Map<string, { slotId: string; at: string }>()
  const priorSlots = new Map<string, string>()
  for (const appointment of plan.appointments) {
    if (appointment.status !== 'tentative' || !isActive(appointment)) continue
    priorSlots.set(appointment.householdId, appointment.slotId)
    priorTimes.set(appointment.householdId, appointment)
  }
  const candidates: Candidate[] = plan.households
    .filter(household => !locked.some(appointment => appointment.householdId === household.id))
    .map(household => ({
      household,
      prior: priorSlots.get(household.id) ?? null,
      options: candidateOptions(plan, household, priorSlots.get(household.id) ?? null),
    }))

  const sorted = candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => a.candidate.household.bags - b.candidate.household.bags || a.index - b.index)
    .map(entry => entry.candidate)
  const { slots } = solve(plan, sorted, plan.queueOrder)

  const appointments: PickupAppointment[] = [...locked]
  sorted.forEach((candidate, index) => {
    const slotId = slots[index]
    if (!slotId) return
    const previous = priorTimes.get(candidate.household.id)
    appointments.push({
      householdId: candidate.household.id,
      slotId,
      status: 'tentative',
      at: previous && previous.slotId === slotId ? previous.at : nowIso(),
    })
  })
  const scheduled: PickupPlan = {
    ...plan,
    appointments,
    queueOrder: resolveQueue(sorted, slots, plan.queueOrder),
    pendingFills: plan.pendingFills.filter(slotId => plan.slots.some(slot => slot.id === slotId)),
    updatedAt: nowIso(),
  }
  return retryPending(scheduled)
}

export function defaultSlots(households: PickupHousehold[]): PickupSlot[] {
  const total = households.reduce((sum, household) => sum + household.bags, 0)
  const maxBags = households.reduce((max, household) => Math.max(max, household.bags), 1)
  const householdLimit = Math.max(2, Math.ceil(households.length / 3))
  const bagLimit = Math.max(maxBags, Math.ceil(total / 3))
  return [
    { id: 'slot-1', label: '09:00–10:00', householdLimit, bagLimit },
    { id: 'slot-2', label: '10:00–11:00', householdLimit, bagLimit },
    { id: 'slot-3', label: '11:00–12:00', householdLimit, bagLimit },
  ]
}

export function createPlan(runId: string, households: PickupHousehold[]): PickupPlan {
  const at = nowIso()
  const slots = defaultSlots(households)
  const availability: Record<string, string[]> = {}
  // Everyone is presumed available until a reported period is unticked.
  for (const household of households) availability[household.id] = slots.map(slot => slot.id)
  const plan: PickupPlan = {
    runId,
    createdAt: at,
    updatedAt: at,
    slots,
    households,
    availability,
    appointments: [],
    queueOrder: households.map(household => household.id),
    pendingFills: [],
  }
  return schedulePlan(plan)
}

export function setAvailability(plan: PickupPlan, householdId: string, slotIds: string[]): PickupPlan {
  return { ...plan, availability: { ...plan.availability, [householdId]: slotIds }, updatedAt: nowIso() }
}

export function updateSlots(plan: PickupPlan, slots: PickupSlot[]): PickupPlan | string {
  for (const slot of slots) {
    const error = validateSlot(slot, plan)
    if (error) return error
  }
  return { ...plan, slots, availability: reconcileAvailability(plan, slots), updatedAt: nowIso() }
}

function reconcileAvailability(plan: PickupPlan, slots: PickupSlot[]) {
  const ids = new Set(slots.map(slot => slot.id))
  const availability: Record<string, string[]> = {}
  for (const household of plan.households) {
    const reported = plan.availability[household.id] ?? []
    availability[household.id] = reported.filter(id => ids.has(id))
  }
  return availability
}

export function addSlot(plan: PickupPlan): PickupPlan {
  const used = new Set(plan.slots.map(slot => slot.id))
  let index = plan.slots.length + 1
  while (used.has('slot-' + index)) index += 1
  const households = plan.households.length
  const total = plan.households.reduce((sum, household) => sum + household.bags, 0)
  const slot: PickupSlot = {
    id: 'slot-' + index,
    label: '时段 ' + index,
    householdLimit: Math.max(1, Math.ceil(households / 3)),
    bagLimit: Math.max(1, Math.ceil(total / 3)),
  }
  // A brand-new period has not been reported by anyone yet.
  return { ...plan, slots: [...plan.slots, slot], updatedAt: nowIso() }
}

export function removeSlot(plan: PickupPlan, slotId: string): PickupPlan | string {
  const usage = slotUsage(plan, slotId)
  if (usage.households > 0) return '这个时段还有有效预约，不能删除。'
  const slots = plan.slots.filter(slot => slot.id !== slotId)
  return {
    ...plan,
    slots,
    availability: reconcileAvailability(plan, slots),
    appointments: plan.appointments.filter(appointment => appointment.slotId !== slotId),
    pendingFills: plan.pendingFills.filter(id => id !== slotId),
    updatedAt: nowIso(),
  }
}

export function confirmPlanAppointment(plan: PickupPlan, householdId: string): PickupPlan | string {
  const appointment = activeForHousehold(plan, householdId)
  if (!appointment) return '这户还没有排到时段。'
  if (appointment.status === 'picked') return '这户已经核销领完。'
  if (appointment.status === 'confirmed') return plan
  return {
    ...plan,
    appointments: plan.appointments.map(row => row.householdId === householdId && isActive(row) ? { ...row, status: 'confirmed' } : row),
    updatedAt: nowIso(),
  }
}

/** Void the appointment immediately, then refill that period from the queue. */
export function cancelPlanAppointment(plan: PickupPlan, householdId: string): PickupPlan | string {
  const appointment = activeForHousehold(plan, householdId)
  if (!appointment) return '这户没有可取消的预约。'
  if (appointment.status === 'picked') return '已核销领完的预约不能取消。'
  const slotId = appointment.slotId
  const appointments = plan.appointments.filter(row => !(row.householdId === householdId && isActive(row)))
  const queueOrder = [...plan.queueOrder.filter(id => id !== householdId), householdId]
  const pendingFills = [...new Set([...plan.pendingFills, slotId])]
  const cancelled: PickupPlan = { ...plan, appointments, queueOrder, pendingFills, updatedAt: nowIso() }
  return fillQueuedSeats(cancelled, [slotId], [householdId])
}

/** Dispatcher hands over bags only at a confirmed time of a valid appointment. */
export function pickPlanAppointment(plan: PickupPlan, householdId: string): PickupPlan | string {
  const appointment = activeForHousehold(plan, householdId)
  if (!appointment) return '这户没有预约记录。'
  if (appointment.status !== 'confirmed') return '交接员只能在已确认的时段发袋。'
  return {
    ...plan,
    appointments: plan.appointments.map(row => row.householdId === householdId && isActive(row)
      ? { ...row, status: 'picked', pickedAt: nowIso() }
      : row),
    updatedAt: nowIso(),
  }
}

export function retryPlanFills(plan: PickupPlan): PickupPlan {
  return retryPending(plan)
}

export function validateSlot(slot: PickupSlot, plan: PickupPlan) {
  if (!slot.label.trim()) return '请填写时段名称。'
  if (!Number.isFinite(slot.householdLimit) || slot.householdLimit < 1) return '每段户数上限至少为 1。'
  if (!Number.isFinite(slot.bagLimit) || slot.bagLimit < 1) return '每段袋数上限至少为 1。'
  const locked = slotLockedUsage(plan, slot.id)
  if (locked.households > slot.householdLimit) return '已确认预约已超出这个时段的户数上限。'
  if (locked.bags > slot.bagLimit) return '已确认预约已超出这个时段的袋数上限。'
  return ''
}
