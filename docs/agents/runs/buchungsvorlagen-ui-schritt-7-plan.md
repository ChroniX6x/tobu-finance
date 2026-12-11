# Buchungsvorlagen – Schritt 7: Verlauf und Versionen

Ausgangspunkt ist Schritt 6 auf `e371403`. Die beiden Unteransichten im Vorlagendetail sollen dieselben PrimeNG- und Theme-Muster wie die Detailübersicht verwenden. Grundlage sind der [UI-Entwurf](buchungsvorlagen-ui-entwurf-plan.md) und das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md). Der Nutzer hat Schritt 7 freigegeben.

## Vorgehen

1. **Verlaufsfilter angleichen.** Status, Quelle und Sortierung mit PrimeNG `Select` darstellen. Monatsfilter wie in Schritt 4 zunächst als segmentierte Monatseingabe mit `pInputText` vorsehen, damit Tastatureingabe und `YYYY-MM` erhalten bleiben. Anwenden, Zurücksetzen und Seitenwechsel mit Theme-Schaltflächen gestalten. Filter, Fehlermeldungen, Cursor und Browser-Zurück erhalten.
2. **Verlaufszeilen lesbarer machen.** Solltermin und Sollbetrag klar von tatsächlichem Datum, Buchungsmonat, Betrag und Status absetzen. Links zur Buchung und Quellversion sowie Termin- und Zuordnungsaktionen erhalten. Die gemeinsame Zeilenvorlage mit der Detailübersicht vor Änderungen abgleichen. `Table` oder `DataView` nur einsetzen, wenn beschriftete Mobilzeilen, Links und mehrere Aktionen pro Ausführung vollständig erhalten bleiben.
3. **Versionen und Änderungen nachvollziehbar zeigen.** Auswahl, aktuelle und verworfene Fassung sowie den Vergleich mit der vorherigen Version visuell unterscheiden. Ein Direktlink öffnet weiterhin die gewünschte Version, auch wenn sie auf einer anderen Seite liegt. Wenn keine frühere Version existiert, bleibt die Konfiguration lesbar. Die Bedingungen für das Verwerfen und der anschließende Rückweg bleiben wie in Schritt 6.

Der Umfang umfasst Verlauf und Versionen innerhalb des Vorlagendetails. Die zugehörigen Zielansichten für Buchungsverknüpfung und Zuordnung sowie die Aktivitätsvorschau folgen separat. Die API-Verträge und fachlichen Regeln bleiben unverändert. Größere Änderungen an Navigation oder Interaktion vor der Umsetzung vorlegen.

## Dateien und gezielte Prüfung

| Dateien | Aufgabe |
| --- | --- |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html`, `.scss` und bei Bedarf `.ts` | Verlaufsfilter, Zeilen und Versionsvergleich im vorhandenen Theme umsetzen. Positions- und Routingverhalten erhalten. |
| `apps/web/tests/e2e/recurrence-list.spec.ts` und `recurrence-detail.real.spec.ts` | Mock-Fälle für Filter, Cursor, Versionswahl und Rückkehr auswählen. Den V16-Fall am isolierten lokalen Stack gezielt prüfen, da dieses Paket den Verlaufsfilter direkt ändert. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.spec.ts` | Den bestehenden Routingtest zur Sortierauswahl an die PrimeNG-Formularbindung anschließen. |
| Betroffene Fälle aus `apps/web/tests/e2e/recurrence-v24-discard.real.spec.ts` und bei geänderten Links `recurrence-v20-link.real.spec.ts` oder `recurrence-v21-assignment.real.spec.ts` | Den Einstieg aus der umgestalteten Ansicht und mindestens einen betroffenen Rückweg mit echten Daten prüfen. |

Desktop und Mobil im hellen und dunklen Theme prüfen. Tastatur, Fokus, lange Werte und Leer- und Fehlerzustände einbeziehen. Prüfungen pro betroffener Funktion bündeln und unabhängig reviewen lassen. Der offene V13-Nachweis bleibt für das abschließende Vollgate vorgemerkt.
