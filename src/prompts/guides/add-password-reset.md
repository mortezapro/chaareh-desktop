# Password reset

Use the established authentication library?s password reset flow and the project?s email delivery service. Do not build a custom reset-token protocol. The database connection provides persistence only, not authentication or email delivery.

<nextjs-only>
Use the project?s supported Next.js server runtime for authentication endpoints. Keep session secrets on the server.
</nextjs-only>

<vite-nitro-only>
Use Nitro server routes for authentication endpoints. The Vite browser bundle must not contain session secrets or database credentials.
</vite-nitro-only>
