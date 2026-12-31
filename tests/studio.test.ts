import { expect, test } from "bun:test";
import { focusPath, fresh, importSpace, manifest, scope } from "../src/renderer/features/studio/book";

const repo = (name: string, path: string) => ({
  path, name, isGit:true, worktrees:[{ path, branch:"main", head:"abc", dirtyCount:0, isMain:true }],
});
const catalog = [repo("web","/private/web"), repo("api","/private/api")];

test("an empty workspace never falls back to the entire catalog", () => {
  expect(focusPath(scope(catalog,fresh("new")),catalog[0].path)).toBeNull();
  expect(scope(catalog,{...fresh("legacy"),id:"all"})).toEqual(catalog);
});

test("focus cannot escape a workspace after a repository disappears", () => {
  const subset = scope(catalog,fresh("server",[catalog[1].path]));
  expect(focusPath(subset,catalog[0].path)).toBe(catalog[1].path);
  expect(focusPath(catalog,catalog[1].path)).toBe(catalog[1].path);
});

test("a portable workspace keeps ordered steps but omits local state and URLs", () => {
  const s = fresh("개발",[catalog[0].path]);
  s.preview = "http://localhost/private";
  s.tabs = [catalog[0].path];
  s.flow = ["test","files","review"];
  s.layout = { left:true,right:false,dockLeft:true,sidebar:252,inspector:380,mode:"chat",split:"vertical",tab:"files" };
  const text = manifest(s,catalog);
  expect(text).not.toContain("private");
  const {space} = importSpace(text,[repo("web","/other/web")]);
  expect(space.paths).toEqual(["/other/web"]);
  expect(space.layout).toEqual(s.layout);
  expect(space.flow).toEqual(s.flow);
  expect(space.id).not.toBe(s.id);
  expect(importSpace(manifest(s,catalog,true),catalog).space.paths).toEqual([]);
});

test("ambiguous and missing names require manual linking", () => {
  const text = manifest(fresh("dev",catalog.map(r => r.path)),catalog);
  const result = importSpace(text,[catalog[0],repo("web","/other")]);
  expect(result.missing).toEqual(["web","api"]);
  expect(result.space.paths).toEqual([]);
});

test("invalid layouts, commands and unsupported versions are rejected", () => {
  const base = JSON.parse(manifest(fresh("dev"),catalog));
  for (const patch of [{version:2},{flow:["shell"]},{layout:{sidebar:0}},{projects:[false]},{flow:Array(17).fill("test")}])
    expect(() => importSpace(JSON.stringify({...base,...patch}),catalog)).toThrow();
  expect(() => importSpace(" ".repeat(65537),catalog)).toThrow();
});
