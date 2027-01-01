// All checks are offline. Only the explicit repair step edits source.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { countOpen, render } from "./dashboard.mjs";

const rows = [{closed:false, note:"internal"}, {closed:true}, {closed:false}];
const read = path => readFileSync(path, "utf8");
const site = ".preview/index.html";
const prior = ".preview/previous.html";
const step = process.argv[2];
switch (step) {
  case "qa":
    assert.equal(countOpen(rows), 2);
    assert.match(render(rows), /2 open tasks/);
    break;
  case "stress":
    assert.equal(countOpen(Array.from({length:100000}, (_,i)=>({closed:i%2===0}))), 50000);
    break;
  case "security":
    assert.ok(!render(rows).includes("internal"), "A private note reached the public view");
    break;
  case "review":
    for (const input of [[], [{closed:true}], [{closed:true}, {closed:true}]])
      assert.equal(countOpen(input), 0, "Empty and fully closed boards must show zero");
    break;
  case "fix": {
    const file = "dashboard.mjs";
    const before = read(file);
    const after = before.replace(".length + 1;", ".length;");
    assert.notEqual(before, after, "The known demo defect is absent");
    writeFileSync(file, after);
    break;
  }
  case "build":
    mkdirSync(".dist", {recursive:true});
    writeFileSync(".dist/index.html", render(rows));
    break;
  case "deploy":
    mkdirSync(".preview", {recursive:true});
    if (existsSync(site)) copyFileSync(site, prior);
    else writeFileSync(prior, "<title>ShiftBoard</title><main>Maintenance</main>");
    copyFileSync(".dist/index.html", site);
    console.log(site);
    break;
  case "health":
    assert.match(read(site), /<title>ShiftBoard<\/title>/);
    assert.match(read(site), /2 open tasks|Maintenance/);
    break;
  case "rollback":
    copyFileSync(prior, site);
    break;
  default: throw Error("Unknown demo stage");
}
console.log(step, "OK");
