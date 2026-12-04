import type { MakerSquirrelConfig } from "@electron-forge/maker-squirrel";
import type { PackagerWindowsSignOptions } from "@electron/packager";

type SquirrelWindowsSignOptions = NonNullable<
  MakerSquirrelConfig["windowsSign"]
>;
// Packager and Squirrel use separate versions of windows-sign with the same hash values.
type SigningHash = NonNullable<PackagerWindowsSignOptions["hashes"]>[number] &
  NonNullable<SquirrelWindowsSignOptions["hashes"]>[number];

export const windowsSign = {
  ...(process.env.SIGNTOOL_PATH
    ? { signToolPath: process.env.SIGNTOOL_PATH }
    : {}),
  signWithParams: `/v /debug /dlib ${process.env.AZURE_CODE_SIGNING_DLIB} /dmdf ${process.env.AZURE_METADATA_JSON}`,
  timestampServer: "http://timestamp.acs.microsoft.com",
  hashes: ["sha256" as SigningHash],
} satisfies PackagerWindowsSignOptions & SquirrelWindowsSignOptions;
