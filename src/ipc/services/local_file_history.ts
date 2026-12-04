import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { withLock } from "../utils/lock_utils";
import { charehError, charehErrorKind } from "../../errors/chareh_error";

const MAX_VERSIONS = 50;
const MAX_BYTES = 1024 * 1024;
type Version = { id: string; createdAt: number; content: string };

// Storage is private to userData, never inside the working tree.
export class LocalFileHistory {
  constructor(private readonly root: string) {}

  private directory(appId: number, filePath: string) {
    const key = createHash("sha256")
      .update(filePath.replaceAll("\\", "/"))
      .digest("hex");
    return path.join(this.root, String(appId), key);
  }

  async list(
    appId: number,
    filePath: string,
  ): Promise<Omit<Version, "content">[]> {
    const directory = this.directory(appId, filePath);
    let names: string[];
    try {
      names = await fs.readdir(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const versions = names
      .filter((name) => /^\d+-[0-9a-f-]{36}\.json$/.test(name))
      .map((name) => ({
        id: name.slice(0, -5),
        createdAt: Number(name.split("-")[0]),
      }));
    return versions.sort(
      (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
    );
  }

  async read(appId: number, filePath: string, id: string): Promise<string> {
    if (!/^\d+-[0-9a-f-]{36}$/.test(id)) {
      throw new charehError(
        "Invalid history version",
        charehErrorKind.Validation,
      );
    }
    try {
      const version: Version = JSON.parse(
        await fs.readFile(
          path.join(this.directory(appId, filePath), `${id}.json`),
          "utf8",
        ),
      );
      return version.content;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new charehError(
          "History version no longer exists",
          charehErrorKind.NotFound,
        );
      }
      throw error;
    }
  }

  async record(
    appId: number,
    filePath: string,
    content: string,
  ): Promise<void> {
    if (Buffer.byteLength(content, "utf8") > MAX_BYTES) return;
    const directory = this.directory(appId, filePath);
    await withLock(directory, async () => {
      const versions = await this.list(appId, filePath);
      if (
        versions[0] &&
        (await this.read(appId, filePath, versions[0].id)) === content
      )
        return;
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      const createdAt = Math.max(Date.now(), (versions[0]?.createdAt ?? 0) + 1);
      const id = `${createdAt}-${randomUUID()}`;
      const target = path.join(directory, `${id}.json`);
      const temporary = `${target}.tmp`;
      await fs.writeFile(
        temporary,
        JSON.stringify({ id, createdAt, content }),
        { mode: 0o600 },
      );
      await fs.rename(temporary, target);
      for (const version of versions.slice(MAX_VERSIONS - 1)) {
        await fs.unlink(path.join(directory, `${version.id}.json`));
      }
    });
  }
}
