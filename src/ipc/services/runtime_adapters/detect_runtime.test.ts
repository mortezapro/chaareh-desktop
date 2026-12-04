import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { containedRuntimePath, detectRuntime } from "./detect_runtime";

let root: string;
async function file(name: string, content: string) {
  const target = path.join(root, name);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "chareh-adapter-"));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("runtime detection", () => {
  it("preserves the Node default", async () => {
    await file("package.json", '{"scripts":{"dev":"vite"}}');
    expect(await detectRuntime(root)).toMatchObject({
      framework: "node",
      requiresNode: true,
    });
  });
  it("detects Laravel before its Node frontend", async () => {
    await file("composer.json", '{"require":{"laravel/framework":"^12"}}');
    await file("artisan", "<?php");
    await file("package.json", '{"devDependencies":{"vite":"^6"}}');
    expect(await detectRuntime(root)).toMatchObject({
      framework: "laravel",
      vite: true,
      requiresNode: true,
    });
  });
  it("does not require Node for a Laravel app without Vite", async () => {
    await file("composer.json", '{"require":{"laravel/framework":"*"}}');
    await file("artisan", "<?php");
    expect(await detectRuntime(root)).toMatchObject({
      framework: "laravel",
      requiresNode: false,
    });
  });
  it("honors the Laravel frontend's existing package manager", async () => {
    await file("composer.json", '{"require":{"laravel/framework":"*"}}');
    await file("artisan", "<?php");
    await file(
      "package.json",
      '{"devDependencies":{"vite":"*"},"packageManager":"pnpm@10.0.0"}',
    );
    expect(await detectRuntime(root)).toMatchObject({
      framework: "laravel",
      packageManager: "pnpm",
    });
  });
  it("finds a nested ASP.NET web project and ignores libraries", async () => {
    await file("src/Api/Api.csproj", '<Project Sdk="Microsoft.NET.Sdk.Web"/>');
    await file("src/Lib/Lib.csproj", '<Project Sdk="Microsoft.NET.Sdk"/>');
    expect(await detectRuntime(root)).toMatchObject({
      framework: "aspnet",
      project: path.join(root, "src/Api/Api.csproj"),
      cwd: path.join(root, "src/Api"),
      requiresNode: false,
    });
  });
  it("requires an explicit choice when several web projects exist", async () => {
    await file("Api.csproj", '<Project Sdk="Microsoft.NET.Sdk.Web"/>');
    await file("Admin.csproj", '<Project Sdk="Microsoft.NET.Sdk.Web"/>');
    await expect(detectRuntime(root)).rejects.toThrow("Multiple ASP.NET");
    await file(
      ".chareh/runtime.json",
      '{"framework":"aspnet","project":"Api.csproj"}',
    );
    expect(await detectRuntime(root)).toMatchObject({
      project: path.join(root, "Api.csproj"),
    });
  });
  it.each([
    [
      "django",
      "manage.py",
      "from django.core.management import execute_from_command_line",
      undefined,
    ],
    [
      "fastapi",
      "main.py",
      "from fastapi import FastAPI\napp = FastAPI()",
      "main:app",
    ],
    [
      "flask",
      "app.py",
      "from flask import Flask\napplication = Flask(__name__)",
      "app:application",
    ],
    [
      "flask",
      "app/__init__.py",
      "from flask import Flask\ndef create_app():\n    return Flask(__name__)",
      "app:create_app",
    ],
    [
      "starlette",
      "app/main.py",
      "from starlette.applications import Starlette\napp = Starlette()",
      "app.main:app",
    ],
  ])("detects %s", async (framework, filename, content, entrypoint) => {
    await file(filename!, content!);
    expect(await detectRuntime(root)).toMatchObject({
      framework,
      requiresNode: false,
      ...(entrypoint ? { entrypoint } : {}),
    });
  });
  it("supports Python src layouts", async () => {
    await file("src/app/main.py", "app = FastAPI()");
    expect(await detectRuntime(root)).toMatchObject({
      framework: "fastapi",
      entrypoint: "app.main:app",
      appDirectory: path.join(root, "src"),
    });
  });
  it("uses declarative entrypoints for unusual layouts without executing source", async () => {
    await file(
      ".chareh/runtime.json",
      '{"framework":"fastapi","workingDirectory":"backend","entrypoint":"web:create_app","factory":true}',
    );
    await file(
      "backend/web.py",
      'raise Exception("must not run during detection")',
    );
    expect(await detectRuntime(root)).toMatchObject({
      framework: "fastapi",
      entrypoint: "web:create_app",
      factory: true,
      cwd: path.join(root, "backend"),
    });
  });
  it.each([
    '{"framework":"fastapi","entrypoint":"main:app; rm -rf /"}',
    '{"framework":"fastapi","command":"anything"}',
    '{"framework":"unknown"}',
    "not json",
  ])("rejects invalid config %s", async (config) => {
    await file(".chareh/runtime.json", config);
    await expect(detectRuntime(root)).rejects.toThrow(
      "Invalid .chareh/runtime.json",
    );
  });
  it("refuses ambiguous or unrecognized Python projects instead of running npm", async () => {
    await file("requirements.txt", "fastapi");
    await expect(detectRuntime(root)).rejects.toThrow(
      "entrypoint could not be detected",
    );
    await file("main.py", "app = FastAPI()");
    await file("app.py", "app = Flask(__name__)");
    await expect(detectRuntime(root)).rejects.toThrow("Multiple Python");
  });
  it("rejects traversal and external directory symlinks", async () => {
    await expect(containedRuntimePath(root, "..")).rejects.toThrow(
      "inside the project",
    );
    await fs.symlink(
      os.tmpdir(),
      path.join(root, "external"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(containedRuntimePath(root, "external")).rejects.toThrow(
      "inside the project",
    );
  });
});
