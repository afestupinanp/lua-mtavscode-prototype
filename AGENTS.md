# AGENTS.md

Notes for coding agents working on this repository (VS Code extension "Lua MTA VSCode").

## Project overview

VS Code extension providing IntelliSense-like autocomplete, hover docs, snippets and resource scaffolding for Multi Theft Auto: San Andreas (MTA:SA) Lua. It is **not** a full LSP (no variable/custom-function tracking).

- Language: TypeScript (CommonJS, target ES6, non-strict; `strict` disabled in [tsconfig.json](tsconfig.json)).
- Main entry: [src/extension.ts](src/extension.ts) → compiled to `out/extension.js`.
- No build bundler, single `tsc` compile step.

## Layout

| Path | Purpose |
|---|---|
| `src/extension.ts` | Activation, providers (completion/hover), scriptside detection, scaffold command |
| `src/classes/MTAClass.ts` | Loads a symbol JSON file entry by entry, builds `MTASymbol` instances |
| `src/classes/MTASymbol.ts` | Parses a single symbol JSON object, builds signatures, OOP signatures, Markdown docs, snippet insert strings |
| `src/classes/MTAServer.ts` | Resolves the configured MTA server path and scans `mods/deathmatch/resources` into groups/resources, parsing `meta.xml` |
| `src/classes/MTACommunityClient.ts` | Scrapes/search the MTA Community resources website and downloads resource archives |
| `src/classes/MTAResourceProvider.ts` | Tree data provider for the resources activity bar view (local + community resources) |
| `src/classes/ResourceInstaller.ts` | Safely extracts downloaded archives and removes local resource folders |
| `src/types/Resource.ts`, `src/types/ResourceTree.ts` | Resource and tree node type declarations |
| `src/enums/ResourceNodeKind.ts` | Kinds of nodes in the resources tree view |
| `src/constants.ts` | Config keys, resource view/command identifiers, scaffold file templates (`META_XML_FILE`, `SERVER_LUA_FILE`, ...) |
| `src/Utils.ts` | `firstLetterUpper`, `loadJsonFile` (sync read relative to `__dirname`), `buildUrl`, `htmlToText`, HTML entity/text helpers |
| `src/enums/Scriptside.ts`, `SymbolType.ts` | `shared/server/client`, `method/event/class` |
| `src/symbols/generated.json` | Symbol database (≥1000 methods/events), relative paths resolved from `out/` at runtime |
| `src/symbols/mta-keywords.json` | Keyword hover docs (`root`, `source`, `localPlayer`, ...) |
| `src/snippets/*.json` | Lua and XML snippets referenced from `package.json` `contributes.snippets` |
| `src/scripts/generatesymbols.mjs` | Wiki extractor using `llama-cli` (`-hf <repo>`) with a JSON schema. ESM, appends raw model output to gitignored `src/symbols/llm-output.log` |
| `src/scripts/crawlsymbols.mjs` | Crawls MTA Wiki listing pages and runs `generatesymbols.mjs` for each discovered symbol |
| `src/scripts/wikiutils.mjs` | Shared wiki helpers used by the generation scripts |
| `out/` | Compiled output (gitignored, do not edit by hand) |

## Common commands

```bash
pnpm install             # install dependencies from pnpm-lock.yaml
pnpm run compile         # tsc --diagnostics -p ./
pnpm run watch           # tsc -watch -p ./
pnpm run generate outputChatBox -hf unsloth/gemma-4-E4B-it-GGUF:Q5_K_S   # extract a single MTA wiki article → src/symbols/generated.json
pnpm run package --out ./bin/extension.vsix     # build .vsix (requires compile first)
```

Notes:
- Package manager is **pnpm** (`pnpm-lock.yaml` + `pnpm-workspace.yaml`); do not add `package-lock.json` or commit `node_modules`. Use `pnpm install` / `pnpm run <script>`.
- `pnpm test` (`node ./out/test/runTest.js`) runs the Mocha test suite in `src/test/suite` without the VS Code extension host, using the `vscode` module stub in `src/test/helpers/vscodeStub.ts` (installed in `src/test/suite/index.ts`). It covers scriptside detection, resource management, autocomplete and snippets. `pnpm pretest` runs compile + lint first. `out/` is gitignored; run `pnpm run compile` before testing in the Extension Development Host or packaging.
- `pnpm run lint` uses flat config in `eslint.config.js` (ESLint 9); it currently reports only warnings (and exits 0), so it is a safe gate. The legacy `.eslintrc.json` was removed.
- CI ([.github/workflows/validate.yml](.github/workflows/validate.yml) and [.github/workflows/build.yml](.github/workflows/build.yml)) pins Node 22 in both workflows, installs pnpm via `pnpm/action-setup@v4`, caches the pnpm store through `actions/setup-node` keyed on `pnpm-lock.yaml` + `pnpm-workspace.yaml`, and runs `pnpm install --frozen-lockfile`. Validate lints on pushes to `dev`/`main` and PRs; Build runs `pnpm run compile` and `pnpm run package --out ./bin/extension.vsix` on `dev` pushes / releases.
- Extension is activated by `workspaceContains:**/meta.xml|client.lua|server.lua` in `package.json`.
- `src/scripts/.env` and `src/scripts/venv` are untracked local files — never commit secrets or the venv.

## Code patterns & conventions

- 4-space indentation, tabs in `package.json` / config files; comments in JSDoc style above functions.
- Imports: `import * as vscode from 'vscode'`, relative imports without extension.
- **Types belong outside modules**: interface and type declarations go in dedicated files (e.g. `src/types/`), not inline inside implementation files. Group declarations in a single file only when they describe the same element (e.g. all fields of one symbol/type). This also applies to tests and test helpers (`src/test/**`): declare shared test types in `src/types/` (or a dedicated types file) instead of inline in test files.
- **Classes belong in `src/classes/`**: new classes go in the `src/classes/` folder, one class per file, following the existing `MTAClass` / `MTASymbol` style.
- **Enums belong in `src/enums/`**: use the existing enums (`Scriptside`, `SymbolType`, `ResourceNodeKind`) instead of raw string literals for their values, and add new enums in `src/enums/` (one enum per file, default export). This also applies to tests and test helpers (`src/test/**`).
- **Reuse over duplication**: extracting reusable logic into `Utils` (or a shared helper/module) is non-negotiable. Before writing new code, check `src/Utils.ts` and existing helpers and reuse/extend them instead of re-implementing the logic.
- **URL composition**: build URLs with `URL` and `URLSearchParams` (via `Utils.buildUrl`). Do not append query strings manually or use `encodeURIComponent` to assemble URLs.
- **No magic numbers**: extract numeric literals used for limits, sizes, display truncation, formats/signatures or parsing into named constants in `src/constants.ts` instead of hardcoding them in implementation files. This also applies to tests and test helpers (`src/test/**`): use named constants (or shared test constants) instead of hardcoded magic values.
- **HTML parsing**: parse HTML with `node-html-parser` (e.g. `Utils.htmlToText`) instead of regex-based tag stripping. Do not manually strip tags with regular expressions.
- Classes in `src/classes` expose public fields and small helper methods (`parseObject`, `generate*`). Follow the existing pattern when extending `MTASymbol` rather than adding logic in `extension.ts`.
- Extension state lives in module-level `let` variables in `extension.ts` (`globalSymbolList`, `mtaKeywordList`, `scriptSide`, `currentFilePath`, keyword arrays). Keep that style unless a refactor is requested.
- Providers are registered as `vscode.languages.registerCompletionItemProvider("lua", ..., "")`. When changing config, providers are re-created: **always dispose the previous provider** before re-registering (see `registerStructuredProviders`) to avoid duplicate entries.
- Error reporting to the user uses `vscode.window.showErrorMessage` / `showInformationMessage`; debug messages are gated behind `!isProduction`.
- Semicolons are used consistently; avoid `==`/`!=` (ESLint `eqeqeq` warn) except where existing code uses it (e.g. `context.extensionMode == vscode.ExtensionMode.Production`).

## Symbol data schema

Symbols live in `src/symbols/generated.json` as `{ "<symbolName>": { ... } }`. Fields:

- `type`: `method` | `event`. Entries missing `type` (e.g. `Matrix`, `Vector/Vector2`, `utf8.lower`) are effectively ignored by providers.
- `available`: `client` | `server` | `shared`.
- `description`: Markdown-ish text (often scraped from wiki, may contain `{{...}}` templates).
- `parameters`: array of `{ name, type, value? }`; `value` is default value shown in docs.
- `oop`: `{ static: boolean, method?: string }` for methods; non-static OOP skips first parameter matching parent class name.
- `sourceElement`, `cancellable`: events only. `deprecated`: boolean.
- `returnType`: present in generated data, not yet consumed by `MTASymbol`.

Manual additions go in `src/symbols/generated.json` walking the same schema; see [src/symbols/README.md](src/symbols/README.md). A class-level JSON (e.g. `accounts.json`) can be loaded via `new MTAClass('accounts')`, but currently only `generated` is loaded in `activate`.

## Scriptside detection

`getFileSide` in `src/extension.ts` resolves scriptside through `ScriptSideResolver` (`src/classes/ScriptSideResolver.ts`), which scans the workspace folders for `meta.xml` files, parses their `<script src="..." type="..." />` entries and builds an O(1) map from absolute file path to scriptside. Files not declared in any `meta.xml` default to `shared`. Scanning skips `DEFAULT_IGNORED_FOLDERS` (`node_modules`, `.git`), plus `lua-mtavscode.ignoredFolders` (folder names or workspace-relative paths) and, when `lua-mtavscode.useGitignore` is enabled, `.gitignore` rules (via the `ignore` package, nested `.gitignore` files merged). `watchMetaXmlFiles` watches `**/meta.xml` and `**/.gitignore` (create/change/delete) plus workspace folder changes, debouncing a full refresh; config changes to the ignore settings also trigger a refresh. Providers only show symbols matching `scriptSide` or `shared`. Any change to detection must handle untitled documents (defaults to shared), active-editor changes, and file saves.

## Adding / changing features

- **New completion/hover behavior**: register in `activate`, push disposable to `context.subscriptions`, respect the `scriptSide` filter and dispose old providers on re-registration.
- **New MTA symbol data**: prefer editing JSON over code. When modifying the scraper, run with explicit page args first to avoid crawling the whole wiki; results are written to `src/symbols/generated.json` on success, or `src/symbols/unfinished.json` on error/interrupt (`SIGINT` handler saves partial results). Rate limit is 900ms per page — full crawls are slow.
- **Scaffold command** (`lua-mtavscode.scaffold-project`): sequential `showInputBox`/`showQuickPick` prompts; templates come from `src/constants.ts`; writes `meta.xml`, `server.lua`, `client.lua`; optionally initializes git via VS Code git extension API.
- **Snippets**: edit `src/snippets/lua.json` / `xml.json` directly; VS Code snippet syntax (`$1`, `${1:default}`, `$0`).
- **Config settings**: declared in `package.json` `contributes.configuration`, keys exposed via constants in `src/constants.ts` (`CONFIG_*`). Never hardcode setting names.
- **Resources activity bar view**: declared in `package.json` `contributes.viewsContainers`/`views` (codicon `$(server)`, view id `lua-mtavscode.resources`); provider in `MTAResourceProvider`, commands wired in `registerResourceManager`. `lua-mtavscode.mtaServerPath` is validated by `MTAServer.getServerPaths` (expects `mods/deathmatch/resources`) and saved globally. Local scanning treats folders with `meta.xml` as resources and other folders as groups. Community search scrapes `https://community.multitheftauto.com/index.php?p=resources&s=list`; downloads use a two-step flow (`s=download&resource=<id>&selectincludes=1` → `doDownload.php` link) with session cookie + referer. All MTA Community URLs are composed through `Utils.buildUrl` with `URLSearchParams`. HTML pages are parsed with `node-html-parser` (`parse`, `querySelector`/`querySelectorAll`, `.text`), not regex tag stripping. Archives are extracted via `adm-zip` into a staging folder, checked for zip-slip, and must contain `meta.xml`. The `include-resource` context action uses `MetaXmlEditor.getIncludeInsertion`/`isResourceIncluded` to insert `<include resource="..." />` after the `<meta>` opening tag in the active meta.xml editor, matching its indentation/EOL and skipping resources that are already included.
- Runtime JSON paths passed to `Utils.loadJsonFile` are relative to `__dirname` (`out/`), so files must be emitted into `out/` — check `tsconfig.json` `include` for JSON assets. If adding a new JSON directory, add it to `include`.
- Avoid adding svg files, as they are rejected by the Visual Studio Code Extension marketplace.
