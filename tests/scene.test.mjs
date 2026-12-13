import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("la oficina ofrece zonas, equipo y control de la simulación sin perder el encargo", () => {
  const page = source("src/view/index.html");
  for (const id of ["studio","team-menu","rooms","tempo","pause","project","flow"]) {
    assert.ok(page.includes('id="' + id + '"'), "Falta " + id);
  }
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page, /https?:\/\//);
});

test("la dirección recibe a los dos líderes y cada equipo se reúne antes de trabajar", async () => {
  const { staff, sample, period } = await import("../src/view/day.mjs");
  const leaders = staff.filter((p) => p.role === "leader");
  assert.equal(leaders.length,2);
  assert.equal(new Set(leaders.map(p=>p.room)).size,2);
  for (const leader of leaders) {
    const team = staff.filter(p=>p.room===leader.room);
    assert.ok(team.length >= 3);
    const allAt = (people,place,t) => people.every(person=>sample(person,t).place===place);
    const seconds = Array.from({length:period}, (_,i)=>i);
    const ceo = seconds.find(t=>allAt([staff[0],...leaders],"ceo",t) && sample(staff[0],t).emoji);
    const assign = seconds.find(t=>t>ceo && allAt(team,leader.room,t) && sample(leader,t).emoji);
    assert.ok(seconds.some(t=>t>assign && allAt(team,"desks",t)));
  }
});

test("trayectos continuos, sin cruzar los tabiques, con café y conversación durante el descanso",async()=>{
  const {staff,sample,period,rooms} = await import("../src/view/day.mjs");
  assert.equal(rooms.length,6);
  assert.equal(new Set(staff.map(p=>p.id)).size,staff.length);
  for(const person of staff){
    let prev=sample(person,0);
    let walking=false, coffee=false, chatting=false;
    for(let i=1;i<=period*20;i++){
      const frame=sample(person,i/20);
      assert.ok(Math.hypot(frame.x-prev.x,frame.z-prev.z)<=0.151, person.name+" "+i/20);
      if (frame.z < -1.6) assert.ok(Math.abs(Math.abs(frame.x)-3.8)>.35);
      if(Math.abs(frame.z+1.6)<.2) assert.ok(Math.abs(frame.x-Math.round(frame.x/7.6)*7.6)<1.45);
      if(frame.place==="walk") walking=true;
      if(frame.place==="break"&&frame.emoji) chatting=true;
      if(frame.action==="coffee") coffee=true;
      prev=frame;
    }
    assert.deepEqual(prev,sample(person,0));
    if(person.role!=="ceo"){
      assert.ok(walking,person.name);
      assert.ok(chatting,person.name);
      assert.ok(coffee,person.name);
    }
  }
});

test("las figuras, muebles y escenarios son geometría 3D local animable",async()=>{
  const {buildOffice}=await import("../src/view/model.mjs");
  const {staff,sample}=await import("../src/view/day.mjs");
  const {createPerson}=await import("../src/view/people.mjs");
  const {world,animate}=buildOffice();
  assert.ok(world.isGroup);
  for (const object of ["coffee","window","monitor","bookshelf","keyboard","plant","sofa","cabinet"]) assert.ok(world.getObjectByName(object),object);
  for(const person of staff){
    const puppet=createPerson(person);
    world.add(puppet.root);
    for(let t=0;t<100;t+=.25) puppet.pose(sample(person,t),t);
  }
  animate(1,true);
  animate(8,false);
  world.updateMatrixWorld();
  world.traverse(node=>assert.ok(node.matrixWorld.elements.every(Number.isFinite)));
});

test("la demo local solo expone sus recursos de interfaz y los módulos del motor",async()=>{
  const { asset }=await import("../examples/office.mjs");
  for(const path of ["/","/day.mjs","/studio.css","/node_modules/three/build/three.module.js"]) assert.ok(asset(path),path);
  for(const path of ["/.env","/../.env","/package.json","/src/access.ts","/node_modules/three/package.json","/%2e%2e/README.md","/constructor"]) assert.equal(asset(path),undefined);
});
