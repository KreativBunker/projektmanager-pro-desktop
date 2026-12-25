# ProjektManager Pro – Desktop App

## Projektübersicht

Electron-basierte Desktop-App für ProjektManager Pro (WordPress). Unterstützt macOS, Windows und Linux.

## Technologie

- **Runtime**: Electron 45+ (macOS 13+, Windows/Linux 64-Bit)
- **Auto-Updates**: electron-updater (GitHub Releases)
- **Build-System**: electron-builder
- **Sprache**: JavaScript (Node.js)

## Projektstruktur

- `main.js` – Electron Hauptprozess
- `preload.js` – Sicherheitsbrücke (Context Bridge) für die ProjektManager-Ansicht (nur Portal-Funktionen)
- `settings-preload.js` – Brücke für Einrichtungsassistent und Einstellungsfenster
- `site-view.js` – ProjektManager-Ansicht: Navigation, Rechte, Anmeldung, Neuversuch bei Ausfall
- `downloads.js` – Downloads aus dem Portal
- `ipc-guard.js` / `external.js` – Absenderprüfung für IPC, Öffnen externer Links
- `lib/` – reine Logik ohne Electron, getestet in `tests/` (`npm test`)
- `shell.html` / `shell.js` / `shell-preload.js` – Tab-Leiste des Hauptfensters (ProjektManager | Telefon 3CX) inkl. Verbindungsstatus
- `threecx.js` – 3CX-Integration (eingebetteter Web-Client, Verbindungs-Monitor, Anrufer-Popup)
- `caller-popup.*` – natives Anrufer-Popup
- `setup.js` / `setup.html` – Einrichtungsassistent
- `config.js` / `config.html` – Einstellungsfenster
- `store.js` – Konfigurationsspeicher (JSON)
- `theme.js` / `theme-page.js` – Hell/Dunkel der eigenen Fenster, gemeldet vom Portal (kein eigener Schalter)
- `assets/pmp-tokens.css` – Farbliste, unveränderte Kopie aus projektmanager-pro (Prüfsumme in `tests/theme.test.js`)
- `electron-builder.config.js` – Build-Konfiguration (eingebunden über `build.extends` in `package.json`; macOS-Signierung abhängig von Zertifikat, siehe `SIGNING.md`)
- `scripts/` – Build- und Hilfsskripte
- `assets/` – Icons und Ressourcen

## Verbindliche Regeln

### Versionserhöhung bei Merge

**Bei jedem Merge in `main` muss die Version in `package.json` erhöht werden.**

- Verwende Semantic Versioning: `MAJOR.MINOR.PATCH`
- PATCH: Bugfixes, kleine Korrekturen
- MINOR: Neue Features, Verbesserungen
- MAJOR: Breaking Changes, Inkompatibilitäten
- Details siehe: `.claude/skills/version-increment.md`

## Build & Release

- Builds werden durch Git-Tags (`v*`) via GitHub Actions ausgelöst
- Workflow: `.github/workflows/build-and-release.yml`
- Testlauf: Workflow von Hand starten, Haken „Testlauf“ stehen lassen (Vorgabe). Baut nur Artefakte zum Herunterladen, ohne Tag und Release. Ohne Haken wird sofort veröffentlicht
- Zielplattformen: macOS (dmg/zip), Windows (nsis/portable), Linux (AppImage/deb/rpm)
