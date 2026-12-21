import { readFile, writeFile } from "node:fs/promises";

const manifestPath = "android/app/src/main/AndroidManifest.xml";
let xml = await readFile(manifestPath, "utf8");
const activityPattern = /<activity\b([^>]*android:name="\.MainActivity"[^>]*)>/;
if (!activityPattern.test(xml)) {
  throw new Error("Could not locate Capacitor MainActivity in AndroidManifest.xml");
}
xml = xml.replace(activityPattern, (_match, attributes) => {
  const cleaned = attributes.replace(/\s+android:screenOrientation="[^"]*"/, "");
  return `<activity${cleaned} android:screenOrientation="landscape">`;
});
await writeFile(manifestPath, xml);
console.log("MainActivity orientation set to landscape.");
