import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getMergeBaseFile } from "../src/main/git/branch";
import { combine, applySelection } from "../src/shared/selectiveMerge";
import { threeWay, toggleSafe } from "../src/shared/threeWay";

function merge(base:string|null, local:string|null, source:string) {
  const review=threeWay(base,local,source)!;
  const safe=toggleSafe(review,new Set());
  return {review,safe,result:combine(review,safe)};
}

test("applying the second agent cannot revert the first agent or local notes",()=>{
  const base="start\nA\nseparator\nB\n";
  const a="start\nnew A\nmore A\nseparator\nB\n";
  const b="start\nA\nseparator\nnew B\n";
  for(const [first,second] of [[a,b],[b,a]]){
    const local=merge(base,"notes\n"+base,first).result;
    const {result,review}=merge(base,local,second);
    expect(review.edits.length).toBe(1);
    expect(result).toBe("notes\nstart\nnew A\nmore A\nseparator\nnew B\n");
    expect(merge(base,result,second).review.edits).toHaveLength(0);
  }
});

test("safe toggle skips conflicts and leaves manual resolutions intact",()=>{
  const {review,safe,result}=merge("one\ntwo\nthree\n","mine\ntwo\nthree\n","theirs\ntwo\nnext\n");
  expect(review.conflicts).toBe(1);
  expect(review.edits[0].conflict).toEqual(["one\n"]);
  expect(result).toBe("mine\ntwo\nnext\n");
  expect(toggleSafe(review,safe).size).toBe(0);
  expect(toggleSafe(review,new Set([0,1]))).toEqual(new Set([0]));
  expect(combine(review,new Set([0,1]))).toBe("theirs\ntwo\nnext\n");
});

test("insertions at one gap conflict unless identical, disjoint changes retain their offsets",()=>{
  expect(merge("a\n","L\na\n","R\na\n").review.conflicts).toBe(1);
  expect(merge("a\n","L\na\n","L\na\n").review.edits).toHaveLength(0);
  expect(merge("a\nb\nc\n","b\nc\n","a\nb\nC\n").result).toBe("b\nC\n");
  expect(merge("a\nb\n","A\nb\n","a\nB\n").result).toBe("A\nB\n");
  expect(merge("a\nb\n","a\nnew\nb\n","a\nB\n").result).toBe("a\nnew\nB\n");
});

test("delete/edit, nested insertions and overlapping replacements form a single conflict",()=>{
  const base="a\nb\nc\nd\ne\n";
  for (const [left,right] of [
    ["a\ne\n","a\nnew\nc\nd\ne\n"],
    ["a\nb\ninside\nc\nd\ne\n","a\nx\ne\n"],
    ["a\nl\nd\ne\n","a\nb\nr\ne\n"],
  ]) {
    for (const [local,incoming] of [[left,right],[right,left]]) {
      const {review,result}=merge(base,local,incoming);
      expect(review.conflicts).toBe(1);
      expect(result).toBe(local);
      expect(combine(review,new Set([0]))).toBe(incoming);
    }
  }
});

test("absent and empty files, simultaneous file creation and deleted host files",()=>{
  expect(merge(null,null,"file").result).toBe("file");
  expect(merge(null,null,"").review.edits.length).toBe(1);
  expect(merge(null,"mine","other").review.conflicts).toBe(1);
  expect(merge("old",null,"new").review.conflicts).toBe(1);
  expect(merge("old",null,"old").safe.size).toBe(0);
  expect(merge(null,"","incoming").review.conflicts).toBe(1);
  expect(merge("","", "first").result).toBe("first");
});

test("Windows newline and BOM preservation, stale source and stale target",async()=>{
  const base="a\nb\nc\n", target="\uFEFFa\r\nb\r\nC\r\n", source="A\nb\nc\n";
  const {review,safe,result}=merge(base,target,source);
  expect(result).toBe("\uFEFFA\r\nb\r\nC\r\n");
  expect(merge("x\n","x\r\n","x").result).toBe("x");
  for(const pair of [[target+"!",source],[target,source+"!"]]){
    expect(await applySelection(review,safe,async()=>pair.map(content=>({content,truncated:false})),
      async()=>{throw Error("stale write");})).toBeFalse();
  }
});

test("ordered disjoint blocks survive every combination of shorter and longer edits",()=>{
  const replacement=["","x\n","x\ny\n","x\ny\nz\n"];
  const base="top\na\nb\nmiddle\nc\nd\nbottom\n";
  for (const first of replacement) for (const second of replacement){
    const left=base.replace("a\nb\n",first);
    const right=base.replace("c\nd\n",second);
    const expected=left.replace("c\nd\n",second);
    for(const [local,incoming] of [[left,right],[right,left]]){
      const {result,review}=merge(base,local,incoming);
      expect(review.conflicts).toBe(0);
      expect(result).toBe(expected);
      expect(merge(base,result,incoming).safe.size).toBe(0);
    }
  }
});

test("unique worktree ancestor, literal filename, no trailing newline and new path",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"manta-ancestor-"));
  const other=join(dir,"agent");
  const git=(...args:string[])=>execFileSync("git",["-c","core.autocrlf=false","-c","user.name=QA","-c","user.email=q@localhost",...args],{cwd:dir,stdio:"pipe"});
  try{
    git("init","-b","main");
    writeFileSync(join(dir,"[one].txt"),"original");
    git("add","-A");
    git("commit","-m","base");
    git("worktree","add","-b","agent",other);
    writeFileSync(join(dir,"[one].txt"),"latest");
    git("commit","-am","moved");
    expect(await getMergeBaseFile(dir,other,"[one].txt")).toBe("original");
    expect(await getMergeBaseFile(dir,other,"new.txt")).toBeNull();
    await expect(getMergeBaseFile(dir,other,"../outside")).rejects.toThrow();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
