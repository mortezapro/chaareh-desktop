import { describe, expect, it } from "vitest";
import { appContracts } from "../types/app";
import { creditContracts } from "../types/credits";
import { managedAIContracts } from "../types/managed_ai";
import { taskExperienceContracts } from "../types/task_experience";
import { userInputContracts, userInputEvents } from "../types/user_input";
import { databaseContracts } from "../types/database";
import { gitEvents } from "../types/github";
import {
  previewViewEvents,
  previewViewSendContracts,
} from "../types/preview_view";
import {
  coolifySetupContracts,
  coolifySetupEvents,
} from "../types/coolify_setup";
import {
  VALID_INVOKE_CHANNELS,
  VALID_RECEIVE_CHANNELS,
  VALID_SEND_CHANNELS,
} from "./channels";

describe("user-input preload channels", () => {
  it("allows every credit and managed-run contract", () => {
    for (const contract of [
      ...Object.values(creditContracts),
      ...Object.values(managedAIContracts),
      ...Object.values(taskExperienceContracts),
    ])
      expect(VALID_INVOKE_CHANNELS).toContain(contract.channel);
  });
  it("allows runtime inspection through the app contract", () => {
    expect(VALID_INVOKE_CHANNELS).toContain(
      appContracts.getRuntimeInfo.channel,
    );
  });
  it("allows every user-input invoke and receive contract", () => {
    for (const contract of Object.values(userInputContracts)) {
      expect(VALID_INVOKE_CHANNELS).toContain(contract.channel);
    }
    for (const event of Object.values(userInputEvents)) {
      expect(VALID_RECEIVE_CHANNELS).toContain(event.channel);
    }
  });
});

describe("database preload channels", () => {
  it("allows every database contract and rejects removed provider channels", () => {
    for (const contract of Object.values(databaseContracts))
      expect(VALID_INVOKE_CHANNELS).toContain(contract.channel);
    expect(
      VALID_INVOKE_CHANNELS.some(
        (channel) =>
          channel.startsWith("supabase:") || channel.startsWith("neon:"),
      ),
    ).toBe(false);
  });
});

describe("git preload channels", () => {
  it("allows every Git receive contract", () => {
    for (const event of Object.values(gitEvents)) {
      expect(VALID_RECEIVE_CHANNELS).toContain(event.channel);
    }
  });
});

describe("preview view preload channels", () => {
  it("allows every preview send and receive contract", () => {
    for (const contract of Object.values(previewViewSendContracts)) {
      expect(VALID_SEND_CHANNELS).toContain(contract.channel);
    }
    for (const event of Object.values(previewViewEvents)) {
      expect(VALID_RECEIVE_CHANNELS).toContain(event.channel);
    }
  });
});

describe("coolify-setup preload channels", () => {
  it("allows every Coolify setup invoke and receive contract", () => {
    // The preload's on() takes `ValidReceiveChannel | string`, so a channel
    // missing from the list compiles and fails only when the install runs —
    // which is minutes in, on a real server.
    for (const contract of Object.values(coolifySetupContracts)) {
      expect(VALID_INVOKE_CHANNELS).toContain(contract.channel);
    }
    for (const event of Object.values(coolifySetupEvents)) {
      expect(VALID_RECEIVE_CHANNELS).toContain(event.channel);
    }
  });
});
