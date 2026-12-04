import { describe, it, expect } from "vitest";
import {
  constructBuildAgentPrompt,
  constructImplementerPrompt,
  constructLocalAgentPrompt,
  compactManagedAgentPrompt,
  managedPromptSections,
  USER_FACING_LANGUAGE_REMINDER,
} from "@/prompts/local_agent_prompt";

it("keeps project extensions verbatim while withholding inactive edit and verification guidance", () => {
  const rules = "Keep `write_file` examples in project rules.";
  const theme = "Theme: keep the RTL layout";
  const original = constructLocalAgentPrompt(rules, theme, {
    testingEnabled: true,
    runBuildToolAvailable: true,
  });
  const inspect = managedPromptSections(original, new Set(["read_file"]), 2);
  expect(inspect.core).not.toContain("`search_replace`");
  expect(inspect.core).not.toContain("`run_build`");
  expect(inspect.compatibilityText).toContain(rules);
  expect(inspect.compatibilityText).toContain(theme);
  const verify = managedPromptSections(original, new Set(["run_build"]), 2);
  expect(verify.core).toContain(
    "Run a production build when explicitly requested",
  );
});

it("keeps Persian response guidance intact during managed prompt compaction", () => {
  expect(USER_FACING_LANGUAGE_REMINDER).toContain("توضیح پیشرفت کار");
  expect(USER_FACING_LANGUAGE_REMINDER).toContain(
    "جمع‌بندی نهایی نیز فارسی باشند",
  );
  expect(compactManagedAgentPrompt(USER_FACING_LANGUAGE_REMINDER)).toBe(
    USER_FACING_LANGUAGE_REMINDER,
  );
});

it("compacts managed guidance without removing project rules or blueprint gates", () => {
  const original = constructLocalAgentPrompt(
    "PROJECT RULE: preserve custom routes",
    "THEME: keep RTL",
    { enableAppBlueprint: true, hasAppBlueprint: true },
  );
  const compact = compactManagedAgentPrompt(original);
  expect(compact.length).toBeLessThan(original.length - 1000);
  expect(compact).toContain("PROJECT RULE: preserve custom routes");
  expect(compact).toContain("THEME: keep RTL");
  expect(compact).toContain("Required App Blueprint Gate");
  expect(compact).toContain("consent gates");
  expect(compact).toContain("Use the available tools directly.");
  expect(compact).not.toContain("select_task_phase");
  expect(compact).not.toContain("Set a chat summary early");
  expect(compactManagedAgentPrompt(compact)).toBe(compact);
});

const expectGitContextGuidance = (prompt: string) => {
  expect(prompt).toContain("<git_context>");
  expect(prompt).toContain("چاره may add Git provenance to a user message");
  expect(prompt).toContain(
    "identifies the app state at the start of that turn",
  );
  expect(prompt).toContain(
    "use the provided commit hash with Git inspection tools",
  );
  expect(prompt).not.toContain("<chareh-git-context>");
};

const expectBuildGitContextGuidance = (prompt: string) => {
  expect(prompt).toContain("<git_context>");
  expect(prompt).toContain("چاره may add Git provenance to a user message");
  expect(prompt).toContain(
    "identifies the app state at the start of that turn",
  );
  expect(prompt).not.toContain("Git inspection tools");
  expect(prompt).not.toContain("<chareh-git-context>");
};

describe("local_agent_prompt", () => {
  it("agent mode system prompt", () => {
    const prompt = constructLocalAgentPrompt(undefined);
    expect(prompt).toMatchSnapshot();
    expectGitContextGuidance(prompt);
    expect(prompt).toContain("Use `grep` with context_lines=15 and limit=6");
    expect(prompt).not.toContain("search tools extensively");
    expect(prompt).toContain(
      "Add targeted runtime logs only when runtime evidence is needed",
    );
    expect(prompt).toContain("<app_lifecycle>");
    expect(prompt).toContain(
      "Rely on hot reload for ordinary source, styling, and asset edits",
    );
    expect(prompt).toContain(
      "Reinstalling dependencies already includes a restart, so never call both lifecycle tools for the same reason",
    );
    expect(prompt).not.toContain(
      '<chareh-command type="restart"></chareh-command>',
    );
    expect(prompt).not.toContain(
      '<chareh-command type="rebuild"></chareh-command>',
    );
    expect(prompt).toContain(
      '<chareh-command type="refresh"></chareh-command>',
    );
    expect(prompt).toContain(
      "selecting **Clear Cache** to clear cookies, local storage, service workers, and cached data",
    );
    expect(prompt).toContain("this may sign them out of other app previews");
  });

  it("agent mode system prompt with code explorer available", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      codeExplorerAvailable: true,
    });
    expect(prompt).toMatchSnapshot();
    expect(prompt).toContain('Use `spawn_agent` with persona="explorer"');
    expect(prompt).toContain("Handle small, localized tasks directly");
    expect(prompt).toContain("for a substantial independent investigation");
    expect(prompt).toContain(
      "Avoid repeating discovery already covered by its report",
    );
    expect(prompt).not.toContain("Use `grep` and `code_search`");
    expect(prompt).not.toContain(
      "`list_files`, `code_search`, and `read_file`",
    );
  });

  it("uses direct search guidance when Explorer is unavailable", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      codeExplorerAvailable: false,
    });

    expect(prompt).not.toContain('spawn_agent` with persona="explorer"');
    expect(prompt).toContain("Use `grep` with context_lines=15 and limit=6");
    expect(prompt).toContain("Use `code_search` for semantic questions");
  });

  it("includes Implementer delegation guidance only when available", () => {
    const disabled = constructLocalAgentPrompt(undefined);
    const enabled = constructLocalAgentPrompt(undefined, undefined, {
      implementerAvailable: true,
    });

    expect(disabled).not.toContain("**Choose execution by scope.**");
    expect(enabled).toContain("**Choose execution by scope.**");
    expect(enabled).toContain("Complete small, localized work yourself");
    expect(enabled).toContain("MUST HOLD:");
    expect(enabled).toContain("Its report must address each MUST HOLD item");
    expect(enabled).toContain("These are advisory");
    expect(enabled).toContain("inspect the complete actual diff");
    expect(enabled).toContain("You remain responsible for the result");
  });

  it("does not add the no-server warning after Nitro is enabled", () => {
    const prompt = constructImplementerPrompt(undefined, {
      frameworkType: "vite-nitro",
    });

    expect(prompt).not.toContain("no application server runtime");
  });

  it("includes test-writing conventions for testing-enabled apps", () => {
    const prompt = constructImplementerPrompt(undefined, {
      testingEnabled: true,
    });

    expect(prompt).toContain("e2e-tests/");
    expect(prompt).toContain(".spec.ts");
    expect(prompt).not.toContain("generate_test_assertions");
    expect(prompt).not.toContain("install it (Playwright is required");
    expect(prompt).not.toContain("ask the user to start it");
    expect(prompt).not.toContain("tell the user which flow");
    expect(prompt).toContain("report the required dev dependency");
    expect(prompt).toContain("report to the root Agent");
    expect(prompt).toContain("report the missing login prerequisite");
    expect(prompt).not.toContain(
      "build one before writing the auth-gated test",
    );
    expect(
      constructImplementerPrompt(undefined, { testingEnabled: false }),
    ).not.toContain("e2e-tests/");
  });

  it("reports verification to root when run_tests is unavailable", () => {
    const prompt = constructImplementerPrompt(undefined, {
      testingEnabled: true,
      runTestsAvailable: false,
    });

    expect(prompt).toContain("`run_tests` tool is unavailable");
    expect(prompt).not.toContain("VERIFY it with the `run_tests` tool");
    expect(prompt).not.toContain("VERIFY it with `run_tests`");
  });

  it("keeps root-owned operation boundaries without a provider", () => {
    const prompt = constructImplementerPrompt(undefined);

    expect(prompt).toContain(
      "SQL execution, dependency installation, provider configuration, and deployment are root-owned operations",
    );
    expect(prompt).not.toContain("<provider_invariants");
  });

  it("agent mode system prompt (vite framework includes Nitro nudge)", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      frameworkType: "vite",
    });
    expect(prompt).toMatchSnapshot();
  });

  it("agent mode system prompt with app blueprint enabled", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      enableAppBlueprint: true,
    });
    expect(prompt).toMatchSnapshot();
    expect(prompt).toContain('<app_blueprint mode="required">');
    expect(prompt).toContain("Required App Blueprint Gate");
    expect(prompt).toContain(
      "Blueprint mode is enabled for this turn. چاره has already determined",
    );
    expect(prompt).toContain("write_app_blueprint");
    expect(prompt).toContain("planning_questionnaire");
    expect(prompt).toContain("Ask 1-5 focused questions (usually 2-3)");
    expect(prompt).toContain(
      "Every radio or checkbox question must have 1-3 options",
    );
    expect(prompt).toContain(
      "It must successfully return the user's answers before you continue",
    );
    expect(prompt).toContain(
      "user-facing product requirements and high-level architectural needs",
    );
    expect(prompt).toContain("whether the app needs user accounts");
    expect(prompt).toContain(
      "whether it needs a database to store persistent app data",
    );
    expect(prompt).toContain(
      "Do not ask the user to choose implementation details such as frameworks, libraries, hosting platforms, database providers, authentication providers, or other technology-specific options",
    );
    expect(prompt).not.toContain("**Clarify (when needed):**");
    expect(prompt).not.toContain("**Implement:**");
  });

  it("basic agent mode system prompt with app blueprint enabled", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      basicAgentMode: true,
      enableAppBlueprint: true,
    });
    expect(prompt).toMatchSnapshot();
    expect(prompt).toContain('<app_blueprint mode="required">');
    expect(prompt).toContain("Required App Blueprint Gate");
    expectGitContextGuidance(prompt);
  });

  it("basic agent mode system prompt (vite framework includes Nitro nudge)", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      basicAgentMode: true,
      frameworkType: "vite",
    });
    expect(prompt).toMatchSnapshot();
  });

  it("agent mode omits test-writing guidance when testing is disabled", () => {
    const prompt = constructLocalAgentPrompt(undefined);
    expect(prompt).not.toContain("# Writing end-to-end tests");
  });

  it("agent mode includes test-writing guidance when testing is enabled", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      testingEnabled: true,
    });
    expect(prompt).toContain("# Writing end-to-end tests");
  });

  it("basic agent mode gates test-writing guidance on testingEnabled", () => {
    const disabled = constructLocalAgentPrompt(undefined, undefined, {
      basicAgentMode: true,
    });
    expect(disabled).not.toContain("# Writing end-to-end tests");

    const enabled = constructLocalAgentPrompt(undefined, undefined, {
      basicAgentMode: true,
      testingEnabled: true,
    });
    expect(enabled).toContain("# Writing end-to-end tests");
  });

  it("gates pre-commit workflow guidance on hook availability", () => {
    const unavailable = constructLocalAgentPrompt(undefined);
    expect(unavailable).not.toContain("call `run_pre_commit`");

    for (const basicAgentMode of [false, true]) {
      const available = constructLocalAgentPrompt(undefined, undefined, {
        basicAgentMode,
        preCommitHookAvailable: true,
      });
      expect(available).toContain(
        "After finishing file edits and the other relevant verification, call `run_pre_commit`",
      );
    }
  });

  it("ask mode system prompt", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      readOnly: true,
    });
    expect(prompt).toMatchSnapshot();
    expectGitContextGuidance(prompt);
    expect(prompt).not.toContain("<app_lifecycle>");
    expect(prompt).not.toContain("restart_app");
    expect(prompt).not.toContain("reinstall_and_restart_app");
  });

  it("omits lifecycle tools that are unavailable", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      restartAppToolAvailable: false,
      reinstallAndRestartAppToolAvailable: false,
    });

    expect(prompt).not.toContain("<app_lifecycle>");
    expect(prompt).not.toContain("restart_app");
    expect(prompt).not.toContain("reinstall_and_restart_app");
  });

  it("includes lifecycle guidance in the Build prompt", () => {
    const prompt = constructBuildAgentPrompt(undefined);

    expect(prompt).toContain("<app_lifecycle>");
    expect(prompt).toContain("restart_app");
    expect(prompt).toContain("reinstall_and_restart_app");
  });

  it("omits production-build guidance when run_build is unavailable", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      runBuildToolAvailable: false,
    });

    expect(prompt).not.toContain("`run_build`");
  });

  it("only orders run_build after verification tools available in the turn", () => {
    const withoutOptionalVerification = constructLocalAgentPrompt(
      undefined,
      undefined,
      {
        testingEnabled: false,
        preCommitHookAvailable: false,
      },
    );
    const withOptionalVerification = constructLocalAgentPrompt(
      undefined,
      undefined,
      {
        testingEnabled: true,
        preCommitHookAvailable: true,
      },
    );

    expect(withoutOptionalVerification).toContain(
      "Run it only after edits and type checks are complete.",
    );
    expect(withoutOptionalVerification).not.toContain("`run_pre_commit`");
    expect(withOptionalVerification).toContain(
      "Run it only after edits, type checks, targeted tests, and `run_pre_commit` are complete.",
    );
  });

  it("agent mode system prompt with app blueprint disabled", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      enableAppBlueprint: false,
    });
    expect(prompt).toMatchSnapshot();
    expect(prompt).not.toContain('<app_blueprint mode="required">');
    expect(prompt).not.toContain("Required App Blueprint Gate");
    expect(prompt).not.toContain("write_app_blueprint");
    expect(prompt).toContain("1. **Understand:**");
    expect(prompt).toContain(
      "plan based on the understanding and clarification steps",
    );
  });

  it("basic agent mode system prompt with app blueprint disabled", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      basicAgentMode: true,
      enableAppBlueprint: false,
    });
    expect(prompt).toMatchSnapshot();
    expect(prompt).not.toContain('<app_blueprint mode="required">');
    expect(prompt).not.toContain("Required App Blueprint Gate");
    expect(prompt).not.toContain("write_app_blueprint");
    expect(prompt).toContain("1. **Understand:**");
    expect(prompt).toContain(
      "plan based on the understanding and clarification steps",
    );
  });

  it("updates an existing unapproved blueprint without repeating the questionnaire", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      enableAppBlueprint: true,
      hasAppBlueprint: true,
      appBlueprint: {
        appName: "Card-edited name",
        userPrompt: "Build an app",
        attachments: [],
        templateId: "react",
        themeId: "default",
        designDirection: "Card-edited direction",
        primaryColor: "#2563EB",
        visuals: [],
      },
    });

    expect(prompt).toContain("an unapproved blueprint already exists");
    expect(prompt).toContain("update the blueprint directly");
    expect(prompt).toContain("Card-edited name");
    expect(prompt).toContain("Card-edited direction");
    expect(prompt).toContain("including edits made in the blueprint card");
    expect(prompt).toContain(
      "Do not repeat it merely to update an existing unapproved blueprint",
    );
    expect(prompt).not.toContain(
      "You MUST call this tool even when the initial request seems concrete",
    );
  });

  it("preserves reserved prompt markers inside blueprint data", () => {
    const prompt = constructLocalAgentPrompt("# Actual app rules", undefined, {
      enableAppBlueprint: true,
      hasAppBlueprint: true,
      appBlueprint: {
        appName: "Marker test",
        userPrompt: "Keep [[AI_RULES]] and [[SERVER_LAYER]] as data",
        attachments: [],
        templateId: "react",
        themeId: "default",
        designDirection: "Literal [[AI_RULES]] marker",
        primaryColor: "#2563EB",
        visuals: [],
      },
    });

    expect(prompt).toContain(
      "Keep \\u005b\\u005bAI_RULES\\u005d\\u005d and \\u005b\\u005bSERVER_LAYER\\u005d\\u005d as data",
    );
    expect(prompt).toContain("# Actual app rules");
    expect(prompt).not.toContain("[[AI_RULES]]");
    expect(prompt).not.toContain("[[SERVER_LAYER]]");
  });

  it("does not repeat a completed initial blueprint questionnaire", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      enableAppBlueprint: true,
      appBlueprintQuestionnaireCompleted: true,
      planningQuestionnaireAvailable: false,
    });

    expect(prompt).toContain("initial questionnaire was already completed");
    expect(prompt).toContain("questionnaire answers already recorded");
    expect(prompt).toContain("Do not call `planning_questionnaire` again");
    expect(prompt).not.toContain(
      "You MUST call this tool even when the initial request seems concrete",
    );
  });

  it("surfaces an actionable recovery when the initial questionnaire is disabled", () => {
    const prompt = constructLocalAgentPrompt(undefined, undefined, {
      enableAppBlueprint: true,
      planningQuestionnaireAvailable: false,
    });

    expect(prompt).toContain('state="questionnaire-disabled"');
    expect(prompt).toContain("Settings → Build and Agent Permissions");
    expect(prompt).toContain(
      "set `planning_questionnaire` to Ask or Always allow",
    );
    expect(prompt).toContain("Do not call `write_app_blueprint`");
  });
});

describe("build agent prompt", () => {
  it("describes the curated agentic workflow without excluded tools", () => {
    const prompt = constructBuildAgentPrompt(undefined, undefined, {
      frameworkType: "vite",
      enableAppBlueprint: true,
    });

    expect(prompt).toMatchSnapshot();
    expect(prompt).toContain("<tool_calling>");
    expect(prompt).toContain("`grep` and `list_files`");
    expect(prompt).toContain("`planning_questionnaire`");
    expect(prompt).toContain("write_app_blueprint");
    expectBuildGitContextGuidance(prompt);
    expect(prompt).toContain("Required App Blueprint Gate");
    expect(prompt).not.toContain("**Implement:**");
    for (const unavailableTool of [
      "spawn_agent",
      "web_search",
      "read_logs",
      "run_build",
      "run_type_checks",
      "run_tests",
      "run_pre_commit",
      "execute_sandbox_script",
      "search_chats",
      "generate_image",
    ]) {
      expect(prompt).not.toContain(unavailableTool);
    }
  });

  it("uses the normal Build workflow when app blueprint is disabled", () => {
    const prompt = constructBuildAgentPrompt(undefined, undefined, {
      enableAppBlueprint: false,
    });

    expect(prompt).not.toContain("Required App Blueprint Gate");
    expect(prompt).not.toContain('<app_blueprint mode="required">');
    expect(prompt).toContain("**Clarify (when needed):**");
    expect(prompt).toContain("**Implement:**");
  });
});
