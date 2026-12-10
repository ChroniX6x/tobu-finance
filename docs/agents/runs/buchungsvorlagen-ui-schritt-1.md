# Buchungsvorlagen – Schritt 1

[Vorabplan](buchungsvorlagen-ui-schritt-1-plan.md) · [Ist/Soll-Abgleich](buchungsvorlagen-ui-schritt-1-bestand.md) · `feature/recurrences_2`, HEAD `e5a7dd7`, uncommitteter Arbeitsbaum.

Die Listenroute ist `/accounts/:accountId/transactions/recurrences`. Der bisherige Einstieg mit `?view=templates` und die vorhandenen Detail-, Verlaufs-, Versions-, Zuordnungs- und Anlege-URLs bleiben erreichbar. Die PrimeNG-Registerkarten gehören zu den tatsächlichen Panels. In Vorlagenliste, Detail und Formular bleibt **Buchungen** markiert. Die klickbare Zeilenfläche führt zur Vorlage. Das Zeilenmenü bleibt ein separates Bedienelement. **Schließen** führt zur Liste zurück und nutzt die vorhandene Wiederherstellung von Fokus und Scrollposition.

Nach bestätigtem Anlegen aus der Liste öffnet sich die angelegte Vorlage. Die Save-Wiederaufnahme bei unbekanntem Ergebnis bleibt erhalten. Der Direktlink auf eine Buchung erhält eine sichtbare Aktion **Alle Buchungen anzeigen**. Der Einzelabruf überlagert gewöhnliche Filter nur im Request. Beim Entfernen des Einzelfilters wird seine Buchung abgewählt und die gewöhnliche Liste mit ihren Filtern geladen. Ein späterer Toolbar-Abruf kann die Abwahl nicht rückgängig machen.

Der erste Mock-Lauf fand einen verlorenen Fokus am Schließen-Button. Die vorhandene Fokuslogik bindet jetzt an den nativen Button mit PrimeNG-Direktive. Der unabhängige Review prüfte außerdem Filtererhalt beim Tabwechsel, die Tab-Panel-Verknüpfung und das Abwählen der direkt verlinkten Buchung bei parallelen Folgeabrufen. Die Befunde wurden korrigiert und nachgeprüft.

## Prüfumfang

- 25 Mock-Browserfälle aus `recurrence-list.spec.ts` und `transactions-page.spec.ts` bestanden. Darin enthalten sind der alte URL-Einstieg, Zeilenfläche, getrenntes Menü, Tabwechsel mit Filtern, Fokus und Formulare bei 390, 800 und 1440 Pixeln.
- Der gezielte Theme-Nachlauf bestand mit dem vorhandenen App-Umschalter. Die hellen und dunklen Screenshots wurden visuell geprüft.
- Im isolierten Realbrowserlauf bestanden Auth-Setup, V16, drei V25- und drei V26-Fälle. Darunter sind die Wiederaufnahme nach verlorener Anlegeantwort, der Einzelfilter-Reset und die Wiederherstellung von Fokus und Scrollposition. V10 meldete einen Locatorfehler bei der erwarteten Anzahl der primären Konto-Tabs. Im zweiten Lauf bestanden außerdem alle drei V13-Fälle einschließlich Kontowechsel. Der zuletzt korrigierte V10-Locator orientiert sich an der im DOM nachgewiesenen Registergruppe.
- Gezieltes Prettier, ESLint, TypeScript für App und E2E sowie `git diff --check` bestanden. Der Review des letzten Zustandsabgleichs fand keine weiteren Blocker.

Der isolierte V10-Nachlauf bestand einschließlich Authentifizierungssetup (2/2). Damit sind alle 11 ausgewählten fachlichen Realbrowserfälle über die belegten Läufe bestanden. Der Nachlauf prüfte die vier Konto-Tabs und die zwei Buchungsuntertabs getrennt. Die vorherigen Fehler betrafen die Auswahl der Testelemente. Die Nachweise sind im [Archivmanifest](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-ui-schritt-1/MANIFEST.json) festgehalten.

**A-Status für Schritt 1:** Die geplanten Navigationsabläufe sind durch die gezielten Prüfungen belegt. **Q-Status:** Gezielte Prüfungen und unabhängiger Review bestanden. Ein Vollgate für diesen Stand steht aus. Die Änderungen liegen uncommittet vor. Weitere Gestaltungspakete warten auf ihre Freigabe.
