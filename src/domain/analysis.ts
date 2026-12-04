import type { Item, Parameters, PickupHousehold, Result } from '../core/types'

const whole = (value: string | number | undefined, min = 0, max = 100) => Math.min(max, Math.max(min, Math.floor(Number(value) || 0)))
const cropOf = (item: Item) => String(item.values.crop ?? '').trim()

type Applicant = { item: Item; demand: number; given: number; group: number; rotation: number }
type CropBucket = { supply: number; applications: Item[] }

function analyse(items: Item[], parameters: Parameters) {
  const crops = new Map<string, CropBucket>()
  for (const item of items) {
    const crop = cropOf(item)
    if (!crop) continue
    const bucket = crops.get(crop) ?? { supply: 0, applications: [] }
    if (item.values.kind === '种袋批次') bucket.supply += whole(item.values.packs)
    if (item.values.kind === '申领') bucket.applications.push(item)
    crops.set(crop, bucket)
  }
  const requestedReserve = whole(parameters.reserve, 0, 30)
  const start = whole(parameters.start, 1, 100)
  const perCrop = [...crops].map(([crop, bucket]) => {
    const reserve = Math.min(bucket.supply, requestedReserve)
    const available = bucket.supply - reserve
    let remaining = available
    const applicants: Applicant[] = bucket.applications.map(item => ({
      item,
      demand: whole(item.values.packs),
      given: 0,
      group: parameters.priority === '首种户' && item.values.member !== '首种户' ? 1 : 0,
      rotation: (whole(item.values.turn, 1, 100) - start + 100) % 100,
    })).sort((a, b) => a.group - b.group || a.rotation - b.rotation || a.item.id.localeCompare(b.item.id))
    for (let round = 0; remaining > 0 && applicants.some(entry => entry.demand > round); round += 1) {
      for (const entry of applicants) {
        if (entry.demand <= round || remaining === 0) continue
        entry.given += 1
        remaining -= 1
      }
    }
    return { crop, applicants, supply: bucket.supply, reserve, needsReserve: reserve < requestedReserve, given: available - remaining }
  })
  const applicants = perCrop.flatMap(entry => entry.applicants)
  return { perCrop, applicants, requestedReserve }
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const { perCrop, applicants, requestedReserve } = analyse(items, parameters)
  const assigned = perCrop.reduce((sum, entry) => sum + entry.given, 0)
  const reserved = perCrop.reduce((sum, entry) => sum + entry.reserve, 0)
  const underserved = applicants.filter(entry => entry.given < entry.demand).length
  const critical = perCrop.filter(entry => entry.needsReserve)
  return {
    headline: applicants.length ? `已分出 ${assigned} 袋，留种 ${reserved} 袋` : '等待邻里申领记录',
    summary: critical.length ? `${critical.map(entry => entry.crop).join('、')} 的实有种袋低于目标留存量，请先补种。` : `${underserved} 户需要补发。每种余下的底种已排除在当轮分配之外。`,
    metrics: [
      {label: '开袋品种', value: String(perCrop.filter(entry => entry.given > 0).length), detail: '本轮至少发出一袋'},
      {label: '未足额申领', value: String(underserved), detail: '留给下一轮补发'},
      {label: '留种底量', value: `${reserved} 袋`, detail: `目标每品种 ${requestedReserve} 袋`},
    ],
    findings: perCrop.flatMap(entry => entry.applicants.map(({item, given, demand}) => ({
      id: item.id,
      title: item.name,
      detail: `${entry.crop} · ${item.values.member} · 轮转签 ${item.values.turn}`,
      value: `${given} / ${demand} 袋`,
      tone: given === demand ? 'good' : 'warn',
    }))),
    plot: {title: '品种分袋和实存种袋', unit: '袋', variant: 'bars', marks: perCrop.map(entry => ({label: entry.crop, value: entry.given, limit: entry.supply, group: `留种 ${entry.reserve} 袋`}))},
  }
}

/** Per-household bag allocations in registration order, used by pickup scheduling. */
export function householdAllocations(items: Item[], parameters: Parameters): PickupHousehold[] {
  const { perCrop } = analyse(items, parameters)
  const byId = new Map<string, PickupHousehold>()
  for (const entry of perCrop) {
    for (const applicant of entry.applicants) {
      byId.set(applicant.item.id, {
        id: applicant.item.id,
        name: applicant.item.name,
        crop: entry.crop,
        member: String(applicant.item.values.member ?? ''),
        bags: applicant.given,
        demand: applicant.demand,
      })
    }
  }
  return items
    .filter(item => item.values.kind === '申领')
    .map(item => byId.get(item.id))
    .filter((entry): entry is PickupHousehold => Boolean(entry && entry.bags > 0))
}
