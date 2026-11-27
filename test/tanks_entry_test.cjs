'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../docs/js/tanks.js'), 'utf8');
function shell() {
  const listeners = {}, elements = new Map(), hooks = {busy:[],blocksPlayer:[],near:[],minimap:[],world:[]};
  function element(tag) { return {tag,style:{},setAttribute(){},appendChild(){},append(){},focus(){},remove(){},isConnected:true}; }
  const document = {activeElement:element('canvas'),createElement:element,head:element('head'),body:element('body'),getElementById:id=>elements.get(id)};
  const A = {LANG:'pl',scene:'play',room:null,talk:null,HOOKS:hooks,keys:new Set(),joy:{},MAP:{range:{x:100,y:100},w:1000,h:1000},ITEMS:{npcs:[],boards:[]},blocked:()=>false};
  const window = {ARK:A,__game:{isSpawnReachable:()=>true},addEventListener(type,fn){(listeners[type]||=[]).push(fn);}};
  vm.runInNewContext(source,{window,document,queueMicrotask:fn=>fn(),Promise,Error,Math,Number});
  return {A,listeners,document};
}
test('entry blocks movement and repeated village keys while lazy modules are pending',()=>{
  const {A,listeners}=shell(); A.tanks.open();
  assert.equal(A.tanks.busy,true);
  assert.equal(A.HOOKS.blocksPlayer.some(f=>f()),true,'pending overlay must block player, not just other activities');
  let stopped=false;
  for(const fn of listeners.keydown||[])fn({code:'ArrowUp',preventDefault(){},stopImmediatePropagation(){stopped=true;}});
  assert.equal(stopped,true,'loading arrow key must not reach the village key set');
  stopped=false;
  for(const fn of listeners.keyup||[])fn({stopImmediatePropagation(){stopped=true;}});
  assert.equal(stopped,true,'loading keyup stays inside overlay');
  A.tanks.close();
  assert.equal(A.HOOKS.blocksPlayer.some(f=>f()),false);
  assert.equal(A.tanks.busy,false);
});
