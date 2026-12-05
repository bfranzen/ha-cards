import type { CustomCardEntry } from "./ha-types";

export interface CardRegistration {
  /** Lovelace card type without the `custom:` prefix, e.g. `audio-eq-card`. */
  type: string;
  name: string;
  description: string;
  preview?: boolean;
  documentationURL?: string;
  elementClass: CustomElementConstructor;
  editorTagName?: string;
  editorClass?: CustomElementConstructor;
}

export function registerCard(reg: CardRegistration): void {
  if (!customElements.get(reg.type)) {
    customElements.define(reg.type, reg.elementClass);
  }
  if (reg.editorTagName && reg.editorClass && !customElements.get(reg.editorTagName)) {
    customElements.define(reg.editorTagName, reg.editorClass);
  }

  window.customCards = window.customCards || [];
  if (!window.customCards.some((card) => card.type === reg.type)) {
    const entry: CustomCardEntry = {
      type: reg.type,
      name: reg.name,
      description: reg.description,
      preview: reg.preview ?? true,
      documentationURL: reg.documentationURL,
    };
    window.customCards.push(entry);
  }
}
