# R2 Dimmer

Speelt NPO Radio 2 af en dimt op vaste tijden rond nieuws en reclame. Is Spotify gekoppeld, dan speelt tijdens het dimmen je eigen afspeellijst.

Online: https://ruim.vercel.app. Elke push naar `main` zet automatisch een nieuwe versie online (Root Directory: `npo-suppressor`).

## Spotify koppelen
Nodig: Spotify Premium en een app in het [Spotify Dashboard](https://developer.spotify.com/dashboard).
1. Zet daar bij **Redirect URIs** exact `https://ruim.vercel.app/` (met de schuine streep).
2. Open in R2 Dimmer **Instellingen**, zet Spotify aan, vul de Client ID in en tik op **Verbind met Spotify**.
3. Kies een afspeellijst. Doe dit op elk apparaat één keer.

## Op je Android-telefoon
Open de link in Chrome, tik op **⋮** en kies **App installeren** of **Toevoegen aan startscherm**.

## Techniek
- `src/lib/schedule.ts`: wanneer er gedimd wordt.
- `src/lib/spotifyAuth.ts`: inloggen en token vernieuwen.
- `src/lib/spotifyPlayer.ts`: één blijvende speler die zichzelf herstelt. De radio gaat pas naar 0% als Spotify echt speelt, anders naar 5%.

```
npm install
npm run dev   # http://127.0.0.1:5180
npm test
```
