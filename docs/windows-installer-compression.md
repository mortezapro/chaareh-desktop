# Windows installer compression

`npm run make` builds the normal Squirrel artifacts, then compresses the Windows
Setup executable with NSIS solid LZMA (64 MiB dictionary). The app, Electron,
Claude, Codex, Git, and native modules remain in the payload.

The NSIS launcher extracts and invokes the same Squirrel `Update.exe --install`
entry point used by Squirrel Setup. Squirrel still owns the installation path,
shortcuts, uninstall registration, first launch, and subsequent updates.
Electron's supported Windows 10+ systems already provide the .NET runtime needed
by Update.exe. `/S` and Squirrel's `--silent` are supported, and the updater's exit
status is returned to the caller.

To avoid compressing already compressed data, only the installer's embedded
NuGet package is repacked as a stored ZIP. Its embedded RELEASES checksum and
length are recalculated. The separately published `.nupkg` and `RELEASES` stay
unchanged for the existing update feed. This trades longer build/extraction time
and a larger local Squirrel package cache for a smaller download; installed app
files are identical.

Measured against the existing Windows x64 1.15.0-beta.1 build: Setup decreased
from 390.5 MiB to 263.6 MiB (32.5%). All 584 package files retained identical
paths, sizes, and CRCs. Sizes will vary with dependency and Electron versions.

On the first Windows make, the build downloads a pinned NSIS 3.12 tool bundle
from electron-builder-binaries and checks its SHA-256 before extraction. It is
cached under `node_modules/.cache/chareh-nsis`; later builds can run offline.
No NSIS installation or additional runtime download is required on users' PCs.
When `WINDOWS_SIGN=true`, the finished compact executable is signed with the
existing Windows signing configuration. Failed compression/signing leaves the
original installer intact and fails the make step.

The native acceptance test in `src/__tests__/windows_compact_installer.test.ts`
runs on Windows after NSIS has been cached. It uses a harmless fake updater to
check payload equality, embedded checksums, silent arguments, exit status, and
preservation of the original installer on signing failure. It does not install
the real app into the developer's profile.
