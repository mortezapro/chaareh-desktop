import i18n from "i18next";
import { initReactI18next } from "react-i18next";

// Import all English locale bundles (bundled with the app)
import enCommon from "./locales/en/common.json";
import enSettings from "./locales/en/settings.json";
import enChat from "./locales/en/chat.json";
import enHome from "./locales/en/home.json";
import enErrors from "./locales/en/errors.json";

// Persian
import faCommon from "./locales/fa/common.json";
import faSettings from "./locales/fa/settings.json";
import faChat from "./locales/fa/chat.json";
import faHome from "./locales/fa/home.json";
import faErrors from "./locales/fa/errors.json";

const resources = {
  fa: {
    common: faCommon,
    settings: faSettings,
    chat: faChat,
    home: faHome,
    errors: faErrors,
  },
  en: {
    common: enCommon,
    settings: enSettings,
    chat: enChat,
    home: enHome,
    errors: enErrors,
  },
};

i18n.use(initReactI18next).init({
  resources,
  lng: "fa", // Default; overridden by user setting on startup
  fallbackLng: false,
  defaultNS: "common",
  ns: ["common", "settings", "chat", "home", "errors"],
  interpolation: {
    escapeValue: false, // React already escapes rendered output
  },
});

export default i18n;
