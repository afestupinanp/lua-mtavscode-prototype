# Lua MTA VScode (preview)

[![Build](https://github.com/afestupinanp/lua-mtavscode-prototype/actions/workflows/build.yml/badge.svg)](https://github.com/afestupinanp/lua-mtavscode-prototype/actions/workflows/build.yml)


Lua MTA VScode is an extension for Visual Studio Code editor to add code completion support, snippets, commands and more for the [Multi Theft Auto San Andreas](https://mtasa.com) modification.

Please note, this is not a full LSP, which means, it doesn't have detection for variables, custom functions, and other general features of a LSP.

## Features

### Code completion support

Lua MTA VScode brings autocomplete, hover and signature providers for various symbols that belong to MTA San Andreas.

The extension distinguishes between client, server and sharedside symbols, allowing you to see the only the ones that are available for the scriptside you are dealing with. This setting can be customized, allowing special keywords to be used to differentiate both scriptsides, by default, it uses the c_ and s_ syntaxes, as well as looking for "server" and "client" words in the file.

![luamtavscode-usage](https://github.com/user-attachments/assets/35057eeb-2281-46e1-83d5-dba7de29c802)

Every autocomplete and hover item describes what does the method do, its parameters, as well as a link to the [MTA Wiki](https://wiki.multitheftauto.com) for full reference!

### Useful snippets

This extension provides useful snippets for coding your resource, for example, create a command handler, add a custom event and more!

The extension also provides snippets for the meta.xml file.

### Project scaffolding

![luamtavscode-scaffold](https://github.com/user-attachments/assets/22576571-f1d4-48ed-ba22-a352963978e0)


This extension adds the ability to scaffold a resource from the get go, simply call the respective command (`Lua MTAVScode: Scaffold a new resource`) and you will be able to generate a simple project from the get go. If you also have git configured, you can also create a new repository from the same command.

### Resource manager

https://github.com/user-attachments/assets/56ecc64f-30cf-4ef5-ab87-0dff036a755b

The extension adds a **Lua MTA** activity bar view that manages resources for a local MTA:SA server installation:

1. Set the MTA:SA server path (the directory that contains `mods/deathmatch/resources`). The extension validates the path and saves it in `lua-mtavscode.mtaServerPath`.
2. Browse the local resources found under that folder. Directories are shown as resource groups (for example `[gamemodes]`, `[gameplay]`) and every folder containing a `meta.xml` is listed as a resource with its info, with actions to open `meta.xml`, reveal in the OS file manager and delete it.
3. Search and browse downloadable resources from the [MTA Community](https://community.multitheftauto.com) website, load more pages of results, open a resource page in the browser, and download/install a resource directly into the local resources folder.
4. Right-click a local resource and choose **Include resource in current meta.xml** to add an `<include resource="..." />` tag to the `meta.xml` open in the editor.

Downloaded archives are extracted in a temporary directory, validated (including against unsafe paths) and then moved to the selected destination under `mods/deathmatch/resources`.

## Settings

The extension has the following settings:

* ``lua-mtavscode.mtaServerPath``: Path to the MTA:SA server installation directory (the folder containing ``mods/deathmatch/resources``). Used to list local resources and to install resources downloaded from the MTA Community website. Can be set from the resources view or configured manually.

* ``lua-mtavscode.ignoredFolders``: Folder names or workspace-relative paths excluded when scanning for ``meta.xml`` files. ``node_modules`` and ``.git`` are always ignored.
* ``lua-mtavscode.useGitignore``: Whether ``.gitignore`` files are honored when scanning for ``meta.xml`` files. Defaults to ``false``.

The scriptside (client, server or shared) of a Lua file is detected from the ``<script src="..." type="..." />`` entries of the ``meta.xml`` files in the workspace. Files not declared in any ``meta.xml`` are treated as shared. The extension watches ``meta.xml`` and ``.gitignore`` files and refreshes the detection when they change.

## Generation script
The wiki pages are parsed with [`generatesymbols.mjs`](./src/scripts/generatesymbols.mjs), which uses `llama-cli` (from [llama.cpp](https://github.com/ggml-org/llama.cpp)) and a local GGUF model to extract structured symbol data from the inconsistent wiki formatting. Raw model output is logged to the gitignored `src/symbols/llm-output.log` for debugging. See [src/symbols/README.md](./src/symbols/README.md) for usage details.

To add symbols manually, or to debug the script, [please see here.](https://github.com/afestupinanp/lua-mtavscode-prototype/tree/dev/src/symbols#readme)
