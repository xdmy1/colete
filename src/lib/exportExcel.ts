import ExcelJS from 'exceljs'
import type { ContactDetails, Parcel } from './types'
import { getDestLabel, formatPrice } from './utils'
import { getPhotoUrl } from '../hooks/usePhotoUrl'
import { amountOf, isPriceOutlier, parcelStatusText } from './cashReport'

// Ori orasul, ori adresa exacta — o singura coloana in Excel, ca sa nu fie
// nevoie de mutat manual date dintr-o coloana in alta.
function placeOf(c: ContactDetails): string {
  const city = (c.city ?? '').trim()
  const addr = (c.address ?? '').trim()
  if (!addr) return city
  if (!city) return addr
  // adresa exacta contine deja orasul -> nu-l mai repeta
  return addr.toLowerCase().includes(city.toLowerCase()) ? addr : `${city}, ${addr}`
}

export async function exportParcelsToExcel(
  parcels: Parcel[],
  getDriverName: (id: string) => string,
  filename?: string,
  includePhotos = true
) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Colete')

  sheet.columns = [
    { header: 'ID',                key: 'id',            width: 10  },
    { header: 'Rută',              key: 'route',          width: 22  },
    { header: 'Foto',              key: 'photo',          width: 14  },
    { header: 'Expeditor',         key: 'sender',         width: 24  },
    { header: 'Tel. Expeditor',    key: 'senderPhone',    width: 16  },
    { header: 'Adresa Expeditor',  key: 'senderAddr',     width: 32  },
    { header: 'Destinatar',        key: 'receiver',       width: 24  },
    { header: 'Tel. Destinatar',   key: 'receiverPhone',  width: 16  },
    { header: 'Adresa Destinatar', key: 'receiverAddr',   width: 38  },
    { header: 'Livrare',           key: 'delivery',       width: 12  },
    { header: 'Conținut',          key: 'content',        width: 30  },
    { header: 'Nr. bucăți',        key: 'nr_bucati',      width: 10  },
    { header: 'Greutate (kg)',     key: 'weight',         width: 13  },
    { header: 'Preț',              key: 'price',          width: 10  },
    { header: 'Motiv preț',        key: 'priceNote',      width: 20  },
    { header: 'Plată',             key: 'payment',        width: 18  },
    { header: 'Șofer',             key: 'driver',         width: 18  },
  ]

  // Header styling
  const headerRow = sheet.getRow(1)
  headerRow.font = { bold: true, size: 11 }
  headerRow.height = 20
  headerRow.eachCell((cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: false }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
  })

  for (let i = 0; i < parcels.length; i++) {
    const p = parcels[i]

    const payment = p.payment_status === 'paid'
      ? 'Achitat'
      : p.payment_status === 'transfer'
        ? `Transfer${p.transfer_recipient ? ` → ${p.transfer_recipient}` : ''}`
        : p.cash_collected
          ? 'La livrare — achitat'
          : 'La livrare'

    const notWeighed = p.weight <= 0

    const row = sheet.addRow({
      id:           p.human_id,
      route:        `${getDestLabel(p.origin_code)} → ${getDestLabel(p.delivery_destination)}`,
      photo:        '',
      sender:       p.sender_details.name,
      senderPhone:  p.sender_details.phone2?.trim() ? `${p.sender_details.phone} / ${p.sender_details.phone2}` : p.sender_details.phone,
      senderAddr:   placeOf(p.sender_details),
      receiver:     p.receiver_details.name,
      receiverPhone:p.receiver_details.phone2?.trim() ? `${p.receiver_details.phone} / ${p.receiver_details.phone2}` : p.receiver_details.phone,
      receiverAddr: placeOf(p.receiver_details),
      delivery:     p.receiver_details.home_delivery ? 'Domiciliu' : '',
      content:      p.content_description || '',
      nr_bucati:    p.nr_bucati,
      weight:       notWeighed ? '' : p.weight,
      price:        formatPrice(p.price, p.currency),
      priceNote:    p.receiver_details.price_note || '',
      payment,
      driver:       getDriverName(p.driver_id),
    })

    // Wrap text + vertical align for all cells in row
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true }
    })

    // Colet necantarit: pret + greutate cu galben — de verificat / cantarit
    if (notWeighed) {
      const amberFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
      row.getCell('price').fill = amberFill
      row.getCell('price').font = { bold: true, color: { argb: 'FFB45309' } }
      row.getCell('weight').fill = amberFill
    }

    // Auto row height based on longest wrapping cell (approx 15px per line)
    const maxLen = Math.max(
      placeOf(p.sender_details).length,
      placeOf(p.receiver_details).length,
      (p.content_description || '').length,
    )
    const lines = Math.max(1, Math.ceil(maxLen / 35))

    const firstPhoto = includePhotos ? (p.photo_urls?.[0] ?? p.photo_url ?? null) : null
    if (firstPhoto) {
      try {
        const url = getPhotoUrl(firstPhoto)
        if (url) {
          const resp = await fetch(url)
          const buffer = await resp.arrayBuffer()
          const ext = firstPhoto.toLowerCase().endsWith('.png') ? 'png' : 'jpeg'

          const imageId = workbook.addImage({ buffer, extension: ext })
          sheet.addImage(imageId, {
            // col 2 = coloana "Foto" (după ID + Rută)
            tl: { col: 2, row: i + 1 },
            ext: { width: 90, height: 90 },
            editAs: 'oneCell',
          })
          row.height = Math.max(70, lines * 16)
        } else {
          row.height = Math.max(18, lines * 16)
        }
      } catch {
        row.height = Math.max(18, lines * 16)
      }
    } else {
      row.height = Math.max(18, lines * 16)
    }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename || `colete_${new Date().toISOString().slice(0, 10)}.xlsx`
  link.click()
  URL.revokeObjectURL(link.href)
}

// ── Export dare de seama (pe șofer: colectat și achitat / COD de încasat) ──

export interface CashReportGroup {
  driverName: string
  items: Parcel[]
  /** Rubrici; `summary` = rânduri de total sub rubrică. Lipsă = doar `items`. */
  sections?: { label: string; items: Parcel[]; summary?: { label: string; value: string }[] }[]
  /** Rânduri de total pe șofer; lipsă = „Subtotal” din gbp/eur/mdl. */
  totals?: { label: string; value: string }[]
  /** Totalul pe șofer (încasat), pe monedă — nu se adună între ele. */
  gbp: number
  eur: number
  mdl: number
}

function downloadBuffer(buffer: ExcelJS.Buffer, filename: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }
const DRIVER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FD' } }
const SUBTOTAL_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } }
const TOTAL_FILL: ExcelJS.Fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } }

export async function exportCashReportToExcel(
  groups: CashReportGroup[],
  filename?: string
) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Dare de seamă')

  sheet.columns = [
    { key: 'id',       width: 12 },
    { key: 'sender',   width: 24 },
    { key: 'receiver', width: 24 },
    { key: 'amount',   width: 12 },
    { key: 'currency', width: 9 },
    { key: 'status',   width: 26 },
    { key: 'note',     width: 30 },
  ]

  // Header row
  const headerRow = sheet.addRow(['Nr.', 'Expeditor', 'Destinatar', 'Sumă', 'Monedă', 'Status', 'Notă'])
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
  headerRow.fill = HEADER_FILL
  headerRow.height = 22
  headerRow.alignment = { vertical: 'middle' }

  let totalGbp = 0
  let totalEur = 0
  let totalMdl = 0

  for (const group of groups) {
    // Driver row
    const driverRow = sheet.addRow([group.driverName, '', '', '', '', '', ''])
    driverRow.font = { bold: true, color: { argb: 'FF1E40AF' }, size: 11 }
    driverRow.fill = DRIVER_FILL
    driverRow.height = 20
    driverRow.alignment = { vertical: 'middle' }
    sheet.mergeCells(`A${driverRow.number}:G${driverRow.number}`)

    // Parcel rows (pe rubrici, dacă sunt)
    const parts = group.sections ?? [{ label: '', items: group.items }]
    for (const part of parts) {
      if (part.label) {
        const secRow = sheet.addRow([`${part.label} · ${part.items.length}`, '', '', '', '', '', ''])
        secRow.font = { bold: true, color: { argb: 'FF475569' } }
        sheet.mergeCells(`A${secRow.number}:G${secRow.number}`)
      }
      for (const p of part.items) {
        const amount = amountOf(p)
        const outlier = isPriceOutlier(p)
        const row = sheet.addRow([
          p.human_id,
          p.sender_details.name,
          p.receiver_details.name,
          amount.value,
          amount.currency,
          parcelStatusText(p),
          outlier ? 'preț atipic — exclus din sume' : '',
        ])
        row.height = 18
        row.alignment = { vertical: 'middle' }
        row.getCell('amount').numFmt = '0.00'
        row.getCell('amount').font = outlier
          ? { strike: true, color: { argb: 'FF94A3B8' } }
          : { bold: true, color: { argb: 'FF065F46' } }
      }
      for (const line of part.summary ?? []) {
        const sumRow = sheet.addRow(['', '', '', '', '', line.label, line.value])
        sumRow.font = { bold: true, color: { argb: 'FF475569' } }
      }
    }

    // Subtotal row
    const subtotalParts: string[] = []
    if (group.gbp > 0) subtotalParts.push(`£${group.gbp.toFixed(2)}`)
    if (group.eur > 0) subtotalParts.push(`€${group.eur.toFixed(2)}`)
    if (group.mdl > 0) subtotalParts.push(`${group.mdl.toFixed(0)} MDL`)

    const totals = group.totals ?? [{ label: `Subtotal ${group.driverName}:`, value: subtotalParts.join(' · ') || '0' }]
    for (const t of totals) {
      const subRow = sheet.addRow(['', '', '', '', '', t.label, t.value])
      subRow.font = { bold: true, italic: true, color: { argb: 'FF1E40AF' } }
      subRow.fill = SUBTOTAL_FILL
      subRow.height = 19
      subRow.alignment = { vertical: 'middle' }
    }

    totalGbp += group.gbp
    totalEur += group.eur
    totalMdl += group.mdl

    // Spacer
    sheet.addRow([])
  }

  // Grand total row
  const totalParts: string[] = []
  if (totalGbp > 0) totalParts.push(`£${totalGbp.toFixed(2)}`)
  if (totalEur > 0) totalParts.push(`€${totalEur.toFixed(2)}`)
  if (totalMdl > 0) totalParts.push(`${totalMdl.toFixed(0)} MDL`)

  const totalRow = sheet.addRow(['', '', '', '', '', 'TOTAL ÎNCASAT:', totalParts.join(' · ') || '0'])
  totalRow.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } }
  totalRow.fill = TOTAL_FILL
  totalRow.height = 24
  totalRow.alignment = { vertical: 'middle' }

  // Border on all data cells
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      cell.border = {
        top:    { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left:   { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right:  { style: 'thin', color: { argb: 'FFE2E8F0' } },
      }
    })
  })

  const buffer = await workbook.xlsx.writeBuffer()
  downloadBuffer(buffer, filename || `dare_de_seama_${new Date().toISOString().slice(0, 10)}.xlsx`)
}
