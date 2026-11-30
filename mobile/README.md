# BibuWork für iPhone

Native iOS App für BibuWork, gebaut mit Expo (SDK 58), Expo Router und Liquid Glass. Sie spricht mit demselben Server wie die Web Oberfläche (`/api`, Anmeldung per Sitzungs Cookie, Live Updates per SSE).

Der Ordner liegt bewusst außerhalb des pnpm Workspaces und hat ein eigenes `package-lock.json`. Docker Builds und Lint des Repos ignorieren ihn.

## Entwickeln mit Expo Go

```bash
cd mobile
npm install
npx expo start --go
```

QR Code mit der iPhone Kamera scannen. Expo Go und die Expo CLI müssen mit demselben Expo Konto angemeldet sein. Als Server in der App die Adresse eintragen, unter der BibuWork im LAN erreichbar ist und die der Server als vertrauenswürdige Herkunft kennt (`APP_URL` oder `TRUSTED_ORIGINS`).

## Eigenständige App per Sideloading

Der Workflow `.github/workflows/ios-ipa.yml` baut auf einem macOS Runner eine unsignierte `.ipa` (kein Apple Developer Konto nötig). Er läuft bei Pushes auf `mobile/**` und manuell über „Run workflow“. Jeder Build bekommt die Version `1.0.<Build Nummer>` und landet im Release `ios-latest`:

- App: `https://github.com/BibuAi/bibu-work/releases/download/ios-latest/BibuWork.ipa`
- AltStore Quelle: `https://github.com/BibuAi/bibu-work/releases/download/ios-latest/source.json`

Die Quelle einmal in AltStore unter Quellen hinzufügen, dann erscheinen neue Builds als Update. AltStore signiert die App mit einer normalen Apple ID. Mit kostenloser Apple ID gilt die Signatur 7 Tage; AltStore erneuert sie, solange AltServer auf dem PC läuft und iPhone und PC im selben WLAN sind.

## Prüfen

```bash
npx tsc --noEmit
```
