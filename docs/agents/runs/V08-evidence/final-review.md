# V08 – Unabhängiger Schlussreview

Review completed 2026-11-20. Read-only review by `/root/v08_final_review` of branch `feature/recurrences_2`, HEAD `2577ee2304df27c741e58ef696fc436ed6c7227a`, dirty worktree. Reviewed the V08 API create service/route, activity scope/writer, account routes and form, V08 API/browser tests, plan, run and acceptance evidence. No files changed and no tests were run by the reviewer.

## Findings

1. **High – account switch can submit to the previously selected account.** `recurrence-create.component.ts:76-77` reads the parent account ID once from `route.parent.snapshot`; `load()` is called only by the constructor (`:166-187`). The component is nested beneath the reusable account shell in `accounts.routes.ts:19`, so Angular can keep the component instance when the parent `:accountId` changes. The form can retain the prior account's loaded data and post to the prior account after navigation. `recurrence-create.real.spec.ts` does not cover switching accounts while the form remains open. This is a wrong-account write risk.

2. **Medium – UI duplicates due-date calculation and can show stale account-month actions.** `recurrence-create.component.ts:126` applies its own month arithmetic rather than using the same schedule result as the API. The account month is read only during load; an open form crossing an account-month boundary may hide or show the current Create/Skip choice differently from the API. This conflicts with the repository's date/month invariants. No open-form month-boundary test covers the behavior.

3. **Medium – planned security/private-payer acceptance cases are absent.** `recurrence-create.test.mjs:59` exercises a private payer only on Skip/no-current paths, not a successful current transaction with its payer association. The V08 tests also lack the planned successful registered-member caller case and a membership-revocation-during-write case. General ACL regressions in the full gate do not establish these V08-specific acceptance paths.

## Assessment

The reviewer found the API core's transaction/idempotency path, write-time authorization and reference checks, event batch, and test-only route opt-in coherent in the inspected scope. These observations do not neutralize the findings above.

- **Q-V08: PASS (automated gate only)** remains bound to the documented HEAD/dirty report.
- **A-V08: FAIL** because of finding 1; findings 2 and 3 also remain unresolved.
- V08 is not accepted, and V09 must not start yet.

## Recommended bundled correction

1. Make the form follow parent account route changes, reset/reload all account-bound form state safely, and add a real-browser account-switch regression that verifies no stale account data and that any save can only target the currently selected account.
2. Remove the duplicate current-due decision calculation. Use the authoritative server preview/current-month result, or an explicit refresh contract, and add a controlled account-month-boundary test while the form is open.
3. Add isolated real-HTTP/ReplicaSet coverage for a registered member caller, successful current private-payer transaction and payer linkage, and membership revocation at the write boundary with a complete no-partial-write snapshot.
4. Run the smallest targeted regressions, types/format/lint, and an updated independent review first. Only after those pass, repeat one complete quality gate because the product/test sources will have changed.

Alternative: leave V08 unaccepted with A=FAIL and Q=PASS, then decide separately whether to stop the feature here. No further implementation or costly tests are authorized by this review report alone.

## Aktualisierter Schlussreview nach Korrekturen – 20.11.2026

Dieser Abschnitt ersetzt die obige Erstreview-Bewertung für den aktuellen Stand; deren Findings waren am früheren Quellstand korrekt.

Unabhängiger Read-only-Review durch `/root/v08_final_review` auf Branch `feature/recurrences_2`, HEAD `2577ee2304df27c741e58ef696fc436ed6c7227a`, dirty Arbeitsbaum. Keine Dateien geändert und keine Tests durch den Reviewer gestartet.

Der Reviewer verfolgte sämtliche asynchronen UI-Pfade im Create-Component: Laden, Speichern (einschließlich verschachteltem Fehler-Refresh), Kategorieanlage und Master-Refresh. Erfolg, Fehler und `finally` aktualisieren Konto-UI-Zustand nur, wenn Konto-ID und Ladegeneration weiterhin übereinstimmen. Verzögerte Browsertests belegen die Save- und Kategorie-Sperren, wenn erst A und danach B gespeichert wird und A zuerst abschließt. Die früheren Befunde zu reaktivem Kontowechsel, gemeinsamer Fälligkeitsfunktion/frischer Monatsprüfung sowie registriertem Member, privatem Zahler und Berechtigungsentzug sind ebenfalls geschlossen.

**Ergebnis des aktuellen Reviews: keine bestätigten offenen Produktbefunde; A-V08=PASS.** Der Vollgate-Lauf nach diesem Review bestand anschließend mit 17/17; aktueller Gesamtstatus **A-V08=PASS, Q-V08=PASS**. Gatebericht und Testquellbindung: [acceptance.md](acceptance.md), [final-source-hashes.json](final-source-hashes.json).
