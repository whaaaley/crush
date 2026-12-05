# Parity

The code-path and scope ports in `src/graph/cfg/` must give exactly what ESLint and eslint-scope give, which `vp run parity:eslint` checks on every source file under the folder `parityFolder` names in `vite.config.ts`.
`vp run parity:stryker` checks the StrykerJS mutator ports on the folder `strykerFolder` names, with `strykerEvery` set to `'true'` to print every port bug of a file.
Run both from the repository root.

The ESLint check parses each file once with oxc as a module, runs both ports and both libraries over that tree, and prints each file whose first code path or scope differs with the first token where they part, then a summary per check.
It skips `.cjs` files, which ESLint reads as CommonJS, `.jsx` and `.tsx` files, which hold JSX, since crush reads neither by default, and files oxc cannot parse.
It fails on any difference, any file a port or library threw on, or a run that compared nothing, and counts apart a file whose walk ran out of stack on either side, naming the side.

`parityPorts`, or `strykerPorts` for the StrykerJS check, checks the ports of another crush `src` folder, such as another checkout's, against this checkout's ESLint or StrykerJS.
These settings sit in one object in `vite.config.ts`, each folder given from the config's own folder, and each folder defaults to `src`.
Each run is its own Vitest project, which joins only under `--mode parity`, as both tasks pass it, so `vp test` never walks a corpus; its time budget is `budgetMs` in `src/parity/corpus.parity.ts` or `src/parity/stryker/stryker.parity.ts`.
