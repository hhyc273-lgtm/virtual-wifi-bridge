import type { CapacitorConfig } from "@capacitor/cli";

const gameUrl = process.env.GAME_WEB_URL;

const config: CapacitorConfig = {
  appId: "com.generalsarabia.game",
  appName: "Generals Arabia",
  webDir: "public",
  server: gameUrl
    ? { url: gameUrl, cleartext: false, androidScheme: "https" }
    : undefined,
  android: {
    allowMixedContent: false
  }
};

export default config;
