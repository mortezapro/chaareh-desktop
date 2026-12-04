# Local framework runtimes

Run imported Laravel, ASP.NET Core, Django, Flask, FastAPI, and Starlette web projects in **Local** runtime mode. Leave the app's custom install/start commands empty to use automatic detection. A custom start command takes precedence, with an optional custom install command.

The adapters use the existing Run, Stop, Restart, logs, and preview lifecycle. Servers bind to `127.0.0.1` on the app's assigned port. Readiness is checked over HTTP rather than inferred from terminal output. An API returning 404 at `/` or an authentication redirect counts as ready; repeated server errors do not. An occupied backend port produces an error without killing the process that owns it.

## Supported projects

| Framework           | Detection                                                                                                               | Prerequisites and setup                                                                                                                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Laravel             | `composer.json` requires `laravel/framework`, plus `artisan`                                                            | PHP and Composer on PATH; an existing configured APP_KEY. Runs Composer install. If Vite is declared, installs frontend dependencies using npm, pnpm, or Yarn and runs Vite alongside PHP.                                                                                               |
| ASP.NET Core        | A `.csproj` using `Microsoft.NET.Sdk.Web`                                                                               | The SDK requested by the project, including `global.json`, must be installed. `dotnet watch` restores/builds and reloads the app. Automatic reload requires SDK 7+; use `reload: false` for older SDKs. External browser launch and the separate browser refresh service are suppressed. |
| Django              | `manage.py`                                                                                                             | Python 3 with venv support. Runs Django's development server with source reload.                                                                                                                                                                                                         |
| FastAPI / Starlette | A conventional `main.py`, `app.py`, `server.py`, `app/main.py`, or supported `src/` layout with an application instance | Python 3; project dependencies must include Uvicorn. Runs Uvicorn with source reload.                                                                                                                                                                                                    |
| Flask               | A conventional application instance or `create_app` factory                                                             | Python 3; project dependencies must include Flask. Runs Flask with source reload and its interactive debugger disabled.                                                                                                                                                                  |

Python dependencies install inside `.venv`, created automatically when absent. Existing `.venv` directories must stay inside the project. `requirements.txt` takes precedence over `pyproject.toml`; for a package project the adapter uses an editable install. Pip is explicitly required to run inside a virtual environment. Existing Poetry/uv-only environments and non-package pyproject files may need a requirements file or a custom start command. Runtime tools themselves are detected, not downloaded.

Installing dependencies and running a project executes its code with your local user permissions. These adapters are development runners, not operating-system sandboxes. They do not generate application secrets, create databases, run migrations, start queues, or start external database services. Configure those through your existing development tools.

## Explicit project configuration

For an ambiguous project or a nonstandard layout, create `.chareh/runtime.json` in the imported app's root:

```json
{
  "framework": "fastapi",
  "workingDirectory": "backend",
  "entrypoint": "web.main:app",
  "reload": true
}
```

An ASGI application factory uses `"factory": true`. Supported framework values are `node`, `laravel`, `aspnet`, `django`, `fastapi`, `flask`, and `starlette`.

Select one ASP.NET Core project explicitly when necessary:

```json
{
  "framework": "aspnet",
  "project": "src/Web/Web.csproj",
  "reload": true
}
```

Paths must be relative and resolve inside the imported app, including through symlinks. Entrypoints use `module:attribute` syntax. Configuration does not accept executable paths or shell commands. Use the existing custom commands feature for other launch arrangements.

Automatic .NET discovery searches at most two directory levels, skips dependency/build directories, and prefers projects in the current directory. A root Node package limits .NET discovery to the root; select nested backends explicitly. Multiple detected Python entrypoints require an explicit configuration.

For Laravel, an existing environment must contain a nonempty APP_KEY, or APP_KEY must be provided through the process environment. The adapter respects Composer's lockfile and npm's package lock when present. Laravel Vite uses an available loopback port with strict port binding. Yarn PnP projects require custom commands. Both PHP and Vite are stopped together, including when either service fails.

Docker and cloud runtimes still use their existing Node images. Selecting a built-in non-Node adapter in those modes produces an actionable error. Container recipes, remote runtime images, deployment adapters, background workers, and automatic database setup are separate capabilities.

CLI references: [Laravel Vite](https://laravel.com/docs/vite), [.NET watch](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-watch), [Flask CLI](https://flask.palletsprojects.com/en/stable/cli/), [Uvicorn settings](https://www.uvicorn.org/settings/).
