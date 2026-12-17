/* Interactive taxonomy. All counts are fixed V6 counts, independent of the current view. */
(() => {
  'use strict';
  const data = window.TAXONOMY_DATA;
  if (!data || !data.tree) { document.getElementById('tree-canvas').textContent = '分类数据加载失败，请刷新页面。'; return; }
  const $ = (id) => document.getElementById(id);
  const palette = {recognition:'#315ba3',extraction:'#217d80',completion:'#7a63aa',generation:'#a66b35',root:'#294a78'};
  const kindNames = {root:'研究范围',task:'子任务',primary:'一级技术路线',secondary:'二级技术路线'};
  const index = new Map(), parents = new Map();
  function collect(node,parent=null) {index.set(node.id,node);if(parent)parents.set(node.id,parent.id);node.children.forEach(n=>collect(n,node));}
  collect(data.tree);
  const allNodes = [...index.values()];
  const primaryCount = allNodes.filter(n=>n.kind==='primary').length;
  const secondaryCount = allNodes.filter(n=>n.kind==='secondary').length;
  const taskRecordCount = data.tree.children.reduce((sum,n)=>sum+n.count,0);
  $('unique-count').textContent=data.tree.count;
  $('task-count').textContent=data.tree.children.length;
  $('primary-count').textContent=primaryCount;
  $('secondary-count').textContent=secondaryCount;
  $('selected-count').textContent=`${data.tree.count}篇`;
  data.tree.children.forEach(n=>{
    const count=document.querySelector(`.task-tab[data-task="${n.id}"] span`);
    if(count)count.textContent=n.count;
  });
  const expanded = new Set(['root','recognition']);
  let filter = 'all', query = '', selected = data.tree, zoom = 1, visible = [], positions = new Map(), geometry = {width:1100,height:650}, firstRender = true;
  let beforeDrawerFocus = null, hoverId = null, mobileLayout = window.innerWidth < 700;
  const xs = [30,330,670,1150], widths = [220,250,395,340];
  // Keep all four columns in the canvas, including currently collapsed levels.
  const desktopWidth = xs[3]+widths[3]+34;
  const viewport=$('tree-viewport'), canvas=$('tree-canvas'), tooltip=$('node-tooltip');
  const escapeHTML = (s) => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const color = n => palette[n.task] || palette.root;
  const shownBasis = n => n.children.length && (expanded.has(n.id) || query) ? n.basis : '';
  function basisDescription(node) {
    if(node.basis)return {label:'分类依据',text:node.basis};
    const parent=index.get(parents.get(node.id));
    return parent?.basis ? {label:`所属分类依据（${parent.name}）`,text:parent.basis} : null;
  }
  function nodeContent(button,node) {
    const heading=document.createElement('span');heading.className='node-heading';
    const title=document.createElement('span');title.className='node-name';title.textContent=node.name;
    const count=document.createElement('span');count.className='node-count';count.textContent=`${node.count}篇`;
    heading.append(title,count);
    if(node.children.length){const toggle=document.createElement('span');toggle.className='node-toggle';toggle.setAttribute('aria-hidden','true');toggle.textContent=expanded.has(node.id)||query?'−':'+';heading.append(toggle);}
    button.append(heading);
    const text=shownBasis(node);
    if(text){const basis=document.createElement('span');basis.className='node-basis';basis.textContent='分类依据：'+text;button.append(basis);}
  }
  function nodeHeight(node,depth,width) {
    const probe=document.createElement('button');probe.className=`tree-node level-${depth} sizing-node`;
    probe.style.width=`${width}px`;probe.setAttribute('aria-hidden','true');probe.tabIndex=-1;
    nodeContent(probe,node);canvas.append(probe);const height=probe.offsetHeight;probe.remove();return height;
  }
  function matches(n) {const alias=n.name.includes('LLM')?' 大语言模型 大模型 提示':'';return (n.name+' '+n.id+alias).toLocaleLowerCase().includes(query);}
  function prune(node) {
    if(node.kind==='task' && filter!=='all' && node.id!==filter)return null;
    const children=node.children.map(prune).filter(Boolean);
    if(query && node.id!=='root' && !matches(node) && !children.length)return null;
    // A matching parent reveals its complete children, with counts still taken from V6.
    return {...node,children:query && matches(node)?node.children:children};
  }
  function model() {
    const root=prune(data.tree);
    if(query && !root.children.length && !matches(root))return null;
    return root;
  }
  function layout(root) {
    visible=[];positions=new Map();let maxDepth=0;
    mobileLayout=window.innerWidth<700;
    if(mobileLayout){
      let cursor=62;const available=Math.max(245,viewport.clientWidth);
      function stack(node,depth){
        const children=(expanded.has(node.id)||query)?node.children:[],x=16+depth*15,w=available-x-18;
        const height=nodeHeight(node,depth,w);
        visible.push(node);maxDepth=Math.max(depth,maxDepth);
        positions.set(node.id,{x,y:cursor,width:w,height,center:cursor+height/2,depth,shownChildren:children});
        cursor+=height+18;children.forEach(n=>stack(n,depth+1));
      }
      stack(root,0);geometry={width:available,height:Math.max(410,cursor+22),maxDepth};return;
    }
    function measure(node,depth) {
      const children=(expanded.has(node.id)||query)?node.children:[];
      visible.push(node);maxDepth=Math.max(depth,maxDepth);
      const height=nodeHeight(node,depth,widths[depth]);
      const childrenHeight=children.reduce((sum,n)=>sum+measure(n,depth+1),0)+Math.max(0,children.length-1)*20;
      const span=Math.max(height,childrenHeight);
      positions.set(node.id,{x:xs[depth],width:widths[depth],height,depth,shownChildren:children,span,childrenHeight});return span;
    }
    function place(node,top) {
      const p=positions.get(node.id);p.center=top+p.span/2;p.y=p.center-p.height/2;
      let childTop=top+(p.span-p.childrenHeight)/2;
      p.shownChildren.forEach(n=>{place(n,childTop);childTop+=positions.get(n.id).span+20;});
    }
    const span=measure(root,0);place(root,62);
    geometry={width:desktopWidth,height:Math.max(410,span+96),maxDepth};
  }
  function render(focusId) {
    const prior=document.activeElement?.dataset?.nodeId;
    hideTooltip();canvas.replaceChildren();
    const root=model();$('empty-state').hidden=!!root;
    if(!root){geometry.height=480;canvas.style.width=`${geometry.width}px`;canvas.style.height='480px';visible=[];applyZoom();return;}
    layout(root);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.classList.add('tree-links');svg.setAttribute('width',geometry.width);svg.setAttribute('height',geometry.height);svg.setAttribute('aria-hidden','true');
    for(const node of visible){const p=positions.get(node.id);for(const child of p.shownChildren){const q=positions.get(child.id),x1=p.x+p.width,x2=q.x,middle=(x1+x2)/2;
      const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',mobileLayout?`M ${p.x+7} ${p.y+p.height} V ${q.center-9} Q ${p.x+7} ${q.center} ${q.x} ${q.center}`:`M ${x1} ${p.center} C ${middle} ${p.center}, ${middle} ${q.center}, ${x2} ${q.center}`);path.setAttribute('stroke',color(child));path.classList.add('tree-link');path.dataset.child=child.id;svg.append(path);
    }}
    canvas.append(svg);
    for(const node of visible){
      const p=positions.get(node.id),button=document.createElement('button');
      button.type='button';button.className=`tree-node level-${p.depth}${selected.id===node.id?' selected':''}${query&&matches(node)?' search-match':''}`;
      button.dataset.nodeId=node.id;button.setAttribute('role','treeitem');button.setAttribute('aria-level',p.depth+1);button.setAttribute('aria-label',`${node.name}，${node.count}篇文献`);
      if(node.children.length)button.setAttribute('aria-expanded',String(expanded.has(node.id)||!!query));
      button.style.cssText=`left:${p.x}px;top:${p.y}px;width:${p.width}px;height:${p.height}px;--branch:${color(node)}`;
      nodeContent(button,node);
      button.addEventListener('click',()=>activate(node));
      button.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')showTooltip(node,e.clientX,e.clientY);});
      button.addEventListener('pointermove',e=>{if(hoverId===node.id)positionTooltip(e.clientX,e.clientY);});
      button.addEventListener('pointerleave',hideTooltip);
      button.addEventListener('focus',()=>{if(button.matches(':focus-visible')){const r=button.getBoundingClientRect();showTooltip(node,r.right,r.top);}});
      button.addEventListener('blur',hideTooltip);
      canvas.append(button);
    }
    canvas.style.width=`${geometry.width}px`;canvas.style.height=`${geometry.height}px`;
    if(firstRender){fitView();firstRender=false;}else applyZoom();
    const id=focusId||prior;if(id){const next=[...canvas.querySelectorAll('[data-node-id]')].find(n=>n.dataset.nodeId===id);next?.focus({preventScroll:true});}
    $('live-announcement').textContent=`当前显示${visible.length}个分类节点。`;
    updateHeading();
  }
  function select(node) {
    selected=index.get(node.id)||node;
    $('selected-name').textContent=selected.name;$('selected-count').textContent=`${selected.count}篇`;
    canvas.querySelectorAll('.selected').forEach(n=>n.classList.remove('selected'));
    const el=[...canvas.querySelectorAll('.tree-node')].find(n=>n.dataset.nodeId===selected.id);el?.classList.add('selected');
  }
  function activate(node) {
    select(node);
    if(node.children.length){if(query){query='';$('search-input').value='';}expanded.has(node.id)?expanded.delete(node.id):expanded.add(node.id);render(node.id);}
    else openDetails(selected);
  }
  function applyZoom() {
    canvas.style.transform=`scale(${zoom})`;
    $('tree-sizer').style.width=`${Math.ceil(geometry.width*zoom)}px`;$('tree-sizer').style.height=`${Math.ceil(geometry.height*zoom)}px`;
    $('zoom-value').value=`${Math.round(zoom*100)}%`;$('zoom-out').disabled=zoom<=0.55;$('zoom-in').disabled=zoom>=1.4;updateHeading();
  }
  function fitView() {zoom=Math.min(1,Math.max(window.innerWidth<700?1:0.8,(viewport.clientWidth-34)/geometry.width));applyZoom();viewport.scrollLeft=0;}
  function changeZoom(delta) {
    const old=zoom;zoom=Math.min(1.4,Math.max(.55,Math.round((zoom+delta)*100)/100));
    const cx=(viewport.scrollLeft+viewport.clientWidth/2)/old,cy=(viewport.scrollTop+viewport.clientHeight/2)/old;
    applyZoom();viewport.scrollLeft=cx*zoom-viewport.clientWidth/2;viewport.scrollTop=cy*zoom-viewport.clientHeight/2;hideTooltip();
  }
  function updateHeading() {
    const offset=Math.max(0,(viewport.clientWidth-geometry.width*zoom)/2)-viewport.scrollLeft;
    document.querySelectorAll('.diagram-heading span').forEach((el,i)=>{el.style.position='absolute';el.style.left=mobileLayout?'16px':`${xs[i]*zoom+offset+2}px`;el.textContent=mobileLayout?'任务与技术路线':['研究范围','子任务','一级路线','二级路线'][i];el.hidden=mobileLayout&&i!==0;});
  }
  function positionTooltip(x,y) {
    const rect=tooltip.getBoundingClientRect(),margin=14;
    let left=x+18,top=y+18;
    if(left+rect.width>window.innerWidth-margin)left=x-rect.width-18;
    if(top+rect.height>window.innerHeight-margin)top=y-rect.height-15;
    tooltip.style.left=`${Math.max(margin,Math.min(left,window.innerWidth-rect.width-margin))}px`;
    tooltip.style.top=`${Math.max(margin,Math.min(top,window.innerHeight-rect.height-margin))}px`;
  }
  function showTooltip(node,x,y) {
    hoverId=node.id;tooltip.hidden=false;tooltip.style.setProperty('--tip-color',color(node));
    const task=index.get(node.task),kicker=node.kind==='root'?'分类体系':`${kindNames[node.kind]}${task&&node.kind!=='task'?' / '+task.name:''}`;
    const basis=basisDescription(node);
    tooltip.innerHTML=`<div class="tooltip-kicker">${escapeHTML(kicker)}</div><h3>${escapeHTML(node.name)}</h3><p>${escapeHTML(node.core)}</p>${basis?`<p class="tooltip-basis"><strong>${escapeHTML(basis.label)}：</strong>${escapeHTML(basis.text)}</p>`:''}<div class="tooltip-footer"><span>${node.count}篇文献支撑</span><span>${node.children.length?(expanded.has(node.id)?'点击收起':'点击展开'):'点击查看文献'}</span></div>`;
    positionTooltip(x,y);
    canvas.querySelectorAll('.tree-link').forEach(p=>{p.classList.toggle('highlight',p.dataset.child===node.id);});
  }
  function hideTooltip(){tooltip.hidden=true;hoverId=null;canvas.querySelectorAll('.tree-link.highlight').forEach(n=>n.classList.remove('highlight'));}
  function openDrawer(title,kicker){
    beforeDrawerFocus=document.activeElement;hideTooltip();$('drawer-title').textContent=title;$('drawer-kicker').textContent=kicker;
    $('drawer-backdrop').hidden=false;$('detail-drawer').hidden=false;document.body.style.overflow='hidden';$('close-drawer').focus();
  }
  function openDetails(node) {
    const content=$('drawer-content');content.replaceChildren();
    const count=document.createElement('span');count.className='drawer-count';count.textContent=`${node.count}篇文献`;
    const core=document.createElement('p');core.className='drawer-core';core.textContent=node.core;content.append(count,core);
    const description=basisDescription(node);
    if(description){const basis=document.createElement('p');basis.className='drawer-core';basis.textContent=description.label+'：'+description.text;content.append(basis);}
    const heading=document.createElement('h3');heading.className='drawer-subtitle';heading.textContent='文献清单 · 按原始编号排列';content.append(heading);
    const list=document.createElement('ol');list.className='paper-list';
    node.papers.forEach(p=>{const li=document.createElement('li'),id=document.createElement('span'),title=document.createElement('div'),year=document.createElement('span');id.className='paper-id';id.textContent=`[${String(p.id).padStart(3,'0')}]`;title.className='paper-title';title.textContent=p.title;year.className='paper-year';year.textContent=p.year||'年份未记录';title.append(year);li.append(id,title);list.append(li);});
    content.append(list);openDrawer(node.name,kindNames[node.kind]);
  }
  function closeDrawer(){if($('detail-drawer').hidden)return;$('drawer-backdrop').hidden=true;$('detail-drawer').hidden=true;document.body.style.overflow='';beforeDrawerFocus?.focus({preventScroll:true});}
  function openAbout(){
    $('drawer-content').innerHTML=`<div class="about-content"><p>本页面展示“自然语言程序约束提取”综述四个子任务的分类体系。</p><div class="about-counts"><span>${data.corpusCount}篇综述文献</span><span>${data.tree.count}篇涉及当前任务</span><span>${taskRecordCount}条文献—任务记录</span><span>${primaryCount}条一级路线</span><span>${secondaryCount}条二级路线</span></div><h3>任务与分类依据</h3><dl>${data.tree.children.map(n=>`<dt>${escapeHTML(n.name)} · ${n.count}篇</dt><dd>${escapeHTML(n.core)} ${escapeHTML(n.basis)}</dd>`).join('')}</dl><h3>统计口径</h3><p>同一篇文献可以涉及多个任务。识别与定位、要素与关系抽取中，每篇文献只归入一条主路线；有二级路线时只计入一个主二级。辅助机制不另行重复计数。</p><p>条件推导与补全按信息来源分类，允许同篇支持多个来源。四条路线分别为19、13、10、12篇，共54次支持记录，任务内按文献编号去重为38篇。其中13篇文献使用了多个来源。</p><p>规约转换与生成纳入79篇文献，按直接语义映射、中间语义表示和规约模板实例化划分为3条一级路线、9条二级路线。每篇文献在该任务下仅归入一个一级分类及一个二级分类。</p><h3>如何使用</h3><p>点击带“+ / −”的节点展开或收起，展开后直接显示划分下级路线的分类依据；悬停或查看详情可阅读核心思想与所属分类依据。搜索可定位任务和路线。点击末级节点，或使用画布下方的“查看文献清单”，可以查看文献编号、题目及年份。</p><p>键盘操作：Tab聚焦节点，方向键浏览、展开或收起，Enter选择；Esc关闭详情或清除搜索。手机上可滑动浏览，点击节点查看内容。</p><h3>展示范围</h3><p>本页包含约束识别与定位、要素与关系抽取、条件推导与补全、规约转换与生成四个子任务。各节点篇数按当前文献名单统计，不随搜索或展开状态改变。</p><p>交互形式参考<a href="https://echarts.apache.org/examples/zh/editor.html?c=tree-basic" target="_blank" rel="noopener noreferrer">Apache ECharts树图示例</a>。更新日期：${data.updated}。</p></div>`;
    openDrawer('关于分类体系','分类说明');
  }
  function searchChanged(){query=$('search-input').value.trim().toLocaleLowerCase();expanded.add('root');render();viewport.scrollTop=0;}
  $('search-input').addEventListener('input',searchChanged);
  $('clear-search').addEventListener('click',()=>{$('search-input').value='';query='';render();$('search-input').focus();});
  document.querySelectorAll('.task-tab').forEach(button=>button.addEventListener('click',()=>{
    filter=button.dataset.task;query='';$('search-input').value='';expanded.add('root');if(filter!=='all')expanded.add(filter);
    document.querySelectorAll('.task-tab').forEach(t=>{const on=t===button;t.classList.toggle('active',on);t.setAttribute('aria-pressed',String(on));});
    render();viewport.scrollTop=0;
  }));
  $('expand-all').addEventListener('click',()=>{index.forEach(n=>{if(n.children.length)expanded.add(n.id);});render();viewport.scrollTop=0;});
  $('collapse-all').addEventListener('click',()=>{expanded.clear();expanded.add('root');query='';$('search-input').value='';render();viewport.scrollTop=0;});
  $('zoom-in').addEventListener('click',()=>changeZoom(.1));$('zoom-out').addEventListener('click',()=>changeZoom(-.1));$('fit-view').addEventListener('click',()=>{fitView();viewport.scrollTop=0;});
  $('show-papers').addEventListener('click',()=>openDetails(selected));$('about-button').addEventListener('click',openAbout);
  $('close-drawer').addEventListener('click',closeDrawer);$('drawer-backdrop').addEventListener('click',closeDrawer);
  canvas.addEventListener('keydown',e=>{
    const id=e.target.dataset.nodeId;if(!id)return;const node=index.get(id),at=visible.findIndex(n=>n.id===id);let focus;
    if(e.key==='ArrowDown')focus=visible[Math.min(at+1,visible.length-1)]?.id;
    if(e.key==='ArrowUp')focus=visible[Math.max(0,at-1)]?.id;
    if(e.key==='Home')focus=visible[0]?.id;
    if(e.key==='End')focus=visible[visible.length-1]?.id;
    if(e.key==='ArrowRight'){if(node.children.length&&!expanded.has(id)){expanded.add(id);render(id);}else focus=positions.get(id)?.shownChildren[0]?.id;}
    if(e.key==='ArrowLeft'){if(node.children.length&&expanded.has(id)){expanded.delete(id);render(id);}else focus=parents.get(id);}
    if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();if(focus){const el=[...canvas.querySelectorAll('.tree-node')].find(n=>n.dataset.nodeId===focus);el?.focus();el?.scrollIntoView({block:'nearest',inline:'nearest'});}}
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){if(!$('detail-drawer').hidden)closeDrawer();else if(query){$('search-input').value='';query='';render();}hideTooltip();}
    if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)&&$('detail-drawer').hidden){e.preventDefault();$('search-input').focus();}
    if(e.key==='Tab'&&!$('detail-drawer').hidden){const items=[...$('detail-drawer').querySelectorAll('button,a[href]')],first=items[0],last=items[items.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
  });
  let drag=null;
  viewport.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'||e.target.closest('button')||e.button!==0)return;drag={x:e.clientX,y:e.clientY,left:viewport.scrollLeft,top:viewport.scrollTop,id:e.pointerId};viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');hideTooltip();});
  viewport.addEventListener('pointermove',e=>{if(drag){viewport.scrollLeft=drag.left-(e.clientX-drag.x);viewport.scrollTop=drag.top-(e.clientY-drag.y);}});
  const endDrag=()=>{drag=null;viewport.classList.remove('dragging');};viewport.addEventListener('pointerup',endDrag);viewport.addEventListener('pointercancel',endDrag);
  viewport.addEventListener('scroll',()=>{hideTooltip();updateHeading();},{passive:true});
  window.addEventListener('resize',()=>{hideTooltip();if((window.innerWidth<700)!==mobileLayout||mobileLayout){render();fitView();}else updateHeading();});window.addEventListener('scroll',hideTooltip,{passive:true});
  function wrapSVG(text,maxWidth,fontSize){const lines=[];let line='',width=0;for(const char of text){const w=/[^\x00-\xff]/.test(char)?fontSize:fontSize*.58;if(width+w>maxWidth&&line){lines.push(line);line='';width=0;}line+=char;width+=w;}if(line)lines.push(line);return lines;}
  $('download-svg').addEventListener('click',()=>{
    if(!visible.length)return;
    const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${geometry.width+40}" height="${geometry.height+80}" viewBox="0 0 ${geometry.width+40} ${geometry.height+80}"><rect width="100%" height="100%" fill="#fbfcfe"/><text x="30" y="28" font-family="Arial,Microsoft YaHei,sans-serif" font-size="17" font-weight="bold" fill="#203f71">自然语言程序约束提取</text><g transform="translate(0,40)">`];
    visible.forEach(n=>{const p=positions.get(n.id);p.shownChildren.forEach(c=>{const q=positions.get(c.id),x1=p.x+p.width,m=(x1+q.x)/2;parts.push(`<path d="M${x1} ${p.center} C${m} ${p.center},${m} ${q.center},${q.x} ${q.center}" fill="none" stroke="${color(c)}" stroke-width="1.5" opacity=".55"/>`);});});
    visible.forEach(n=>{
      const p=positions.get(n.id),dark=n.kind==='root',fontSize=14,lines=wrapSVG(n.name,p.width-88,fontSize),basis=shownBasis(n);
      const headingHeight=Math.max(24,lines.length*22),firstY=basis?p.y+32:p.center-(lines.length-1)*11+5;
      parts.push(`<rect x="${p.x}" y="${p.y}" width="${p.width}" height="${p.height}" rx="8" fill="${dark?'#233f69':'white'}" stroke="${color(n)}" stroke-opacity="${dark?1:.4}"/><text font-family="Arial,Microsoft YaHei,sans-serif" font-size="${fontSize}" fill="${dark?'white':'#253e60'}">${lines.map((s,i)=>`<tspan x="${p.x+16}" y="${firstY+i*22}">${escapeHTML(s)}</tspan>`).join('')}</text><text x="${p.x+p.width-16}" y="${basis?p.y+18+headingHeight/2+5:p.center+5}" text-anchor="end" font-family="Arial,Microsoft YaHei,sans-serif" font-size="13" fill="${dark?'#dce8fa':color(n)}">${n.count}篇</text>`);
      if(basis){const basisLines=wrapSVG('分类依据：'+basis,p.width-34,13),top=p.y+18+headingHeight+26,lineHeight=Math.min(23.4,(p.y+p.height-16-top)/Math.max(1,basisLines.length-1));parts.push(`<text font-family="Arial,Microsoft YaHei,sans-serif" font-size="13" fill="${dark?'#d4e0f2':'#61738d'}">${basisLines.map((s,i)=>`<tspan x="${p.x+17}" y="${top+i*lineHeight}">${escapeHTML(s)}</tspan>`).join('')}</text>`);}
    });
    parts.push('</g><text x="30" y="'+(geometry.height+65)+'" font-family="Arial,Microsoft YaHei,sans-serif" font-size="12" fill="#78889d">推导与补全允许同篇多来源；路线篇数不直接相加为去重篇数。</text></svg>');
    const url=URL.createObjectURL(new Blob(parts,{type:'image/svg+xml;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='程序约束提取_分类体系.svg';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
  });
  const initialTask = new URLSearchParams(window.location.search).get('task');
  if (initialTask && data.tree.children.some(n=>n.id===initialTask)) {
    filter=initialTask;expanded.add('root');expanded.add(initialTask);
    if(initialTask==='generation')index.get(initialTask).children.forEach(n=>expanded.add(n.id));
    document.querySelectorAll('.task-tab').forEach(t=>{const on=t.dataset.task===initialTask;t.classList.toggle('active',on);t.setAttribute('aria-pressed',String(on));});
    select(index.get(initialTask));
  }
  render();
})();
