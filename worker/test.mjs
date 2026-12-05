import test from "node:test";
import assert from "node:assert/strict";
import handler from "./index.mjs";
const origin="https://zhenjakomar-afk.github.io";
const req=(data,opts={})=>new Request("https://worker.example/help",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...opts},body:JSON.stringify(data)});
test("public request sends only allowlisted context and question to model",async()=>{
 let received;
 const env={HELP_RATE:{limit:async()=>({success:true})},AI:{run:async(_model,args)=>(received=JSON.parse(args.messages[1].content),{response:"R — радиус дуги."})}};
 const r=await handler.fetch(req({context:{section:"Создание программы",operation:"G71",field:"Радиус дуги R",secret:"hidden"},question:"Что значит R?",nc:"private"}),env);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{answer:"R — радиус дуги."});
 assert.deepEqual(received,{context:{section:"Создание программы",operation:"G71",field:"Радиус дуги R"},question:"Что значит R?"});
});
test("origin rejection, CORS, size limits and rate limiting never call the model",async()=>{
 const env={HELP_RATE:{limit:async()=>({success:false})},AI:{run:()=>assert.fail("must not call model")}};
 assert.equal((await handler.fetch(req({question:"x"},{Origin:"https://unrelated.example"}),env)).status,403);
 const preflight=await handler.fetch(new Request("https://worker.example/help",{method:"OPTIONS",headers:{Origin:origin}}),env);
 assert.equal(preflight.status,204); assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),origin);
 assert.equal((await handler.fetch(req({question:"x".repeat(8000)}),env)).status,400);
 assert.equal((await handler.fetch(req({question:"x"}),env)).status,429);
});
