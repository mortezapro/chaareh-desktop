import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  McpServer,
  type ToolCallback,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const DEFAULT_API_VERSION = "7.0";
const API_VERSION_PATTERN =
  /^[0-9]+\.[0-9]+(?:-[A-Za-z][A-Za-z0-9]*(?:\.[0-9]+)?)?$/;

export type AzureDevOpsLocalSettings = {
  serverUrl: string;
  personalAccessToken: string;
  apiVersion?: string;
  defaultProject?: string;
  defaultTeam?: string;
};

type JsonObject = Record<string, unknown>;

function validationError(message: string): charehError {
  return new charehError(message, charehErrorKind.Validation);
}

export function parseAzureDevOpsSettings(
  env: Record<string, string> | null,
): AzureDevOpsLocalSettings {
  const serverUrl = env?.AZURE_DEVOPS_SERVER_URL?.trim() ?? "";
  const personalAccessToken = env?.AZURE_DEVOPS_PAT?.trim() ?? "";
  const apiVersion =
    env?.AZURE_DEVOPS_API_VERSION?.trim() || DEFAULT_API_VERSION;
  if (!serverUrl || !personalAccessToken) {
    throw new charehError(
      "Configure the Azure DevOps collection URL and personal access token in the plugin settings.",
      charehErrorKind.Precondition,
    );
  }
  if (!API_VERSION_PATTERN.test(apiVersion)) {
    throw validationError("The Azure DevOps REST API version is invalid.");
  }
  return {
    serverUrl: canonicalCollectionUrl(serverUrl),
    personalAccessToken,
    apiVersion,
    defaultProject: env?.AZURE_DEVOPS_DEFAULT_PROJECT?.trim() || undefined,
    defaultTeam: env?.AZURE_DEVOPS_DEFAULT_TEAM?.trim() || undefined,
  };
}

export function canonicalCollectionUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw validationError("The Azure DevOps collection URL is invalid.");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw validationError(
      "The Azure DevOps collection URL must use HTTP(S) and must not contain credentials, a query, or a fragment.",
    );
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.toString().replace(/\/$/, "");
}

function segment(value: string | number): string {
  return encodeURIComponent(String(value).trim());
}

function textResult(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(value, null, 2),
      },
    ],
  };
}

class AzureDevOpsClient {
  constructor(private readonly settings: AzureDevOpsLocalSettings) {}

  get collectionUrl(): string {
    return this.settings.serverUrl;
  }

  private project(value?: string): string {
    const project = value?.trim() || this.settings.defaultProject;
    if (!project) throw validationError("project is required.");
    return project;
  }

  private team(value?: string): string {
    const team = value?.trim() || this.settings.defaultTeam;
    if (!team) throw validationError("team is required.");
    return team;
  }

  async request(
    method: string,
    endpointPath: string,
    query: Record<string, string | number | undefined> = {},
    body?: unknown,
    contentType = "application/json",
  ): Promise<JsonObject> {
    const endpoint = new URL(
      `${this.settings.serverUrl}${endpointPath.startsWith("/") ? "" : "/"}${endpointPath}`,
    );
    endpoint.searchParams.set("api-version", this.settings.apiVersion!);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") {
        endpoint.searchParams.set(key, String(value));
      }
    }

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method,
        redirect: "error",
        headers: {
          Accept: "application/json",
          Authorization: `Basic ${Buffer.from(`:${this.settings.personalAccessToken}`).toString("base64")}`,
          ...(body === undefined ? {} : { "Content-Type": contentType }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new charehError(
        `Could not reach Azure DevOps Server: ${message}`,
        charehErrorKind.External,
      );
    }

    if (!response.ok) {
      const messages: Record<number, string> = {
        401: "Azure DevOps rejected the personal access token.",
        403: "The Azure DevOps account does not have permission for this operation.",
        404: "The Azure DevOps resource was not found or is not visible to this account.",
        409: "Azure DevOps rejected the change because the resource is in a conflicting state.",
        412: "Azure DevOps rejected the change because the work item revision is stale.",
        429: "Azure DevOps is rate limiting requests.",
      };
      throw new charehError(
        messages[response.status] ||
          (response.status >= 500
            ? "Azure DevOps Server is temporarily unavailable."
            : `Azure DevOps rejected the request (${response.status}).`),
        response.status === 401 || response.status === 403
          ? charehErrorKind.Auth
          : charehErrorKind.Precondition,
      );
    }

    if (response.status === 204) return { ok: true };
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_RESPONSE_BYTES) {
      throw new charehError(
        "Azure DevOps returned too much data; narrow the query.",
        charehErrorKind.Precondition,
      );
    }
    const raw = new Uint8Array(await response.arrayBuffer());
    if (raw.byteLength > MAX_RESPONSE_BYTES) {
      throw new charehError(
        "Azure DevOps returned too much data; narrow the query.",
        charehErrorKind.Precondition,
      );
    }
    const value = JSON.parse(new TextDecoder().decode(raw)) as unknown;
    const result: JsonObject =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as JsonObject)
        : { value };
    const continuation = response.headers.get("x-ms-continuationtoken")?.trim();
    if (continuation) result.continuationToken = continuation;
    return result;
  }

  projectPath(project?: string): string {
    return `/${segment(this.project(project))}`;
  }

  teamPath(project?: string, team?: string): string {
    return `${this.projectPath(project)}/${segment(this.team(team))}`;
  }
}

const projectInput = {
  project: z
    .string()
    .optional()
    .describe("Project name or ID; uses the configured default when omitted"),
};
const teamInput = {
  ...projectInput,
  team: z
    .string()
    .optional()
    .describe("Team name or ID; uses the configured default when omitted"),
};
const boardInput = {
  ...teamInput,
  board: z.string().min(1).describe("Board name or ID"),
};
const iterationInput = {
  ...teamInput,
  iteration_id: z.string().min(1).describe("Iteration identifier"),
};

function workItemsPath(client: AzureDevOpsClient, project: string | undefined) {
  return project?.trim()
    ? `${client.projectPath(project)}/_apis/wit/workitems`
    : "/_apis/wit/workitems";
}

function fieldPatches(fields: Record<string, unknown>) {
  return Object.entries(fields).map(([name, value]) => ({
    op: "add",
    path: `/fields/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`,
    value,
  }));
}

function withRevision(revision: number | undefined, patches: JsonObject[]) {
  return revision === undefined
    ? patches
    : [{ op: "test", path: "/rev", value: revision }, ...patches];
}

function registerAzureDevOpsTools(server: McpServer, api: AzureDevOpsClient) {
  const register = <T extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: T,
    readOnly: boolean,
    handler: (input: z.infer<z.ZodObject<T>>) => Promise<unknown>,
  ) =>
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: name === "delete_work_item",
        },
      },
      (async (input: z.infer<z.ZodObject<T>>) =>
        textResult(await handler(input))) as unknown as ToolCallback<T>,
    );

  register(
    "list_projects",
    "List Azure DevOps team projects.",
    {
      top: z.number().int().positive().optional(),
      continuation_token: z.string().optional(),
    },
    true,
    (i) =>
      api.request("GET", "/_apis/projects", {
        $top: i.top,
        continuationToken: i.continuation_token,
      }),
  );
  register(
    "get_project",
    "Get an Azure DevOps team project.",
    { project: z.string().min(1) },
    true,
    (i) => api.request("GET", `/_apis/projects/${segment(i.project)}`),
  );
  register(
    "list_teams",
    "List teams in a project.",
    {
      ...projectInput,
      top: z.number().int().positive().optional(),
      skip: z.number().int().nonnegative().optional(),
    },
    true,
    (i) =>
      api.request("GET", `/_apis/projects${api.projectPath(i.project)}/teams`, {
        $top: i.top,
        $skip: i.skip,
      }),
  );
  register(
    "list_team_members",
    "List members of a project team.",
    {
      ...teamInput,
      top: z.number().int().positive().optional(),
      skip: z.number().int().nonnegative().optional(),
    },
    true,
    (i) =>
      api.request(
        "GET",
        `/_apis/projects${api.teamPath(i.project, i.team)}/members`,
        {
          $top: i.top,
          $skip: i.skip,
        },
      ),
  );
  register("list_boards", "List boards for a team.", teamInput, true, (i) =>
    api.request("GET", `${api.teamPath(i.project, i.team)}/_apis/work/boards`),
  );
  register(
    "get_board",
    "Get a team board and its metadata.",
    boardInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/boards/${segment(i.board)}`,
      ),
  );
  register(
    "list_board_columns",
    "List columns and state mappings of a board.",
    boardInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/boards/${segment(i.board)}/columns`,
      ),
  );
  register(
    "list_board_rows",
    "List swimlanes of a board.",
    boardInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/boards/${segment(i.board)}/rows`,
      ),
  );
  register(
    "list_backlogs",
    "List backlog levels for a team.",
    teamInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/backlogs`,
      ),
  );
  register(
    "get_backlog_work_items",
    "Get work items in a team backlog.",
    { ...teamInput, backlog: z.string().min(1) },
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/backlogs/${segment(i.backlog)}/workItems`,
      ),
  );
  register(
    "list_iterations",
    "List team sprints or iterations.",
    {
      ...teamInput,
      timeframe: z.enum(["current", "past", "future"]).optional(),
    },
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings/iterations`,
        { $timeframe: i.timeframe },
      ),
  );
  register(
    "get_iteration_work_items",
    "Get work items assigned to a sprint.",
    iterationInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings/iterations/${segment(i.iteration_id)}/workitems`,
      ),
  );
  register(
    "get_team_capacities",
    "Get member capacities for a sprint.",
    iterationInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings/iterations/${segment(i.iteration_id)}/capacities`,
      ),
  );
  register(
    "get_team_settings",
    "Get team backlog and working-day settings.",
    teamInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings`,
      ),
  );
  register(
    "list_work_item_types",
    "List work item types for a project.",
    projectInput,
    true,
    (i) =>
      api.request(
        "GET",
        `${api.projectPath(i.project)}/_apis/wit/workitemtypes`,
      ),
  );
  register(
    "list_fields",
    "List work item fields for a project.",
    projectInput,
    true,
    (i) => api.request("GET", `${api.projectPath(i.project)}/_apis/wit/fields`),
  );
  register(
    "query_work_items",
    "Run a WIQL query in a project or team.",
    {
      ...teamInput,
      wiql: z.string().min(1),
      top: z.number().int().positive().optional(),
    },
    true,
    (i) =>
      api.request(
        "POST",
        `${i.team ? api.teamPath(i.project, i.team) : api.projectPath(i.project)}/_apis/wit/wiql`,
        { $top: i.top },
        { query: i.wiql },
      ),
  );
  register(
    "get_work_item",
    "Get a work item, optionally including its relations.",
    {
      ...projectInput,
      id: z.number().int().positive(),
      expand: z
        .enum(["none", "relations", "fields", "links", "all"])
        .optional(),
    },
    true,
    (i) =>
      api.request(
        "GET",
        `${workItemsPath(api, i.project)}/${i.id}`,
        i.expand && i.expand !== "none" ? { $expand: i.expand } : {},
      ),
  );
  register(
    "get_work_items",
    "Get up to 200 work items by ID.",
    {
      ...projectInput,
      ids: z.array(z.number().int().positive()).min(1).max(200),
      fields: z.array(z.string()).optional(),
      expand: z
        .enum(["none", "relations", "fields", "links", "all"])
        .optional(),
    },
    true,
    (i) =>
      api.request("GET", workItemsPath(api, i.project), {
        ids: i.ids.join(","),
        fields: i.fields?.join(","),
        $expand: i.expand && i.expand !== "none" ? i.expand : undefined,
      }),
  );
  register(
    "get_classification_tree",
    "Get project area or iteration paths.",
    {
      ...projectInput,
      structure_group: z.enum(["areas", "iterations"]),
      depth: z.number().int().nonnegative().optional(),
    },
    true,
    (i) =>
      api.request(
        "GET",
        `${api.projectPath(i.project)}/_apis/wit/classificationnodes/${i.structure_group}`,
        { $depth: i.depth },
      ),
  );
  register(
    "create_work_item",
    "Create a work item.",
    {
      ...projectInput,
      work_item_type: z.string().min(1),
      fields: z.record(z.string(), z.unknown()),
    },
    false,
    (i) =>
      api.request(
        "POST",
        `${api.projectPath(i.project)}/_apis/wit/workitems/$${segment(i.work_item_type)}`,
        {},
        fieldPatches(i.fields),
        "application/json-patch+json",
      ),
  );
  register(
    "update_work_item",
    "Update fields on a work item.",
    {
      ...projectInput,
      id: z.number().int().positive(),
      fields: z.record(z.string(), z.unknown()),
      revision: z.number().int().positive().optional(),
    },
    false,
    (i) =>
      api.request(
        "PATCH",
        `${workItemsPath(api, i.project)}/${i.id}`,
        {},
        withRevision(i.revision, fieldPatches(i.fields)),
        "application/json-patch+json",
      ),
  );
  register(
    "add_comment",
    "Add a work item history comment.",
    {
      ...projectInput,
      id: z.number().int().positive(),
      comment: z.string().min(1),
      revision: z.number().int().positive().optional(),
    },
    false,
    (i) =>
      api.request(
        "PATCH",
        `${workItemsPath(api, i.project)}/${i.id}`,
        {},
        withRevision(i.revision, [
          { op: "add", path: "/fields/System.History", value: i.comment },
        ]),
        "application/json-patch+json",
      ),
  );
  register(
    "add_work_item_link",
    "Link a work item to another work item.",
    {
      ...projectInput,
      id: z.number().int().positive(),
      target_id: z.number().int().positive(),
      relation: z.string().min(1),
      comment: z.string().optional(),
      revision: z.number().int().positive().optional(),
    },
    false,
    (i) =>
      api.request(
        "PATCH",
        `${workItemsPath(api, i.project)}/${i.id}`,
        {},
        withRevision(i.revision, [
          {
            op: "add",
            path: "/relations/-",
            value: {
              rel: i.relation,
              url: `${api.collectionUrl}/_apis/wit/workItems/${i.target_id}`,
              attributes: i.comment ? { comment: i.comment } : {},
            },
          },
        ]),
        "application/json-patch+json",
      ),
  );
  register(
    "remove_work_item_link",
    "Remove a work item relation by its array index.",
    {
      ...projectInput,
      id: z.number().int().positive(),
      relation_index: z.number().int().nonnegative(),
      revision: z.number().int().positive().optional(),
    },
    false,
    (i) =>
      api.request(
        "PATCH",
        `${workItemsPath(api, i.project)}/${i.id}`,
        {},
        withRevision(i.revision, [
          { op: "remove", path: `/relations/${i.relation_index}` },
        ]),
        "application/json-patch+json",
      ),
  );
  register(
    "delete_work_item",
    "Move a work item to the recycle bin.",
    { ...projectInput, id: z.number().int().positive() },
    false,
    (i) =>
      api.request("DELETE", `${workItemsPath(api, i.project)}/${i.id}`, {
        destroy: "false",
      }),
  );
  register(
    "create_iteration",
    "Create an iteration path.",
    {
      ...projectInput,
      name: z.string().min(1),
      parent_path: z.string().optional(),
      start_date: z.string().optional(),
      finish_date: z.string().optional(),
    },
    false,
    (i) => {
      const attributes: JsonObject = {};
      if (i.start_date) attributes.startDate = i.start_date;
      if (i.finish_date) attributes.finishDate = i.finish_date;
      const parent = i.parent_path
        ? `/${i.parent_path
            .split(/[\\/]+/)
            .filter(Boolean)
            .map(segment)
            .join("/")}`
        : "";
      return api.request(
        "POST",
        `${api.projectPath(i.project)}/_apis/wit/classificationnodes/iterations${parent}`,
        {},
        {
          name: i.name,
          ...(Object.keys(attributes).length ? { attributes } : {}),
        },
      );
    },
  );
  register(
    "add_iteration_to_team",
    "Add an existing iteration to a team.",
    iterationInput,
    false,
    (i) =>
      api.request(
        "POST",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings/iterations`,
        {},
        { id: i.iteration_id },
      ),
  );
  register(
    "remove_iteration_from_team",
    "Remove an iteration from a team.",
    iterationInput,
    false,
    (i) =>
      api.request(
        "DELETE",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings/iterations/${segment(i.iteration_id)}`,
      ),
  );
  register(
    "update_team_capacity",
    "Update a team member capacity for a sprint.",
    {
      ...iterationInput,
      member_id: z.string().min(1),
      activities: z.array(z.record(z.string(), z.unknown())),
      days_off: z.array(z.record(z.string(), z.unknown())).optional(),
    },
    false,
    (i) =>
      api.request(
        "PATCH",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings/iterations/${segment(i.iteration_id)}/capacities/${segment(i.member_id)}`,
        {},
        {
          activities: i.activities,
          ...(i.days_off ? { daysOff: i.days_off } : {}),
        },
      ),
  );
  register(
    "update_team_settings",
    "Update team backlog, iteration, or working-day settings.",
    { ...teamInput, settings: z.record(z.string(), z.unknown()) },
    false,
    (i) =>
      api.request(
        "PATCH",
        `${api.teamPath(i.project, i.team)}/_apis/work/teamsettings`,
        {},
        i.settings,
      ),
  );
}

export async function createAzureDevOpsMcpClient(
  env: Record<string, string> | null,
): Promise<MCPClient> {
  const settings = parseAzureDevOpsSettings(env);
  const api = new AzureDevOpsClient(settings);
  const server = new McpServer(
    { name: "chareh-azure-devops-server", version: "1.0.0" },
    {
      instructions:
        "Use these tools to read and manage Azure Boards on the locally configured on-premises Azure DevOps Server. Confirm destructive or state-changing operations with the user.",
    },
  );
  registerAzureDevOpsTools(server, api);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  try {
    return await createMCPClient({ transport: clientTransport });
  } catch (error) {
    await server.close().catch(() => undefined);
    throw error;
  }
}
