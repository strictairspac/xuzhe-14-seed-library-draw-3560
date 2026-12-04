import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {key: 'reserve', label: '每品种留种', type: 'number', unit: '袋', min: 0, max: 30, step: 1},
  {key: 'priority', label: '同轮优先', type: 'select', options: ['首种户', '按签号']},
  {key: 'start', label: '起始轮转签号', type: 'number', min: 1, max: 100, step: 1},
]

export const scenarios: Scenario[] = [
  {name: '开春常规轮转', description: '每品种留一袋，分配时同轮照顾首次共种的住户。', values: {reserve: 1, priority: '首种户', start: 1}},
  {name: '补留底种', description: '降温后加厚留种底线，每品种至少留下现有种袋里的三袋。', values: {reserve: 3, priority: '首种户', start: 2}},
  {name: '流动花槽轮', description: '按下次轮转签号优先，保证复种户也能轮到前排。', values: {reserve: 1, priority: '按签号', start: 2}},
]
