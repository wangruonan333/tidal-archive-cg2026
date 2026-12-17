const esbuild=require('esbuild');const fs=require('fs');const path=require('path');
const root=path.resolve(__dirname,'..');
esbuild.buildSync({entryPoints:[path.join(root,'src/main.js')],outfile:path.join(root,'app.js'),bundle:true,format:'iife',target:['es2022'],minify:true});
const css=fs.readFileSync(path.join(root,'web/style.css'),'utf8');
let html=fs.readFileSync(path.join(root,'web/index.html'),'utf8').replace(/<link[^>]+href="https:\/\/fonts\.[^>]+>/g,'');
html=html.replace('<link rel="stylesheet" href="./style.css">',()=>`<style>\n${css}\n</style>`).replace('<script defer src="./app.js"></script>',()=>`<script>\n${fs.readFileSync(path.join(root,'app.js'),'utf8').replace(/<\/script/gi,'<\\/script')}\n</script>`);
fs.writeFileSync(path.join(root,'index.html'),html);console.log('Built standalone offline index.html');
