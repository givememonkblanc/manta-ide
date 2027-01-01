import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HomePage } from "../src/renderer/features/portal/Portal";
import { portalStrings } from "../src/renderer/features/portal/strings";
import type { PadoHome } from "../src/shared/pado";

const strings = portalStrings("ko");

function render(disk: PadoHome["disk"]) {
  const home: PadoHome = {
    host:"local", accepted_today:0, orders:{running:0, waiting:0}, disk,
    desk:[], recent:[], sessions:[], tasks:[], holds:[],
    projects:[{key:"local-daydesk-16ac52d2", path:null}],
  };
  return renderToStaticMarkup(<HomePage home={home} s={strings} lang="ko" onPage={()=>{}} onPick={()=>{}}/>);
}

test("Pado without disk statistics still renders the desk and orders",()=>{
  const html=render(null);
  expect(html).toContain(strings.deskEmpty);
  expect(html).toContain(strings.running);
  expect(html).not.toContain(strings.diskFree);
});

test("Pado shows real free space when reported",()=>{
  expect(render({free_gb:3,total_gb:100})).toContain(strings.diskFree);
});
