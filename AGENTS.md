<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## UI, Styling & Editor Conventions

- **Use shadcn/ui components first**: Before writing custom markup or styles, check `components/ui/` and compose existing shadcn components (`Item*`, `Card*`, `Alert*`, `Badge`, `Button`, `ButtonGroup`, `ToggleGroup`, `Popover`, `Dialog`, `Skeleton`, `Separator`, `Tooltip`, etc.).
- **Trust shadcn's default styling**: Avoid adding custom CSS in `app/globals.css` or layering unnecessary Tailwind overrides (colors, borders, padding, shadows, typography) on top of shadcn components.
- **Prefer native library capabilities**: For TipTap/ProseMirror and other UI libraries, use built-in extensions, menus (`BubbleMenu`, toolbar), and native behaviors rather than hand-rolling custom overlays or duplicate UI code.
