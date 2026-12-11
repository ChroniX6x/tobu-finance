# Buchungsvorlagen – Schritt 3: Detailübersicht

Ausgangspunkt ist die [fertige Vorlagenliste](buchungsvorlagen-ui-schritt-2.md) auf `5002e39`. Schritt 3 gestaltet die geöffnete Detailübersicht so, dass Stammdaten, nächste Termine, letzte Ausführungen und verfügbare Aktionen schnell zu finden sind. Grundlage sind der [Ist/Soll-Abgleich](buchungsvorlagen-ui-schritt-1-bestand.md), der [überarbeitete Entwurf](buchungsvorlagen-ui-entwurf-plan.md) und das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md). Der Nutzer hat Schritt 3 freigegeben.

## Was sich in der Ansicht ändern soll

1. **Kopf und Stammdaten lesbar anordnen.** Titel, Aktivstatus und Schließen bilden den Kopf. Die Stammdaten darunter nach Inhalt ausrichten und die bestehenden Werte einschließlich Quelle, Betrag, Rhythmus und Notiz vollständig übernehmen. PrimeNG-Buttons, Tags und vorhandene Theme-Stile nutzen.
2. **Termine und Ausführungen klar unterscheiden.** Die Vorschau und die letzten Ausführungen behalten ihre vorhandenen Informationen, Status und Buchungslinks. Auf breiten Ansichten Beträge, Datum und Status in wiederkehrenden Spalten ausrichten. Auf schmalen Ansichten beschriftet umbrechen. Eine PrimeNG-Tabellen- oder Listenkomponente nur einsetzen, wenn Links, Zeilenaktionen und die mobile Darstellung damit vollständig erhalten bleiben.
3. **Aktionen und Rückweg erhalten.** Bearbeiten, Vorlagenaktionen und Aktionen am Termin auf den bestehenden Rollen und Bedingungen lassen. Vorhandene PrimeNG-Menüs, Buttons und Meldungen wiederverwenden. Vorlagenverlauf und Versionen bleiben erreichbar. Klicks auf die Buchungslinks führen weiterhin zur konkreten Buchung. Schließen und Browser-Zurück stellen den bisherigen Listen- und Fokuskontext wieder her.

Der Umfang endet an der Detailübersicht und den von dort ausgelösten Einstiegen. Die Gestaltung von Verlaufs-/Versionsinhalten, Formularen, Dialoginhalten und Aktivitäten folgt in eigenen Schritten. API, Datenmodell und fachliche Schreibregeln werden für diese Gestaltung nicht geändert. Größere Änderungen an Navigation, Layout oder Bedienung vor der Umsetzung zur Freigabe vorlegen.

## Dateien und Prüfung

| Dateien | Aufgabe |
| --- | --- |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html`, `.scss`, bei Bedarf `.ts` | Bestand und sichtbare Zustände vollständig abgleichen. Layout, zugängliche Namen und PrimeNG-Komponenten im vorhandenen Theme umsetzen. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.spec.ts` | Betroffene Zustände und Aktionen gezielt prüfen. |
| `apps/web/tests/e2e/recurrence-list.spec.ts`, `recurrence-v15-occurrence-actions.real.spec.ts`, `recurrence-v23-delete.real.spec.ts` | Detailnavigation und Layout in beiden Themes prüfen. Terminänderung, Buchungslink und Tastaturbedienung des Löschmenüs im isolierten Stack nachweisen. Die Löschprüfung verwendet die Rollen von PrimeNG Menu. |

Desktop und Mobil jeweils im hellen und dunklen Theme prüfen. Tastaturfokus, geschlossene und geöffnete Menüs, Lade-, Leer- und Fehlerzustände sowie das Verhalten mit langen Werten in den Abgleich aufnehmen. Betroffene Tests und unabhängigen Review bündeln. Das abschließende Vollgate umfasst weiterhin den aus Schritt 2 zurückgestellten Verlaufsfilter V16.

Nach dem Zeitlimit im V23-Doppelszenario hat der Nutzer die Aufteilung freigegeben. Löschen mit Wiederherstellung und der Deaktivierungseinstieg bei geschützter Vorlage erhalten jeweils ein eigenes Testkonto und eine eigene Fallfrist. Die bisherigen Prüfungen bleiben enthalten. Der Real-Browser-Nachlauf beschränkt sich auf V23.
