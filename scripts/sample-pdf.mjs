import { chromium } from 'playwright'
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
await page.setContent(`<style>
@page {size:A4; margin:0}
* { box-sizing: border-box }
body {margin:0; font: 17px/1.9 "PingFang SC", sans-serif; color:#282b42}
article {padding:76px 72px; break-after:page}
small {font:bold 14px sans-serif; letter-spacing:3px; color:#6558c9}
h1 {font-size:44px;margin:28px 0 0;letter-spacing:2px}
h2 {margin:34px 0 4px;font-size:23px}
p {margin-top:5px;color:#4a5168}
img {width:100%; margin:24px 0 8px}
hr {border:none;border-top:1px solid #ccc;margin:32px auto}
</style>
<article><small>MOYU　 /　 FIELD NOTES　　　　　　　　　01</small>
<h1>川西 · 路线手册</h1><p>三天两晚　 /　 成都 · 四姑娘山 · 成都</p>
<img src="data:image/png;base64,${(await import('node:fs')).readFileSync('public/sample/lake.png').toString('base64')}">
<h2>01　从平原进入山谷</h2><p>上午从成都出发，在都江堰短暂停留。下午抵达四姑娘山镇，办理入住。傍晚在镇上散步，找一处能看到群山的地方。</p>
<h2>02　沿着溪流和森林漫步</h2><p>在长坪沟沿栈道散步，观察溪水、树林和风吹过林梢的样子。在枯树滩拍照，午后原路返回。</p>
<h2>03　双桥沟的晨光</h2><p>清早出发，留出时间寻找倒影与光线。午后收拾行李，启程回成都。</p></article>
<article><small>MOYU　 /　 FIELD NOTES　　　　　　　　　02</small>
<h1>沿途观察记录</h1><p>记下旅途中最想留住的瞬间。</p><hr>
<h2>天气与光线</h2><p>今天的天空是什么颜色？</p><br><br><hr>
<h2>植物与声音</h2><p>林间听到什么？树叶开始变色了吗？</p><br><br><hr>
<h2>想再去一次的地方</h2><p>标记位置，写下最合适的拍摄时间。</p></article>`)
await page.pdf({ path: 'public/sample/guide.pdf', printBackground: true })
await browser.close()
