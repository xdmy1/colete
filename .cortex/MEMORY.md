# colete.davo.md — codebase map

## Add parcel wizard / manual price
- `src/components/AddParcelWizard/StepDetails.tsx` — weight, price (AUTO vs manual), payment. Turning AUTO off opens the "De ce modifici prețul?" modal; reason chips are an inline array there (telefon, volum, monitor / TV, laptop, colectare domiciliu). Manual price requires a reason.
- `src/components/AddParcelWizard/StepConfirm.tsx` — summary, shows "Motiv preț".
- The reason is `price_note`, stored inside `receiver_details` jsonb (no own column) — see `src/hooks/useParcels.ts` (~line 360), `src/lib/types.ts`.
- Reason is displayed in `src/pages/DriverHome.tsx`, `AdminDashboard.tsx`, `Archive.tsx`, and exported in `src/lib/exportExcel.ts` ("Motiv preț").
- UI is Romanian only (no i18n files).
