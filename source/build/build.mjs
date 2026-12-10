// Builds the Copyroom editor bundle (assets/copyroom-editor.js and .css) from the readable source in this folder: editor/src, with
// small stand-ins (shims/) for lib/api, lib/i18n and siteClient, which talk to this WordPress site's own REST routes.
//   node build.mjs           build into ../free/assets (JS, CSS, locales, build.json)
//   node build.mjs --check   exit 1 when the committed bundle was built from a different source (parity guard)
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = join(ROOT, 'editor/src');
const OUTS = { free: join(ROOT, 'free/assets') };
const CHECK = process.argv.includes('--check');

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name === '__tests__' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

/** Hash of everything the bundle is made from: the editor source, the shims, the entry and the shared helper it imports. */
function sourceHash() {
  const files = [...walk(SRC), ...walk(join(HERE, 'shims')), ...walk(join(HERE, 'free-stubs')), ...walk(join(HERE, 'ui')), join(HERE, 'entry.jsx'), join(ROOT, 'editor/lib/safeUrl.js')].filter((f) => existsSync(f));
  const h = createHash('sha256');
  for (const f of files) { h.update(relative(ROOT, f)); h.update(readFileSync(f)); }
  return { hash: h.digest('hex'), files: files.length };
}

const src = sourceHash();
if (CHECK) {
  for (const [ed, dir] of Object.entries(OUTS)) {
    const meta = join(dir, 'build.json');
    if (!existsSync(meta)) { console.error(`no ${ed} build found: run npm run build in build/`); process.exit(1); }
    const have = JSON.parse(readFileSync(meta, 'utf8'));
    if (have.source_hash !== src.hash) {
      console.error(`The Copyroom ${ed} bundle is out of date: the editor source changed after it was built. Run: cd build && npm run build`);
      process.exit(1);
    }
  }
  console.log(`Copyroom bundles (${Object.keys(OUTS).join(' and ')}) match the editor source (${src.files} files, ${src.hash.slice(0, 12)})`);
  process.exit(0);
}

// FREE edition: modules whose Pro implementation is swapped for a placeholder (path relative to the editor folder).
const FREE_STUBS = {
  'useWritingHelp.js': 'free-stubs/useWritingHelp.js', 'ElementorWritingHelp.js': 'free-stubs/ElementorWritingHelp.js', 'ai/selection.js': 'free-stubs/ai/selection.js', 'ai/actions.js': 'free-stubs/ai/actions.js',
  'Revisions.js': 'free-stubs/Revisions.js', 'ScheduleField.js': 'free-stubs/ScheduleField.js', 'SeoSection.js': 'free-stubs/SeoSection.js', 'TableOptions.js': 'free-stubs/TableOptions.js', 'editionExtras.js': 'free-stubs/editionExtras.js',
  'pro/ProDesign.js': 'free-stubs/pro/ProDesign.js', 'pro/ProViews.js': 'free-stubs/pro/ProViews.js', 'pro/chart.js': 'free-stubs/pro/chart.js', 'pro/mathml.js': 'free-stubs/pro/mathml.js', 'pro/designCss.js': 'free-stubs/pro/designCss.js', 'pro/GuideLayer.js': 'free-stubs/pro/GuideLayer.js', 'pro/tableFormulas.js': 'free-stubs/pro/tableFormulas.js', 'pro/FormulaBar.js': 'free-stubs/pro/FormulaBar.js', 'pro/ComfortCanvas.js': 'free-stubs/pro/ComfortCanvas.js', 'pro/WriterSignature.js': 'free-stubs/pro/WriterSignature.js', 'pro/SupportDrawer.js': 'free-stubs/pro/SupportDrawer.js', 'pro/OnboardingModal.js': 'free-stubs/pro/OnboardingModal.js', 'pro/emojiAutoConvert.js': 'free-stubs/pro/emojiAutoConvert.js',
};


function standIn(edition) {
  return {
    name: 'copyroom-standins',
    setup(b) {
      // React is not bundled: WordPress ships it (script handles react, react-dom and, from WordPress 6.6, react-jsx-runtime), so the editor uses
      // the copy on the page and keeps working when WordPress upgrades React. The PHP enqueue lists those handles as dependencies.
      const WP_REACT = { react: 'window.React', 'react-dom': 'window.ReactDOM', 'react/jsx-runtime': 'window.ReactJSXRuntime', 'react/jsx-dev-runtime': 'window.ReactJSXRuntime' };
      b.onResolve({ filter: /^(react|react-dom|react\/jsx-runtime|react\/jsx-dev-runtime)$/ }, (a) => ({ path: a.path, namespace: 'wp-react' }));
      // createRoot goes through wp.element (WordPress 6.6+ warns about ReactDOM.createRoot); the shim falls back to ReactDOM on older versions.
      b.onResolve({ filter: /^react-dom\/client$/ }, () => ({ path: join(HERE, 'shims/reactDomClient.js') }));
      b.onLoad({ filter: /.*/, namespace: 'wp-react' }, (a) => ({ contents: `module.exports = ${WP_REACT[a.path]};`, loader: 'js' }));
      b.onResolve({ filter: /(^|\/)lib\/api(\.js)?$/ }, () => ({ path: join(HERE, 'free-stubs/shims/api.js') }));
      b.onResolve({ filter: /(^|\/)lib\/i18n(\.js)?$/ }, () => ({ path: join(HERE, 'shims/i18n.js') }));
      b.onResolve({ filter: /^\.\/siteClient(\.js)?$/ }, (a) => (a.importer.startsWith(SRC) ? { path: join(HERE, 'shims/siteClient.js') } : null));
      if (edition === 'free') {
        b.onResolve({ filter: /^\.{1,2}\// }, (a) => {
          if (!a.importer.startsWith(SRC) && !a.importer.startsWith(join(HERE, 'ui'))) return null;
          let abs = resolve(dirname(a.importer), a.path);
          if (!/\.jsx?$/.test(abs)) abs += '.js';
          const rel = relative(SRC, abs);
          return FREE_STUBS[rel] ? { path: join(HERE, FREE_STUBS[rel]) } : null;
        });
      }
    },
  };
}

async function bundle(edition) {
  const OUT = OUTS[edition];
  mkdirSync(OUT, { recursive: true });
  const result = await build({
    metafile: edition === 'free',
    entryPoints: [join(HERE, 'entry.jsx')],
    outfile: join(OUT, 'copyroom-editor.js'),
    bundle: true,
    minify: true,
    sourcemap: false,
    format: 'iife',
    target: ['es2019', 'chrome90', 'firefox90', 'safari14'],
    jsx: 'automatic',
    loader: { '.js': 'jsx', '.module.css': 'local-css', '.css': 'css', '.svg': 'dataurl' },
    nodePaths: [join(ROOT, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.COPYROOM_EDITION': JSON.stringify(edition) },
    plugins: [standIn(edition)],
    logLevel: 'warning',
  });
  // Strings: the editor strings (editor/locales), plus Copyroom's own dashboard strings (ui/locales), one small file per language.
  mkdirSync(join(OUT, 'locales'), { recursive: true });
  for (const l of ['en', 'ar', 'fr', 'de']) {
    const all = JSON.parse(readFileSync(join(ROOT, 'editor/locales', `${l}.json`), 'utf8'));
    const own = JSON.parse(readFileSync(join(HERE, 'ui/locales', `${l}.json`), 'utf8'));
    writeFileSync(join(OUT, 'locales', `${l}.json`), JSON.stringify({ editor: { ...(all.editor || {}), copyroom: own } }));
  }
  writeFileSync(join(OUT, 'build.json'), JSON.stringify({ edition, source_hash: src.hash, source_files: src.files, built_at: new Date().toISOString() }, null, 1));
  const size = (f) => (statSync(join(OUT, f)).size / 1024).toFixed(0);
  console.log(`built ${edition}: copyroom-editor.js ${size('copyroom-editor.js')} KB, copyroom-editor.css ${existsSync(join(OUT, 'copyroom-editor.css')) ? size('copyroom-editor.css') : 0} KB, ${src.files} source files, ${src.hash.slice(0, 12)}`);
}


await bundle('free');
