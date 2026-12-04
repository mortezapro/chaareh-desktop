/** Fallback guidance must describe how to discover the stack, never invent it. */
export const DEFAULT_PROJECT_RULES = `# Project conventions
Use the actual package.json, configuration and entry points as the source of truth for the framework, installed libraries and scripts.
Preserve the existing framework, routes, source structure and user changes. Use TypeScript when the project uses it.
Do NOT assume Tailwind, shadcn/ui, Radix, React Router or an icon library is installed. Reuse them when they are actually present; otherwise use existing styling and components or add a dependency only when the requested behavior needs it.
Wire new UI into the actual application entry point so it is visible. Do not create extra routing, page layers or a server merely for a simple layout.
Inspect only relevant files, batch independent reads and edits, and verify the completed change with the project's actual scripts.
`;
