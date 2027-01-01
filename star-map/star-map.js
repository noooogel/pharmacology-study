(()=>{'use strict';
const D=window.STAR_DATA,SY=window.STAR_SYLLABUS,L=SY.layouts,all=D.edges,nodes=new Map(D.nodes.map(n=>[n.id,n])),$=id=>document.getElementById(id),svg=$('graph'),NS='http://www.w3.org/2000/svg';
const types={drug:'药物',drug_class:'药物类别',condition:'疾病 / 情境',symptom:'症状',pathogen:'病原体'};
const colors={drug:'#69d9e6',drug_class:'#a2e2f0',condition:'#f6c677',symptom:'#f29eb0',pathogen:'#7de1a9'};
const presets=['condition:organophosphate-poisoning','symptom:dyspnea','condition:hypokalemia','drug:warfarin','condition:local-anesthetic-systemic-toxicity','drug:digoxin'];
let mode='all',filter='all',focus=null,selected=null,chapter=null,layout,positions,edges=[],visibleNodes=[],adj=new Map(),degree=new Map(),nodeEls=new Map(),edgeEls=new Map(),moduleEls=new Map(),view={x:0,y:0,k:1},fitK=1,width=800,height=600,searchSeq=[],frame=0,pointers=new Map(),gesture=null,world=null;
const make=(t,a={},v)=>{const e=document.createElementNS(NS,t);for(const [k,x] of Object.entries(a))e.setAttribute(k,x);if(v!=null)e.textContent=v;return e};
const html=(t,v,c)=>{let a=document.createElement(t);if(v!=null)a.textContent=v;if(c)a.className=c;return a};
const name=i=>nodes.get(i)?.name||i,isExt=e=>!['textbook-verified','courseware-verified'].includes(e.source_status),current=e=>!!e.current_evidence?.length;
const inChapter=(e,c)=>e.chapter===c||(e.related_chapters||[]).includes(c);
const selectedEdges=()=>focus?edges.filter(e=>e.from===focus||e.to===focus):chapter?edges.filter(e=>inChapter(e,chapter)):[];
const activeNodes=()=>new Set(focus?[focus,...(adj.get(focus)||[])]:chapter?selectedEdges().flatMap(e=>[e.from,e.to]):[]);
const chapterTitle=c=>c+' '+(SY.chapters[c]?.title||'');
function currentRows(){return selectedEdges().sort((a,b)=>Number(b.exam_first_line)-Number(a.exam_first_line)||Number(b.exam_rescue)-Number(a.exam_rescue)||Number(current(b))-Number(current(a)))}
function setMode(m){if(m===mode)return;mode=m;focus=null;selected=null;chapter=null;filter='all';$('filter').value='all';$('query').value='';$('results').hidden=true;build();fit();renderDetails();renderList();renderStarter();renderStatus()}
function setFocus(id,center=false){if(!adj.has(id))return;focus=id;chapter=null;$('chapterFilter').value='all';selected=null;$('query').value='';$('results').hidden=true;highlight();if(center)focusView();renderDetails();renderList();renderStatus()}
function clearFocus(){focus=null;selected=null;chapter=null;$('chapterFilter').value='all';highlight();renderDetails();renderList();renderStatus()}
function selectEdge(e){if(!chapter&&(!focus||e.from!==focus&&e.to!==focus))focus=e.from;selected=e.id;highlight();renderDetails();renderList();renderStatus()}
function setChapter(c){focus=null;selected=null;chapter=c==='all'?null:c;$('chapterFilter').value=c;highlight();renderDetails();renderList();renderStatus()}
function renderChapterOptions(){const select=$('chapterFilter');select.replaceChildren();const a=html('option','所有大纲章节');a.value='all';select.append(a);const counts=new Map();for(const e of edges)for(const c of new Set([e.chapter,...(e.related_chapters||[])]))counts.set(c,(counts.get(c)||0)+1);for(const c of Object.keys(SY.chapters).sort()){let n=counts.get(c)||0,o=html('option',chapterTitle(c)+' · '+(n?n+' 条':'暂无精选关系'));o.value=c;o.disabled=!n;select.append(o)}select.value=chapter||'all'}
function renderStatus(){
 for(const m of ['all','disease','drug'])$(m+'Btn').setAttribute('aria-pressed',String(mode===m));
 $('centerTitle').textContent=focus?name(focus):chapter?chapterTitle(chapter):{all:'全网概览',disease:'药物—疾病网络',drug:'药物—药物网络'}[mode];
 $('networkCount').textContent=visibleNodes.length+' 节点 / '+edges.length+' 关系';$('mapFocus').textContent=focus?name(focus):chapter?chapterTitle(chapter):'全网';
 $('mapState').textContent=focus?adj.get(focus).size+' 个关联节点 · '+selectedEdges().length+' 条连线高亮':chapter?activeNodes().size+' 个相关节点 · '+selectedEdges().length+' 条本章证据连线':'点击任意节点或章节点亮关联；空白处恢复';
 $('clear').disabled=!focus&&!chapter;$('focusView').disabled=!focus&&!chapter;
}
function build(){
 layout=L[mode];positions=layout.positions;
 edges=all.filter(e=>(mode==='all'||e.mode===mode)&&(filter==='all'||filter==='master'&&e.syllabus.level==='掌握'||filter==='first'&&e.exam_first_line||filter==='rescue'&&e.exam_rescue));
 adj=new Map();degree=new Map();for(const e of edges){for(const [a,b] of [[e.from,e.to],[e.to,e.from]]){if(!adj.has(a))adj.set(a,new Set());adj.get(a).add(b)}}
 visibleNodes=Array.from(adj.keys()).filter(i=>positions[i]);for(const i of visibleNodes)degree.set(i,adj.get(i).size);
 if(focus&&!adj.has(focus)){focus=null;selected=null}
 nodeEls.clear();edgeEls.clear();moduleEls.clear();svg.replaceChildren();renderChapterOptions();
 const defs=make('defs'),marker=make('marker',{id:'litArrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto',markerUnits:'strokeWidth'});marker.append(make('path',{d:'M0 0 L10 5 L0 10 z',fill:'#9deef1'}));defs.append(marker);svg.append(defs);
 world=make('g');const moduleLayer=make('g');world.append(moduleLayer);
 for(const group of layout.groups){const g=make('g',{class:'module-unit','data-chapter':group.chapter,role:'button',tabindex:'0','aria-label':'第'+chapterTitle(group.chapter)+'章模块，'+group.edges+'条关联'});
 const b=make('rect',{x:group.x,y:group.y,width:group.w,height:group.h,rx:6,class:'module-box'});
 const label=make('text',{x:group.x+10,y:group.y+24,class:'module-title'},chapterTitle(group.chapter));
 g.append(b,label,make('title',{},chapterTitle(group.chapter)+' · '+group.edges+'条课程关系 · '+group.nodes+'主要归属节点'));
 g.addEventListener('click',ev=>{if(suppressClick)return;ev.stopPropagation();setChapter(group.chapter)});g.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();setChapter(group.chapter)}});moduleLayer.append(g);moduleEls.set(group.chapter,{g,label,group});
 }
 const linkLayer=make('g'),labelLayer=make('g',{'pointer-events':'none'}),nodeLayer=make('g');world.append(linkLayer,labelLayer,nodeLayer);svg.append(world);
 const pairs=new Map();for (const e of edges){let k=[e.from,e.to].sort().join('|');if(!pairs.has(k))pairs.set(k,[]);pairs.get(k).push(e)}
 for(const e of edges){
  const a=positions[e.from],b=positions[e.to];if(!a||!b)continue;
  const dist=Math.max(1,Math.hypot(b[0]-a[0],b[1]-a[1]));const pair=pairs.get([e.from,e.to].sort().join('|')),p=pair.findIndex(v=>v.id===e.id),offset=(p-(pair.length-1)/2)*22;
  const dx=(b[0]-a[0])/dist,dy=(b[1]-a[1])/dist;
  const bend=[(a[0]+b[0])/2-dy*offset,(a[1]+b[1])/2+dx*offset];
  const d='M '+a.join(' ')+' Q '+bend.join(' ')+' '+b.join(' ');
  const g=make('g',{class:'map-link'+(isExt(e)?' external':'')+(e.exam_first_line?' first':''),'data-edge':e.id,role:'button','aria-label':name(e.from)+'，'+e.label+'，'+name(e.to)});
  let line=make('path',{d,class:'link-line'}),hit=make('path',{d,class:'link-hit'}),cap=make('text',{class:'link-caption',x:bend[0],y:bend[1]-(4+Math.abs(offset)*.2)},e.label);
  g.append(line,hit,make('title',{},name(e.from)+' → '+name(e.to)+'：'+e.label));linkLayer.append(g);labelLayer.append(cap);cap.style.display='none';
  g.addEventListener('click',ev=>{if(suppressClick)return;ev.stopPropagation();selectEdge(e)});
  g.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();selectEdge(e)}});
  edgeEls.set(e.id,{g,line,cap});
 }
 for(const id of visibleNodes){
  const n=nodes.get(id),p=positions[id],deg=degree.get(id),g=make('g',{class:'map-node','data-node':id,role:'button',tabindex:'0','aria-label':n.name+'，'+types[n.type]+'，'+deg+'个关联节点',transform:'translate('+p.join(' ')+')'});
  const base=7+Math.min(12,Math.sqrt(deg)*2.5),color=colors[n.type]||'#a9c4d0';
  const core=make('circle',{r:base,class:'dot-core',fill:color,stroke:n.type==='drug_class'?'#c9f1ff':color}),halo=make('circle',{r:base+5,class:'dot-halo'}),hit=make('circle',{r:base+8,class:'hit'}),label=make('text',{class:'node-caption',x:base+5,y:4},n.name);
  g.append(halo,core,hit,label,make('title',{},n.name+' · '+types[n.type]+' · '+deg+'关联'));
  nodeLayer.append(g);nodeEls.set(id,{g,base,core,halo,hit,label});
  g.addEventListener('click',ev=>{if(suppressClick)return;ev.stopPropagation();setFocus(id)});
  g.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();setFocus(id)}});
 }
 highlight();updateTransform();
}
function highlight(){
 const active=activeNodes();const has=!!(focus||chapter);
 for(const [c,o] of moduleEls){o.g.classList.toggle('active',c===chapter||!!focus&&layout.membership[focus]?.includes(c));o.g.classList.toggle('dim',has&&!(c===chapter||!!focus&&layout.membership[focus]?.includes(c)))}
 for(const [id,o] of nodeEls){o.g.classList.toggle('dim',has&&!active.has(id));o.g.classList.toggle('active',id===focus);o.g.classList.toggle('neighbor',has&&active.has(id));o.g.setAttribute('aria-pressed',String(id===focus))}
 for(const e of edges){const o=edgeEls.get(e.id);if(!o)continue;const lit=focus?(e.from===focus||e.to===focus):chapter?inChapter(e,chapter):false;o.g.classList.toggle('dim',has&&!lit);o.g.classList.toggle('lit',lit);o.g.classList.toggle('selected',selected===e.id);o.g.setAttribute('tabindex',lit?'0':'-1');o.g.style.pointerEvents=has&&!lit?'none':'';if(lit&&e.directionality==='directed')o.line.setAttribute('marker-end','url(#litArrow)');else o.line.removeAttribute('marker-end')}
 drawLabels();
}
function drawLabels(){
 const k=view.k||1,zoom=k/Math.max(.01,fitK);
 const ordered=[...visibleNodes].sort((a,b)=>Number(b===focus)-Number(a===focus)||degree.get(b)-degree.get(a));
 const top=new Set(ordered.slice(0,Math.max(5,Math.min(15,Math.floor(width/100)))));
 const active=activeNodes();const placed=[];const intersects=(a,b)=>a.x<b.x+b.w+4&&a.x+a.w+4>b.x&&a.y<b.y+b.h+3&&a.y+a.h+3>b.y;
 for(const id of ordered){
   const o=nodeEls.get(id);if(!o)continue;
   const wanted=!focus&&!chapter?(zoom>3.3||top.has(id)):(active.has(id)||zoom>5.5);
   const r=Math.max(o.base,2.9/k);o.core.setAttribute('r',r);o.halo.setAttribute('r',r+4/k);o.hit.setAttribute('r',Math.max(r+2/k,6/k));
   o.label.style.display=wanted?'':'none';if(!wanted)continue;
   const f=id===focus?14:12,p=positions[id],sx=p[0]*k+view.x,sy=p[1]*k+view.y,rad=r*k+4;
   const tw=Array.from(name(id)).reduce((sum,c)=>sum+(c.charCodeAt(0)>255?f:f*.60),0),th=f+3;
   const candidates=[[rad,4],[-rad-tw,4],[-tw/2,-rad],[-tw/2,rad+f], [rad,-rad],[-rad-tw,-rad],[rad,rad+f],[-rad-tw,rad+f],[rad+12,-rad-12],[-rad-tw-12,rad+f+12]];
   let chosen=null;
   for(const [dx,dy] of candidates){const b={x:sx+dx,y:sy+dy-f,w:tw,h:th};if(b.x>=2&&b.y>=2&&b.x+b.w<=width-2&&b.y+b.h<=height-2&&!placed.some(v=>intersects(v,b))){chosen={dx,dy,b};break}}
   if(!chosen){o.label.style.display='none';continue}
   placed.push(chosen.b);o.label.setAttribute('font-size',f/k);o.label.setAttribute('x',chosen.dx/k);o.label.setAttribute('y',chosen.dy/k);
 }
 for(const [c,o] of moduleEls){const f=Math.max(10,Math.min(13,24*k));o.label.setAttribute('font-size',f/k);o.label.setAttribute('x',o.group.x+7/k);o.label.setAttribute('y',o.group.y+f/k+4/k);let str=chapterTitle(c),max=Math.max(4,Math.floor((o.group.w*k-16)/f));o.label.textContent=str.length>max?str.slice(0,max-1)+'…':str;}
 for(const e of edges){const o=edgeEls.get(e.id);if(!o)continue;const lit=focus?(e.from===focus||e.to===focus):chapter?inChapter(e,chapter):false;
  o.cap.style.display=selected===e.id||lit&&zoom>2.6?'':'none';o.cap.setAttribute('font-size',12/k);
  const max=zoom>3.7?26:16;o.cap.textContent=e.label.length>max?e.label.slice(0,max-1)+'…':e.label;
 }
}
function updateTransform(){
 if(frame)return;frame=requestAnimationFrame(()=>{frame=0;if(!world)return;world.setAttribute('transform','translate('+view.x+' '+view.y+') scale('+view.k+')');$('scaleText').textContent=Math.round(view.k/fitK*100)+'%';drawLabels()})
}
function size(){const r=svg.getBoundingClientRect();width=Math.max(300,r.width);height=Math.max(300,r.height);svg.setAttribute('viewBox','0 0 '+width+' '+height)}
function bounds(ids){const a=ids.map(i=>positions[i]).filter(Boolean);if(!a.length)return [0,0,layout.width,layout.height];return [Math.min(...a.map(v=>v[0])),Math.min(...a.map(v=>v[1])),Math.max(...a.map(v=>v[0])),Math.max(...a.map(v=>v[1]))]}
function centerBounds(ids,margin,cap=Infinity){const b=bounds(ids),k=Math.min((width-2*margin)/Math.max(110,b[2]-b[0]),(height-2*margin)/Math.max(110,b[3]-b[1]),cap);view={k:Math.max(.02,k),x:width/2-(b[0]+b[2])/2*k,y:height/2-(b[1]+b[3])/2*k};updateTransform()}
function fit(){size();const gs=layout.groups,ww=Math.max(...gs.map(g=>g.x+g.w)),hh=Math.max(...gs.map(g=>g.y+g.h)),margin=Math.min(65,Math.max(18,width*.03)),k=Math.min((width-2*margin)/ww,(height-2*margin)/hh);view={k,x:(width-ww*k)/2,y:(height-hh*k)/2};fitK=k;updateTransform()}
function focusView(){if(!focus&&!chapter)return;centerBounds(Array.from(activeNodes()),Math.min(90,Math.max(38,width*.09)),fitK*7);updateTransform()}
function zoom(f,x=width/2,y=height/2){const k=Math.min(fitK*15,Math.max(fitK*.45,view.k*f)),wx=(x-view.x)/view.k,wy=(y-view.y)/view.k;view.k=k;view.x=x-wx*k;view.y=y-wy*k;updateTransform()}
let suppressClick=false;
function pt(ev){let r=svg.getBoundingClientRect();return {x:ev.clientX-r.left,y:ev.clientY-r.top}}
svg.addEventListener('wheel',e=>{e.preventDefault();let p=pt(e);zoom(Math.exp(-e.deltaY*.0015),p.x,p.y)},{passive:false});
svg.addEventListener('pointerdown',e=>{if(e.button!==0&&e.pointerType==='mouse')return;const p=pt(e);pointers.set(e.pointerId,p);if(pointers.size===1){gesture={last:p,start:p,moved:false};suppressClick=false}else if(pointers.size===2){let [a,b]=Array.from(pointers.values());gesture={pinch:Math.hypot(a.x-b.x,a.y-b.y),moved:true};suppressClick=true} });
svg.addEventListener('pointermove',e=>{if(!pointers.has(e.pointerId))return;const p=pt(e);pointers.set(e.pointerId,p);if(pointers.size===2){
 let [a,b]=Array.from(pointers.values()),dist=Math.hypot(a.x-b.x,a.y-b.y);if(gesture.pinch>0)zoom(dist/gesture.pinch,(a.x+b.x)/2,(a.y+b.y)/2);gesture.pinch=dist;gesture.moved=true;suppressClick=true;
 }else if(gesture?.last){const dx=p.x-gesture.last.x,dy=p.y-gesture.last.y;if(gesture.moved||Math.hypot(p.x-gesture.start.x,p.y-gesture.start.y)>5){gesture.moved=true;suppressClick=true;svg.classList.add('panning');view.x+=dx;view.y+=dy;updateTransform()}gesture.last=p}});
function release(e){pointers.delete(e.pointerId);if(pointers.size===1){const p=Array.from(pointers.values())[0];gesture={start:p,last:p,moved:true}}else if(!pointers.size){gesture=null;svg.classList.remove('panning');setTimeout(()=>suppressClick=false,0)}}
window.addEventListener('pointerup',release);window.addEventListener('pointercancel',release);
svg.addEventListener('click',e=>{if(!suppressClick&&!e.target.closest('.map-node,.map-link,.module-unit'))clearFocus()});
$('plus').onclick=()=>zoom(1.35);$('minus').onclick=()=>zoom(1/1.35);$('fit').onclick=fit;$('clear').onclick=clearFocus;$('focusView').onclick=focusView;
function sourceTitle(a,t){a.append(html('h3',t))}
function renderDetails(){
 const root=$('details');root.replaceChildren();const e=edges.find(x=>x.id===selected);
 if(!focus&&!chapter){root.append(html('div','全网视图','detail-title'),html('p','点击任意药物、疾病、症状或病原体。相关节点和连线保持亮色，其他位置保持不变并变暗。','tip'));
 const box=html('div',null,'overview-card');for(const [label,num] of [['当前网络节点',visibleNodes.length],['药病关系',edges.filter(x=>x.mode==='disease').length],['药药关系',edges.filter(x=>x.mode==='drug').length],['首选 / 一线',edges.filter(x=>x.exam_first_line).length]]){let a=html('div');a.append(html('strong',String(num)),html('span',label));box.append(a)}root.append(box);return}
 if(!e){if(chapter){root.append(html('div',chapterTitle(chapter),'detail-title'),html('p',activeNodes().size+' 个相关节点 · '+selectedEdges().length+' 条本章依据关系','muted'),html('p','所有跨章端点都仍在原位置。点击节点可点亮全部直接关系。'));return}
 root.append(html('div',name(focus),'detail-title'),html('p',types[nodes.get(focus).type]+' · '+adj.get(focus).size+' 个关联节点 · '+selectedEdges().length+' 条关系','muted'),html('p','点击高亮连线或下方关系查看完整依据。'));const box=html('div',null,'chapter-members');for(const c of layout.membership[focus]||[]){const b=html('button',chapterTitle(c));b.onclick=()=>setChapter(c);box.append(b)}root.append(box);return}
 root.append(html('div',name(e.from)+(e.directionality==='directed'?' → ':' ↔ ')+name(e.to),'detail-title'),html('div',e.label,'detail-edge'));
 root.append(html('span',e.source_status==='courseware-verified'?'老师课件已核对':isExt(e)?'教材机制 + 临床补充':'教材已核对',isExt(e)?'tag warning':'tag'),html('span',current(e)?'附现行权威注释':'仅课程层／待临床核证',current(e)?'tag':'tag warning'),html('span','大纲 '+e.syllabus.level,'tag'));
 if(e.route?.value?.length){sourceTitle(root,'给药途径');root.append(html('p',e.route.value.join('、')),html('p',e.route.source||'','muted'))}
 if(e.first_line_audit){const a=e.first_line_audit,kinds={explicit_first:'教材明确首选（限条件）',explicit_first_line:'教材明确一线',explicit_first_class:'教材明确类内/方案首选',syllabus_first_line:'学校大纲：一线类别',explicit_specific:'教材特效（不等于普适首选）',qualified:'教材有条件用途',main_choice:'教材主要选用 / 尤其有效',explicit_not_first:'教材非首选',class_first_representative:'类内首选的代表药'};sourceTitle(root,'考试定位');root.append(html('span',kinds[a.kind]||'教材应用',e.exam_first_line?'tag first-line':'tag'),html('p',a.summary),html('p','原页复核：印刷 P'+a.printed_page,'muted'))}else if(e.first_line?.current===true){sourceTitle(root,'现行证据地位');root.append(html('p','已有现行资料支持；不代表教材明确首选。'))}
 sourceTitle(root,'适用条件 / 限制');root.append(html('p',e.condition||'以教材场景为限。'));sourceTitle(root,'课程依据');
 for(const v of e.evidence){const label=v.kind==='courseware'?'老师课件第'+v.teacher_chapter+'章 · PDF物理页 P'+v.pdf_page:v.book+' · 书本第'+v.book_chapter+'章 · 印刷 P'+v.printed_page+' / PDF P'+v.pdf_page;root.append(html('p',v.summary),html('div',label,'source'))}if(e.courseware_first_line){const v=e.courseware_first_line;sourceTitle(root,'课堂首选（考试题干限定）');root.append(html('span','非通用临床处方','tag'),html('p',v.summary),html('div','老师课件第'+v.teacher_chapter+'章 · PDF物理页 P'+v.pdf_page,'source'))}
 root.append(html('p','课程第 '+e.chapter+' 章｜大纲 P'+e.syllabus.page+' · '+e.syllabus.topic,'muted'));
 if(current(e)){sourceTitle(root,'现行资料（独立于教材）');for(const v of e.current_evidence){const a=html('a',v.title);a.href=v.url;a.target='_blank';a.rel='noopener noreferrer';root.append(a,html('p',v.summary),html('p',v.section+' · 核对 '+v.checked_date,'muted'))}}
 if(e.current_note)root.append(html('p',e.current_note));const loc=SY.locators[e.id];if(loc){const box=html('div',null,'chapter-jump');const labels={'exact-item':'查看对应知识点','related-item':'查看相关知识点','section':'查看相关小节','chapter':'进入对应章节'};const a=html('a',labels[loc.kind]||labels.chapter,'jump-link');a.href='../?from=star&edge='+encodeURIComponent(e.id)+'#'+loc.target_id;box.append(html('b','总站知识点定位'),html('p',chapterTitle(loc.chapter)+(loc.section_title?' · '+loc.section_title:'')),html('p',loc.kind==='chapter'?'当前正文仅能定位到章节':loc.title),a,html('small',(loc.teacher_pdf_page?'老师课件第'+loc.teacher_chapter+'章 P'+loc.teacher_pdf_page+'；':'教材 P'+loc.page+'；')+(loc.kind==='exact-item'?'已核对关联知识点。':loc.kind==='related-item'?'相关教材知识点，具体关系及限定以本页证据为准。':loc.kind==='section'?'教材页码匹配至小节。':'本章暂无更精确对应，避免错误跳转。')));root.append(box);}const box=html('div',null,'focusnav');for(const id of [e.from,e.to].filter(i=>i!==focus)){const b=html('button','点亮 '+name(id));b.onclick=()=>setFocus(id);box.append(b)}root.append(box);
}
function renderList(){const wrap=$('relationships');wrap.replaceChildren();for(const e of currentRows()){let id=e.from===focus?e.to:e.from,b=html('button');b.setAttribute('aria-pressed',String(selected===e.id));b.append(html('span',chapter?name(e.from)+' → '+name(e.to):(e.directionality==='symmetric'?'↔':e.from===focus?'→':'←')+' '+name(id),'relation-name'),html('span',e.label+(e.route?.value?.length?' · '+e.route.value[0]:''),(e.exam_first_line?'relation-meta first-line':'relation-meta')));b.onclick=()=>selectEdge(e);wrap.append(b)}}
function renderStarter(){const root=$('starter');root.replaceChildren();for(const id of presets.filter(i=>adj.has(i))){const b=html('button',name(id));b.onclick=()=>setFocus(id,true);root.append(b)}}
for(const m of ['all','disease','drug'])$(m+'Btn').onclick=()=>setMode(m);
$('filter').onchange=()=>{filter=$('filter').value;focus=null;selected=null;chapter=null;build();fit();renderStarter();renderDetails();renderList();renderStatus()};
$('chapterFilter').onchange=()=>setChapter($('chapterFilter').value);
$('query').addEventListener('input',()=>{let q=$('query').value.trim().toLowerCase(),r=$('results');r.replaceChildren();if(!q){r.hidden=true;searchSeq=[];return}
 searchSeq=visibleNodes.filter(id=>name(id).toLowerCase().includes(q)||id.toLowerCase().includes(q)).sort((a,b)=>Number(name(b)===q)-Number(name(a)===q)||degree.get(b)-degree.get(a)).slice(0,20);
 if(!searchSeq.length){let p=html('p','当前网络与筛选下找不到该节点。','muted');p.style.padding='0 12px';r.append(p)}else for(const id of searchSeq){let b=html('button',name(id)+' · '+types[nodes.get(id).type]);b.onclick=()=>setFocus(id,true);r.append(b)}r.hidden=false});
$('query').addEventListener('keydown',e=>{if(e.key==='Enter'&&searchSeq.length){e.preventDefault();setFocus(searchSeq[0],true)}if(e.key==='Escape')$('results').hidden=true});
document.addEventListener('click',e=>{if(!e.target.closest('.searchbox'))$('results').hidden=true});
let initialized=false;new ResizeObserver(()=>{const w=svg.getBoundingClientRect().width,h=svg.getBoundingClientRect().height;if(Math.abs(w-width)>2||Math.abs(h-height)>2)fit()}).observe(svg);
size();build();fit();renderStarter();renderStatus();renderDetails();renderList();initialized=true;
const edgeParam=new URLSearchParams(location.hash.slice(1)).get('edge');
const resume=edges.find(e=>e.id===edgeParam);
if(resume){setFocus(resume.from,true);selectEdge(resume);}

})();
