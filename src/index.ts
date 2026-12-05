import { registerCard } from "./shared/register";
import { AudioEqCard } from "./cards/audio-eq/audio-eq-card";
import { AudioEqCardEditor } from "./cards/audio-eq/audio-eq-editor";
import pkg from "../package.json";

registerCard({
  type: "audio-eq-card",
  name: "Audio EQ Card",
  description:
    "Graphic equalizer, tone, balance, loudness, output mode, max volume, and input gain controls with Triad AMS auto-discovery.",
  preview: true,
  documentationURL: "https://github.com/bfranzen/ha-cards",
  elementClass: AudioEqCard,
  editorTagName: "audio-eq-card-editor",
  editorClass: AudioEqCardEditor,
});

console.info(
  `%c HA-CARDS %c v${pkg.version} `,
  "color: #fff; background: #03a9f4; font-weight: 700; padding: 2px 6px; border-radius: 4px 0 0 4px;",
  "color: #03a9f4; background: #1c1c1c; font-weight: 700; padding: 2px 6px; border-radius: 0 4px 4px 0;"
);
