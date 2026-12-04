import { createTypedHandler } from "./base";
import { systemContracts } from "../types/system";
export function registerReleaseNoteHandlers() {
  createTypedHandler(systemContracts.doesReleaseNoteExist, async () => ({
    exists: false,
  }));
}
