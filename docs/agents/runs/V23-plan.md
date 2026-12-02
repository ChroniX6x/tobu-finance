# V23 – Eine Buchungsvorlage vollständig löschen

**Ausgangslage.** `feature/recurrences_2` auf `dbd3722`, Arbeitsbaum vor der Planung sauber. [V22](V22.md) hat das Löschen einzelner manuell verknüpfter Buchungen abgenommen. V23 betrifft die Vorlage selbst und folgt D-11 mit der Activity-Regel aus DEC-0050.

## Was der Nutzer sehen soll

Der Kontoinhaber öffnet „Vorlage löschen“ im Aktionsmenü der Vorlagendetails. Die Vorschau zeigt, wie viele offene automatisch erzeugte Buchungen, Teilbuchungen und ausgesetzte Termine entfernt würden. Sie nennt bearbeitete offene Buchungen einzeln. Eine unbenutzte Vorlage kann ebenfalls gelöscht werden. Sobald eine gebuchte oder manuell zugeordnete Buchung oder eine andere geschützte Referenz von der Vorlage abhängt, erklärt der Dialog die Sperre und bietet bei einer aktiven Vorlage „Deaktivieren“ an. Zum Löschen muss der Inhaber den Vorlagennamen eingeben und bestätigen.

## Umsetzung

1. **Schreibfrei prüfen.** Den vorgesehenen Owner-Endpunkt `delete-preview` anbinden. Vorlagenstand, Revisionen, Vorkommen und Buchungen im Konto abgleichen. Auch Buchungen berücksichtigen, deren ursprüngliche Erzeugungsherkunft auf diese Vorlage zeigt, obwohl ihre aktuelle Zuordnung inzwischen woanders liegt oder gelöst wurde.
2. **Bestätigung an die Vorschau binden.** Im bestehenden Konto-Endpunkt für die Vorlage den Namen, die Version und den gezeigten Datenstand erneut prüfen. In derselben MongoDB-Transaktion nur die freigegebenen offenen Buchungen samt Teilen, die Vorkommen und die Vorlage samt Revisionen entfernen. Genau ein datensparsames `recurrence.deleted` gemeinsam speichern. Frühere Kontoaktivitäten bleiben lesbar.
3. **Sicher zurück zur Liste.** Bei 409 eine frische Vorschau und Bestätigung verlangen. Nach Antwortverlust den autorisierten Zustand und das passende zentrale Löschereignis prüfen. Ein erneutes DELETE nach erfolgreicher Löschung ergibt 404. Nach bestätigtem Erfolg Liste und Auswahl aktualisieren. Das Verwerfen einzelner Revisionen folgt in V24.

## Geplante Dateien

| Dateien | Aufgabe |
| --- | --- |
| `packages/contracts/src/recurrence-mvp.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/recurrence-mvp-examples.mjs`, `packages/contracts/tests/recurrence-mvp.test.mjs`, `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md` | Vorhandene P03-Verträge für Vorschau und DELETE ergänzen. Namensbestätigung, betroffene Buchungen und Vorschauversion gemeinsam typisieren. |
| `apps/api/src/routes/recurrence-detail.ts`, `apps/api/src/services/recurrence-delete.ts` (neu), `apps/api/src/services/recurrence-link.ts` | Owner-Vorschau und atomare Löschung. V20-Prüfungen zur Erkennung bearbeiteter Pendings wiederverwenden. Vorhandene Konto- und Activity-Schreibgrenzen nutzen und Referenzen in beiden Richtungen prüfen. |
| `apps/api/src/services/recurrence-detail.ts` | Bestehende Persistenztypen für Revisionen, Vorkommen und Vorlagen im Löschservice wiederverwenden. |
| `apps/api/src/config/recurrence-features.ts`, `apps/api/tests/fixtures/activity-stack.mjs`, `scripts/test-stack.mjs` | V23 in isolierten Tests freischalten. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts` und `recurrence-detail.component.html` im selben Ordner, `apps/web/src/app/accounts/recurrences/recurrence-detail.service.ts`, `apps/web/src/app/accounts/recurrences/recurrence-delete.component.ts` und `recurrence-delete.component.html` (neu) | Aktionsmenü, Vorschau, Namensbestätigung und Sperrgrund mit dem bestehenden Deaktivieren-Dialog und der Listenaktualisierung verbinden. |
| `apps/web/src/app/accounts/recurrences/recurrence-list.component.html` | Nach der Löschung den bestehenden Reload der Liste auslösen. Die Liste bleibt beim Schließen der Detailansicht montiert. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.scss` | Detailaktionen auch in einem schmalen Panel vollständig anzeigen. Der Realbrowser-Abgleich hat einen abgeschnittenen Deaktivieren-Button gezeigt. |
| `apps/api/tests/integration/recurrence-v23-delete.test.mjs`, `apps/web/tests/e2e/recurrence-v23-delete.real.spec.ts`, `docs/agents/runs/V23.md` | Laufzeitnachweise und Übergabe. |
| `apps/web/tests/e2e/helpers/test-fixture.ts` | Den Antwortkörper der echten Konfliktvorschau vor der Weitergabe an Chrome erfassen und dem bestehenden Vertragsprüfer für genau diesen Request bereitstellen. |

## Abnahme

- **A-V23:** IT-30–33, den Löschteil von IT-37, E2E-10 und GUI-12 abdecken. Im Realbrowser die Vorschau mit mehreren offenen Buchungen und einem bearbeiteten Eintrag, Abbruch, falschen Namen, erfolgreiche Bestätigung sowie die Sperre mit „Deaktivieren“ prüfen. Eine unbenutzte Vorlage und korrekte Löschanzahlen in der API prüfen.
- **Q-V23:** Mit isolierter API/MongoDB Owner, Member und Fremdkonto prüfen. Gebuchte und manuell verknüpfte Buchungen sowie geschützte Erzeugungsreferenzen müssen den gesamten Vorgang blockieren. Ensure, Buchen und Verknüpfen gegen DELETE laufen lassen. Fehler vor Eventinsert und Commit einwerfen und anschließend Daten und Activity prüfen. R-EV-16–18 einschließlich Actor, genau eines Löschereignisses, lesbarer bisheriger Activity, fehlender toter Links und Antwortverlust nachweisen.
- Betroffene V14-/V15-/V20-, Ensure- und Activity-Regressionen anhand des tatsächlichen Diffs auswählen. Reale Läufe seriell starten. Unabhängiger Schlussreview und externe Nachweise unter `../tobu-finance-support/agent-runs/V23/`. Das Vollgate folgt in V28.

**Quellen.** [Originalplan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V23, §25.V23, §53.2, IT-30–33/37, R-EV-16–18 und §61.8 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) Kontomonat · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) DEC-0050 und EIT-29 · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) Abschnitt 7 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §§0B.2/0B.3 und GUI-12 · [P03-Vertrag](../../architecture/recurrence-contract.md).

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V23.
