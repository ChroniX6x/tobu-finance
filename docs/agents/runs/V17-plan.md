# V17 – Versionshistorie ansehen und vergleichen

**Ausgangspunkt:** `feature/recurrences_2` auf `40a6be4`. Der Arbeitsbaum war zu Beginn sauber. [V12](V12.md), [D05](D05.md) und [V16](V16.md) sind abgenommen. Der gemeinsame Stand bestand zwei vollständige Gates. [Infrastruktur-Nachweis](test-infrastruktur-zuverlaessigkeit.md).

## Was der Nutzer sehen soll

Beispiel: Eine Mietvorlage hatte in Version 1 einen Sollbetrag von 800 €. In Version 2 wurde er auf 850 € geändert. Die Versionshistorie markiert Version 2 als aktuell und zeigt im Vergleich **800 € → 850 €**. Eine früher aus Version 1 gebuchte Miete führt weiterhin zu Version 1. Wer nur eine Fassung hat, kann sie ansehen und sieht den Hinweis „Keine frühere Version zum Vergleichen“. Eine bereits verworfene Fassung bleibt für bestehende Referenzen lesbar und erscheint klar getrennt im Auditbereich.

## Vorgehen

1. Den bestehenden Revisions-GET und die vorhandene Seite „Versionen“ erweitern. Aktuelle Fassung anhand von `currentRevisionId` markieren. Die ausgewählte Revision über eine kontogebundene ID direkt laden, auch wenn sie auf einer anderen Seite liegt. Für den Vergleich die vorherige gültige Fassung anhand ihrer gespeicherten Reihenfolge ermitteln. Die Auswahl und der Vergleich sind rein lesend. Datum und zuordenbarer Akteur erscheinen im Kontokontext. Fehlt ein Mitglied oder Stammdateneintrag, bleibt der Snapshot über einen neutralen Hinweis verständlich.
2. Alle gespeicherten Fachwerte der gewählten Fassung anzeigen. Der Vergleich zeigt geänderte Werte als Vorher/Nachher-Paare, einschließlich leerer Werte, Rhythmus und optionalem Fälligkeitstag. Von einer gebuchten V16-Ausführung führt die vorhandene `sourceRevisionId` direkt zur Fassung. Im Buchungsdetail den vorhandenen Herkunftshinweis für nachweislich generierte Buchungen um den Link ergänzen. Manuell verknüpfte Fälle bleiben über ihre belegte Ausführung erreichbar. Maßnahmen zum Verwerfen gehören zu V24.
3. Zuerst Diff, kontogebundene API und Realbrowser prüfen. Dann unabhängigen Review und alle Pflichtchecks ausführen. Das bewährte Profil mit zwei Mock-Workern beibehalten. Bei wiederkehrenden Testproblemen zuerst Trace und konkrete Anfrage sichern und den betroffenen Fall gezielt untersuchen.

| Dateien                                                                                                                                                                                                                                                                                                | Geplante Änderung                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `apps/api/src/services/recurrence-detail.ts`, `apps/api/src/routes/recurrence-detail.ts`, `packages/contracts/src/recurrence-mvp.ts`                                                                                                                                                                   | Revisionsdarstellung, direkte Auswahl und Vergleichsgrundlage mit Kontoprüfung.                   |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts`, `.html`, `.scss`, `recurrence-detail.service.ts`, `recurrence-revision-diff.ts`                                                                                                                                                | Auswahl, lesbare Fachwerte, Vergleich, Auditbereich und Herkunftslink aus der Verlaufsliste.      |
| `apps/api/src/routes/transactions.ts`, `packages/contracts/src/transactions.ts`, `apps/web/src/app/transactions/transactions-page/detail-editor/transaction-detail-editor.ts` und `.html`                                                                                                              | Autorisierte vorhandene Generator-Herkunft um Zielrevision ergänzen und verlinken.                |
| `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md`                                                                                                                                                                                                                                     | Vertrag und generiertes Inventar prüfen und bei Bedarf neu erzeugen.                              |
| `apps/api/tests/integration/recurrence-v11-detail.test.mjs`, `apps/api/tests/integration/recurrence-v14-booking.test.mjs`, `apps/web/src/app/accounts/recurrences/recurrence-revision-diff.spec.ts`, `apps/web/tests/e2e/recurrence-detail.real.spec.ts`, `apps/web/tests/e2e/recurrence-list.spec.ts` | Historische Herkunft, Diff, API-Kontogrenzen, Browser-Navigation und Mock-Vertragskompatibilität. |
| `docs/agents/runs/V17.md`                                                                                                                                                                                                                                                                              | Abnahme und Nachweislinks festhalten.                                                             |

## Abnahme

- **A-V17:** Version 1 → 2 ist verständlich, aktuelle und verworfene Fassungen sind erkennbar, und gebuchte Ausführungen bleiben der ursprünglichen Fassung zugeordnet. Deep-Links und Pagination funktionieren auch für lesende Mitglieder. Fremde oder fehlende Ziele zeigen keine fremden Daten. E2E-06 und GUI-13 werden für den Leseanteil belegt.
- **Q-V17:** Diff-Unit, API-Integration und Real-E2E belegen den Vergleich, unveränderte alte Snapshots, schreibfreie Reads und keinen Revisionseintrag nach Aktivieren/Deaktivieren. Anschließend unabhängiger Review und `npm run quality:full`. Datenbanktests laufen isoliert. Rohbelege kommen nach `../tobu-finance-support/agent-runs/V17/evidence/`.

**Originalquellen:** [Plan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V17, §25.V17, §59 und §61 · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) UC-R02 und E2E-06 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §0B.7 und GUI-06/07/13 · [Revisionsvertrag](../../architecture/recurrence-contract.md).

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen `GO V17`.

Nach `GO V17` werden auch `packages/contracts/src/endpoints.ts` und `packages/contracts/tests/recurrence-mvp-examples.mjs` für die erweiterte Revisionsabfrage sowie `apps/web/tests/e2e/recurrence-v14-booking.real.spec.ts` für den Herkunftslink im Buchungsdetail angepasst. Die bestehende Mock-Pagination bleibt mit ihren bisherigen Antworten kompatibel. Der V13-Integrationstest belegt die unveränderte Revisionsfolge beim Statuswechsel.

Im Realbrowser überschrieben verspätete Antworten mit identischen Buchungsdaten den im Editor gewählten Status. `transaction-detail-editor.ts` bindet den Formularentwurf deshalb an Änderungen der bearbeitbaren Basisdaten. `transaction-detail-editor.spec.ts` prüft die identische Antwort und eine echte Änderung der Basisdaten. Der echte Buchungsfluss mit Herkunftslink wird gezielt erneut geprüft.

In `recurrence-detail.component.spec.ts` prüft der Verlaufstest den Buchungslink und den neuen Quellversionslink über ihre Beschriftungen und vollständigen Ziele.

## Wiederaufnahme nach den zwei Realbrowser-Timeouts

- `apps/web/tests/e2e/account-time-zone.real.spec.ts` in einer frischen Testdatenbank messen. Authentifizierung, erster Write mit absichtlich verlorener Antwort, Reload und erneutes Speichern im Trace trennen. Weiterleitung auf das zwingend zu unterbrechende Reply begrenzen. Wiederholung per exaktem POST und sichtbarem Abschluss prüfen. Proof, gleicher Auftrag und genau ein Event bleiben Pflicht.
- `apps/web/tests/e2e/recurrence-v15-occurrence-actions.real.spec.ts` in den unabhängigen mobilen Freigabe-, Desktop-Vorschau- und Erzeugungs-/Konto-Wechselpfad teilen. Die vorhandenen Assertions und Screenshots den jeweiligen Fällen zuordnen. Fixture-Aufbau und UI-Schritte messbar machen.
- E2E-Typen und Format prüfen, beide Realbrowser-Dateien fokussiert ausführen und die Phasenlaufzeiten im V17-Archiv sichern. Die projekweiten Limits, Retries und Worker bleiben bestehen. Das vollständige Gate bleibt der gesonderte V17-Abnahmenachweis.

## V09-Reload vor dem Abschlusslauf

`apps/web/tests/e2e/recurrence-entry.real.spec.ts` erfasst den Overview-GET des Zielkontos vor dem SPA-Kontowechsel. Vor dem Reload prüft der Fall Status, vollständige Übertragung und Lesbarkeit des Antwortkörpers. Die gemeinsame Vertragsprüfung und die Reload-Assertions für Ensure, Buchung und Event bleiben aktiv. E2E-Typen, Format und fokussierten Realbrowserlauf prüfen. Bei Erfolg den vollständigen V17-Abschlusslauf im Vier-CPU-Profil ausführen.

## V11-Mockbrowser nach dem vierten Vollgate

`apps/web/tests/e2e/recurrence-list.spec.ts` erhält drei unabhängige Fälle für Filter und Rückkehr aus der Erstellungsmaske, Detail und Verlauf sowie Versionsseiten. Alle bisherigen Assertions bleiben erhalten. Den Rückweg aus der Erstellungsmaske als eigenen Ablauf vom Vorlagenfilter bis zur gerenderten Liste prüfen. Danach E2E-Typen, Format, Nachreview und die drei Fälle mit zwei Mockbrowser-Workern im Vier-CPU-Profil prüfen. Das Vollgate erst auf diesem grünen Stand starten.
