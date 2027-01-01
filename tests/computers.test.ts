import { expect, test } from "bun:test";
import { combineHosts, gridColumns, localHost, arrange, coordinates, defaultView, keyName, safeFile, type Machine } from "../src/renderer/features/computers/model";
import { compareText, combine } from "../src/shared/selectiveMerge";

test("control matches the visible desktop and ignores letterbox padding",()=>{
  const frame={left:40,top:50,width:560,height:550};
  expect(coordinates(frame,40,150)).toEqual([0,0]);
  expect(coordinates(frame,320,325)).toEqual([560,350]);
  expect(coordinates(frame,320,90)).toBeUndefined();
  expect(coordinates(frame,320,500)).toBeUndefined();
  expect(coordinates({...frame,width:1000,height:350},200,70)).toBeUndefined();
});
test("keyboard routes printable keys and shortcuts, not composing events",()=>{
  const e={key:"s",ctrlKey:true,altKey:false,metaKey:false,shiftKey:false};
  expect(keyName(e)).toBe("ctrl+s");
  expect(keyName({...e,ctrlKey:false,key:"+"})).toBe("plus");
  expect(keyName({...e,key:"ArrowRight",shiftKey:true})).toBe("ctrl+shift+Right");
  expect(keyName({...e,key:"Process"})).toBeUndefined();
  expect(keyName({...e,metaKey:true})).toBeUndefined();
});
test("saved screen order ignores removed entries and appends new guests",()=>{
  const guests=["a","b","c","d"].map(id=>({id} as Machine));
  expect(arrange(guests,{...defaultView,order:["gone","b","a","b"],hidden:["c"]}).map(m=>m.id)).toEqual(["b","a","d"]);
  expect(arrange(guests,defaultView)).toEqual(guests);
});
test("review rejects special names and preserves Windows line endings",()=>{
  for(const name of ["../remote","/etc","x/.git/config","C:/host","a\\b","CON","nul.js","src/.GIT","a/..","a."])
    expect(safeFile(name)).toBeFalse();
  expect(safeFile("src/테스트.ts")).toBeTrue();
  const review=compareText("dawn\r\nred\r\n","dusk\nblue\n")!;
  expect(combine(review,new Set([0]))).toBe("dusk\r\nred\r\n");
});

test("three machines fit on one line without overriding manual splits",()=>{
  expect(gridColumns(3,1300,0)).toBe(3);
  expect(gridColumns(3,900,0)).toBe(2);
  expect(gridColumns(3,600,0)).toBe(1);
  expect(gridColumns(3,1300,2)).toBe(2);
  expect(gridColumns(4,1300,0)).toBe(2);
});
test("disabled and unavailable hosts never hide another device's machines",()=>{
  const remote={...localHost,key:"pc",kind:"pc" as const};
  const fleet={ready:true,machines:[{id:"pc:1"} as Machine]};
  const merged=combineHosts([{...localHost,error:"offline"},{...remote,fleet},
    {...remote,key:"server",enabled:false,fleet}]);
  expect(merged).toEqual({ready:true,machines:[{...fleet.machines[0],host:"pc"}]});
  expect(combineHosts([{...localHost,error:"offline"}])).toBeUndefined();
});
