// Run after building with ray build -e dist -o build. No Raycast account required.
const {test} = require("node:test");
const {strict: assert} = require("node:assert");
const {randomUUID} = require("node:crypto");
const fs = require("node:fs/promises");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const {runInNewContext} = require("node:vm");

test("only answer an existing one-use request and honor AI availability", async t => {
  const home = await fs.mkdtemp(join(tmpdir(),"pado-ray-"));
  t.after(()=>fs.rm(home,{recursive:true,force:true}));
  const calls = [];
  let access = true;
  const api = {
    AI:{ask:async q=>{ calls.push(q);return "result"; }},
    environment:{canAccess:()=>access}, showHUD:async()=>{}
  };
  const module = {exports:{}};
  const source = await fs.readFile(join(__dirname,"build/ask.js"),"utf8");
  runInNewContext(source,{module,require(name){
    if(name==="@raycast/api")return api;
    if(name==="node:os")return {homedir:()=>home};
    return require(name);
  }});
  const run=id=>module.exports.default({launchContext:{id}});
  await run("../invalid");
  for(const allowed of [true,false]){
    access=allowed;
    const id=randomUUID(), dir=join(home,".pado","raycast",id);
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(join(dir,"request"),"only this prompt");
    await run(id);
    await run(id);
    assert.equal(await fs.readFile(join(dir,access?"answer":"failed"),"utf8"),access?"result":"");
  }
  assert.deepEqual(calls,["only this prompt"]);
});
