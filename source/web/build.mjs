// 페이지를 만드는 스크립트: npm install 한 번, 그다음 node build.mjs
// 결과(index.html, app.js, reader.js 등)는 저장소 맨 위에 놓입니다. 거기가 실제로 열리는 페이지입니다.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const here = path.dirname(new URL(import.meta.url).pathname), out = path.resolve(process.argv[2] || path.join(here, '../..')), nm = path.join(here, 'node_modules');
fs.rmSync(path.join(out, 'fonts'), { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
const common = { bundle: true, minify: true, target: 'es2022', nodePaths: [nm], legalComments: 'none' };
// 고친 뒤에 브라우저가 예전 파일을 쓰지 않도록, 내용이 바뀌면 주소도 바뀌게 합니다
const mark = f => createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex').slice(0, 8);
await build({ ...common, entryPoints: [path.join(here, 'src/reader.js')], outfile: path.join(out, 'reader.js'), format: 'iife' });
await build({ ...common, entryPoints: [path.join(here, 'src/app.js')], outfile: path.join(out, 'app.js'), format: 'esm', external: ['./config.js'], define: { READER: JSON.stringify(`reader.js?v=${mark('reader.js')}`) } });
for (const f of ['style.css', 'icon.svg', 'flame.svg']) fs.copyFileSync(path.join(here, f), path.join(out, f));
let html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
for (const f of ['app.js', 'style.css']) html = html.replace(`"${f}"`, `"${f}?v=${mark(f)}"`);
fs.writeFileSync(path.join(out, 'index.html'), html);
if (!fs.existsSync(path.join(out, 'config.js'))) fs.copyFileSync(path.join(here, 'src/config.js'), path.join(out, 'config.js'));   // 직접 고친 설정은 덮어쓰지 않습니다
// 본문 글꼴: 화면에 나온 글자에 필요한 조각만 받습니다
let css = fs.readFileSync(path.join(nm, '@fontsource/gowun-dodum/index.css'), 'utf8').replace(/, *url\([^)]*\.woff\) format\('woff'\)/g, '');
for (const [, file] of css.matchAll(/url\(\.\/files\/([^)]+)\)/g)) fs.copyFileSync(path.join(nm, '@fontsource/gowun-dodum/files', file), path.join(out, 'fonts', file));
css = css.replace(/\.\/files\//g, './').replace(/\/\*[^*]*\*\/\n?/g, '');
// 제목 글꼴: 제목에 쓰인 글자만 담은 작은 파일 하나
fs.copyFileSync(path.join(here, 'fonts/kirang-title.woff2'), path.join(out, 'fonts/kirang-title.woff2'));
css += "\n@font-face { font-family: 'Kirang Haerang'; font-style: normal; font-display: swap; font-weight: 400; src: url(./kirang-title.woff2) format('woff2'); }\n";
fs.writeFileSync(path.join(out, 'fonts/fonts.css'), css);
console.log('built', out, '| app.js', fs.statSync(path.join(out, 'app.js')).size, '| fonts', fs.readdirSync(path.join(out, 'fonts')).length);
