# Copyroom editor: source

assets/copyroom-editor.js and assets/copyroom-editor.css are built with esbuild from the files in this folder (the same paths as in the
Copyroom repository). Nothing else goes into them except the libraries listed in THIRD-PARTY.txt.

Rebuild:

    cd source
    npm install
    cd build && node build.mjs

The result is written to free/assets/ inside this folder. The editor modules that are not part of this plugin are replaced by
the short notes in build/free-stubs/ (nothing else of them is included).
