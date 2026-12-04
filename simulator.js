/* Offline lathe geometry preview. X is diameter; the mesh uses radii. */
(function (root) {
    "use strict";
    const TAU = 2 * Math.PI, EPS = 1e-7;
    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const lerp = (a, b, t) => a + (b - a) * t;
    const mix = (a, b, t) => ({x: lerp(a.x,b.x,t), z: lerp(a.z,b.z,t)});
    const valid = p => Number.isFinite(p.x) && Number.isFinite(p.z) && p.x >= 0;
    const same = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.z-b.z)<EPS;
    // G18 is the ordered Z–X plane; X words are diameters, R is a true radius.
    function arcPoints(a,b,r,clockwise){
        if(!valid(a)||!valid(b)||!Number.isFinite(r)||r===0)return null;
        const dz=b.z-a.z, dx=(b.x-a.x)/2, length=Math.hypot(dz,dx), radius=Math.abs(r);
        if(!Number.isFinite(length)||length<EPS||length>2*radius+EPS)return null;
        const h=Math.sqrt(Math.max(0,(radius-length/2)*(radius+length/2)));
        const side=(clockwise?-1:1)*(r<0?-1:1);
        const zc=(a.z+b.z)/2-side*dx/length*h, xc=(a.x+b.x)/4+side*dz/length*h;
        if(!Number.isFinite(zc)||!Number.isFinite(xc))return null;
        const start=Math.atan2(a.x/2-xc,a.z-zc), end=Math.atan2(b.x/2-xc,b.z-zc);
        const positive=v=>(v%TAU+TAU)%TAU;
        const span=clockwise?positive(start-end):positive(end-start);
        if(!Number.isFinite(span)||span===0)return null;
        const dir=clockwise?-1:1, count=clamp(Math.ceil(span/(Math.PI/90)),4,180);
        const t=Array.from({length:count-1},(_,j)=>(j+1)/count);
        // Preserve the axial and radial extrema, even between uniform samples.
        for(let j=0;j<4;j++){
            const d=positive(dir*(j*Math.PI/2-start));
            if(d>EPS&&d<span-EPS)t.push(d/span);
        }
        t.sort((m,n)=>m-n);
        const points=[a,...t.map(f=>{
            const angle=start+dir*span*f;
            const x=2*(xc+radius*Math.sin(angle));
            return {x:Math.abs(x)<EPS?0:x,z:zc+radius*Math.cos(angle)};
        }),b];
        return points.every(valid)?points:null;
    }
    const words = line => {
        const out = {g: []};
        const clean = line.replace(/\([^)]*\)/g, "").split(";")[0].toUpperCase();
        for (const [,k,v] of clean.matchAll(/([A-Z])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)) {
            if (k === "G") out.g.push(+v);
            else if (Number.isFinite(+v)) out[k.toLowerCase()] = +v;
        }
        return out;
    };
    function compile(ops, program) {
        const contours = new Map(), rows = [], cuts = [], moves = [], warnings = [];
        const contourRows = new Set();
        const ranges = [];
        let line = 1;
        const warn = (i, text) => warnings.push({i, text});
        const travel = (i,a,b,kind) => { if (valid(a)&&valid(b)&&!same(a,b)) moves.push({i,a,b,kind}); };
        const add = (i,c) => cuts.push({i,...c});
        const opName = op => ({DRILL_G01:"Свердління G01", DRILL_G83:"Свердління G83", THREAD_G76:"Різьба G76"})[op.type] || op.type;
        rows.push({i:0, text:program.split("\n")[0]});
        const lists = ops.map((op, j) => {
            const start = line;
            const ls = op.text.trimEnd().split("\n").map(text => {
                const r={i:line++,text,w:words(text)}; rows.push(r); return r;
            });
            const name = (j+1)+". "+opName(op);
            ranges.push({start,end:line-1,name, drill:/^DRILL/.test(op.type)});
            if(op.type==="G71") {
                const c=ls.find(r=>r.w.g.includes(71)&&r.w.p!==undefined);
                if(c){
                    const a=ls.findIndex(r=>r.w.n===c.w.p), b=ls.findIndex(r=>r.w.n===c.w.q);
                    if(a>=0 && b>a) {
                        const blocks=ls.slice(a,b+1);
                        contours.set(c.w.p+":"+c.w.q,blocks);
                        for(const row of blocks)contourRows.add(row.i);
                    }
                }
            }
            return {ls,op,j,name};
        });
        rows.push({i:line,text:"M30;"});
        for(const {ls,op,j,name} of lists){
            let p={x:NaN,z:NaN}, motion=0, comp=false;
            const invalid = i => warn(i,name+": бракує координат або параметрів; форма після цього блока не змінена.");
            for(const {i,w} of ls){
                if(contourRows.has(i)) continue;
                if(w.g.includes(40)) comp=false;
                if(w.g.includes(41)||w.g.includes(42)) comp=true;
                if(w.g.includes(28)){p={x:NaN,z:NaN};continue;}
                const cycle=w.g.find(g=>[70,71,74,75,76,83].includes(g));
                if(cycle!==undefined){
                    const next={x:w.x??p.x,z:w.z??p.z};
                    if(cycle===70 || (cycle===71 && w.p!==undefined)){
                        const contour=contours.get(w.p+":"+w.q);
                        if(!contour||!valid(p)){invalid(i);continue;}
                        let q={...p};
                        const shape=[];
                        for(const {w:k} of contour){
                            const n={x:k.x??q.x,z:k.z??q.z};
                            if(!valid(n)){shape.length=0;break;}
                            if(k.g.includes(2)||k.g.includes(3)){
                                const arc=arcPoints(q,n,k.r,k.g.includes(2));
                                if(!arc){shape.length=0;break;}
                                for(let j=1;j<arc.length;j++)shape.push({a:arc[j-1],b:arc[j]});
                            } else if(k.g.includes(1) && !same(q,n)) shape.push({a:q,b:n});
                            q=n;
                        }
                        if(!shape.length){invalid(i);continue;}
                        const first=shape[0].a;
                        const inner=p.x<first.x-EPS || (Math.abs(p.x-first.x)<EPS && shape.some(s=>s.b.x>p.x+EPS));
                        const ux=cycle===71?(w.u??0):0, wz=cycle===71?(w.w??0):0;
                        const off = n => ({x:Math.max(0,n.x+ux),z:n.z+wz});
                        // Show the holdback envelope, not the unknown Fanuc pass order.
                        add(i,{kind:"profile",shape:shape.map(s=>({a:off(s.a),b:off(s.b)})),inner});
                        for(const s of shape) travel(i,off(s.a),off(s.b),cycle===71?"rough":"cut");
                        if(cycle===71) warn(i,name+": показано контур після чорнової обробки з припуском, не порядок чорнових проходів.");
                        if(comp) warn(i,name+": корекцію G41/G42 не можна розрахувати без геометрії пластини. Показано номінальний контур.");
                    } else if((cycle===74 || cycle===75) && w.x!==undefined){
                        if(!valid(p)||!valid(next)||!(op.width>0)){invalid(i);continue;}
                        add(i,{kind:cycle===74?"facegroove":"groove",a:p,b:next,width:op.width,inner:op.inner});
                        if(cycle===75){
                            const span=Math.abs(next.z-p.z), step=Math.abs(w.q||0)/1000;
                            const n=clamp(step?Math.ceil(span/step):1,1,100);
                            for(let k=0;k<=n;k++){const z=step&&n<100?p.z+Math.sign(next.z-p.z)*Math.min(span,k*step):lerp(p.z,next.z,k/n);travel(i,{x:p.x,z},{x:next.x,z},"cut");}
                        }else{
                            const span=Math.abs(next.x-p.x),step=2*Math.abs(w.p||0)/1000;
                            const n=clamp(step?Math.ceil(span/step):1,1,100);
                            for(let k=0;k<=n;k++){const x=step&&n<100?p.x+Math.sign(next.x-p.x)*Math.min(span,k*step):lerp(p.x,next.x,k/n);travel(i,{x,z:p.z},{x,z:next.z},"cut");}
                        }
                        warn(i,name+": канавка показана за номінальною шириною пластини; відводи між врізаннями не відтворюються.");
                    } else if(cycle===83 && w.z!==undefined){
                        if(!valid(p)||!valid(next)||p.x!==0){invalid(i);continue;}
                        add(i,{kind:"drill",a:p,b:next,op:j});
                        const step=Math.abs(w.q||0)/1000;
                        if(step>0){
                            const n=clamp(Math.ceil(Math.abs(next.z-p.z)/step),1,100);
                            let prev=p;
                            for(let k=1;k<=n;k++){
                                const z=n<100?p.z+Math.sign(next.z-p.z)*Math.min(Math.abs(next.z-p.z),k*step):lerp(p.z,next.z,k/n);
                                const q={x:p.x,z};
                                travel(i,prev,q,"cut"); travel(i,q,p,"rapid"); prev=p;
                            }
                        } else travel(i,p,next,"cut");
                    } else if(cycle===76 && w.x!==undefined){
                        const pitch=w.f, h=w.p/1000, angle=(op.angle||60)*Math.PI/180;
                        if(!valid(p)||!valid(next)||!(pitch>0)||!(h>0)||Math.abs(next.z-p.z)<EPS){invalid(i);continue;}
                        // Second block R is optional; the current generator emits straight threads.
                        const nominalStart=next.x+2*(w.r||0);
                        add(i,{kind:"thread",a:{x:nominalStart,z:p.z},b:next,pitch,h,angle,inner:op.inner,left:op.left});
                        moves.push({i,a:{x:nominalStart,z:p.z},b:next,kind:"thread",pitch,left:op.left});
                        warn(i,name+": показано гвинтовий профіль; фаска виходу, вершина пластини й окремі проходи не моделюються.");
                    }
                    continue;
                }
                if(w.g.includes(0))motion=0;
                if(w.g.includes(1))motion=1;
                if(w.x===undefined&&w.z===undefined)continue;
                const q={x:w.x??p.x,z:w.z??p.z};
                travel(i,p,q,motion===0?"rapid":"cut");
                if(motion===1&&op.type==="DRILL_G01"){
                    if(valid(p)&&valid(q)&&q.x===0&&p.x===0)add(i,{kind:"drill",a:p,b:q,op:j});
                    else invalid(i);
                }
                p=q;
            }
        }
        return {rows,ranges,cuts,moves,warnings,last:line};
    }

    function infer(model) {
        let maxX=0, lo=0;
        for(const c of model.cuts){
            if(c.kind==="profile"){
                for(const s of c.shape){maxX=Math.max(maxX,s.a.x,s.b.x);lo=Math.min(lo,s.a.z,s.b.z);}
            } else {
                const diam=c.kind==="thread"&&!c.inner?Math.max(c.a.x,c.b.x)+2*c.h:Math.max(c.a.x,c.b.x);
                maxX=Math.max(maxX,diam);lo=Math.min(lo,c.a.z,c.b.z);
            }
        }
        const round = n => Math.ceil(n/5)*5;
        return {diameter:maxX>0?round(maxX+3):40,length:lo<0?round(-lo+5):30};
    }

    function stock(model, end, diameter, length, drills) {
        const active=model.cuts.filter(c=>c.i<=end);
        const radius=diameter/2;
        let pitch=Infinity;
        for(const c of active) if(c.kind==="thread")pitch=Math.min(pitch,c.pitch);
        const want=Math.max(110,Math.ceil(length/pitch*14));
        const nz=Math.min(580,want), na=40, stride=na;
        const outer=new Float32Array((nz+1)*stride).fill(radius), inner=new Float32Array(outer.length);
        const diag=new Set();
        if(want>nz)diag.add("Дрібна різьба показана зі спрощенням через роздільну здатність моделі.");
        const between=(n,a,b)=>n>=Math.min(a,b)-EPS&&n<=Math.max(a,b)+EPS;
        for(const c of active){
            if(c.kind==="drill" && !(drills[c.op]>0)){
                diag.add("Операція "+(c.op+1)+": вкажіть діаметр свердла, щоб побачити отвір.");
                continue;
            }
            if((c.kind==="thread"||c.kind==="groove") && c.inner && !inner.some(x=>x>EPS)){
                diag.add("Внутрішня операція потребує попереднього отвору. Додайте свердління з діаметром або розточування.");
                continue;
            }
            for(let iz=0;iz<=nz;iz++){
                const z=-length+length*iz/nz;
                let cut=null, inside=!!c.inner;
                if(c.kind==="profile"){
                    const hits=[];
                    for(const s of c.shape){
                        const dz=s.b.z-s.a.z;
                        if(!between(z,s.a.z,s.b.z))continue;
                        if(Math.abs(dz)<EPS) hits.push((inside?Math.max:Math.min)(s.a.x,s.b.x)/2);
                        else hits.push(lerp(s.a.x,s.b.x,(z-s.a.z)/dz)/2);
                    }
                    if(hits.length) cut=(inside?Math.max:Math.min)(...hits);
                } else if(c.kind==="drill"){
                    if(between(z,c.a.z,c.b.z)){cut=drills[c.op]/2;inside=true;}
                } else if(c.kind==="groove"){
                    // Generator positions the insert by its edge. Extend from the last edge in -Z.
                    if(between(z,Math.min(c.a.z,c.b.z)-c.width,Math.max(c.a.z,c.b.z)))cut=c.b.x/2;
                } else if(c.kind==="facegroove"){
                    if(!between(z,c.a.z,c.b.z))continue;
                    // A face groove can leave both a central boss and an outer rim.
                    // Record annular voids separately from the main radial skin.
                    continue;
                } else if(c.kind==="thread"){
                    if(!between(z,c.a.z,c.b.z))continue;
                    const r=lerp(c.a.x,c.b.x,(z-c.a.z)/(c.b.z-c.a.z))/2;
                    const base=r+(inside?-c.h:c.h);
                    const width=Math.max(EPS,Math.min(c.pitch*.49,c.h*Math.tan(c.angle/2)));
                    for(let k=0;k<na;k++){
                        const index=iz*stride+k, phase=(z-c.a.z)/c.pitch+(c.left?1:-1)*k/na;
                        const depth=c.h*Math.max(0,1-Math.abs(phase-Math.round(phase))*c.pitch/width);
                        const value=base+(inside?depth:-depth);
                        if(inside && inner[index]>0)inner[index]=clamp(Math.max(inner[index],value),0,outer[index]);
                        else if(!inside){outer[index]=clamp(Math.min(outer[index],value),0,radius);inner[index]=Math.min(inner[index],outer[index]);}
                    }
                    continue;
                }
                if(cut===null)continue;
                for(let k=0;k<na;k++){
                    const index=iz*stride+k;
                    if(inside){
                        if(c.kind!=="groove" || inner[index]>EPS) inner[index]=clamp(Math.max(inner[index],cut),0,outer[index]);
                    }
                    else {outer[index]=clamp(Math.min(outer[index],cut),0,radius);inner[index]=Math.min(inner[index],outer[index]);}
                }
            }
        }
        const voids=active.filter(c=>c.kind==="facegroove").map(c=>({
            r0:Math.min(c.a.x,c.b.x)/2, r1:Math.max(c.a.x,c.b.x)/2+c.width,
            z0:Math.min(c.a.z,c.b.z), z1:Math.max(c.a.z,c.b.z)
        }));
        return {outer,inner,nz,na,radius,length,voids,diag:[...diag]};
    }

    function draw(ctx, stock, moves, view, size) {
        const {outer,inner,nz,na,length,radius,voids}=stock;
        const {width:w,height:h}=size;
        ctx.clearRect(0,0,w,h);
        const cy=Math.cos(view.yaw),sy=Math.sin(view.yaw),cp=Math.cos(view.pitch),sp=Math.sin(view.pitch);
        const fullW=Math.abs(cy)*length+2*radius*Math.abs(sy);
        const fullH=Math.abs(sy*sp)*length+2*radius*Math.hypot(cp,cy*sp);
        const scale=Math.min((w-35)/Math.max(1,fullW), (h-30)/Math.max(1,fullH))*view.zoom;
        const zz=z=>z+length/2;
        const project=(z,y,x)=>{
            const side=zz(z)*cy+x*sy, depth=-zz(z)*sy+x*cy;
            return [w/2+side*scale,h/2-(y*cp-depth*sp)*scale,y*sp+depth*cp];
        };
        const angles=Array.from({length:na},(_,k)=>[Math.cos(k/na*TAU),Math.sin(k/na*TAU)]);
        const faces=[];
        function face(p,light,kind){
            const signed=(p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]);
            if(Math.abs(signed)<.001)return;
            faces.push({p, d:p.reduce((sum,v)=>sum+v[2],0)/p.length, light, kind});
        }
        const point=(z,r,k)=>project(z,r*angles[k][0],r*angles[k][1]);
        const zList=Array.from({length:nz+1},(_,j)=>-length+length*j/nz);
        for(const v of voids) for(const z of [v.z0,v.z1]) if(z>-length&&z<0)zList.push(z);
        zList.sort((a,b)=>a-b);
        const zs=zList.filter((z,j)=>!j||z-zList[j-1]>EPS);
        const sample=(arr,z,k)=>{
            const pos=clamp((z+length)/length*nz,0,nz), ia=Math.min(nz-1,Math.floor(pos));
            return lerp(arr[ia*na+k],arr[(ia+1)*na+k],pos-ia);
        };
        const rings=zs.map(z=>angles.map((_,k)=>[sample(inner,z,k),sample(outer,z,k)]));
        const buckets=zs.slice(1).map((z,j)=>{
            const mid=(z+zs[j])/2;
            return voids.filter(v=>mid>=v.z0&&mid<=v.z1).map(v=>[v.r0,v.r1]).sort((a,b)=>a[0]-b[0]);
        });
        const bands=voidRanges=>{
            const out=[]; let r=0;
            for(const [a,b] of voidRanges){if(a>r)out.push([r,a]);r=Math.max(r,b);}
            if(r<radius)out.push([r,radius]);
            return out;
        };
        const overlap=(a,b)=>[Math.max(a[0],b[0]),Math.min(a[1],b[1])];
        const annulus=(z,j,band,k,l,kind)=>{
            const a=overlap(band,rings[j][k]), b=overlap(band,rings[j][l]);
            if(a[1]<=a[0]&&b[1]<=b[0])return;
            face([point(z,a[0],k),point(z,Math.max(...a),k),point(z,Math.max(...b),l),point(z,b[0],l)],kind==="front"?65:48,kind);
        };
        const endFaces=(j, ranges, kind)=>{
            for(const b of ranges) for(let k=0;k<na;k++)annulus(zs[j],j,b,k,(k+1)%na,kind);
        };
        endFaces(0,bands(buckets[0]),"back");
        endFaces(zs.length-1,bands(buckets.at(-1)),"front");
        for(let j=0;j<zs.length-1;j++){
            const z=zs[j],zn=zs[j+1];
            if(j>0){
                // Cut floors / ledges: draw only the changed radial intervals.
                const prev=bands(buckets[j-1]), next=bands(buckets[j]);
                for(const [solid,holes,kind] of [[prev,buckets[j],"front"],[next,buckets[j-1],"back"]]){
                    for(const s of solid)for(const hole of holes){
                        const o=overlap(s,hole);
                        if(o[0]<o[1]-EPS)endFaces(j,[o],kind);
                    }
                }
            }
            for(const band of bands(buckets[j])){
                for(let k=0;k<na;k++){
                    const l=(k+1)%na;
                    const a=overlap(band,rings[j][k]), b=overlap(band,rings[j][l]);
                    const c=overlap(band,rings[j+1][k]), d=overlap(band,rings[j+1][l]);
                    if([a,b,c,d].every(t=>t[1]<t[0]+EPS))continue;
                    for(const side of [1,0]){
                        const rr=[a,b,c,d].map(v=>side?Math.max(...v):v[0]);
                        if(rr.every(r=>r<EPS))continue;
                        const angle=(k+.5)/na*TAU;
                        const front=Math.cos(angle)*sp+Math.sin(angle)*cp*cy;
                        // Opaque external cylinders: discard rear faces except steep shoulders.
                        const slope=(rr[2]+rr[3]-rr[0]-rr[1])/(2*(zn-z));
                        const facing=(front+slope*cp*sy)*(side?1:-1);
                        if(facing<-.04)continue;
                        const light=clamp((side?45:33)+(side?1:-1)*17*Math.cos(angle-.65)+10*Math.tanh(slope),23,74);
                        face([point(z,rr[0],k),point(z,rr[1],l),point(zn,rr[3],l),point(zn,rr[2],k)],light,side?"outer":"inner");
                    }
                }
            }
        }
        faces.sort((a,b)=>a.d-b.d);
        for(const f of faces){
            const color="hsl("+(f.kind==="inner"?204:192)+" 27% "+f.light+"%)";
            ctx.fillStyle=color;
            ctx.strokeStyle=color;
            ctx.lineWidth=.75;
            ctx.beginPath();
            f.p.forEach((q,i)=>i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));
            ctx.closePath();ctx.fill();ctx.stroke();
        }
        if(view.paths){
            ctx.lineWidth=1.5;
            const bound=(z,x)=>Math.abs(z+length/2)<=length*.95+radius&&x/2<=radius*2.3;
            for(const m of moves){
                if(!bound(m.a.z,m.a.x)||!bound(m.b.z,m.b.x))continue;
                const a=project(m.a.z,m.a.x/2,0),b=project(m.b.z,m.b.x/2,0);
                ctx.setLineDash(m.kind==="rapid"?[4,3]:[]);
                ctx.strokeStyle=({rapid:"#9aa7bd",rough:"#ffb45f",cut:"#04e69a",thread:"#ffc859"})[m.kind];
                if(m.kind==="thread"){
                    const z0=Math.max(-length,Math.min(m.a.z,m.b.z)),z1=Math.min(0,Math.max(m.a.z,m.b.z));
                    if(z0>=z1)continue;
                    const n=clamp(Math.ceil((z1-z0)/m.pitch*20),24,2500);
                    ctx.beginPath();
                    for(let k=0;k<=n;k++){
                        const z=lerp(z0,z1,k/n), phase=(z-m.a.z)/m.pitch*TAU*(m.left?-1:1);
                        const r=lerp(m.a.x,m.b.x,(z-m.a.z)/(m.b.z-m.a.z))/2;
                        const pt=project(z,r*Math.cos(phase),r*Math.sin(phase));
                        k?ctx.lineTo(pt[0],pt[1]):ctx.moveTo(pt[0],pt[1]);
                    }
                    ctx.stroke();
                } else {
                    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
                }
            }
            ctx.setLineDash([]);
        }
    }

    function mount(panel, ops, program) {
        const model=compile(ops,program), defaults=infer(model);
        panel.innerHTML=`
            <h3>3D-симулятор</h3>
            <p class="sim-note">Перегляньте результат усієї програми або стан деталі після вибраної операції чи рядка G-коду.</p>
            <div class="sim-picks">
                <label>Показати<select data-sim="mode"><option value="all">Уся програма</option><option value="operation">До вибраної операції включно</option><option value="line">До вибраного блока включно</option></select></label>
                <label data-sim="selectLabel" hidden>Крок<select aria-label="Операція або блок" data-sim="step"></select></label>
            </div>
            <div class="sim-picks" data-sim="nav" hidden>
                <button type="button" data-sim="prev">← Назад</button><button type="button" data-sim="next">Далі →</button>
            </div>
            <canvas aria-label="Інтерактивний 3D-вигляд деталі" data-sim="canvas"></canvas>
            <div class="sim-picks sim-view">
                <label class="sim-check"><input type="checkbox" data-sim="paths" checked> Траєкторія</label>
                <button type="button" data-sim="front">Вигляд на торець</button>
                <button type="button" data-sim="reset">Скинути вигляд</button>
            </div>
            <p class="sim-note">Обертання: перетягніть модель. Масштаб: колесо миші або повзунок.</p>
            <label class="sim-zoom">Масштаб <input type="range" min="0.5" max="2.5" step=".05" value="1" data-sim="zoom"></label>
            <details><summary>Розміри заготовки та свердел</summary>
                <p class="sim-note">Заготовку підібрано автоматично (торець Z0). За потреби введіть реальні розміри. Ці поля не змінюють G-код.</p>
                <div class="sim-picks">
                    <label>Ø заготовки, мм<input type="number" min=".01" max="10000" step="any" data-sim="diam"></label>
                    <label>Довжина, мм<input type="number" min=".01" max="10000" step="any" data-sim="length"></label>
                </div>
                <div class="sim-picks" data-sim="drills"></div>
            </details>
            <p class="sim-note sim-disclaimer">Геометричний перегляд, не перевірка на зіткнення. Патрон, реальні коректори та переміщення до машинного нуля не моделюються.</p>
            <div data-sim="status" aria-live="polite"></div>`;
        const el=k=>panel.querySelector('[data-sim="'+k+'"]');
        const canvas=el("canvas"),ctx=canvas.getContext("2d");
        if(!ctx){el("status").textContent="Цей браузер не підтримує 3D-перегляд.";return;}
        const initial={yaw:-.5,pitch:.31,zoom:1,paths:true};
        const view={...initial};
        el("diam").value=defaults.diameter;
        el("length").value=defaults.length;
        const drillInputs={};
        model.ranges.forEach((r,i)=>{
            if(!r.drill)return;
            const label=document.createElement("label"), input=document.createElement("input");
            label.textContent=r.name+" · Ø свердла, мм";
            input.type="number";input.min=".01";input.max="10000";input.step="any";
            label.append(input);el("drills").append(label);drillInputs[i]=input;
            input.addEventListener("input",rebuild);
        });
        let image=null, paths=[], frame=0;
        function paint() {
            frame=0;
            if(!panel.isConnected||!image)return;
            const box=canvas.getBoundingClientRect(), dpi=Math.min(2,window.devicePixelRatio||1);
            if(box.width<1||box.height<1)return;
            const cw=Math.round(box.width*dpi),ch=Math.round(box.height*dpi);
            if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
            ctx.setTransform(dpi,0,0,dpi,0,0);
            draw(ctx,image,paths,view,box);
        }
        function queue(){if(!frame)frame=requestAnimationFrame(paint);}
        function rebuild(){
            const end=el("mode").value==="all"?model.last:Number(el("step").value);
            const diameter=Number(el("diam").value),length=Number(el("length").value);
            const drills=Object.fromEntries(Object.entries(drillInputs).map(([k,i])=>[k,i.validity.valid?Number(i.value):0]));
            const text=[];
            if(!model.cuts.length)text.push("Немає придатних операцій обробки для моделювання.");
            if(!el("diam").validity.valid||!el("length").validity.valid||!(diameter>0&&length>0)) {
                image=null;
                ctx.clearRect(0,0,canvas.width,canvas.height);
                el("status").textContent="Вкажіть додатні діаметр і довжину заготовки.";
                return;
            }
            image=stock(model,end,diameter,length,drills);
            const mode=el("mode").value;
            const start=mode==="line"?end:mode==="operation"?model.ranges.find(r=>r.end===end)?.start??0:0;
            paths=model.moves.filter(m=>m.i>=start&&m.i<=end);
            text.push(...image.diag,...model.warnings.filter(w=>w.i<=end).map(w=>w.text));
            el("status").replaceChildren(...[...new Set(text)].map(s=>{const p=document.createElement("p");p.textContent=s;return p;}));
            el("prev").disabled=el("step").selectedIndex<=0;
            el("next").disabled=el("step").selectedIndex>=el("step").length-1;
            queue();
        }
        function selectMode() {
            const mode=el("mode").value;
            el("selectLabel").hidden=el("nav").hidden=mode==="all";
            const options=mode==="operation"?model.ranges.map(r=>[r.end,r.name]):
                mode==="line"?model.rows.filter(r=>r.text.trim()!==";").map(r=>[r.i,(r.i+1)+": "+r.text]):[];
            if(!options.length)options.push([0,"Початок програми"]);
            el("step").replaceChildren(...options.map(([i,t])=>new Option(t,i)));
            el("step").selectedIndex=0;
            rebuild();
        }
        el("mode").addEventListener("change",selectMode);
        el("step").addEventListener("change",rebuild);
        for(const [k,d] of [["prev",-1],["next",1]])el(k).addEventListener("click",()=>{el("step").selectedIndex+=d;rebuild();});
        for(const k of ["diam","length"])el(k).addEventListener("input",rebuild);
        el("paths").addEventListener("change",e=>{view.paths=e.target.checked;queue();});
        el("zoom").addEventListener("input",e=>{view.zoom=+e.target.value;queue();});
        el("reset").addEventListener("click",()=>{Object.assign(view,initial,{paths:el("paths").checked});el("zoom").value=1;queue();});
        el("front").addEventListener("click",()=>{view.yaw=-Math.PI/2;view.pitch=0;queue();});
        let drag=null;
        canvas.addEventListener("pointerdown",e=>{if(drag||e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);});
        canvas.addEventListener("pointermove",e=>{
            if(!drag||drag.id!==e.pointerId)return;
            view.yaw=(view.yaw+(e.clientX-drag.x)*.013)%TAU;
            view.pitch=clamp(view.pitch+(e.clientY-drag.y)*.011,-1.49,1.49);
            drag.x=e.clientX;drag.y=e.clientY;queue();
        });
        for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,e=>{if(drag&&drag.id===e.pointerId)drag=null;});
        canvas.addEventListener("wheel",e=>{e.preventDefault();view.zoom=clamp(view.zoom*Math.exp(-e.deltaY*.001),.5,2.5);el("zoom").value=view.zoom;queue();},{passive:false});
        const observer=new ResizeObserver(queue);
        observer.observe(canvas);
        // Re-generating or leaving the generator replaces its result panel.
        const cleanup=new MutationObserver(()=>{
            if(!panel.isConnected){observer.disconnect();cleanup.disconnect();cancelAnimationFrame(frame);}
        });
        cleanup.observe(panel.closest("#content"),{childList:true,subtree:true});
        selectMode();
    }
    const api={arcPoints,compile,infer,stock,mount};
    if(typeof module==="object"&&module.exports)module.exports=api;
    else root.FanucSim=api;
})(globalThis);
