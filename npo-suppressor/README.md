# NPO Radio 2 Smart Suppressor

Speelt NPO Radio 2 af en dimt automatisch bij nieuws, reclame en verkeersinformatie.

## Modi
- **AI**: Gemini (`gemini-live-1`) luistert mee en dimt bij nieuws, reclame en verkeer.
- **Tijdschema**: dimt op vaste tijden, zonder AI (gratis). Standaard xx:55–xx:07 en xx:30–xx:33.
- **AI + vangnet**: de AI beslist. Valt de AI weg, of heeft hij in een tijdvenster nog niets gemeld, dan dimt het tijdschema.
- Muzieknacht (01:00–06:00): standaard niet dimmen. Alles is aan te passen via het tandwiel.

## Kosten
`gemini-live-1` kost ongeveer $0,005 per minuut luisteren.
- Zuinige stand: ongeveer 21 minuten per uur, dus ongeveer €1,75 per dag als de radio 18 uur aanstaat.
- Altijd meeluisteren: ongeveer €5 per dag.
- Met de gratis Gemini-laag betaal je niets, maar zitten er limieten aan.

De app houdt het verbruik zelf bij.

## Online (Vercel)
- Root Directory: `npo-suppressor`
- Environment Variable: `GEMINI_API_KEY`

Elke push naar `main` zet automatisch een nieuwe versie online.

## Op je Android-telefoon
1. Open de Vercel-link in **Chrome**.
2. Tik rechtsboven op **⋮** en kies **"App installeren"** of **"Toevoegen aan startscherm"**.
3. Open de app vanaf je beginscherm en druk op de grote oranje knop.

De app speelt door als het scherm uit staat. Je bedient hem ook vanaf het vergrendelscherm of via bluetooth in de auto.
Tip: zet bij Android-instellingen → Apps → Chrome → Batterij op **"Onbeperkt"**. Dan stopt Android de radio niet stiekem.

## Lokaal (voor ontwikkelaars)
```
cp .env.example .env   # vul GEMINI_API_KEY in
npm install
npm run dev            # http://localhost:5180
npm test               # tests van het tijdschema
```

## Techniek
- `api/token.ts`: maakt een kortlevend Gemini-token aan (de sleutel blijft op de server).
- `api/stream.ts`: reserveroute voor de stream (omroep.nl staat CORS toe, dus normaal niet nodig).
- `src/lib/schedule.ts`: logica van het tijdschema, met tests.
