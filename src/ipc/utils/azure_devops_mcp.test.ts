import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canonicalCollectionUrl,
  createAzureDevOpsMcpClient,
  parseAzureDevOpsSettings,
} from "./azure_devops_mcp";

describe("local Azure DevOps MCP", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates and canonicalizes local connection settings", () => {
    expect(
      parseAzureDevOpsSettings({
        AZURE_DEVOPS_SERVER_URL:
          "HTTPS://DevOps.Corp.Example/tfs/DefaultCollection/",
        AZURE_DEVOPS_PAT: "pat",
      }),
    ).toMatchObject({
      serverUrl: "https://devops.corp.example/tfs/DefaultCollection",
      apiVersion: "7.0",
    });
    expect(() => canonicalCollectionUrl("file:///etc/passwd")).toThrow(
      /HTTP\(S\)/,
    );
    expect(() =>
      canonicalCollectionUrl("https://user:pass@example.com/tfs?q=1"),
    ).toThrow(/must not contain credentials/);
  });

  it("exposes Boards tools and calls the configured server directly", async () => {
    const fetchMock = vi.fn(
      async (
        _input: string | URL | Request,
        _init?: RequestInit,
      ): Promise<Response> =>
        new Response(JSON.stringify({ count: 1, value: [{ id: "p1" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = await createAzureDevOpsMcpClient({
      AZURE_DEVOPS_SERVER_URL:
        "https://devops.corp.example/tfs/DefaultCollection",
      AZURE_DEVOPS_PAT: "secret-pat",
      AZURE_DEVOPS_API_VERSION: "6.0",
    });
    try {
      const tools = await client.tools();
      expect(Object.keys(tools)).toEqual(
        expect.arrayContaining([
          "list_projects",
          "list_boards",
          "query_work_items",
          "create_work_item",
          "update_team_capacity",
        ]),
      );
      await tools.list_projects.execute?.(
        { top: 5 },
        { toolCallId: "test", messages: [] },
      );
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe(
        "https://devops.corp.example/tfs/DefaultCollection/_apis/projects?api-version=6.0&%24top=5",
      );
      expect(init?.headers).toMatchObject({
        Authorization: `Basic ${Buffer.from(":secret-pat").toString("base64")}`,
      });
    } finally {
      await client.close();
    }
  });
});
