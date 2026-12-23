const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/main.js')],
  outfile: path.join(root, 'app.js'),
  bundle: true,
  format: 'iife',
  target: ['es2022'],
  minify: true,
});
const css = ['style.css', 'harbor.css']
  .map((name) => fs.readFileSync(path.join(root, 'web', name), 'utf8'))
  .join('\n');
let html = fs
  .readFileSync(path.join(root, 'web/index.html'), 'utf8')
  .replace(/<link[^>]+href="https:\/\/fonts\.[^>]+>/g, '');
html = html
  .replace(/<link\s+rel="stylesheet"\s+href="\.\/style\.css"\s*\/?>/, () => `<style>\n${css}\n</style>`)
  .replace(
    /<script\s+defer\s+src="\.\/app\.js"><\/script>/,
    () =>
      `<script>\n${fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace(/<\/script/gi, '<\\/script')}\n</script>`,
  );
if (!html.includes('<style>') || !html.includes('WebGLRenderer') || html.includes('src="./app.js"'))
  throw Error('Cannot inline all local assets');
fs.writeFileSync(path.join(root, 'index.html'), html);
console.log('Built standalone offline index.html');
