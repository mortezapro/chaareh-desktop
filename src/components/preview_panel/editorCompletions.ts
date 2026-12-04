import type * as Monaco from "monaco-editor";

type Snippet = { label: string; body: string; detail: string };
const snippet = (label: string, body: string, detail: string): Snippet => ({
  label,
  body,
  detail,
});

export function getEditorSnippets(path: string): Snippet[] {
  const file = path.toLowerCase();
  if (file.endsWith(".blade.php"))
    return [
      snippet(
        "@if",
        "@if (${1:condition})\n\t$0\n@endif",
        "Blade · conditional",
      ),
      snippet(
        "@foreach",
        "@foreach (${1:\\$items} as ${2:\\$item})\n\t$0\n@endforeach",
        "Blade · loop",
      ),
      snippet("@extends", "@extends('${1:layouts.app}')", "Blade · layout"),
      snippet(
        "@section",
        "@section('${1:content}')\n\t$0\n@endsection",
        "Blade · section",
      ),
      snippet("@csrf", "@csrf", "Blade · CSRF token"),
      snippet("@include", "@include('${1:view}')", "Blade · include"),
      snippet("{{ }}", "{{ ${1:value} }}", "Blade · escaped output"),
    ];
  if (file.endsWith(".php"))
    return [
      snippet(
        "function",
        "public function ${1:name}(${2})\n{\n\t$0\n}",
        "PHP · method",
      ),
      snippet(
        "foreach",
        "foreach (${1:\\$items} as ${2:\\$item}) {\n\t$0\n}",
        "PHP · loop",
      ),
      snippet("class", "class ${1:Name}\n{\n\t$0\n}", "PHP · class"),
      snippet(
        "Route::get",
        "Route::get('${1:/}', [${2:Controller}::class, '${3:index}']);",
        "Laravel · route",
      ),
      snippet(
        "return view",
        "return view('${1:welcome}', [${2}]);",
        "Laravel · view",
      ),
      snippet(
        "request",
        "request()->validate([\n\t'${1:field}' => '${2:required}',\n]);",
        "Laravel · validation",
      ),
      snippet(
        "Schema::create",
        "Schema::create('${1:table}', function (Blueprint \\$table) {\n\t\\$table->id();\n\t$0\n\t\\$table->timestamps();\n});",
        "Laravel · migration",
      ),
    ];
  if (file.endsWith(".py"))
    return [
      snippet("def", "def ${1:name}(${2}):\n\t$0", "Python · function"),
      snippet(
        "class",
        "class ${1:Name}:\n\tdef __init__(self${2}):\n\t\t$0",
        "Python · class",
      ),
      snippet("for", "for ${1:item} in ${2:items}:\n\t$0", "Python · loop"),
      snippet("if", "if ${1:condition}:\n\t$0", "Python · conditional"),
      snippet(
        "with",
        "with open(${1:path}) as ${2:file}:\n\t$0",
        "Python · context manager",
      ),
      snippet(
        "try",
        "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:error}:\n\t$0",
        "Python · exception",
      ),
      snippet(
        "__main__",
        'if __name__ == "__main__":\n\t$0',
        "Python · entry point",
      ),
      ...[
        "print",
        "len",
        "range",
        "enumerate",
        "zip",
        "list",
        "dict",
        "set",
        "sorted",
        "sum",
      ].map((name) => snippet(name, `${name}(\${1})`, "Python · built-in")),
    ];
  if (file.endsWith(".vue"))
    return [
      snippet(
        "vue",
        '<script setup lang="ts">\n$1\n</script>\n\n<template>\n\t$0\n</template>\n\n<style scoped>\n</style>',
        "Vue · single file component",
      ),
      snippet("v-if", 'v-if="${1:condition}"', "Vue · conditional"),
      snippet(
        "v-for",
        'v-for="${1:item} in ${2:items}" :key="${1:item}.${3:id}"',
        "Vue · loop",
      ),
      snippet("v-model", 'v-model="${1:value}"', "Vue · binding"),
      snippet("@click", '@click="${1:handler}"', "Vue · click handler"),
      snippet(
        "ref",
        "const ${1:value} = ref(${2:null});",
        "Vue · ref (import from vue)",
      ),
      snippet(
        "computed",
        "const ${1:value} = computed(() => ${2});",
        "Vue · computed (import from vue)",
      ),
      snippet(
        "defineProps",
        "const props = defineProps<{\n\t${1:name}: ${2:string};\n}>();",
        "Vue · props",
      ),
    ];
  if (/\.[jt]sx$/.test(file))
    return [
      snippet(
        "component",
        "export default function ${1:Component}() {\n\treturn (\n\t\t<div>$0</div>\n\t);\n}",
        "React · component",
      ),
      snippet(
        "useState",
        "const [${1:value}, ${2:setValue}] = useState(${3:null});",
        "React · state (import from react)",
      ),
      snippet(
        "useEffect",
        "useEffect(() => {\n\t$0\n}, [${1}]);",
        "React · effect (import from react)",
      ),
      snippet(
        "useRef",
        "const ${1:ref} = useRef(${2:null});",
        "React · ref (import from react)",
      ),
      snippet(
        "useMemo",
        "const ${1:value} = useMemo(() => ${2}, [${3}]);",
        "React · memo (import from react)",
      ),
    ];
  if (/\.[cm]?[jt]s$/.test(file))
    return [
      snippet(
        "function",
        "function ${1:name}(${2}) {\n\t$0\n}",
        "JavaScript · function",
      ),
      snippet(
        "async",
        "async function ${1:name}(${2}) {\n\t$0\n}",
        "JavaScript · async function",
      ),
      snippet("console.log", "console.log(${1});", "JavaScript · log"),
    ];
  return [];
}

const configured = new WeakSet<typeof Monaco>();
export function configureEditorCompletions(monaco: typeof Monaco) {
  if (configured.has(monaco)) return;
  configured.add(monaco);
  monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
    allowJs: true,
    allowNonTsExtensions: true,
    jsx: monaco.languages.typescript.JsxEmit.React,
    target: monaco.languages.typescript.ScriptTarget.ESNext,
  });
  for (const language of [
    "javascript",
    "typescript",
    "html",
    "php",
    "python",
  ]) {
    monaco.languages.registerCompletionItemProvider(language, {
      triggerCharacters: ["@", ":", ">"],
      provideCompletionItems(model, position) {
        // Restrict suggestions to the code workspace; chat/diff models share Monaco.
        if (!model.uri.path.startsWith("/app-")) return { suggestions: [] };
        const word = model.getWordUntilPosition(position);
        const preceding = model
          .getLineContent(position.lineNumber)
          .slice(0, word.startColumn - 1);
        return {
          suggestions: getEditorSnippets(model.uri.path).map((item) => ({
            label: item.label,
            insertText: item.body,
            detail: item.detail,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertTextRules:
              monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range: {
              startLineNumber: position.lineNumber,
              endLineNumber: position.lineNumber,
              startColumn:
                word.startColumn -
                (item.label.startsWith("@") && preceding.endsWith("@") ? 1 : 0),
              endColumn: word.endColumn,
            },
          })),
        };
      },
    });
  }
}
