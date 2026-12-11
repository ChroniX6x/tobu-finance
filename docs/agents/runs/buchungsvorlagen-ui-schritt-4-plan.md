# Buchungsvorlagen – Schritt 4: Anlegen und Bearbeiten

Ausgangspunkt ist die [fertige Detailübersicht](buchungsvorlagen-ui-schritt-3.md) auf `35d25fc`. In diesem Schritt erhalten beide Vorlagenformulare dieselbe Feldanordnung und passende Bedienelemente aus dem installierten PrimeNG-Theme. Grundlage sind der [überarbeitete Entwurf](buchungsvorlagen-ui-entwurf-plan.md) und das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md). Der Nutzer hat Schritt 4 freigegeben.

## Vorgehen

1. **Felder und Vorschau angleichen.** Name, Art, Kategorie, Betrag und Notiz zusammen zeigen. Zahlungsquelle und gegebenenfalls zahlendes Mitglied direkt zuordnen. Startmonat, Wiederholungsintervall und Monatstag zusammen mit der Vorschau lesbar anordnen. Auf kleinen Bildschirmen folgen die Felder in derselben Reihenfolge untereinander. Die Unterschiede zwischen Anlegen und Bearbeiten, etwa betroffene offene Buchungen und die Bestätigung beim Speichern einer Revision, bleiben sichtbar.
2. **PrimeNG-Komponenten durchgängig verwenden.** `InputText`, `InputNumber`, `Textarea`, `Select`, `RadioButton`, `Checkbox`, `Button` und `Message` anhand des tatsächlichen Feldverhaltens einsetzen. Das gemeinsame Intervallfeld auf `Select` und `InputNumber` prüfen. Für den Startmonat einen PrimeNG-Monatswähler mit dem bestehenden `YYYY-MM`-Modell prüfen. Eine native Eingabe bleibt nur bei einer konkret dokumentierten Lücke, etwa wenn benötigte Tastatur- oder Eingabewege fehlen. Die Kategorie-Schnellerfassung und ihr eingebetteter Editor bleiben nutzbar.
3. **Speicherverhalten erhalten.** Leere Werte, Centbeträge, Monatsgrenzen und Feldfehler vor dem Schreiben prüfen. Anlegen behält die Entscheidung über die Buchung im aktuellen Monat. Bearbeiten behält Revisionskonflikte, Neuladen und die Bestätigung für betroffene Buchungen. Entwurf, Abbruch, Rückkehr zur Liste und Fokus bleiben Teil der Abnahme. Größere Änderungen an Bedienung oder Navigation vor der Umsetzung vorlegen.

Der Schritt umfasst beide Formulare und die darin verwendeten Steuerelemente. API, Datenmodell und fachliche Schreibregeln bleiben unverändert. Die übrigen Vorlagen- und Termindialoge folgen in einem eigenen Schritt.

## Dateien und gezielte Prüfung

| Dateien | Aufgabe |
| --- | --- |
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.html`, `.scss`, `.ts` und `recurrence-edit.component.html`, `.scss`, `.ts` | Felder, Vorschau, Meldungen und Aktionen im vorhandenen Theme angleichen. Die bestehenden Formular- und Speichermodelle weiterverwenden. |
| `apps/web/src/app/accounts/recurrences/recurrence-interval.component.ts`, `recurrence-form.scss`, `recurrence-form-choices.scss` | Gemeinsames Formularraster, Vorschau und Auswahlgruppen im vorhandenen Theme. Das Intervall verwendet PrimeNG Select. |
| `apps/web/tests/e2e/recurrence-list.spec.ts`, `recurrence-create.real.spec.ts`, `recurrence-edit.real.spec.ts`, `recurrence-v26-ux.real.spec.ts` | Betroffene Fälle für Feldzustände, Abbruch, Fokus und Fehler auswählen. Am isolierten lokalen Stack jeweils Anlegen und Bearbeiten speichern und das Ergebnis wieder öffnen. Kategorie-Schnellerfassung, Kontowechsel sowie die betroffenen Schutz- und Wiederherstellungspfade prüfen. |

Desktop und Mobil im hellen und dunklen Theme vergleichen und Tastaturbedienung prüfen. Vor Browserläufen die betroffenen Aufrufer, Testselektoren und Konvertierungen abgleichen. Nur betroffene Fälle ausführen und unabhängig reviewen lassen. Der zurückgestellte V16-Verlaufsfilter bleibt im abschließenden Vollgate.

Startmonat und Freitext-Intervall verwenden die PrimeNG-`InputText`-Direktive auf den nativen Feldern. Der Monatswähler bleibt eine segmentierte Eingabe mit dem unveränderten `YYYY-MM`-Wert. Das benutzerdefinierte Intervall muss ungültige Zahlen wie `601` sichtbar zur Korrektur behalten. PrimeNG `InputNumber` mit Grenzen normalisiert solche Eingaben. Aus demselben Grund behält der Monatstag beim Bearbeiten seine native Zahleneingabe. Die bestehenden Bereichsprüfungen bleiben wirksam.
