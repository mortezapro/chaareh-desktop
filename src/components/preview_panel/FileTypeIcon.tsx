import {
  File,
  FileImage,
  FileArchive,
  FileAudio,
  FileVideo,
  FileText,
  FileJson,
  Settings,
  Database,
  Terminal,
  Braces,
} from "lucide-react";

const badges: Record<string, [string, string]> = {
  html: ["<>", "#e56b38"],
  htm: ["<>", "#e56b38"],
  php: ["php", "#8993cf"],
  blade: ["B", "#f05340"],
  js: ["JS", "#d5ac16"],
  mjs: ["JS", "#d5ac16"],
  cjs: ["JS", "#d5ac16"],
  ts: ["TS", "#3178c6"],
  jsx: ["⚛", "#35a9cc"],
  tsx: ["⚛", "#3178c6"],
  vue: ["V", "#42b883"],
  py: ["Py", "#4685b7"],
  css: ["#", "#8c65d3"],
  scss: ["S", "#cf649a"],
  sass: ["S", "#cf649a"],
  java: ["J", "#e58b36"],
  go: ["Go", "#00add8"],
  rs: ["Rs", "#c78964"],
  rb: ["Rb", "#df4b4b"],
  c: ["C", "#6a9dd5"],
  cpp: ["C+", "#6a9dd5"],
  cs: ["C#", "#9271cf"],
  swift: ["Sw", "#ef713b"],
  kt: ["Kt", "#b76de4"],
  sql: ["SQL", "#db9a32"],
  graphql: ["G", "#e10098"],
  svelte: ["S", "#ff683d"],
};

export function getFileIconType(path: string) {
  const name = path.replaceAll("\\", "/").split("/").pop()!.toLowerCase();
  if (name.endsWith(".blade.php")) return "blade";
  if (
    name === "dockerfile" ||
    name.startsWith(".env") ||
    /^(\.gitignore|\.npmrc|\.prettierrc)$/.test(name)
  )
    return "config";
  return name.includes(".") ? name.split(".").pop()! : "file";
}

export function FileTypeIcon({ path }: { path: string }) {
  const type = getFileIconType(path);
  const badge = badges[type];
  const className = "mr-1 size-4 shrink-0";
  if (badge)
    return (
      <svg
        aria-hidden="true"
        data-file-type={type}
        viewBox="0 0 20 20"
        className={className}
        style={{ color: badge[1] }}
      >
        <rect
          x="1"
          y="1"
          width="18"
          height="18"
          rx="4"
          fill="currentColor"
          fillOpacity="0.14"
        />
        <text
          x="10"
          y="13.5"
          textAnchor="middle"
          fill="currentColor"
          fontFamily="ui-monospace, monospace"
          fontSize={badge[0].length > 2 ? 8 : 10}
          fontWeight="700"
        >
          {badge[0]}
        </text>
      </svg>
    );
  const Icon = /^(png|jpe?g|gif|svg|webp|ico|avif)$/.test(type)
    ? FileImage
    : /^(zip|gz|tar|rar|7z)$/.test(type)
      ? FileArchive
      : /^(mp3|wav|ogg|flac)$/.test(type)
        ? FileAudio
        : /^(mp4|webm|mov)$/.test(type)
          ? FileVideo
          : /^(json|jsonc)$/.test(type)
            ? FileJson
            : /^(yml|yaml|toml|ini|config|lock)$/.test(type)
              ? Settings
              : /^(db|sqlite|sqlite3)$/.test(type)
                ? Database
                : /^(sh|bash|ps1|bat|cmd)$/.test(type)
                  ? Terminal
                  : /^(md|mdx|txt|pdf|rst)$/.test(type)
                    ? FileText
                    : /^(xml)$/.test(type)
                      ? Braces
                      : File;
  return (
    <Icon
      aria-hidden="true"
      data-file-type={type}
      className={`${className} text-muted-foreground`}
    />
  );
}
