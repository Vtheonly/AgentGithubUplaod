// T-659. Extract the real JSX scroll containers and table classes. Give
// every one the same stress rows in the built renderer. This exercises
// actual layout, focus and keyboard scrolling independently of route data.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
const ts = createRequire(resolve("package.json"))("typescript");

function inventory() {
  const grids = [];
  for (const path of readdirSync("src/features",{recursive:true}).filter(f=>f.endsWith(".tsx"))) {
    const source = readFileSync(resolve("src/features",path),"utf8");
    if (!source.includes("<table")) continue;
    const node = ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    const attr = (tag,name) => tag.attributes.properties.find(p=>p.name?.getText()===name)?.initializer;
    function visit(child) {
      if (ts.isJsxElement(child) && child.openingElement.tagName.getText()==="table") {
        let parent = child.parent;
        while (parent && !ts.isJsxElement(parent)) parent=parent.parent;
        const view = parent.openingElement;
        assert.equal(attr(view,"role")?.text,"region",path);
        const key = attr(view,"aria-label")?.getText().match(/^\{tableLabel\("([a-zA-Z]+)"\)\}$/)?.[1];
        assert(key,path);
        const focus = attr(view,"tabIndex")?.getText();
        assert(focus==="{0}" || (key==="assessments" && focus.includes("? 0 : undefined")),key);
        const wrapper=attr(view,"className")?.text;
        const table=attr(child.openingElement,"className")?.text;
        assert(wrapper && table,key);
        grids.push({wrapper,table,key});
      }
      ts.forEachChild(child,visit);
    }
    visit(node);
  }
  assert.equal(grids.length,46);
  assert.equal(new Set(grids.map(g=>g.key)).size,46);
  return grids;
}

export async function checkTables(evaluate, request) {
  const grids = inventory();
  const tab = async () => {
    for (const type of ["keyDown","keyUp"]) {
      await request("Input.dispatchKeyEvent",{ type,key:"Tab",code:"Tab",windowsVirtualKeyCode:9 });
    }
  };
  for (const width of [800,1024]) {
    await request("Emulation.setDeviceMetricsOverride",{width,height:700,deviceScaleFactor:1,mobile:false});
    for (const grid of grids) {
      await evaluate(({wrapper,table,key})=>{
        const host = document.createElement("div");
        host.id="stress";
        host.style.cssText="position:fixed;inset:0;padding:16px;background:white;z-index:999999";
        const before=document.createElement("button");
        before.textContent="Avant";
        const region=document.createElement("div");
        region.className=wrapper;
        region.tabIndex=0;
        region.setAttribute("role","region");
        region.setAttribute("aria-label",key);
        const el=document.createElement("table");
        el.className=table;
        const row=el.createTBody().insertRow();
        for(const label of ["Nom très long ".repeat(13), "اسم طويل ".repeat(16), "9 999 999 999,99 DA"]) {
          const cell=row.insertCell();
          cell.style.whiteSpace="nowrap";
          cell.textContent=label;
        }
        const action=document.createElement("button");
        action.id="last-action";
        action.textContent="Détails";
        row.insertCell().append(action);
        region.append(el);
        host.append(before,region);
        document.body.append(host);
        before.focus();
      },grid);
      await tab();
      assert(await evaluate(()=>{
        const region=document.querySelector("#stress [role=region]");
        return region===document.activeElement && region.scrollWidth>region.clientWidth &&
          region.clientWidth>0 && region.getBoundingClientRect().right<=innerWidth &&
          ["auto","scroll"].includes(getComputedStyle(region).overflowX);
      }),"Keyboard entry " + grid.key);
      await tab();
      assert(await evaluate(async ()=>{
        const wait=()=>new Promise(ok=>requestAnimationFrame(ok));
        await wait();
        const host=document.getElementById("stress");
        const button=host.querySelector("#last-action");
        const region=host.querySelector("[role=region]");
        const rect=button.getBoundingClientRect(), bounds=region.getBoundingClientRect();
        const visible=document.activeElement===button && rect.left>=bounds.left-1 && rect.right<=bounds.right+1 &&
          rect.width>0 && rect.bottom<=innerHeight && region.scrollLeft>0;
        const details=document.createElement("dialog");
        details.textContent="Détails";
        host.append(details);
        details.showModal();
        details.close();
        const restored=document.activeElement===button;
        host.remove();
        return visible && restored;
      }),"Reach and return " + grid.key);
    }
    console.log("46 JSX table regions passed keyboard, overflow and dialog focus checks at " + width + "px.");
  }
  await request("Emulation.clearDeviceMetricsOverride");
}
