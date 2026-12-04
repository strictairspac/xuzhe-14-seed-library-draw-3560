import { useEffect, useState } from 'react'
import type { PickupPlan, PickupSlot, Snapshot } from '../core/types'
import { exportPickup } from '../core/exports'
import { rowTime } from '../core/workspace'
import { Button, StatusPill } from '../library'
import { useWorkspace, workspace } from '../store'
import {
  activeForHousehold,
  cancelPlanAppointment,
  confirmPlanAppointment,
  householdOf,
  isActive,
  pickPlanAppointment,
  removeSlot,
  retryPlanFills,
  schedulePlan,
  setAvailability,
  slotLockedUsage,
  slotUsage,
  updateSlots,
  addSlot,
} from '../domain/pickup'

type Props = { run: Snapshot; plan?: PickupPlan; signed: boolean; editable: boolean }

const STATUS = {
  tentative: { label: '暂排', tone: 'neutral' as const },
  confirmed: { label: '已确认', tone: 'good' as const },
  picked: { label: '已核销', tone: 'good' as const },
}

export default function PickupBoard({ run, plan, signed, editable }: Props) {
  const { handoffs } = useWorkspace()
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<PickupSlot[]>(() => plan ? plan.slots.map(slot => ({ ...slot })) : [])

  useEffect(() => {
    setDraft(plan ? plan.slots.map(slot => ({ ...slot })) : [])
    // Re-entering a board with interrupted refills retries once; retryPlanFills is idempotent.
    if (plan && editable && plan.pendingFills.length) {
      const retried = retryPlanFills(plan)
      if (JSON.stringify(retried.appointments) !== JSON.stringify(plan.appointments)) {
        const message = workspace.savePlan(retried)
        if (message) setError(message)
      }
    }
  }, [plan?.runId, plan?.updatedAt])

  function apply(next: PickupPlan | string) {
    if (typeof next === 'string') { setError(next); return }
    setError(workspace.savePlan(next))
  }

  function editSlot(id: string, patch: Partial<PickupSlot>) {
    setDraft(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row))
  }

  function commitSlots() {
    if (!plan) return
    if (!draft.length) { setError('至少保留一个领袋时段。'); return }
    const next = updateSlots(plan, draft)
    if (typeof next === 'string') { setError(next); return }
    apply(schedulePlan(next))
  }

  function toggleAvailability(householdId: string, slotId: string) {
    if (!plan) return
    const current = plan.availability[householdId] ?? []
    const ids = current.includes(slotId) ? current.filter(id => id !== slotId) : [...current, slotId]
    apply(schedulePlan(setAvailability(plan, householdId, ids)))
  }

  function create() {
    setError('')
    if (!handoffs.some(row => row.runId === run.id)) { setError('请先由复核员签发分袋单，再约领袋时间。'); return }
    setError(workspace.createPlan(run.id))
  }

  if (!signed) {
    return <section className="panel pickup-board">
      <div className="actions pickup-title"><h2>领袋时段</h2><StatusPill tone="warn">待签发</StatusPill></div>
      <p>先由复核员签发这份分袋单，才能按已签清单约领袋时间。</p>
    </section>
  }

  if (!plan) {
    return <section className="panel pickup-board">
      <div className="actions pickup-title"><h2>领袋时段</h2><StatusPill tone="neutral">未排</StatusPill></div>
      <p>按这份已签分袋单生成领袋时段。每户一次领完全部分袋，每段有户数和袋数上限，放不下的户进入候补队列。</p>
      <div className="actions action-row">
        <Button primary disabled={!editable} onClick={create}>按已签分袋单生成时段</Button>
        {!editable && <p className="muted">请切换到录入员或复核员排时段。</p>}
      </div>
      {error && <p className="feedback" role="alert">{error}</p>}
    </section>
  }

  const scheduled = plan.appointments.filter(isActive)
  const confirmed = scheduled.filter(row => row.status === 'confirmed').length
  const picked = scheduled.filter(row => row.status === 'picked').length
  const queued = plan.queueOrder.filter(id => !scheduled.some(row => row.householdId === id))
  const totalBags = scheduled.reduce((sum, row) => sum + (householdOf(plan, row.householdId)?.bags ?? 0), 0)
  const signoff = handoffs.find(row => row.runId === run.id)
  const conflicts = plan.appointments.filter(row =>
    (row.status === 'confirmed' || row.status === 'picked') &&
    !(plan.availability[row.householdId] ?? []).includes(row.slotId))

  return <section className="panel pickup-board">
    <div className="actions pickup-title"><h2>领袋时段</h2>
      <StatusPill tone={queued.length ? 'warn' : 'good'}>{queued.length ? `${queued.length} 户候补` : '全部排入'}</StatusPill>
      <Button onClick={() => exportPickup(plan, run, signoff)}>导出分袋单</Button>
    </div>
    <dl className="metrics pickup-metrics">
      <div className="metric"><dt>已排住户</dt><dd><strong>{scheduled.length}</strong><small>{totalBags} 袋</small></dd></div>
      <div className="metric"><dt>已确认时段</dt><dd><strong>{confirmed}</strong><small>交接时不挪动</small></dd></div>
      <div className="metric"><dt>已核销领完</dt><dd><strong>{picked}</strong><small>不再发袋</small></dd></div>
      <div className="metric"><dt>候补队列</dt><dd><strong>{queued.length}</strong><small>先来先补</small></dd></div>
    </dl>
    {conflicts.length > 0 && <p className="feedback" role="status">
      {conflicts.map(row => `${householdOf(plan, row.householdId)?.name}(${plan.slots.find(slot => slot.id === row.slotId)?.label ?? row.slotId})`).join('、')} 已确认，但当前可来清单不含该时段。已确认时间不会自动挪动，请核实后取消并重新排。
    </p>}

    <h3 className="pickup-sub">时段容量</h3>
    <div className="table-scroll"><table aria-label="领袋时段容量">
      <thead><tr><th scope="col">时段</th><th scope="col">户数上限</th><th scope="col">袋数上限</th><th scope="col">已确认</th><th scope="col">全部占用</th><th scope="col">操作</th></tr></thead>
      <tbody>{draft.map(slot => {
        const locked = slotLockedUsage(plan, slot.id)
        const usage = slotUsage(plan, slot.id)
        const overflowing = usage.households > slot.householdLimit || usage.bags > slot.bagLimit
        return <tr key={slot.id}>
          <td><input aria-label={slot.id + ' 时段名称'} value={slot.label} disabled={!editable}
            onChange={event => editSlot(slot.id, { label: event.target.value })} /></td>
          <td><input aria-label={slot.id + ' 户数上限'} type="number" min={1} value={slot.householdLimit} disabled={!editable}
            onChange={event => editSlot(slot.id, { householdLimit: Math.max(1, Math.floor(Number(event.target.value) || 0)) })} /></td>
          <td><input aria-label={slot.id + ' 袋数上限'} type="number" min={1} value={slot.bagLimit} disabled={!editable}
            onChange={event => editSlot(slot.id, { bagLimit: Math.max(1, Math.floor(Number(event.target.value) || 0)) })} /></td>
          <td>{locked.households} 户 · {locked.bags} 袋</td>
          <td>{usage.households} 户 · {usage.bags} 袋{overflowing ? '（超出）' : ''}</td>
          <td>{editable && <Button className="small-button" disabled={usage.households > 0}
            onClick={() => { const next = removeSlot(plan, slot.id); if (typeof next === 'string') setError(next); else apply(schedulePlan(next)) }}>删除</Button>}</td>
        </tr>
      })}</tbody>
    </table></div>
    {editable && <div className="actions action-row">
      <Button onClick={() => apply(schedulePlan(addSlot(plan)))}>新增时段</Button>
      <Button primary onClick={commitSlots}>应用时段设置</Button>
    </div>}

    <h3 className="pickup-sub">各户可来时段与预约</h3>
    <p className="muted">勾选各户报来的可来时段；一户的所有种袋在同一时段一次领完。已确认的时间不会被挪动。</p>
    <div className="table-scroll"><table aria-label="各户领袋预约" className="pickup-table">
      <thead><tr><th scope="col">住户</th><th scope="col">种袋</th>
        {plan.slots.map(slot => <th scope="col" key={slot.id}>{slot.label || slot.id}</th>)}
        <th scope="col">预约</th>{editable && <th scope="col">操作</th>}</tr></thead>
      <tbody>{plan.households.map(household => {
        const appointment = activeForHousehold(plan, household.id)
        const status = appointment ? STATUS[appointment.status as keyof typeof STATUS] ?? { label: '候补', tone: 'warn' as const } : { label: '候补', tone: 'warn' as const }
        const slotLabel = appointment ? (plan.slots.find(slot => slot.id === appointment.slotId)?.label ?? appointment.slotId) : '—'
        return <tr key={household.id}>
          <th scope="row">{household.name}<small>{household.crop} · {household.member}</small></th>
          <td>{household.bags} / {household.demand} 袋</td>
          {plan.slots.map(slot => <td key={slot.id}>
            <input type="checkbox" aria-label={`${household.name} 可来 ${slot.label || slot.id}`}
              checked={(plan.availability[household.id] ?? []).includes(slot.id)}
              disabled={!editable || appointment?.status === 'picked'}
              onChange={() => toggleAvailability(household.id, slot.id)} />
          </td>)}
          <td>{slotLabel} <StatusPill tone={status.tone}>{status.label}</StatusPill></td>
          {editable && <td className="pickup-actions">
            {appointment?.status === 'tentative' && <Button className="small-button" onClick={() => apply(confirmPlanAppointment(plan, household.id))}>确认</Button>}
            {appointment?.status === 'confirmed' && <Button className="small-button" onClick={() => apply(pickPlanAppointment(plan, household.id))}>核销发袋</Button>}
            {appointment && appointment.status !== 'picked' && <Button className="small-button" onClick={() => apply(cancelPlanAppointment(plan, household.id))}>取消</Button>}
          </td>}
        </tr>
      })}</tbody>
    </table></div>

    {queued.length > 0 && <div className="pickup-queue">
      <h3 className="pickup-sub">候补队列</h3>
      <ol className="inline-list">{queued.map(id => {
        const household = householdOf(plan, id)
        const label = (plan.availability[id] ?? []).map(slotId => plan.slots.find(slot => slot.id === slotId)?.label ?? slotId).join('、')
        return <li key={id}>{household?.name} · {household?.bags} 袋 · 可来 {label || '未报'}</li>
      })}</ol>
    </div>}

    {plan.pendingFills.length > 0 && <div className="pickup-pending">
      <p className="feedback" role="status">有 {plan.pendingFills.length} 个时段取消后未能补位，候补户不会重复占位。</p>
      <Button disabled={!editable} onClick={() => apply(retryPlanFills(plan))}>重试补位</Button>
    </div>}

    {error && <p className="feedback" role="alert">{error}</p>}
    <small>最近更新 {rowTime(plan.updatedAt)}</small>
  </section>
}
