// Dare de seamă („$”): ce colete are fiecare om în săptămâna aceasta,
// în două rubrici — „Spre MD” (oriunde → MD) și „Din MD” (MD → oriunde).
//
// „Săptămâna aceasta” = tot ce e încă în lucru (nearhivat, deci și cele
// înregistrate azi) + ce s-a livrat de luni încoace (un colet din săptămâna
// trecută se arhivează chiar la livrare, dar banii lui sunt de săptămâna asta).
import type { Parcel } from './types'
import { compareBySeriesThenNumber } from './utils'

export type Money = { gbp: number; eur: number; mdl: number }

export type ReportGroup = {
  items: Parcel[]
  total: Money
  paid: Money
  cod: Money
  transfer: Money
}

/** O direcție: livrate (de luni încoace) și înregistrate, încă nelivrate. */
export type ReportSection = {
  count: number
  total: Money
  delivered: ReportGroup
  open: ReportGroup
}

export type DriverReport = {
  driverId: string
  toMd: ReportSection
  fromMd: ReportSection
  total: Money
}

/** Luni, ora 00:00 (ora locală), din săptămâna lui `now`. */
export function weekStart(now: Date = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const day = d.getDay() || 7 // luni=1 … duminică=7
  d.setDate(d.getDate() - (day - 1))
  return d
}

export function isThisWeek(p: Parcel, start: Date): boolean {
  if (p.record_type === 'collection') return false
  if (!p.is_archived) return true
  const t = start.getTime()
  return (
    (!!p.delivered_at && new Date(p.delivered_at).getTime() >= t) ||
    new Date(p.created_at).getTime() >= t
  )
}

export function emptyMoney(): Money {
  return { gbp: 0, eur: 0, mdl: 0 }
}

/** Suma unui colet: în lei dacă s-a achitat în MDL, altfel prețul în £/€. */
export function addParcel(m: Money, p: Parcel): void {
  if (p.paid_mdl_amount) m.mdl += Number(p.paid_mdl_amount)
  else if (p.currency === 'GBP') m.gbp += Number(p.price)
  else m.eur += Number(p.price)
}

export function moneyText(m: Money): string {
  const parts: string[] = []
  if (m.gbp > 0) parts.push(`£${m.gbp.toFixed(2)}`)
  if (m.eur > 0) parts.push(`€${m.eur.toFixed(2)}`)
  if (m.mdl > 0) parts.push(`${m.mdl.toFixed(0)} MDL`)
  return parts.join(' + ') || '0'
}

export function isEmptyMoney(m: Money): boolean {
  return m.gbp === 0 && m.eur === 0 && m.mdl === 0
}

function group(items: Parcel[]): ReportGroup {
  const s: ReportGroup = {
    items: [...items].sort(compareBySeriesThenNumber),
    total: emptyMoney(),
    paid: emptyMoney(),
    cod: emptyMoney(),
    transfer: emptyMoney(),
  }
  for (const p of s.items) {
    addParcel(s.total, p)
    addParcel(
      p.payment_status === 'paid' ? s.paid : p.payment_status === 'transfer' ? s.transfer : s.cod,
      p,
    )
  }
  return s
}

function section(items: Parcel[]): ReportSection {
  const total = emptyMoney()
  for (const p of items) addParcel(total, p)
  return {
    count: items.length,
    total,
    delivered: group(items.filter((p) => p.status === 'delivered')),
    open: group(items.filter((p) => p.status !== 'delivered')),
  }
}

export function buildCashReport(
  parcels: Parcel[],
  start: Date,
  driverName: (id: string) => string = (id) => id,
): DriverReport[] {
  const byDriver = new Map<string, Parcel[]>()
  for (const p of parcels) {
    if (!isThisWeek(p, start)) continue
    const list = byDriver.get(p.driver_id) ?? []
    list.push(p)
    byDriver.set(p.driver_id, list)
  }
  return Array.from(byDriver.entries())
    .map(([driverId, items]) => {
      const toMd = section(items.filter((p) => p.origin_code !== 'MD'))
      const fromMd = section(items.filter((p) => p.origin_code === 'MD'))
      const total = emptyMoney()
      for (const p of items) addParcel(total, p)
      return { driverId, toMd, fromMd, total }
    })
    .sort((a, b) => driverName(a.driverId).localeCompare(driverName(b.driverId)))
}
