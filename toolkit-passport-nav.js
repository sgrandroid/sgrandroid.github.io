(()=>{
  const url='/tools/australian-passport-photo/';
  const title='Australian Passport Photo';
  const terms='australian australia passport photo visa image 35 45';
  let scheduled=false;
  function syncSidebar(){
    const image=document.querySelector('aside[aria-label="Main navigation"] li[data-cat="images"]');
    const old=document.querySelector('aside[aria-label="Main navigation"] > #toolkit-passport-nav');
    if(old)old.remove();
    if(!image)return;
    const count=image.querySelector(':scope > div > a[href="/images/"] span.ms-auto');
    if(count && count.textContent==='99')count.textContent='100';
    const list=image.querySelector(':scope > ul');
    if(!list)return;
    const all=list.querySelector('a[href="/images/"]');
    if(all && /All\s+99/.test(all.textContent))all.textContent='All 100 →';
    if(list.querySelector('[data-toolkit-passport]'))return;
    const li=document.createElement('li');li.dataset.toolkitPassport='sidebar';
    const a=document.createElement('a');a.href=url;a.textContent=title;
    a.className=list.querySelector('li a')?.className||'';li.append(a);
    list.insertBefore(li,all?.parentElement||null);
  }
  function syncImages(){
    if(location.pathname.replace(/\/+$/,'')!=='/images')return;
    const section=document.querySelector('main section[aria-labelledby="all-h"]');
    const filters=section?.querySelector('[aria-label="Filter by input"]');
    const search=section?.querySelector('#cat-search');
    if(!section||!filters||!search)return;
    if(search.placeholder==='Filter 99 tools')search.placeholder='Filter 100 tools';
    for(const el of document.querySelectorAll('main span')){
      if(el.textContent.trim()==='99 tools')el.textContent='100 tools';
    }
    let extra=section.querySelector(':scope > [data-toolkit-passport="grid"]');
    if(!extra){
      extra=document.createElement('ul');extra.dataset.toolkitPassport='grid';
      extra.className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 toolkit-passport-grid';
      const li=document.createElement('li');li.className='flex';
      const a=document.createElement('a');a.href=url;a.dataset.cat='images';a.dataset.tool='australian-passport-photo';
      a.className='card press group flex min-h-[148px] min-w-0 flex-col gap-3 p-4 w-full';
      a.innerHTML='<div class="flex items-start justify-between gap-2"><span class="toolkit-passport-icon" aria-hidden="true">▣</span><span class="rounded-[3px] border-[1.5px] border-[var(--ink)] px-1 font-mono text-[9.5px] leading-4 font-black uppercase">Image</span></div><div class="mt-auto"><h3 class="text-[16px] leading-[1.1] font-black tracking-[-0.02em] uppercase">Australian Passport Photo</h3><p class="mt-1 line-clamp-2 text-[13px] leading-snug text-secondary">Prepare a passport photo and print sheet locally</p></div>';
      li.append(a);extra.append(li);filters.after(extra);
    }
    for(const button of filters.querySelectorAll('button')){
      const label=button.textContent.toLowerCase();
      const count=button.querySelector('span');
      if(!count)continue;
      if(label.includes('image')&&count.textContent.trim()==='88')count.textContent='89';
      if(label.includes('svg')&&count.textContent.trim()==='5')count.textContent='6';
    }
    const q=search.value.toLowerCase().trim();
    const selected=filters.querySelector('button[aria-pressed="true"]')?.textContent.toLowerCase()||'all';
    const compatible=selected==='all'||selected.includes('image')||selected.includes('svg');
    const matches=compatible&&(!q||q.split(/\s+/).every(word=>terms.includes(word)));
    if(extra.hidden===matches)extra.hidden=!matches;
    const marker=matches&&q?'true':'false';
    if(section.dataset.toolkitPassportMatch!==marker)section.dataset.toolkitPassportMatch=marker;
  }
  function sync(){scheduled=false;syncSidebar();syncImages()}
  function schedule(){if(!scheduled){scheduled=true;setTimeout(sync,30)}}
  document.addEventListener('input',schedule,true);
  document.addEventListener('click',schedule,true);
  new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});
  schedule();
})();
