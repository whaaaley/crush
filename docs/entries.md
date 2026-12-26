# Entries

The project factories take `entries`, globs from the project root naming the files code outside the project starts from, as a CLI, a server, or a file a tool loads by path.
Before judging, the plan step follows imports, reads and calls from those entries and from every test file across the whole project, and asks about each file, export and binding nothing reaches: to remove it, to drop an `export` only its own file reads, or to test an exported pattern no test reads.
A pattern is not asked about either once a test called an exported function that can't return without reading it, and the call returned.
Every export of an entry counts as reached, and so do a tool's `*.config.ts` files and any file a `.vue`, `.svelte` or `.astro` component imports, since crush reads only TypeScript.
A specifier resolves through Vite's `resolve.alias`, then the nearest `package.json` `imports` and the nearest tsconfig's `paths`, following a relative `extends`.
A file that does not parse stays in the graph marked unparsed and is asked nothing.

Crush does not handle JSX by default: with `jsx: false`, the default, `.jsx` and `.tsx` files are left out of planning and the graph entirely, what they import counting as reached; `jsx: true` plans and judges them and maps them in the graph.
