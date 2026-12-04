import { describe, it, expect, vi, beforeEach } from "vitest";

import {
  getcharehWriteTags,
  getcharehRenameTags,
  getcharehAddDependencyTags,
  getcharehDeleteTags,
} from "@/ipc/utils/chareh_tag_parser";

import { processFullResponseActions } from "@/ipc/processors/response_processor";
import {
  addTrackedValue,
  markStreamAdmitted,
  removecharehTags,
  removeTrackedValue,
  setPartialResponseForStream,
  hasUnclosedcharehWrite,
  processStreamChunks,
  resolveImplementerCapabilityState,
  takePartialResponseForStream,
} from "@/ipc/handlers/chat_stream_handlers";
import { resolveRootDatabasePromptState } from "@/shared/database_provider";
import type { AsyncIterableStream, TextStreamPart, ToolSet } from "ai";
import fs from "node:fs";
import path from "node:path";
import { db } from "@/db";
import { cleanFullResponse } from "@/ipc/utils/cleanFullResponse";
import { gitAdd, gitRemove, gitCommit } from "@/ipc/utils/git_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

const MOCK_APP_PATH = "/mock/user/data/path/mock-app-path";
const appPath = (...segments: string[]) =>
  path.join(MOCK_APP_PATH, ...segments);

describe("stream invocation tracking", () => {
  it("keeps a newer invocation tracked when an older one finishes", () => {
    const trackedInvocations = new Map<number, Set<object>>();
    const olderInvocation = {};
    const newerInvocation = {};

    addTrackedValue(trackedInvocations, 42, olderInvocation);
    addTrackedValue(trackedInvocations, 42, newerInvocation);
    removeTrackedValue(trackedInvocations, 42, olderInvocation);

    expect(trackedInvocations.get(42)).toEqual(new Set([newerInvocation]));
  });

  it("reports concurrency only when a distinct second chat is admitted", () => {
    const admittedStreams = new Map<number, Set<object>>();
    const firstChatStream = {};
    const duplicateFirstChatStream = {};
    const secondChatStream = {};

    expect(markStreamAdmitted(admittedStreams, 42, firstChatStream)).toBeNull();
    expect(
      markStreamAdmitted(admittedStreams, 42, duplicateFirstChatStream),
    ).toBeNull();
    expect(markStreamAdmitted(admittedStreams, 84, secondChatStream)).toBe(2);
  });

  it("keeps partial responses isolated between concurrent streams", () => {
    const olderStream = new AbortController();
    const newerStream = new AbortController();

    setPartialResponseForStream(olderStream, "older partial response");
    setPartialResponseForStream(newerStream, "newer partial response");

    expect(takePartialResponseForStream(olderStream)).toBe(
      "older partial response",
    );
    expect(takePartialResponseForStream(newerStream)).toBe(
      "newer partial response",
    );
  });
});

describe("database capabilities", () => {
  it.each(["sqlite", "mysql", "postgres"] as const)(
    "selects %s explicitly",
    (provider) => {
      expect(
        resolveRootDatabasePromptState({ databaseProvider: provider }),
      ).toBe(provider);
      expect(
        resolveRootDatabasePromptState({
          databaseProvider: provider,
          credentialsAvailable: false,
        }),
      ).toBe("database-disconnected");
      const state = resolveImplementerCapabilityState(
        { databaseProvider: provider } as any,
        { agentToolConsents: {} } as any,
      );
      expect(state.databaseSchemaReadAvailable).toBe(true);
      expect(state.providerMetadataReadAvailable).toBe(false);
    },
  );
  it("does not reactivate a retired association", () => {
    expect(
      resolveRootDatabasePromptState({
        hasNeonProject: true,
      }),
    ).toBe("none");
  });
});

// Mock fs with default export
vi.mock("node:fs", async () => {
  return {
    default: {
      mkdirSync: vi.fn(),
      writeFileSync: vi.fn(),
      existsSync: vi.fn().mockReturnValue(false), // Default to false to avoid creating temp directory
      renameSync: vi.fn(),
      realpathSync: vi.fn((filePath: string) => filePath),
      rmdirSync: vi.fn(),
      unlinkSync: vi.fn(),
      lstatSync: vi.fn().mockReturnValue({
        isDirectory: () => false,
        isSymbolicLink: () => false,
      }),
      promises: {
        readFile: vi.fn().mockResolvedValue(""),
        realpath: vi.fn(async (filePath: string) => filePath),
        lstat: vi.fn(),
      },
    },
    existsSync: vi.fn().mockReturnValue(false), // Also mock the named export
    mkdirSync: vi.fn(),
    writeFileSync: vi.fn(),
    renameSync: vi.fn(),
    realpathSync: vi.fn((filePath: string) => filePath),
    rmdirSync: vi.fn(),
    unlinkSync: vi.fn(),
    lstatSync: vi.fn().mockReturnValue({
      isDirectory: () => false,
      isSymbolicLink: () => false,
    }),
    promises: {
      readFile: vi.fn().mockResolvedValue(""),
      realpath: vi.fn(async (filePath: string) => filePath),
      lstat: vi.fn(),
    },
  };
});

// Mock Git utils
vi.mock("@/ipc/utils/git_utils", () => ({
  gitAdd: vi.fn(),
  gitCommit: vi.fn(),
  gitRemove: vi.fn(),
  gitRenameBranch: vi.fn(),
  gitCurrentBranch: vi.fn(),
  gitLog: vi.fn(),
  gitInit: vi.fn(),
  gitPush: vi.fn(),
  gitSetRemoteUrl: vi.fn(),
  gitStatus: vi.fn().mockResolvedValue([]),
  getGitUncommittedFiles: vi.fn().mockResolvedValue([]),
  hasStagedChanges: vi.fn().mockResolvedValue(true),
}));

// Mock paths module to control getcharehAppPath
vi.mock("@/paths/paths", () => ({
  getcharehAppPath: vi.fn().mockImplementation((appPath) => {
    return `/mock/user/data/path/${appPath}`;
  }),
  getUserDataPath: vi.fn().mockReturnValue("/mock/user/data/path"),
}));

// Mock db
vi.mock("@/db", () => ({
  db: {
    query: {
      chats: {
        findFirst: vi.fn(),
      },
      messages: {
        findFirst: vi.fn(),
      },
    },
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn().mockResolvedValue(undefined),
      })),
    })),
  },
}));

describe("processStreamChunks", () => {
  it("replaces partial output with an inline warning for Fable refusals", async () => {
    async function* refusalParts(): AsyncGenerator<TextStreamPart<ToolSet>> {
      yield {
        type: "text-delta",
        id: "text-1",
        text: "Partial response that must not be shown",
      };
      yield {
        type: "finish",
        finishReason: "content-filter",
        rawFinishReason: "refusal",
        totalUsage: {
          inputTokens: 10,
          inputTokenDetails: {
            noCacheTokens: 10,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          outputTokens: 5,
          outputTokenDetails: {
            textTokens: 5,
            reasoningTokens: 0,
          },
          totalTokens: 15,
        },
      };
      yield {
        type: "text-delta",
        id: "text-after-finish",
        text: "Spurious output after finish",
      };
    }

    const updates: string[] = [];
    const result = await processStreamChunks({
      fullStream: refusalParts() as unknown as AsyncIterableStream<
        TextStreamPart<ToolSet>
      >,
      fullResponse: "Existing response.\n",
      abortController: new AbortController(),
      chatId: 1,
      processResponseChunkUpdate: async ({ fullResponse }) => {
        updates.push(fullResponse);
        return fullResponse;
      },
    });

    expect(result.fullResponse).not.toContain("Partial response");
    expect(result.fullResponse).not.toContain("Spurious output");
    expect(result.fullResponse).toContain("Existing response.");
    expect(result.fullResponse).toContain(
      '<chareh-output type="warning" message="Model refused to respond for safety reasons">',
    );
    expect(result.incrementalResponse).toContain("<chareh-output");
    expect(result.modelRefused).toBe(true);
    expect(updates.at(-1)).toBe(result.fullResponse);
  });

  it("does not label other content filters as Fable refusals", async () => {
    async function* filteredParts(): AsyncGenerator<TextStreamPart<ToolSet>> {
      yield {
        type: "finish",
        finishReason: "content-filter",
        rawFinishReason: "content_filter",
        totalUsage: {
          inputTokens: 10,
          inputTokenDetails: {
            noCacheTokens: 10,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          outputTokens: 0,
          outputTokenDetails: {
            textTokens: 0,
            reasoningTokens: 0,
          },
          totalTokens: 10,
        },
      };
    }

    const result = await processStreamChunks({
      fullStream: filteredParts() as unknown as AsyncIterableStream<
        TextStreamPart<ToolSet>
      >,
      fullResponse: "Existing response.",
      abortController: new AbortController(),
      chatId: 1,
      processResponseChunkUpdate: async ({ fullResponse }) => fullResponse,
    });

    expect(result.fullResponse).toBe("Existing response.");
    expect(result.incrementalResponse).toBe("");
    expect(result.modelRefused).toBe(false);
  });
});

describe("getcharehAddDependencyTags", () => {
  it("should return an empty array when no chareh-add-dependency tags are found", () => {
    const result = getcharehAddDependencyTags(
      "No chareh-add-dependency tags here",
    );
    expect(result).toEqual([]);
  });

  it("should return an array of chareh-add-dependency tags", () => {
    const result = getcharehAddDependencyTags(
      `<chareh-add-dependency packages="uuid"></chareh-add-dependency>`,
    );
    expect(result).toEqual(["uuid"]);
  });

  it("should return all the packages in the chareh-add-dependency tags", () => {
    const result = getcharehAddDependencyTags(
      `<chareh-add-dependency packages="pkg1 pkg2"></chareh-add-dependency>`,
    );
    expect(result).toEqual(["pkg1", "pkg2"]);
  });

  it("should return all the packages in the chareh-add-dependency tags", () => {
    const result = getcharehAddDependencyTags(
      `txt before<chareh-add-dependency packages="pkg1 pkg2"></chareh-add-dependency>text after`,
    );
    expect(result).toEqual(["pkg1", "pkg2"]);
  });

  it("should return all the packages in multiple chareh-add-dependency tags", () => {
    const result = getcharehAddDependencyTags(
      `txt before<chareh-add-dependency packages="pkg1 pkg2"></chareh-add-dependency>txt between<chareh-add-dependency packages="pkg3"></chareh-add-dependency>text after`,
    );
    expect(result).toEqual(["pkg1", "pkg2", "pkg3"]);
  });

  it("preserves scoped version specs and ignores extra whitespace", () => {
    const result = getcharehAddDependencyTags(
      `<chareh-add-dependency packages="  foo@latest   @scope/bar@^2.0.0 "></chareh-add-dependency>`,
    );
    expect(result).toEqual(["foo@latest", "@scope/bar@^2.0.0"]);
  });
});
describe("getcharehWriteTags", () => {
  it("should return an empty array when no chareh-write tags are found", () => {
    const result = getcharehWriteTags("No chareh-write tags here");
    expect(result).toEqual([]);
  });

  it("should return a chareh-write tag", () => {
    const result =
      getcharehWriteTags(`<chareh-write path="src/components/TodoItem.tsx" description="Creating a component for individual todo items">
import React from "react";
console.log("TodoItem");
</chareh-write>`);
    expect(result).toEqual([
      {
        path: "src/components/TodoItem.tsx",
        description: "Creating a component for individual todo items",
        content: `import React from "react";
console.log("TodoItem");`,
      },
    ]);
  });

  it("should strip out code fence (if needed) from a chareh-write tag", () => {
    const result =
      getcharehWriteTags(`<chareh-write path="src/components/TodoItem.tsx" description="Creating a component for individual todo items">
\`\`\`tsx
import React from "react";
console.log("TodoItem");
\`\`\`
</chareh-write>
`);
    expect(result).toEqual([
      {
        path: "src/components/TodoItem.tsx",
        description: "Creating a component for individual todo items",
        content: `import React from "react";
console.log("TodoItem");`,
      },
    ]);
  });

  it("should handle missing description", () => {
    const result = getcharehWriteTags(`
      <chareh-write path="src/pages/locations/neighborhoods/louisville/Highlands.tsx">
import React from 'react';
</chareh-write>
    `);
    expect(result).toEqual([
      {
        path: "src/pages/locations/neighborhoods/louisville/Highlands.tsx",
        description: undefined,
        content: `import React from 'react';`,
      },
    ]);
  });

  it("should handle extra space", () => {
    const result = getcharehWriteTags(
      cleanFullResponse(`
      <chareh-write path="src/pages/locations/neighborhoods/louisville/Highlands.tsx" description="Updating Highlands neighborhood page to use <a> tags." >
import React from 'react';
</chareh-write>
    `),
    );
    expect(result).toEqual([
      {
        path: "src/pages/locations/neighborhoods/louisville/Highlands.tsx",
        description: "Updating Highlands neighborhood page to use ＜a＞ tags.",
        content: `import React from 'react';`,
      },
    ]);
  });

  it("should handle nested tags", () => {
    const result = getcharehWriteTags(
      cleanFullResponse(`
      BEFORE TAG
  <chareh-write path="src/pages/locations/neighborhoods/louisville/Highlands.tsx" description="Updating Highlands neighborhood page to use <a> tags.">
import React from 'react';
</chareh-write>
AFTER TAG
    `),
    );
    expect(result).toEqual([
      {
        path: "src/pages/locations/neighborhoods/louisville/Highlands.tsx",
        description: "Updating Highlands neighborhood page to use ＜a＞ tags.",
        content: `import React from 'react';`,
      },
    ]);
  });

  it("should handle nested tags after preprocessing", () => {
    // Simulate the preprocessing step that cleanFullResponse would do
    const inputWithNestedTags = `
      BEFORE TAG
  <chareh-write path="src/pages/locations/neighborhoods/louisville/Highlands.tsx" description="Updating Highlands neighborhood page to use <a> tags.">
import React from 'react';
</chareh-write>
AFTER TAG
    `;

    const cleanedInput = cleanFullResponse(inputWithNestedTags);

    const result = getcharehWriteTags(cleanedInput);
    expect(result).toEqual([
      {
        path: "src/pages/locations/neighborhoods/louisville/Highlands.tsx",
        description: "Updating Highlands neighborhood page to use ＜a＞ tags.",
        content: `import React from 'react';`,
      },
    ]);
  });

  it("should handle multiple nested tags after preprocessing", () => {
    const inputWithMultipleNestedTags = `<chareh-write path="src/file.tsx" description="Testing <div> and <span> and <a> tags.">content</chareh-write>`;

    // This simulates what cleanFullResponse should do
    const cleanedInput = cleanFullResponse(inputWithMultipleNestedTags);
    const result = getcharehWriteTags(cleanedInput);
    expect(result).toEqual([
      {
        path: "src/file.tsx",
        description: "Testing ＜div＞ and ＜span＞ and ＜a＞ tags.",
        content: `content`,
      },
    ]);
  });

  it("should handle nested tags in multiple attributes", () => {
    const inputWithNestedInMultipleAttrs = `<chareh-write path="src/<component>.tsx" description="Testing <div> tags.">content</chareh-write>`;

    // This simulates what cleanFullResponse should do
    const cleanedInput = cleanFullResponse(inputWithNestedInMultipleAttrs);

    const result = getcharehWriteTags(cleanedInput);
    expect(result).toEqual([
      {
        path: "src/＜component＞.tsx",
        description: "Testing ＜div＞ tags.",
        content: `content`,
      },
    ]);
  });

  it("should return an array of chareh-write tags", () => {
    const result = getcharehWriteTags(
      `I'll create a simple todo list app using React, TypeScript, and shadcn/ui components. Let's get started!

First, I'll create the necessary files for our todo list application:

<chareh-write path="src/types/todo.ts" description="Creating types for our todo items">
export interface Todo {
  id: string;
  text: string;
  completed: boolean;
  createdAt: Date;
}
</chareh-write>

<chareh-write path="src/components/TodoItem.tsx" description="Creating a component for individual todo items">
import React from "react";
import { Trash2, Check, X } from "lucide-react";
import { Todo } from "../types/todo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface TodoItemProps {
  todo: Todo;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

const TodoItem: React.FC<TodoItemProps> = ({ todo, onToggle, onDelete }) => {
  return (
    <div className="flex items-center justify-between p-4 border rounded-lg mb-2 bg-white shadow-sm">
      <div className="flex items-center gap-3 flex-1">
        <Button
          variant="outline"
          size="icon"
          className={cn(
            "h-6 w-6 rounded-full",
            todo.completed && "bg-green-100 text-green-600"
          )}
          onClick={() => onToggle(todo.id)}
        >
          {todo.completed ? (
            <Check className="h-4 w-4" />
          ) : (
            <X className="h-4 w-4 opacity-0" />
          )}
        </Button>
        <span
          className={cn(
            "text-sm",
            todo.completed && "line-through text-gray-500"
          )}
        >
          {todo.text}
        </span>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50"
        onClick={() => onDelete(todo.id)}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );
};

export default TodoItem;
</chareh-write>

<chareh-write path="src/components/TodoForm.tsx" description="Creating a form component for adding new todos">
import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlusCircle } from "lucide-react";

interface TodoFormProps {
  onAddTodo: (text: string) => void;
}

const TodoForm: React.FC<TodoFormProps> = ({ onAddTodo }) => {
  const [text, setText] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim()) {
      onAddTodo(text.trim());
      setText("");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex gap-2 mb-6">
      <Input
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Add a new task..."
        className="flex-1"
      />
      <Button type="submit" disabled={!text.trim()}>
        <PlusCircle className="h-4 w-4 mr-2" />
        Add
      </Button>
    </form>
  );
};

export default TodoForm;
</chareh-write>

<chareh-write path="src/components/TodoList.tsx" description="Creating the main todo list component">
import React from "react";
import { Todo } from "../types/todo";
import TodoItem from "./TodoItem";
import { ScrollArea } from "@/components/ui/scroll-area";

interface TodoListProps {
  todos: Todo[];
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

const TodoList: React.FC<TodoListProps> = ({ todos, onToggle, onDelete }) => {
  if (todos.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        No tasks yet. Add one above!
      </div>
    );
  }

  return (
    <ScrollArea className="h-[400px] rounded-md border p-4">
      <div className="space-y-2">
        {todos.map((todo) => (
          <TodoItem
            key={todo.id}
            todo={todo}
            onToggle={onToggle}
            onDelete={onDelete}
          />
        ))}
      </div>
    </ScrollArea>
  );
};

export default TodoList;
</chareh-write>

<chareh-write path="src/components/TodoStats.tsx" description="Creating a component to show todo statistics">
import React from "react";
import { Todo } from "../types/todo";
import { Card, CardContent } from "@/components/ui/card";

interface TodoStatsProps {
  todos: Todo[];
}

const TodoStats: React.FC<TodoStatsProps> = ({ todos }) => {
  const total = todos.length;
  const completed = todos.filter((todo) => todo.completed).length;
  const pending = total - completed;
  const percentComplete = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
      <Card>
        <CardContent className="pt-6">
          <div className="text-center">
            <p className="text-sm font-medium text-gray-500">Total Tasks</p>
            <p className="text-3xl font-bold">{total}</p>
          </div>
        </CardContent>
      </Card>
      
      <Card>
        <CardContent className="pt-6">
          <div className="text-center">
            <p className="text-sm font-medium text-gray-500">Completed</p>
            <p className="text-3xl font-bold text-green-600">{completed}</p>
          </div>
        </CardContent>
      </Card>
      
      <Card>
        <CardContent className="pt-6">
          <div className="text-center">
            <p className="text-sm font-medium text-gray-500">Pending</p>
            <p className="text-3xl font-bold text-amber-600">{pending}</p>
          </div>
        </CardContent>
      </Card>
      
      <Card className="md:col-span-3">
        <CardContent className="pt-6">
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>Progress</span>
              <span>{percentComplete}%</span>
            </div>
            <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
              <div 
                className="h-full bg-green-500 transition-all duration-300"
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default TodoStats;
</chareh-write>

<chareh-write path="src/pages/Index.tsx" description="Creating the main page for our todo app">
import React, { useState, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import { Todo } from "../types/todo";
import TodoForm from "../components/TodoForm";
import TodoList from "../components/TodoList";
import TodoStats from "../components/TodoStats";
import { Toaster } from "@/components/ui/toaster";
import { useToast } from "@/components/ui/use-toast";

const Index: React.FC = () => {
  const [todos, setTodos] = useState<Todo[]>(() => {
    const savedTodos = localStorage.getItem("todos");
    if (savedTodos) {
      try {
        // Parse the saved todos and convert string dates back to Date objects
        return JSON.parse(savedTodos).map((todo: any) => ({
          ...todo,
          createdAt: new Date(todo.createdAt)
        }));
      } catch (e) {
        console.error("Failed to parse saved todos", e);
        return [];
      }
    }
    return [];
  });

  const { toast } = useToast();

  // Save todos to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem("todos", JSON.stringify(todos));
  }, [todos]);

  const handleAddTodo = (text: string) => {
    const newTodo: Todo = {
      id: uuidv4(),
      text,
      completed: false,
      createdAt: new Date()
    };
    
    setTodos([...todos, newTodo]);
    toast({
      title: "Task added",
      description: "Your new task has been added successfully.",
    });
  };

  const handleToggleTodo = (id: string) => {
    setTodos(
      todos.map((todo) =>
        todo.id === id ? { ...todo, completed: !todo.completed } : todo
      )
    );
    
    const todo = todos.find(t => t.id === id);
    if (todo) {
      toast({
        title: todo.completed ? "Task marked as incomplete" : "Task completed",
        description: todo.text,
      });
    }
  };

  const handleDeleteTodo = (id: string) => {
    const todoToDelete = todos.find(todo => todo.id === id);
    setTodos(todos.filter((todo) => todo.id !== id));
    
    if (todoToDelete) {
      toast({
        title: "Task deleted",
        description: todoToDelete.text,
        variant: "destructive",
      });
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-3xl">
      <h1 className="text-3xl font-bold mb-2 text-center">Todo List</h1>
      <p className="text-gray-500 mb-8 text-center">
        Keep track of your tasks and stay organized
      </p>
      
      <TodoStats todos={todos} />
      <TodoForm onAddTodo={handleAddTodo} />
      <TodoList
        todos={todos}
        onToggle={handleToggleTodo}
        onDelete={handleDeleteTodo}
      />
      <Toaster />
    </div>
  );
};

export default Index;
</chareh-write>

<chareh-add-dependency packages="uuid"></chareh-add-dependency>

<chareh-write path="src/types/uuid.d.ts" description="Adding type definitions for uuid">
declare module 'uuid' {
  export function v4(): string;
}
</chareh-write>

I've created a complete todo list application with the ability to add, complete, and delete tasks. The app includes statistics and uses local storage to persist data.`,
    );
    expect(result.length).toEqual(7);
  });
});

describe("getcharehRenameTags", () => {
  it("should return an empty array when no chareh-rename tags are found", () => {
    const result = getcharehRenameTags("No chareh-rename tags here");
    expect(result).toEqual([]);
  });

  it("should return an array of chareh-rename tags", () => {
    const result = getcharehRenameTags(
      `<chareh-rename from="src/components/UserProfile.jsx" to="src/components/ProfileCard.jsx"></chareh-rename>
      <chareh-rename from="src/utils/helpers.js" to="src/utils/utils.js"></chareh-rename>`,
    );
    expect(result).toEqual([
      {
        from: "src/components/UserProfile.jsx",
        to: "src/components/ProfileCard.jsx",
      },
      { from: "src/utils/helpers.js", to: "src/utils/utils.js" },
    ]);
  });
});

describe("getcharehDeleteTags", () => {
  it("should return an empty array when no chareh-delete tags are found", () => {
    const result = getcharehDeleteTags("No chareh-delete tags here");
    expect(result).toEqual([]);
  });

  it("should return an array of chareh-delete paths", () => {
    const result = getcharehDeleteTags(
      `<chareh-delete path="src/components/Analytics.jsx"></chareh-delete>
      <chareh-delete path="src/utils/unused.js"></chareh-delete>`,
    );
    expect(result).toEqual([
      "src/components/Analytics.jsx",
      "src/utils/unused.js",
    ]);
  });
});

describe("processFullResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Mock db query response
    vi.mocked(db.query.chats.findFirst).mockResolvedValue({
      id: 1,
      appId: 1,
      title: "Test Chat",
      createdAt: new Date(),
      app: {
        id: 1,
        name: "Mock App",
        path: "mock-app-path",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      messages: [],
    } as any);

    vi.mocked(db.query.messages.findFirst).mockResolvedValue({
      id: 1,
      chatId: 1,
      role: "assistant",
      content: "some content",
      createdAt: new Date(),
      approvalState: null,
      commitHash: null,
    } as any);

    // Default mock for existsSync to return true
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.realpathSync).mockImplementation((filePath) =>
      String(filePath),
    );
    vi.mocked(fs.promises.realpath).mockImplementation(async (filePath) =>
      String(filePath),
    );
    vi.mocked(fs.lstatSync).mockReturnValue({
      isDirectory: () => false,
      isSymbolicLink: () => false,
    } as any);
  });

  it("should return empty object when no chareh-write tags are found", async () => {
    const result = await processFullResponseActions(
      "No chareh-write tags here",
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );
    expect(result).toEqual({
      updatedFiles: false,
      extraFiles: undefined,
      extraFilesError: undefined,
    });
    expect(fs.mkdirSync).not.toHaveBeenCalled();
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it("should process chareh-write tags and create files", async () => {
    // Set up fs mocks to succeed
    vi.mocked(fs.mkdirSync).mockImplementation(() => undefined);
    vi.mocked(fs.writeFileSync).mockImplementation(() => undefined);

    const response = `<chareh-write path="src/file1.js">console.log('Hello');</chareh-write>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(fs.mkdirSync).toHaveBeenCalledWith(appPath("src"), {
      recursive: true,
    });
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      appPath("src/file1.js"),
      "console.log('Hello');",
    );
    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/file1.js",
      }),
    );
    expect(gitCommit).toHaveBeenCalled();
    expect(result).toEqual({ updatedFiles: true });
  });

  it("should handle file system errors gracefully", async () => {
    // Set up the mock to throw an error on mkdirSync
    vi.mocked(fs.mkdirSync).mockImplementationOnce(() => {
      throw new charehError("Mock filesystem error", charehErrorKind.Internal);
    });

    const response = `<chareh-write path="src/error-file.js">This will fail</chareh-write>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(result).toHaveProperty("error");
    expect(result.error).toContain("Mock filesystem error");
  });

  it("should process multiple chareh-write tags and commit all files", async () => {
    // Clear previous mock calls
    vi.clearAllMocks();

    // Set up fs mocks to succeed
    vi.mocked(fs.mkdirSync).mockImplementation(() => undefined);
    vi.mocked(fs.writeFileSync).mockImplementation(() => undefined);

    const response = `
    <chareh-write path="src/file1.js">console.log('First file');</chareh-write>
    <chareh-write path="src/utils/file2.js">export const add = (a, b) => a + b;</chareh-write>
    <chareh-write path="src/components/Button.tsx">
    import React from 'react';
    export const Button = ({ children }) => <button>{children}</button>;
    </chareh-write>
    `;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    // Check that directories were created for each file path
    expect(fs.mkdirSync).toHaveBeenCalledWith(appPath("src"), {
      recursive: true,
    });
    expect(fs.mkdirSync).toHaveBeenCalledWith(appPath("src/utils"), {
      recursive: true,
    });
    expect(fs.mkdirSync).toHaveBeenCalledWith(appPath("src/components"), {
      recursive: true,
    });

    // Using toHaveBeenNthCalledWith to check each specific call
    expect(fs.writeFileSync).toHaveBeenNthCalledWith(
      1,
      appPath("src/file1.js"),
      "console.log('First file');",
    );
    expect(fs.writeFileSync).toHaveBeenNthCalledWith(
      2,
      appPath("src/utils/file2.js"),
      "export const add = (a, b) => a + b;",
    );
    expect(fs.writeFileSync).toHaveBeenNthCalledWith(
      3,
      appPath("src/components/Button.tsx"),
      "import React from 'react';\n    export const Button = ({ children }) => <button>{children}</button>;",
    );

    // Verify git operations were called for each file
    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/file1.js",
      }),
    );
    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/utils/file2.js",
      }),
    );
    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/components/Button.tsx",
      }),
    );

    // Verify commit was called once after all files were added
    expect(gitCommit).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ updatedFiles: true });
  });

  it("should process chareh-rename tags and rename files", async () => {
    // Set up fs mocks to succeed
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.mkdirSync).mockImplementation(() => undefined);
    vi.mocked(fs.renameSync).mockImplementation(() => undefined);

    const response = `<chareh-rename from="src/components/OldComponent.jsx" to="src/components/NewComponent.jsx"></chareh-rename>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(fs.mkdirSync).toHaveBeenCalledWith(appPath("src/components"), {
      recursive: true,
    });
    expect(fs.renameSync).toHaveBeenCalledWith(
      appPath("src/components/OldComponent.jsx"),
      appPath("src/components/NewComponent.jsx"),
    );
    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/components/NewComponent.jsx",
      }),
    );
    expect(gitRemove).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/components/OldComponent.jsx",
      }),
    );
    expect(gitCommit).toHaveBeenCalled();
    expect(result).toEqual({ updatedFiles: true });
  });

  it("should handle non-existent files during rename gracefully", async () => {
    // Set up the mock to return false for existsSync
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const response = `<chareh-rename from="src/components/NonExistent.jsx" to="src/components/NewFile.jsx"></chareh-rename>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(fs.mkdirSync).toHaveBeenCalled();
    expect(fs.renameSync).not.toHaveBeenCalled();
    expect(gitCommit).not.toHaveBeenCalled();
    expect(result).toEqual({
      updatedFiles: false,
      extraFiles: undefined,
      extraFilesError: undefined,
    });
  });

  it("should process chareh-delete tags and delete files", async () => {
    // Set up fs mocks to succeed
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.unlinkSync).mockImplementation(() => undefined);

    const response = `<chareh-delete path="src/components/Unused.jsx"></chareh-delete>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(fs.unlinkSync).toHaveBeenCalledWith(
      appPath("src/components/Unused.jsx"),
    );
    expect(gitRemove).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/components/Unused.jsx",
      }),
    );
    expect(gitCommit).toHaveBeenCalled();
    expect(result).toEqual({ updatedFiles: true });
  });

  it.each([
    ".",
    "./",
    ".\\",
    "foo/..",
    "foo\\..",
    "../mock-app-path",
    "..\\mock-app-path",
    "../../path/mock-app-path",
    "../../path/MOCK-APP-PATH",
  ])(
    "should reject project-root-equivalent delete path %s before deleting",
    async (deletePath) => {
      const response = `<chareh-delete path="${deletePath}"></chareh-delete>`;

      const result = await processFullResponseActions(response, 1, {
        chatSummary: undefined,
        messageId: 1,
      });

      expect(result.error).toContain("Refusing to delete project root");
      expect(fs.existsSync).not.toHaveBeenCalledWith(MOCK_APP_PATH);
      expect(fs.unlinkSync).not.toHaveBeenCalled();
      expect(fs.rmdirSync).not.toHaveBeenCalled();
      expect(gitRemove).not.toHaveBeenCalled();
      expect(gitCommit).not.toHaveBeenCalled();
    },
  );

  it("should preflight all deletes before applying any of them", async () => {
    vi.mocked(fs.existsSync).mockImplementation(
      (filePath) => filePath === appPath("src/keep.jsx"),
    );

    const response = `
      <chareh-write path="src/new.jsx">export default {};</chareh-write>
      <chareh-rename from="src/old.jsx" to="src/renamed.jsx"></chareh-rename>
      <chareh-delete path="src/keep.jsx"></chareh-delete>
      <chareh-delete path="foo/.."></chareh-delete>
    `;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(result.error).toBe(
      'Refusing to delete project root for path: "foo/.." No actions from this response were applied. Skipped: 1 write, 1 rename, 2 deletes.',
    );
    expect(fs.lstatSync).not.toHaveBeenCalled();
    expect(fs.unlinkSync).not.toHaveBeenCalled();
    expect(fs.rmdirSync).not.toHaveBeenCalled();
    expect(fs.existsSync).not.toHaveBeenCalled();
    expect(gitRemove).not.toHaveBeenCalled();
  });

  it.each(["../sibling", "..\\sibling"])(
    "should reject sibling escape path %s without deleting",
    async (deletePath) => {
      const result = await processFullResponseActions(
        `<chareh-delete path="${deletePath}"></chareh-delete>`,
        1,
        { chatSummary: undefined, messageId: 1 },
      );

      expect(result.error).toContain("Unsafe path");
      expect(fs.unlinkSync).not.toHaveBeenCalled();
      expect(fs.rmdirSync).not.toHaveBeenCalled();
      expect(gitRemove).not.toHaveBeenCalled();
    },
  );

  it("unlinks a slash-terminated final symlink instead of following it", async () => {
    vi.mocked(fs.lstatSync).mockReturnValue({
      isDirectory: () => false,
      isSymbolicLink: () => true,
    } as any);

    const result = await processFullResponseActions(
      `<chareh-delete path="self/"></chareh-delete>`,
      1,
      { chatSummary: undefined, messageId: 1 },
    );

    expect(result).toEqual({ updatedFiles: true });
    expect(fs.unlinkSync).toHaveBeenCalledWith(appPath("self"));
    expect(fs.rmdirSync).not.toHaveBeenCalled();
    expect(gitRemove).toHaveBeenCalledWith({
      path: MOCK_APP_PATH,
      filepath: "self",
    });
  });

  it("should handle non-existent files during delete gracefully", async () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);
    vi.mocked(fs.lstatSync).mockImplementation(() => {
      throw Object.assign(new Error("missing"), { code: "ENOENT" });
    });

    const response = `<chareh-delete path="src/components/NonExistent.jsx"></chareh-delete>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(fs.unlinkSync).not.toHaveBeenCalled();
    expect(gitRemove).not.toHaveBeenCalled();
    expect(gitCommit).not.toHaveBeenCalled();
    expect(result).toEqual({
      updatedFiles: false,
      extraFiles: undefined,
      extraFilesError: undefined,
    });
  });

  it("should process mixed operations (write, rename, delete) in one response", async () => {
    // Set up fs mocks to succeed
    vi.mocked(fs.existsSync).mockImplementation(
      (filePath) => String(filePath) !== appPath("pnpm-workspace.yaml"),
    );
    vi.mocked(fs.mkdirSync).mockImplementation(() => undefined);
    vi.mocked(fs.writeFileSync).mockImplementation(() => undefined);
    vi.mocked(fs.renameSync).mockImplementation(() => undefined);
    vi.mocked(fs.unlinkSync).mockImplementation(() => undefined);

    const response = `
    <chareh-write path="src/components/NewComponent.jsx">import React from 'react'; export default () => <div>New</div>;</chareh-write>
    <chareh-rename from="src/components/OldComponent.jsx" to="src/components/RenamedComponent.jsx"></chareh-rename>
    <chareh-delete path="src/components/Unused.jsx"></chareh-delete>
    `;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    // Check write operation happened
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      appPath("src/components/NewComponent.jsx"),
      "import React from 'react'; export default () => <div>New</div>;",
    );

    // Check rename operation happened
    expect(fs.renameSync).toHaveBeenCalledWith(
      appPath("src/components/OldComponent.jsx"),
      appPath("src/components/RenamedComponent.jsx"),
    );

    // Check delete operation happened
    expect(fs.unlinkSync).toHaveBeenCalledWith(
      appPath("src/components/Unused.jsx"),
    );

    // Check git operations
    expect(gitAdd).toHaveBeenCalledTimes(2); // For the write and rename
    expect(gitRemove).toHaveBeenCalledTimes(2); // For the rename and delete

    // Check the commit message includes all operations
    expect(gitCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining(
          "wrote 1 file(s), renamed 1 file(s), deleted 1 file(s)",
        ),
      }),
    );

    expect(result).toEqual({ updatedFiles: true });
  });

  it("should stage pnpm-workspace.yaml when it exists alongside response changes", async () => {
    vi.mocked(fs.existsSync).mockImplementation(
      (filePath) => String(filePath) === appPath("pnpm-workspace.yaml"),
    );
    vi.mocked(fs.mkdirSync).mockImplementation(() => undefined);
    vi.mocked(fs.writeFileSync).mockImplementation(() => undefined);

    const response = `<chareh-write path="src/file1.js">console.log('Hello');</chareh-write>`;

    const result = await processFullResponseActions(response, 1, {
      chatSummary: undefined,
      messageId: 1,
    });

    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "src/file1.js",
      }),
    );
    expect(gitAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        filepath: "pnpm-workspace.yaml",
      }),
    );
    expect(result).toEqual({ updatedFiles: true });
  });
});

describe("removecharehTags", () => {
  it("should return empty string when input is empty", () => {
    const result = removecharehTags("");
    expect(result).toBe("");
  });

  it("should return the same text when no چاره tags are present", () => {
    const text = "This is a regular text without any چاره tags.";
    const result = removecharehTags(text);
    expect(result).toBe(text);
  });

  it("should remove a single chareh-write tag", () => {
    const text = `Before text <chareh-write path="src/file.js">console.log('hello');</chareh-write> After text`;
    const result = removecharehTags(text);
    expect(result).toBe("Before text  After text");
  });

  it("should remove a single chareh-delete tag", () => {
    const text = `Before text <chareh-delete path="src/file.js"></chareh-delete> After text`;
    const result = removecharehTags(text);
    expect(result).toBe("Before text  After text");
  });

  it("should remove a single chareh-rename tag", () => {
    const text = `Before text <chareh-rename from="old.js" to="new.js"></chareh-rename> After text`;
    const result = removecharehTags(text);
    expect(result).toBe("Before text  After text");
  });

  it("should remove multiple different چاره tags", () => {
    const text = `Start <chareh-write path="file1.js">code here</chareh-write> middle <chareh-delete path="file2.js"></chareh-delete> end <chareh-rename from="old.js" to="new.js"></chareh-rename> finish`;
    const result = removecharehTags(text);
    expect(result).toBe("Start  middle  end  finish");
  });

  it("should remove چاره tags with multiline content", () => {
    const text = `Before
<chareh-write path="src/component.tsx" description="A React component">
import React from 'react';

const Component = () => {
  return <div>Hello World</div>;
};

export default Component;
</chareh-write>
After`;
    const result = removecharehTags(text);
    expect(result).toBe("Before\n\nAfter");
  });

  it("should handle چاره tags with complex attributes", () => {
    const text = `Text <chareh-write path="src/file.js" description="Complex component with quotes" version="1.0">const x = "hello world";</chareh-write> more text`;
    const result = removecharehTags(text);
    expect(result).toBe("Text  more text");
  });

  it("should remove چاره tags and trim whitespace", () => {
    const text = `  <chareh-write path="file.js">code</chareh-write>  `;
    const result = removecharehTags(text);
    expect(result).toBe("");
  });

  it("should handle nested content that looks like tags", () => {
    const text = `<chareh-write path="file.js">
const html = '<div>Hello</div>';
const component = <Component />;
</chareh-write>`;
    const result = removecharehTags(text);
    expect(result).toBe("");
  });

  it("should handle self-closing چاره tags", () => {
    const text = `Before <chareh-delete path="file.js" /> After`;
    const result = removecharehTags(text);
    expect(result).toBe('Before <chareh-delete path="file.js" /> After');
  });

  it("should handle malformed چاره tags gracefully", () => {
    const text = `Before <chareh-write path="file.js">unclosed tag After`;
    const result = removecharehTags(text);
    expect(result).toBe(
      'Before <chareh-write path="file.js">unclosed tag After',
    );
  });

  it("should handle چاره tags with special characters in content", () => {
    const text = `<chareh-write path="file.js">
const regex = /<div[^>]*>.*?</div>/g;
const special = "Special chars: @#$%^&*()[]{}|\\";
</chareh-write>`;
    const result = removecharehTags(text);
    expect(result).toBe("");
  });

  it("should handle multiple چاره tags of the same type", () => {
    const text = `<chareh-write path="file1.js">code1</chareh-write> between <chareh-write path="file2.js">code2</chareh-write>`;
    const result = removecharehTags(text);
    expect(result).toBe("between");
  });

  it("should handle چاره tags with custom tag names", () => {
    const text = `Before <chareh-custom-action param="value">content</chareh-custom-action> After`;
    const result = removecharehTags(text);
    expect(result).toBe("Before  After");
  });
});

describe("hasUnclosedcharehWrite", () => {
  it("should return false when there are no chareh-write tags", () => {
    const text = "This is just regular text without any چاره tags.";
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should return false when chareh-write tag is properly closed", () => {
    const text = `<chareh-write path="src/file.js">console.log('hello');</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should return true when chareh-write tag is not closed", () => {
    const text = `<chareh-write path="src/file.js">console.log('hello');`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(true);
  });

  it("should return false when chareh-write tag with attributes is properly closed", () => {
    const text = `<chareh-write path="src/file.js" description="A test file">console.log('hello');</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should return true when chareh-write tag with attributes is not closed", () => {
    const text = `<chareh-write path="src/file.js" description="A test file">console.log('hello');`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(true);
  });

  it("should return false when there are multiple closed chareh-write tags", () => {
    const text = `<chareh-write path="src/file1.js">code1</chareh-write>
    Some text in between
    <chareh-write path="src/file2.js">code2</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should return true when the last chareh-write tag is unclosed", () => {
    const text = `<chareh-write path="src/file1.js">code1</chareh-write>
    Some text in between
    <chareh-write path="src/file2.js">code2`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(true);
  });

  it("should return false when first tag is unclosed but last tag is closed", () => {
    const text = `<chareh-write path="src/file1.js">code1
    Some text in between
    <chareh-write path="src/file2.js">code2</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should handle multiline content correctly", () => {
    const text = `<chareh-write path="src/component.tsx" description="React component">
import React from 'react';

const Component = () => {
  return (
    <div>
      <h1>Hello World</h1>
    </div>
  );
};

export default Component;
</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should handle multiline unclosed content correctly", () => {
    const text = `<chareh-write path="src/component.tsx" description="React component">
import React from 'react';

const Component = () => {
  return (
    <div>
      <h1>Hello World</h1>
    </div>
  );
};

export default Component;`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(true);
  });

  it("should handle complex attributes correctly", () => {
    const text = `<chareh-write path="src/file.js" description="File with quotes and special chars" version="1.0" author="test">
const message = "Hello 'world'";
const regex = /<div[^>]*>/g;
</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should handle text before and after chareh-write tags", () => {
    const text = `Some text before the tag
<chareh-write path="src/file.js">console.log('hello');</chareh-write>
Some text after the tag`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should handle unclosed tag with text after", () => {
    const text = `Some text before the tag
<chareh-write path="src/file.js">console.log('hello');
Some text after the unclosed tag`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(true);
  });

  it("should handle empty chareh-write tags", () => {
    const text = `<chareh-write path="src/file.js"></chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should handle unclosed empty chareh-write tags", () => {
    const text = `<chareh-write path="src/file.js">`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(true);
  });

  it("should focus on the last opening tag when there are mixed states", () => {
    const text = `<chareh-write path="src/file1.js">completed content</chareh-write>
    <chareh-write path="src/file2.js">unclosed content
    <chareh-write path="src/file3.js">final content</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });

  it("should handle tags with special characters in attributes", () => {
    const text = `<chareh-write path="src/file-name_with.special@chars.js" description="File with special chars in path">content</chareh-write>`;
    const result = hasUnclosedcharehWrite(text);
    expect(result).toBe(false);
  });
});
