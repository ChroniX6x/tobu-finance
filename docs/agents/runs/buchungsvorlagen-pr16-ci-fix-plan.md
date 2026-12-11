# Buchungsvorlagen – PR #16: Vorabplan für den CI-Fix

Auf `e4e23e2` scheitern die Browserprüfungen in beiden CI-Jobs. Die Logs zeigen dieselben zwei Fehlerarten. Ein globaler Selektor für die Datumsauswahl trifft auch den Monatsfilter der Buchungsliste. Beim Zurücksetzen des Vorlagenverlaufs sind während des Ansichtswechsels kurz zwei Verlaufsbereiche im DOM.

| Datei                                              | Korrektur                                                                                                                                                                                                   |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/tests/e2e/calendar-cross-zone.spec.ts`   | Im Datumstest das Panel des Felds „Datum“ über dessen `aria-controls` verwenden. Den Vormonat und den Tag in diesem Panel wählen. Die Prüfung des exakten PATCH-Datums in allen vier Zeitzonen beibehalten. |
| `apps/web/tests/e2e/recurrence-list.spec.ts`       | Beim Zurücksetzen auf den einzelnen verbleibenden Verlaufsbereich warten. Leere Monatswerte und verschwundene Fehlermeldung weiterhin prüfen.                                                               |
| `docs/agents/runs/buchungsvorlagen-pr16-ci-fix.md` | Historischen CI-Fehler, gezielte Prüfung und Stand des Vollgates dokumentieren.                                                                                                                             |

Die beiden betroffenen Testdateien gemeinsam ausführen sowie Typen, Lint, Format und Diff prüfen. Der vollständige Lauf bleibt in der PR-CI.

## Fortsetzung nach dem zweiten CI-Lauf

Auf `8dcccb0` sind Windows und alle Mock-Browserfälle grün. Der Nutzer hat die Fortsetzung für den verbleibenden V13-Fehler freigegeben.

- In `apps/web/tests/e2e/recurrence-lifecycle.real.spec.ts` dient der Deaktivierungsdialog als Bereich für seine Links und Aktionen. Vor dem Schließen des Detailpanels den Dialogabschluss abwarten und beide „Schließen“-Aktionen im Detailpanel eindeutig adressieren.
- Die bestehende Lifecycle-Spezifikation am isolierten lokalen Stack ausführen. E2E-Typen, Lint, Format und Diff prüfen, unabhängig reviewen lassen und den bestehenden Run-Bericht ergänzen. Das Vollgate läuft anschließend im PR.
