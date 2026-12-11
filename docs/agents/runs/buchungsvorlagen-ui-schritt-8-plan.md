# Buchungsvorlagen – Schritt 8: Buchungssuche und Zuordnung

Ausgangspunkt ist Schritt 7 auf `be946a7`. Der Nutzer hat Schritt 8 freigegeben. Grundlage sind der [UI-Entwurf](buchungsvorlagen-ui-entwurf-plan.md) und das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md).

1. **Buchung und Ziel suchen.** Die Filter und Aktionen mit PrimeNG `InputText`, `Select` und `Button` gestalten. Native Datum-, Monats- und numerische Eingaben behalten die bisherigen Tastaturwege, unveränderte Werte und die bestehende Fehlerprüfung. Sie verwenden die PrimeNG-`InputText`-Direktive. Treffer und Verfügbarkeit im vorhandenen Theme lesbar darstellen.
2. **Zuordnung verständlich bestätigen.** Erwarteten Termin, bisherige und gewählte Buchung sowie Auswirkungen auf offene Buchungen getrennt darstellen. Bestätigungen, Konfliktmeldungen, Wiederherstellung und Auswahl für den aktuellen Monat mit den passenden PrimeNG-Steuerelementen zeigen. Die vorhandenen Links, Schutzbedingungen und Schreibabläufe erhalten.

| Dateien                                                                                            | Aufgabe                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/app/accounts/recurrences/recurrence-link-candidates.component.html` und `.ts`        | Suchfilter, Treffer, Vergleich und Bestätigung im vorhandenen Theme umsetzen.                                                                                           |
| `apps/web/src/app/accounts/recurrences/recurrence-link-target.component.html` und `.ts`            | Zielwahl, Suchergebnis, Vorschau und Rücklinks angleichen.                                                                                                              |
| `apps/web/src/app/accounts/recurrences/recurrence-assignment.component.html` und `.ts`             | Ändern und Lösen mit dem bisherigen Vergleich, den Wahlmöglichkeiten und Meldungen gestalten.                                                                           |
| `apps/web/tests/e2e/recurrence-v20-link.real.spec.ts` und `recurrence-v21-assignment.real.spec.ts` | Echte Such-, Zuordnungs- und Rückwege am isolierten lokalen Stack prüfen, einschließlich Konflikt und Wiederherstellung. Desktop und Mobil sowie beide Themes erfassen. |

Auch die bestehende V19-Spezifikation `recurrence-candidates.real.spec.ts` ausführen. Sie prüft den Datumsfilter, die Tastaturauswahl und den Kontowechsel auf der geänderten Suchseite.

Geänderte Typen, Format und Lint prüfen und einen unabhängigen Review durchführen. Schritt 9 bleibt die Aktivitätsvorschau. Das abschließende Vollgate einschließlich des offenen V13-Nachweises läuft nach Abschluss der UI-Arbeiten in der PR-CI. Bis dahin gelten gezielte Prüfungen je Schritt.
