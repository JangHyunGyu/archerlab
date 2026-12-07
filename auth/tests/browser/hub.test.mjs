import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import { harness, Browser, emailLogin, account } from '../harness.mjs';

const repo=path.resolve(import.meta.dirname,'../../..');
const sizes=[[280,653],[320,568],[360,800],[390,844],[430,932],[568,320],[844,390],[390,420],[768,1024],[820,1180],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440],[3840,2160]];
let fixture,engine,member;
before(async()=>{
  fixture=await harness();
  engine=await ({chromium,firefox,webkit}[process.env.ACCOUNT_TEST_BROWSER||'chromium']).launch({headless:true});
  member=new Browser(fixture.mf);await emailLogin(member,fixture,'hub-layout@gmail.com');
});
after(async()=>{await engine?.close();await fixture?.close();});

test('the native hub account entry fits signed-in and guest headers in both languages',async()=>{
  for(const language of ['ko','en']) for(const signedIn of [false,true]) {
    const ctx=await engine.newContext({locale:language==='ko'?'ko-KR':'en-US',reducedMotion:'reduce'});
    await ctx.addInitScript(lang=>localStorage.setItem('archerlab:language',lang),language);
    if(signedIn) await ctx.addCookies([...member.cookies.get(account)].map(([name,value])=>({name,value,domain:'account.archerlab.dev',path:'/',secure:true,httpOnly:true,sameSite:'Lax'})));
    await ctx.route('**/*',async route=>{
      const request=route.request();const url=new URL(request.url());
      if(url.origin===account) {
        const headers=await request.allHeaders();
        if(!headers.cookie) headers.cookie=(await ctx.cookies(request.url())).map(c=>`${c.name}=${c.value}`).join('; ');
        const response=await fixture.mf.dispatchFetch(request.url(),{method:request.method(),headers,...(request.postDataBuffer()?{body:request.postDataBuffer()}:{}),redirect:'manual'});
        const output=Object.fromEntries(response.headers);const cookies=response.headers.getSetCookie();if(cookies.length)output['set-cookie']=cookies.join('\n');
        await route.fulfill({status:response.status,headers:output,body:Buffer.from(await response.arrayBuffer())});return;
      }
      if(url.origin!=='https://archerlab.dev'){await route.abort();return;}
      const name=url.pathname==='/'?'/index.html':url.pathname==='/index-en'?'/index-en.html':url.pathname;
      const file=path.resolve(repo,'.'+name);if(!file.startsWith(repo+path.sep)){await route.abort();return;}
      const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
      try {await route.fulfill({status:200,contentType:types[path.extname(file)]||'application/octet-stream',body:await fs.readFile(file)});}
      catch {await route.fulfill({status:404,body:''});}
    });
    try {
      const page=await ctx.newPage();await page.goto('https://archerlab.dev/'+(language==='en'?'index-en':''),{waitUntil:'domcontentloaded'});
      const expected=signedIn?'hub-layout':(language==='ko'?'로그인':'Sign in');
      await page.getByRole('link',{name:expected,exact:true}).waitFor();
      for(const [width,height] of sizes) {
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const rectangles=await page.locator('.logo,.lang-dropdown__toggle,[data-account-link]').evaluateAll(elements=>elements.map(e=>{const r=e.getBoundingClientRect();return {class:e.className,left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height};}));
        assert.ok(rectangles.every(r=>r.left>=0&&r.right<=width),`${language} ${signedIn} ${width}: header fits ${JSON.stringify(rectangles)}`);
        for(let i=0;i<rectangles.length;i++)for(let j=i+1;j<rectangles.length;j++) {
          const a=rectangles[i],b=rectangles[j];
          assert.ok(!(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top),`${language} ${signedIn} ${width}: header overlap`);
        }
        assert.ok(rectangles.at(-1).height>=44);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await page.setViewportSize({width:390,height:844});await page.screenshot({path:`test-results/hub-${language}-${signedIn?'member':'guest'}.png`});
      if(!signedIn) {
        await page.locator('[data-account-link]').click();
      } else {
        await page.locator('[data-account-link]').click();
        const popover = page.locator('[data-archerlab-hub-popover]');
        await popover.locator('.menu').waitFor({state:'visible'});
        for(const [vw, vh] of [[390,844],[768,1024],[1440,900]]) {
          await page.setViewportSize({width:vw,height:vh});
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          const box = await popover.locator('.menu').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};});
          assert.ok(box.left>=0&&box.right<=vw&&box.top>=0&&box.bottom<=vh,`hub popover ${vw}x${vh}: ${JSON.stringify(box)}`);
        }
        await popover.locator('[data-action="manage"]').click();
      }
      await page.waitForURL(url=>url.origin===account&&url.pathname==='/account');
      await page.getByRole('heading',{name:signedIn?(language==='ko'?'내 계정':'My account'):(language==='ko'?'로그인':'Sign in'),exact:true}).waitFor();
      assert.equal(await page.locator('#guest').isVisible(),!signedIn);
    } finally {await ctx.close();}
  }
});

test('mobile launcher iframe navigates top-level instead of hitting frame-ancestors CSP on account',async()=>{
  const widgetCode=await fs.readFile(path.join(repo,'auth/public/widget.js'),'utf8');
  for(const signedIn of [false,true]){
    const ctx=await engine.newContext({locale:'en-US',viewport:{width:390,height:844},reducedMotion:'reduce'});
    await ctx.addInitScript(()=>localStorage.setItem('archerlab:language','en'));
    if(signedIn) await ctx.addCookies([...member.cookies.get(account)].map(([name,value])=>({name,value,domain:'account.archerlab.dev',path:'/',secure:true,httpOnly:true,sameSite:'Lax'})));
    const cspViolations=[];
    await ctx.route('**/*',async route=>{
      const request=route.request();const url=new URL(request.url());
      if(url.origin===account){
        const headers=await request.allHeaders();
        if(!headers.cookie) headers.cookie=(await ctx.cookies(request.url())).map(c=>`${c.name}=${c.value}`).join('; ');
        const response=await fixture.mf.dispatchFetch(request.url(),{method:request.method(),headers,...(request.postDataBuffer()?{body:request.postDataBuffer()}:{}),redirect:'manual'});
        const output=Object.fromEntries(response.headers);const cookies=response.headers.getSetCookie();if(cookies.length)output['set-cookie']=cookies.join('\n');
        await route.fulfill({status:response.status,headers:output,body:Buffer.from(await response.arrayBuffer())});return;
      }
      if(url.origin==='https://sessions.archerlab.dev'){
        await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'https://nevergrad.archerlab.dev','Access-Control-Allow-Credentials':'true'},body:JSON.stringify({user:signedIn?{id:'u-1',name:'hub-layout',email:'hub-layout@gmail.com'}:null,csrf:'local-csrf'})});
        return;
      }
      if(url.origin==='https://nevergrad.archerlab.dev'&&url.pathname==='/en/'){
        await route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html lang="en"><head><title>Nevergrad</title></head><body><script>window.__csp=[];document.addEventListener("securitypolicyviolation",e=>window.__csp.push({directive:e.violatedDirective,uri:e.blockedURI}));</script><script src="/assets/js/archerlab-session.js" defer data-archerlab-account data-account-theme="nevergrad"></script></body></html>'});
        return;
      }
      if(url.origin==='https://nevergrad.archerlab.dev'&&url.pathname==='/assets/js/archerlab-session.js'){
        await route.fulfill({status:200,contentType:'application/javascript',body:widgetCode});
        return;
      }
      if(url.origin!=='https://archerlab.dev'){await route.abort();return;}
      const name=url.pathname==='/'?'/index.html':url.pathname==='/index-en'?'/index-en.html':url.pathname;
      const file=path.resolve(repo,'.'+name);if(!file.startsWith(repo+path.sep)){await route.abort();return;}
      const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
      try{await route.fulfill({status:200,contentType:types[path.extname(file)]||'application/octet-stream',body:await fs.readFile(file)});}
      catch{await route.fulfill({status:404,body:''});}
    });
    try{
      const page=await ctx.newPage();
      page.on('console',msg=>{if(/Content Security Policy|frame-ancestors/i.test(msg.text())) cspViolations.push(msg.text());});
      await page.goto('https://archerlab.dev/index-en',{waitUntil:'domcontentloaded'});
      await page.locator('.hub-card[href="https://nevergrad.archerlab.dev/en/"]').click();
      const frameEl=page.locator('iframe.app-launcher__frame');
      await frameEl.waitFor({state:'visible'});
      const frame=await frameEl.contentFrame();
      const trigger=frame.locator('archerlab-account-badge .trigger');
      await trigger.waitFor({state:'visible'});
      if(!signedIn){
        await trigger.click();
        await page.waitForURL(u=>u.origin===account&&u.pathname==='/');
        await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
      }else{
        await frame.locator('archerlab-account-badge [data-member="1"]').waitFor();
        await trigger.click();
        const manage=frame.locator('archerlab-account-portal [data-action="manage"]');
        await manage.waitFor({state:'visible'});
        await manage.click();
        await page.waitForURL(u=>u.origin===account&&u.pathname==='/account');
        await page.getByRole('heading',{name:'My account',exact:true}).waitFor();
      }
      assert.equal(cspViolations.length,0,`unexpected CSP violations: ${cspViolations.join('; ')}`);
    }finally{await ctx.close();}
  }
});
