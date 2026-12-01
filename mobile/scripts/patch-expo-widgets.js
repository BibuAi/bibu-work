// AltStore signs sideloaded apps with a free Apple ID and renames App Groups to
// "<group>.<TEAMID>". It writes the new names into each bundle's Info.plist as ALTAppGroups,
// but expo-widgets reads its fixed ExpoWidgetsAppGroupIdentifier key. This patch makes it
// prefer the AltStore name, so app and Live Activity share the same container.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'node_modules', 'expo-widgets', 'ios');
const from = 'Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String';
const to =
  '((Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String])?.first ?? Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String)';

let patched = 0;
for (const file of ['WidgetsStorage.swift', 'Widgets/TimelineProvider.swift']) {
  const p = path.join(root, file);
  if (!fs.existsSync(p)) continue;
  const src = fs.readFileSync(p, 'utf8');
  if (src.includes('"ALTAppGroups"')) {
    patched++;
    continue;
  }
  if (!src.includes(from)) {
    console.warn(`patch-expo-widgets: pattern not found in ${file}`);
    continue;
  }
  fs.writeFileSync(p, src.split(from).join(to));
  patched++;
}
console.log(`patch-expo-widgets: ${patched} file(s) ready`);
