# Chareh

**Turn your idea into a working app.**

English · [فارسی](README.fa.md)

Chareh is an AI-powered development workspace built with Electron and React. Create or import a project, work with an AI agent, edit code, and see the result in a live preview.

![Chareh desktop workspace](docs/images/chareh-desktop.png)

## Live preview

Run your project alongside the chat workspace. This screenshot shows the local Nova Board sample in Chareh's preview panel.

![Nova Board running in Chareh's live preview](docs/images/chareh-preview.png)

## Features

- **AI workspace** — chat, planning, tools, and subagent collaboration.
- **Code and preview** — an integrated editor, live preview, runtime logs, and error feedback.
- **Project ownership** — local source files, Git workflows, and version recovery.
- **Databases** — SQLite, MySQL, and PostgreSQL with separate environment settings.
- **Framework runtimes** — Node.js projects and supported Laravel, ASP.NET Core, Django, Flask, FastAPI, and Starlette projects.
- **Persian-first experience** — Persian and RTL support, multiple languages, and light and dark themes.

Managed AI and external integrations require the corresponding services, account access, and configuration. See the [feature list](docs/features-fa.md) for the broader product scope.

## Getting started

Install Node.js 24 and Git, then run these commands from this repository.

```sh
npm ci
npm run init-precommit
npm run dev
```

Framework-specific runtimes require their own development tools. See [runtime setup](docs/runtime-adapters.md).

### Backend services

If you have the complete Chareh workspace, start the sibling services with:

```sh
npm run backend:up
```

This command requires `../compose.yaml`. For another API environment, configure `chareh_PLUGIN_API_URL` as described in `.env.example`. The [ecosystem guide](docs/ecosystem.md) explains the related projects.

## Windows portable build

From this repository, run `npm run make` with `E2E_TEST_BUILD` unset. Open
`چاره.exe` from `out/چاره-win32-x64/` to run without installing. Keep the
entire folder together when moving or archiving the portable build.

## Development

```sh
npm run fmt:check
npm run lint
npm run ts
npm test -- path/to/file.test.ts
```

The lint command can modify files. Review the resulting diff.

For E2E testing, build the app before running Playwright:

```sh
npm run build
npm run e2e
```

`npm run build` creates an E2E test package. Release packaging uses separate production configuration and signing checks. Read the [contribution guide](CONTRIBUTING.md) before making changes.

## Data and access

Project files and development servers can stay on your computer. AI requests are sent to the selected provider or managed service. Local project code runs with your operating-system user permissions. Review access before connecting API keys, MCP servers, or deployment services.

## Documentation

- [Architecture](docs/architecture.md)
- [Agent architecture](docs/agent_architecture.md)
- [Framework runtimes](docs/runtime-adapters.md)
- [Project databases](docs/project-databases.md)
- [Security policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)

## Contact

Questions, feedback, and collaboration — [@mortezagoodarzi1 on Telegram](https://t.me/mortezagoodarzi1).

Report security vulnerabilities privately through the process in [SECURITY.md](SECURITY.md).

## License

The [Chareh Desktop license](LICENSE) covers the distribution as a whole and prohibits commercial use under its terms. It permits noncommercial use, source review, and contributions. The project is source-available, not open source under the Open Source Definition, because commercial use is restricted. Third-party material retains its existing licenses and permissions. The [Persian translation](LICENSE.fa.md) is also available.
