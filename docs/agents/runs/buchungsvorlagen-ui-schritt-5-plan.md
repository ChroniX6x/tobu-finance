# Buchungsvorlagen – Schritt 5: Vorlagen- und Terminaktionen bestätigen

Ausgangspunkt sind die [abgenommenen Formulare](buchungsvorlagen-ui-schritt-4.md) auf `8ce6da4`. In diesem Schritt erhalten Aktivieren, Deaktivieren, Aussetzen und Aufheben eine einheitliche Bestätigung im vorhandenen PrimeNG-Theme. Grundlage sind der [Entwurf der Terminbestätigung](buchungsvorlagen-ui-entwurf-plan.md) und das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md). Der Nutzer hat Schritt 5 freigegeben.

## Vorgehen

1. **Aktivieren aus Liste und Detail angleichen.** Die vorhandene Ja-/Nein-Bestätigung mit PrimeNG `ConfirmDialog` umsetzen. Falls für den aktuellen Monat eine Entscheidung nötig ist, die bisherigen Möglichkeiten in einem `Dialog` mit beschrifteter Auswahl anbieten. Die fachlichen Bedingungen und die bestehende Befehlskennung bei erneuter Anfrage erhalten. Abbruch führt zu keiner Änderung.
2. **Deaktivierung mit Buchungsvorschau in einen Dialog setzen.** Betroffene offene Buchungen, ihre Links und den Hinweis zum Erhalt bereits vorhandener Buchungen übernehmen. Den bestehenden URL-Einstieg und die Rückkehr aus einer verlinkten Buchung erhalten. Ein verspäteter Vorschau-Request für ein anderes Konto oder eine andere Vorlage darf den aktuellen Dialog weder öffnen noch befüllen.
3. **Aussetzen und Aufheben gemeinsam gestalten.** Den Monat, die Folgen für offene Buchungen und Teilbuchungen sowie die verfügbaren Optionen zum Aufheben vollständig anzeigen. Vorschau, Terminverlauf und bestehende Schutzbedingungen bleiben maßgeblich. Während einer laufenden Anfrage Mehrfachausführung verhindern. Bei Abbruch und nach Abschluss den Fokus an den Auslöser zurückgeben, soweit dieser noch vorhanden ist.

Der Schritt umfasst diese vier Aktionen. Löschen, Versionsverwerfen und das Verlassen ungespeicherter Formulare bleiben eigene Arbeiten. Der vorhandene Einstieg vom gesperrten Löschdialog zur Deaktivierungsbestätigung gehört zur Abnahme. Änderungen an Navigation oder Interaktion über die geplante Dialogdarstellung hinaus vor der Umsetzung vorlegen.

## Dateien und gezielte Prüfung

| Dateien | Aufgabe |
| --- | --- |
| `apps/web/src/app/accounts/recurrences/recurrence-activation-dialog.component.ts` | Dieselbe Aktivierungsbestätigung und Monatswahl in Liste und Detail nutzen. Bei notwendiger Monatsentscheidung die Kennung und Version des begonnenen Vorgangs weiterverwenden. |
| `apps/web/src/app/accounts/recurrences/recurrence-list.component.ts` und `.html` | Aktivierungsbestätigung und Monatsentscheidung am Listenmenü anschließen. Deaktivierungslink und Listenkontext erhalten. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts`, `.html` und `.scss` | Aktivierungs-, Deaktivierungs- und Termindialoge im vorhandenen Theme umsetzen. Inhalte, Fokus, Routenkontext und aktualisierte Detailwerte prüfen. |
| `apps/web/tests/e2e/recurrence-lifecycle.real.spec.ts`, `recurrence-v15-occurrence-actions.real.spec.ts` und der betroffene Fall aus `recurrence-v23-delete.real.spec.ts` | Echte Bestätigung und Abbruch, Konflikt, Kontowechsel, Buchungslink, Deaktivierung aus dem Löschdialog sowie Änderungen an Termin und Buchung im isolierten lokalen Stack prüfen. Erwartete Browser-Prompts auf die neuen UI-Dialoge umstellen. |

Vor Änderungen die bestehenden Bedingungen je Aktion abgleichen. Desktop und Mobil in beiden Themes prüfen, einschließlich initialem Fokus, Escape, Rückkehr und laufender Anfrage. Geänderte Tests, Typprüfung und unabhängigen Review bündeln. V16 bleibt für das abschließende Vollgate vorgemerkt.
