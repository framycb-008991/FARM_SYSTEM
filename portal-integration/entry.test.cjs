const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(new URL('../docs/farm.js','file://'+__filename),'utf8');
function setup(withPortal){
 const els=new Map(),events={},messages=[];
 function node(){return {textContent:'',dataset:{},hidden:false,children:[],parentElement:{dataset:{}},replaceChildren(){this.children=[]},append(x){this.children.push(x)},addEventListener(){}}}
 const portal={closed:false,postMessage(data,target){messages.push({data,target})}};
 const window={opener:withPortal?portal:null,addEventListener(t,fn){events[t]=fn}};
 let num=0;
 const context={window,document:{getElementById(id){if(!els.has(id))els.set(id,node());return els.get(id)},documentElement:{},querySelectorAll(){return []},createElement:node},crypto:{randomUUID:()=>('00000000-0000-4000-8000-'+String(++num).padStart(12,'0'))},setTimeout:()=>1,clearTimeout(){},setInterval(){},console};
 vm.runInNewContext(source,context);
 const reply=(result,{origin='https://fernandocossa-bot.github.io',source=portal,id=messages.at(-1)?.data.id}={})=>events.message({origin,source,data:{module:'TCMS3',version:1,type:'tcms.module.response',id,ok:true,result}});
 const close=()=>events.message({origin:'https://fernandocossa-bot.github.io',source:portal,data:{module:'TCMS3',version:1,type:'tcms.module.closed'}});
 return {get:id=>els.get(id),messages,portal,reply,close};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('direct URL remains locked with no private data',()=>{const s=setup(false);assert.equal(s.get('status').textContent,'Central sign-in required');assert.equal(s.get('plots').hidden,true);assert.equal(s.messages.length,0)});
test('invalid origin ignored and only verified broker response renders scoped lists; close clears lists',async()=>{const s=setup(true);assert.equal(s.messages[0].target,'https://fernandocossa-bot.github.io');const granted={module:'TCMS3',state:'approved',permissions:['farm.points.read','farm.plots.read','farm.access.review']};s.reply(granted,{origin:'https://evil.example'});await tick();assert.equal(s.messages.length,1);s.reply(granted);await tick();assert.equal(s.messages.at(-1).data.operation,'points.read');s.reply([{id:'p',name:'Synthetic point',code:'T'}]);await tick();assert.equal(s.messages.at(-1).data.operation,'plots.read');s.reply({plots:[{name:'Synthetic plot',productionPointId:'p',areaHectares:1.1}]});await tick();assert.equal(s.messages.at(-1).data.operation,'access.review');s.reply([{user_id:'synthetic-id'}]);await tick();assert.equal(s.get('plots').hidden,false);assert.equal(s.get('review').hidden,false);assert.equal(s.get('plotList').children.length,1);s.close();assert.equal(s.get('plots').hidden,true);assert.equal(s.get('plotList').children.length,0);assert.equal(s.get('reviewList').children.length,0)});
