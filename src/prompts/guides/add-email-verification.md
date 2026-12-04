# Email verification

Use the authentication library and email delivery service selected for this project. Persist verification state server-side and use that library?s single-use, expiring token flow. The database integration does not provision an authentication or email provider.

<nextjs-only>
Use the project?s supported Next.js server runtime for authentication endpoints. Keep session secrets on the server.
</nextjs-only>

<vite-nitro-only>
Use Nitro server routes for authentication endpoints. The Vite browser bundle must not contain session secrets or database credentials.
</vite-nitro-only>
