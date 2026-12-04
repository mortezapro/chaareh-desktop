# Authentication

The database integration supports SQLite, MySQL and PostgreSQL; it does not provide authentication. Confirm the authentication approach with the user. Reuse an established server-side authentication library and its session, CSRF and cookie protections. Keep credentials and database access on the server. Do not hand-roll password hashing or expose a privileged SQL endpoint to the browser.

<nextjs-only>
Use the project?s supported Next.js server runtime for authentication endpoints. Keep session secrets on the server.
</nextjs-only>

<vite-nitro-only>
Use Nitro server routes for authentication endpoints. The Vite browser bundle must not contain session secrets or database credentials.
</vite-nitro-only>
