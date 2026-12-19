import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';

const dir=new URL('../dist/',import.meta.url);
const source=new URL('../index.html',import.meta.url);
const page=readFileSync(source,'utf8');
const core=readFileSync(new URL('../lib/classroom-core.mjs',import.meta.url),'utf8').replace(/^export /,'');
const pairs=readFileSync(new URL('english.txt',import.meta.url),'utf8').trim().split(/\r?\n/).map(line=>line.split('|'));
if(pairs.some(pair=>pair.length!==2||!pair.every(Boolean)))throw new Error('Invalid English translation');
const ui='const english = '+JSON.stringify(Object.fromEntries(pairs))+';\n'+readFileSync(new URL('interface.js.txt',import.meta.url),'utf8');
function embed(content,name,body){
  const marker=new RegExp('// BEGIN '+name+'[\\s\\S]+?// END '+name);
  if(!marker.test(content))throw new Error('Missing embedded '+name);
  return content.replace(marker,()=> '// BEGIN '+name+'\n'+body+'// END '+name);
}
const ready=embed(embed(page,'CLASSROOM CORE',core),'CLASSROOM INTERFACE',ui);
mkdirSync(dir,{recursive:true});
if(ready!==page)writeFileSync(source,ready);
writeFileSync(new URL('index.html',dir),ready);
