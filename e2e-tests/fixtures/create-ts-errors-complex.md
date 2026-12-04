Tests delete-rename-write order
<chareh-delete path="src/main.tsx">
</chareh-delete>
<chareh-rename from="src/App.tsx" to="src/main.tsx">
</chareh-rename>
<chareh-write path="src/main.tsx" description="final main.tsx file.">
finalMainTsxFileWithError();
</chareh-write>
EOM
