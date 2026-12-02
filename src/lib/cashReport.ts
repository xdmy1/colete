// Dare de seamă („$”) pe fiecare șofer, pe o perioadă aleasă.
//
// Secțiunea 1 — „Colectat și achitat”: coletele create/colectate de șofer
// (creatorul coletului) cu plata „achitat”. COD-urile NU apar aici, chiar
// dacă le-a colectat el.
// Secțiunea 2 — „De încasat la livrare (COD)”: coletele COD atribuite acum
// șoferului (driver_id = cine îl are de livrat). Când le marchează livrate și
// achitate (cash_collected), suma trece la „încasat”.
//
// Sumele sunt pe monedă (GBP / EUR, plus MDL când s-a achitat în lei) și nu se
// adună între ele. Coletele marcate is_price_outlier se arată, dar nu intră în sume.
import type { Parcel } from './types'
import { compareBySeriesThenNumber } from './utils'

export type Money = { gbp: number; eur: number; mdl: number }

export type DriverReport = {
  driverId: string
  /** Secțiunea 1: create de el, achitate. */
  collected: Parcel[]
  collectedTotal: Money
  /** Secțiunea 2: COD atribuite lui pentru livrare. */
  cod: Parcel[]
  codCollected: Money
  codPending: Money
  /** Încasat = achitate colectate + COD încasate la livrare. */
  received: Money
}

/** Luni, ora 00:00 (ora locală), din săptămâna lui `now`. */
export function weekStart(now: Date = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const day = d.getDay() || 7 // luni=1 … duminică=7
  d.setDate(d.getDate() - (day - 1))
  return d
}

/** 'YYYY-MM-DD' în ora locală. */
export function toDateInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** [început, sfârșit) pentru două date 'YYYY-MM-DD' incluse. */
export function periodBounds(from: string, to: string): { start: Date; end: Date } {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return { start: new Date(fy, fm - 1, fd), end: new Date(ty, tm - 1, td + 1) }
}

/** Cine a creat/colectat coletul. Coloană separată nu există: se ține în
 *  receiver_details.creator_driver_id (colete noi); la cele vechi se vede din
 *  calea primei poze („<driverId>/<săptămâna>/…”), altfel = cine îl are. */
export function creatorOf(p: Parcel): string {
  const explicit = p.receiver_details?.creator_driver_id
  if (explicit) return explicit
  const first = p.photo_urls?.[0] || p.photo_url || ''
  const prefix = first.split('/')[0]
  if (/^[0-9a-f-]{36}$/i.test(prefix)) return prefix
  return p.driver_id
}

export function isPriceOutlier(p: Parcel): boolean {
  return p.is_price_outlier === true || p.receiver_details?.is_price_outlier === true
}

export function isCodCollected(p: Parcel): boolean {
  return p.status === 'delivered' && p.cash_collected
}

/** Suma afișată pe colet: lei dacă s-a achitat în MDL, altfel prețul în GBP/EUR. */
export function amountOf(p: Parcel): { value: number; currency: 'GBP' | 'EUR' | 'MDL' } {
  if (p.paid_mdl_amount) return { value: Number(p.paid_mdl_amount), currency: 'MDL' }
  return { value: Number(p.price), currency: p.currency }
}

export function parcelStatusText(p: Parcel): string {
  const delivery = p.status === 'delivered' ? 'livrat' : 'în drum'
  if (p.payment_status === 'paid') return `achitat · ${delivery}`
  if (isCodCollected(p)) return 'COD · livrat, încasat'
  return p.status === 'delivered' ? 'COD · livrat, neîncasat' : 'COD · de încasat'
}

export function emptyMoney(): Money {
  return { gbp: 0, eur: 0, mdl: 0 }
}

/** Suma unui colet: în lei dacă s-a achitat în MDL, altfel prețul în £/€. */
export function addParcel(m: Money, p: Parcel): void {
  if (isPriceOutlier(p)) return
  if (p.paid_mdl_amount) m.mdl += Number(p.paid_mdl_amount)
  else if (p.currency === 'GBP') m.gbp += Number(p.price)
  else m.eur += Number(p.price)
}

export function sumMoney(...ms: Money[]): Money {
  const s = emptyMoney()
  for (const m of ms) {
    s.gbp += m.gbp
    s.eur += m.eur
    s.mdl += m.mdl
  }
  return s
}

export function moneyText(m: Money): string {
  const parts: string[] = []
  if (m.gbp > 0) parts.push(`£${m.gbp.toFixed(2)}`)
  if (m.eur > 0) parts.push(`€${m.eur.toFixed(2)}`)
  if (m.mdl > 0) parts.push(`${m.mdl.toFixed(0)} MDL`)
  return parts.join(' · ') || '0'
}

export function isEmptyMoney(m: Money): boolean {
  return m.gbp === 0 && m.eur === 0 && m.mdl === 0
}

function inPeriod(iso: string | null, start: Date, end: Date): boolean {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return t >= start.getTime() && t < end.getTime()
}

/**
 * `parcels` = coletele (nu colectările) atinse în perioadă — vezi useCashReport.
 * `driverIds` = pe cine se face raportul (toți șoferii sau unul singur).
 */
export function buildCashReport(
  parcels: Parcel[],
  start: Date,
  end: Date,
  driverIds: string[],
  driverName: (id: string) => string = (id) => id,
): DriverReport[] {
  const wanted = new Set(driverIds)
  const byDriver = new Map<string, { collected: Parcel[]; cod: Parcel[] }>()
  const slot = (id: string) => {
    let s = byDriver.get(id)
    if (!s) {
      s = { collected: [], cod: [] }
      byDriver.set(id, s)
    }
    return s
  }

  for (const p of parcels) {
    if (p.record_type === 'collection') continue
    if (p.payment_status === 'paid') {
      // Secțiunea 1: înregistrat (colectat) în perioadă, de creator
      const creator = creatorOf(p)
      if (wanted.has(creator) && inPeriod(p.created_at, start, end)) slot(creator).collected.push(p)
    } else if (p.payment_status === 'cod') {
      // Secțiunea 2: la cine e acum; în perioadă = înregistrat sau livrat în
      // perioadă, ori încă de livrat (nearhivat) și înregistrat până la sfârșit
      if (!wanted.has(p.driver_id)) continue
      const open = p.status !== 'delivered' && !p.is_archived && new Date(p.created_at).getTime() < end.getTime()
      if (open || inPeriod(p.created_at, start, end) || inPeriod(p.delivered_at, start, end)) {
        slot(p.driver_id).cod.push(p)
      }
    }
  }

  return driverIds
    .map((driverId) => {
      const s = byDriver.get(driverId) ?? { collected: [], cod: [] }
      const collected = [...s.collected].sort(compareBySeriesThenNumber)
      const cod = [...s.cod].sort(compareBySeriesThenNumber)
      const collectedTotal = emptyMoney()
      const codCollected = emptyMoney()
      const codPending = emptyMoney()
      for (const p of collected) addParcel(collectedTotal, p)
      for (const p of cod) addParcel(isCodCollected(p) ? codCollected : codPending, p)
      return {
        driverId,
        collected,
        collectedTotal,
        cod,
        codCollected,
        codPending,
        received: sumMoney(collectedTotal, codCollected),
      }
    })
    .sort((a, b) => driverName(a.driverId).localeCompare(driverName(b.driverId)))
}
