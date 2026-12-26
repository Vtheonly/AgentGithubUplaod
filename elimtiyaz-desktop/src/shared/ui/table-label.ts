import i18next from "i18next";
import { fr } from "../../i18n/fr";

/** A meaningful name for keyboard access to the scrolling table viewport. */
export function tableLabel(key: keyof typeof fr.tableLabels): string {
  return i18next.isInitialized ? i18next.t("tableLabels." + key, { defaultValue: fr.tableLabels[key] }) : fr.tableLabels[key];
}
