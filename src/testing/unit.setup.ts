import i18n from "@/i18n";

// UI assertions use the English locale. Individual localization tests can
// select another language explicitly without changing the app's default.
await i18n.changeLanguage("en");
