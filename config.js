/* =====================================================================
   MOD-CHAT – EINSTELLUNGEN (die einzige Datei, die du anpassen musst)

   >>> HIER_CLIENT_ID_EINTRAGEN durch die Client-ID deiner Twitch-App ersetzen <<<
       Zu finden unter dev.twitch.tv/console -> Anwendungen -> deine App -> "Client-ID".

   Die Client-ID ist öffentlich und darf hier stehen.
   Ein Client-Secret (Geheimschlüssel) gehört NIEMALS in diese Datei!
   ===================================================================== */
const GCG_MODCHAT = {
  clientId: "aoyh1xlz8st5689nluko4cvkwgidec",

  /* Twitch-Kanal (klein geschrieben). Lässt sich auch per Link überschreiben: ...?kanal=anderer_kanal */
  kanal: "green_cap_guy",

  /* Rücksprung-Adresse nach dem Twitch-Login. Wird automatisch aus der Seiten-Adresse gebildet.
     Genau diese Adresse muss in der Twitch-App als "OAuth-Redirect-URL" eingetragen sein. */
  redirectUri: location.origin + location.pathname.replace(/index\.html$/, ""),

  /* Zusätzliche Bot-Konten, die ausgeblendet werden sollen (klein geschrieben), z. B. ["mein_bot"] */
  zusatzBots: []
};
