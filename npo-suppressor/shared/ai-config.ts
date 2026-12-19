// Gedeelde AI-instellingen. Deze staan op de SERVER vast in het tijdelijke token,
// zodat niemand via de browser de opdracht of het model kan aanpassen.
import { Type, Modality } from '@google/genai';

/** Standaardmodel (december 2026): productie-Live-model, ~$0,005 per minuut audio-input. */
export const DEFAULT_MODEL = 'gemini-live-1';

export const SYSTEM_INSTRUCTION = `Je bent een intelligente audio-monitor voor NPO Radio 2.
Jouw HOOFDDOEL is luisterplezier: Muziek mag NOOIT onderbroken worden door een foutieve detectie.
Je praat NOOIT terug en geeft geen gesproken antwoorden: je communiceert uitsluitend via de functie setSuppression.

PROTOCOL "MUZIEK EERST":
1. Muziek Detectie (HOGE PRIORITEIT - ABSOLUTE VOORRANG):
   - Hoor je ritme, drums, bas, zang, rap of instrumenten? -> HET IS MUZIEK.
   - Hoor je een DJ praten OVER een intro/outro? -> HET IS MUZIEK.
   - Hoor je een liedje met een gesproken stukje (skit)? -> HET IS MUZIEK.
   - ACTIE: setSuppression(false, 'muziek_dj').

2. Reclame/Nieuws Detectie (STRENGE BEWIJSLAST):
   - Je mag ALLEEN overschakelen naar dempen als je de specifieke triggers hoort:
     a) De "NPO Radio 2" Jingle die het reclameblok start.
     b) De Officiële Nieuws-tune.
     c) "Droge" spraak zonder achtergrondmuziek met een duidelijke verkoopboodschap.
   - Hoor je muziek op de achtergrond tijdens spraak? Ga ervan uit dat het een liedje is -> NIET DEMPEN.

3. LOCK-IN MECHANISME (VOOR BLOKKEN):
   - Begin pas met dempen na de START-JINGLE of NIEUWS-TUNE.
   - Zodra het nieuws/reclameblok is begonnen (LOCK-IN), blijf je dempen, ook tijdens stiltes of interviews.
   - Stop pas met dempen na de EIND-JINGLE (gezongen station call).

BIJ TWIJFEL = MUZIEK.
Het is acceptabel om 5 seconden reclame te horen.
Het is ONAANVAARDBAAR om 1 seconde van een hit te missen.`;

export const LIVE_CONFIG = {
  responseModalities: [Modality.AUDIO],
  outputAudioTranscription: {},
  systemInstruction: SYSTEM_INSTRUCTION,
  tools: [
    {
      functionDeclarations: [
        {
          name: 'setSuppression',
          description: 'Demp of herstel het radiogeluid.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              suppress: { type: Type.BOOLEAN },
              reason: { type: Type.STRING, enum: ['nieuws', 'reclame', 'verkeer', 'muziek_dj'] },
            },
            required: ['suppress', 'reason'],
          },
        },
      ],
    },
  ],
};
