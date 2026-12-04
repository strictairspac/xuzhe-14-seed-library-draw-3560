import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {key: 'kind', label: '记录类型', type: 'select', options: ['种袋批次', '申领']},
  {key: 'crop', label: '品种名（两类记录使用同名）', type: 'text'},
  {key: 'packs', label: '整袋数量', type: 'number', unit: '袋', min: 1, max: 100, step: 1},
  {key: 'member', label: '参与组', type: 'select', options: ['供种', '首种户', '复种户']},
  {key: 'turn', label: '轮转签号', type: 'number', min: 0, max: 100, step: 1},
]

export const seedRecords: Item[] = [
  {id: 'S11', name: '茴香纸种袋 11', group: '种袋批次', values: {kind: '种袋批次', crop: '窄叶茴香', packs: 6, member: '供种', turn: 0}, note: '春场共育后回收的母株种袋，已过手选。'},
  {id: 'S12', name: '豌豆布种袋 12', group: '种袋批次', values: {kind: '种袋批次', crop: '薄壳香豌豆', packs: 5, member: '供种', turn: 0}, note: '晾置完成，按整袋交付。'},
  {id: 'D01', name: '石榴窗共种户', group: '首种户', values: {kind: '申领', crop: '窄叶茴香', packs: 2, member: '首种户', turn: 2}, note: '两榫盆分开播种，用量两袋。'},
  {id: 'D02', name: '里院木箱户', group: '复种户', values: {kind: '申领', crop: '窄叶茴香', packs: 3, member: '复种户', turn: 1}, note: '续配两个公用木箱与一畦苗床。'},
  {id: 'D03', name: '景墙东角户', group: '首种户', values: {kind: '申领', crop: '窄叶茴香', packs: 1, member: '首种户', turn: 3}, note: '楼梯口半米共种带。'},
  {id: 'D04', name: '三号花槽户', group: '复种户', values: {kind: '申领', crop: '薄壳香豌豆', packs: 2, member: '复种户', turn: 1}, note: '搭架两边都可播种。'},
  {id: 'D05', name: '青巷折叠棚户', group: '首种户', values: {kind: '申领', crop: '薄壳香豌豆', packs: 2, member: '首种户', turn: 3}, note: '观察棚首次共种。'},
  {id: 'D06', name: '小麦天台户', group: '复种户', values: {kind: '申领', crop: '薄壳香豌豆', packs: 2, member: '复种户', turn: 2}, note: '使用去年保留的竹架。'},
]
