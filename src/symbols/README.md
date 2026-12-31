# Symbol generation

## How does it work?

`generatesymbols.mjs` uses [llama.cpp](https://github.com/ggml-org/llama.cpp) (`llama-cli`) to extract structured symbol data from MTA Wiki articles. The wiki formatting is inconsistent between pages, so the script fetches the raw wikitext and asks a local LLM to return a JSON object constrained by a JSON schema matching the format described below.

You need `llama-cli` installed and a GGUF model available. Pass the model with `-hf` (Hugging Face repo) or the `LLAMA_MODEL` environment variable:

```bash
pnpm run generate outputChatBox -hf unsloth/gemma-4-E4B-it-GGUF:Q5_K_S
LLAMA_MODEL=unsloth/gemma-4-E4B-it-GGUF:Q5_K_S pnpm run generate outputChatBox
```

You can provide article names or full MTA Wiki URLs. The script processes one article at a time and updates `src/symbols/generated.json` after each one:
```bash
pnpm run generate outputChatBox -hf unsloth/gemma-4-E4B-it-GGUF:Q5_K_S # Gets only this page.
pnpm run generate outputChatBox createVehicle -hf unsloth/gemma-4-E4B-it-GGUF:Q5_K_S # Gets these pages.
```
Use `LLAMA_CLI` to point to a different `llama-cli` binary. The raw model output for each run is appended to `src/symbols/llm-output.log` (gitignored) for debugging.

### Why do we do this with an LLM instead of a parser?

I have actually tested this a few years ago when I was creating this project and more inmersed in the MTA resource development. You will run into quite a headache.

The formatting from the wiki completely changes between pages, as in the way the parameters are organized. For example, take a look into [outputChatBox](https://wiki.multitheftauto.com/wiki/outputChatBox?action=edit) and compare the section of the required arguments with other pages. They are not consistent with each other.

A one-size-fits-all is really difficult with this in mind. There would be quite a lot of edge cases and, honestly, I'm very patient person, but I have to work and rest outside of this repo as well haha.

### Manually adding symbols

Adding symbols is as simple as creating a JSON. Added symbols will be automatically displayed for the user on the extension's autocomplete and hover providers. You must, however, follow a syntax that allows the extension to load the JSON files.

This is an example, taken from the accounts.json "class":
```json
"getAccountPlayer": {
    "type": "method",
    "available": "server",
    "oop": {
        "static": false,
        "method": "getPlayer"
    },
    "deprecated": false,
    "description": "This function returns the player element that is currently using a specified account, i.e. is logged into it. Only one player can use an account at a time.",
    "parameters": [
        {
            "name": "theAccount",
            "type": "account"
        }
    ]
},
```

As you can see, the JSON follows an schema that allows the extension to understand the symbols. To define a symbol, you start with the name of it, as it is used, and then, you define the various properties available for it.

This schema can have the following attributes:

* ``type``: The type of symbol that you are adding, its values can be ``method`` or ``event``.
* ``available``: Where does this symbol belong to? Is it serverside, clientside or can it be used in both? The possible values for it are ``client``, ``server`` or ``shared``. An undefined value is parsed by default as ``shared``. It's very important to define this, as the extension can detect if the file belongs to a client or server script, it will display the available symbols for each scriptside.
* ``sourceElement``: Applicable only for events: This defines the source element used in the event, for example, the root element or the resourceRoot element.
* ``oop``: The OOP ([Object Oriented Programming](https://wiki.multitheftauto.com/wiki/OOP)) syntax for the symbol. This is only used whenever the symbol is a ``method``. The OOP attribute has the following sub attributes:
    * ``static``: Is the method static? Can it be accessed only with the class name? The possible values here are ``true`` or ``false``.
    * ``method``: What is the name of the method in the OOP syntax? This property can be undefined ONLY when the static property is true, which means, if this property is undefined, the class name will be displayed as the method (aka, the constructor).
* ``deprecated``: Is the method deprecated? The possible values are ``true`` or ``false``. By default, vscode-mta assumes symbols are never deprecated.
* ``description``: A description of this symbol, what does it do?
* ``parameters``: An array of objects that describe each parameter, for it to get displayed. **NOTE:** In the non static methods of OOP, the first parameter always refers to the instance of the class, so if the first parameter isn't displayed, it's because it was likely skipped. The parameter object can have the following properties:
    * ``name``: The name of the parameter.
    * ``type``: The type of the parameter.
    * ``value``: A default value for this parameter. If this property is defined, when the user selects an item from the autocomplete list, it will be displayed instead of the name of the parameter.

## How to add them to be loaded?
Finally, you'd add them in `generated.json` file in the symbols folder.
