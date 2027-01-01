# Volleyball Coach

Live: https://fischeld.github.io/coach/

Trainings, Teams und Anwesenheit für Volleyball. Nur der App-Code liegt hier. **Keine Daten.**

## iPhone
Adresse in Safari öffnen → Teilen → „Zum Home-Bildschirm“ → Hinzufügen.

## Funktionen

- Daten liegen nur auf dem jeweiligen Gerät.
- Abgleich zwischen iPhone und iPad über eine Datei in der eigenen iCloud Drive (Termine → 🔄).
- Teams: Ordner mit 3er-, 6er- oder Beach-Teams, zufällige Einteilung, Spielplan (bei 3ern spielt jedes Dreierteam einmal mit jedem anderen zusammen) und Turnierbaum.
- Anwesenheit: Nur eintragen, wer da war. Bei einem Training mit Einträgen haben alle anderen automatisch gefehlt. Gastspieler pro Trainingstag.

## Verschlüsselter Abgleich

Die App kann einen Datenstand **verschlüsselt und pseudonymisiert** in ein privates GitHub-Repository schreiben, damit ein Assistent (Remi) Trainings vorbereiten kann. Namen und Trikotnummern verlassen das Gerät nicht. Videos werden nicht übertragen. In diesem Repository liegt weiterhin nur der App-Code.

### Privates Repository und Token

1. Ein **neues, privates** Repository anlegen, zum Beispiel `coach-data`. Nicht `Fischeld/coach` verwenden.
2. Ein fine-grained Personal Access Token erstellen, das **nur** dieses eine Repository darf: Contents **lesen und schreiben**, sonst keine Rechte.
3. Eine lange, einzigartige Passphrase wählen. Dieselbe Passphrase entschlüsselt den Datenstand, die Empfehlungen und den Einrichtungslink.

Die App lädt vor jedem Schreiben `GET /repos/{owner}/{repo}` und bricht ab, wenn das Repository nicht privat ist oder `Fischeld/coach` ist.

### Einrichtung per Link

Remi erzeugt einen Link. Elias öffnet ihn und tippt nur die Passphrase.

```bash
COACH_SYNC_REPO='owner/coach-data' \
COACH_SYNC_TOKEN='github_pat_…' \
COACH_SYNC_PASSPHRASE='…' \
node tools/make-setup-link.mjs
```

Der Link hat die Form `https://fischeld.github.io/coach/app.html#vcsetup=…`. Repository und Token stecken verschlüsselt im **Fragment**. Der Browser schickt Fragmente nicht an den Server. Die App entfernt `#vcsetup=` sofort mit `history.replaceState`, noch bevor der Service Worker oder ein Netzwerkzugriff läuft. Danach fragt sie nach der Passphrase, prüft dass das Repository privat ist, und speichert Repository, Token und Passphrase nur auf dem Gerät. Eine falsche Passphrase wird gemeldet, ohne etwas zu speichern.

Den Link trotzdem vertraulich behandeln: Wer ihn hat, hat den verschlüsselten Token. Ohne Passphrase ist er nicht lesbar.

Manuell geht es auch: Einstellungen → Automatische Synchronisation → Repository (`owner/name`), Token, Passphrase, Schalter **An**. **Jetzt synchronisieren** stößt den Abgleich sofort an. **Zugangsdaten löschen** entfernt Token und Passphrase nur auf diesem Gerät.

### Was geschrieben wird

Nach dem Speichern (etwa 10 Sekunden gebündelt) und beim Öffnen schreibt die App `data.enc.json`. Die Datei ist eine Hülle:

```json
{ "v": 1, "alg": "AES-256-GCM", "kdf": "PBKDF2-SHA256", "iter": 600000, "salt": "…", "iv": "…", "ct": "…" }
```

`salt`, `iv` und `ct` sind Base64. Der Schlüssel kommt aus PBKDF2-SHA256 mit 600000 Runden, danach AES-256-GCM. Keine Videos, kein Token, keine Passphrase.

### Pseudonymisierung

Jeder Spieler bekommt lokal ein festes Alias wie `S7`: eine Zufallszahl, unabhängig von Name und Trikotnummer. Gäste eines Termins bekommen `G1`, `G2`, … Das Alias liegt am Spieler bzw. Gast in den Daten auf dem Gerät. Die Zuordnung Alias → Name wird nicht mitgeschickt und steht nicht in `data.enc.json`.

Im Klartext stehen Spieler nur als `{alias, pos, stats}`. Kein Name, keine Trikotnummer, keine interne Id. Anwesenheit und `who` in Trainings nutzen Aliase statt Ids. Gäste sind nur Anzahl plus Alias, ohne Namen. Notizen und Titel von Trainings, Gastnamen, Kalendertitel und Orte gehen nicht mit. Vom Kalender bleiben Zeitpunkt, Termin-Id und `isTraining`. Übungsnamen, Kategorien und Beschreibungen bleiben lesbar.

Empfehlungen beziehen sich auf diese Aliase (`who: ["S7"]`). Die App setzt sie für die Anzeige wieder in Namen um. Ein unbekanntes Alias bleibt als Alias stehen.

```bash
COACH_SYNC_PASSPHRASE='…' node tools/decrypt.mjs data.enc.json
```

### Empfehlungen von Remi

Remi legt in dasselbe private Repository `recommended.enc.json` – dieselbe Hülle, dieselbe Passphrase. Der Klartext ist eine Liste von Plänen:

```json
[
  {
    "id": "remi-2026-12-09",
    "title": "Training Dienstag",
    "date": "2026-12-09",
    "eventId": null,
    "note": "",
    "source": "remi",
    "createdAt": "2026-12-09T18:00:00.000Z",
    "rationale": "Fokus Annahme.",
    "items": [
      { "ex": "vorhandene-uebungs-id", "dur": 15, "who": "all" },
      {
        "ex": "",
        "dur": 10,
        "who": ["S7"],
        "newExercise": { "name": "Neue Übung", "cat": "Annahme", "sub": "Technik", "dur": 10, "desc": "Ablauf …" }
      }
    ]
  }
]
```

`ex` verweist auf eine vorhandene Übung. `newExercise` ist ein Vorschlag, der in der App sichtbar ist und erst mit **In die Bibliothek** in die eigene Sammlung kommt. `who` ist `"all"` oder eine Liste von Aliasen (`S7`, bei Gästen `G1`). `eventId` ist die Id des Termins aus dem Datenstand. Eine neue Empfehlung braucht eine neue `id`; ausgeblendete Ids bleiben ausgeblendet.

```bash
COACH_SYNC_PASSPHRASE='…' node tools/encrypt.mjs plaene.json recommended.enc.json
```

Die App liest die Datei beim Öffnen, wenn sie wieder sichtbar wird, und bei **Jetzt synchronisieren** – erst nachdem das Repository als privat geprüft wurde. Im Reiter Training und am passenden Termin steht **Empfohlen von Remi**, optisch getrennt und nur zum Lesen. **Als eigenes Training übernehmen** legt eine Kopie an (`origin: "remi"`) und ändert bestehende Trainings nicht. **Ausblenden** verwirft einen Vorschlag nur auf diesem Gerät.

### Scriptable

Dieselbe Seite läuft in der Scriptable-WebView (`host.js` lädt `app.html`). `fetch` zu `https://api.github.com` funktioniert dort: die GitHub-API erlaubt GET und PUT mit `Authorization` per CORS. Ein Umweg über `host.js` ist nicht nötig, der Token geht nicht in die iCloud-Datei. Zugangsdaten liegen im localStorage der WebView (`vbcoach.ghcred`). Der Einrichtungslink gilt für `app.html` im Browser.

### Tests

```bash
node --test tools/sync.test.mjs
```

Node 18 oder neuer, ohne zusätzliche Pakete.

## Deploy
Push auf `main` → GitHub Pages. Bei jeder Änderung in `sw.js` die Cache-Version (`coach-vNN`) hochzählen.
