// Run with no arguments for English or with zh-CN for Simplified Chinese.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'

const language = process.argv[2] ?? 'en'
if (!['en', 'zh-CN'].includes(language)) throw new Error('Choose en or zh-CN.')
const chinese = language === 'zh-CN'
const guide = chinese
  ? {
      title: '川西 · 路线手册',
      route: '三天两晚　 /　 成都 · 四姑娘山 · 成都',
      days: [
        [
          '从平原进入山谷',
          '上午从成都出发，在都江堰短暂停留。下午抵达四姑娘山镇，办理入住。傍晚在镇上散步，找一处能看到群山的地方。',
        ],
        [
          '沿着溪流和森林漫步',
          '在长坪沟沿栈道散步，观察溪水、树林和风吹过林梢的样子。在枯树滩拍照，午后原路返回。',
        ],
        ['双桥沟的晨光', '清早出发，留出时间寻找倒影与光线。午后收拾行李，启程回成都。'],
      ],
      notes: '沿途观察记录',
      prompt: '记下旅途中最想留住的瞬间。',
      observations: [
        ['天气与光线', '今天的天空是什么颜色？'],
        ['植物与声音', '林间听到什么？树叶开始变色了吗？'],
        ['想再去一次的地方', '标记位置，写下最合适的拍摄时间。'],
      ],
    }
  : {
      title: 'Western Sichuan Trail Guide',
      route: 'Three days, two nights   /   Chengdu · Siguniangshan · Chengdu',
      days: [
        [
          'Into the valley',
          'Leave Chengdu in the morning and stop in Dujiangyan. After checking in at Siguniangshan, take an evening walk to find a view of the peaks.',
        ],
        [
          'Through the forest',
          'Follow the boardwalk along the stream in Changping Valley. Stop at Kushutan for photos, then retrace your steps in the afternoon.',
        ],
        [
          'Morning at Shuangqiao',
          'Get an early start to catch the peaks reflected in the water. Pack up after lunch and head back to Chengdu.',
        ],
      ],
      notes: 'Notes from the trail',
      prompt: 'Write down a few details you want to remember.',
      observations: [
        ['Weather and light', 'What color was the sky when you set out?'],
        ['Sounds of the forest', 'What could you hear among the trees? Were the leaves turning?'],
        ['A place to revisit', 'Mark the spot and note when the light was best for photos.'],
      ],
    }

const lake = await readFile('public/sample/lake.png', 'base64')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.setContent(`<!doctype html><html lang="${language}">
<title>${guide.title}</title>
<style>
@page {size:A4; margin:0}
* {box-sizing:border-box}
body {margin:0; font:17px/1.9 Arial, "PingFang SC", sans-serif; color:#282b42}
article {padding:76px 72px; break-after:page}
small {font:bold 14px sans-serif; letter-spacing:3px; color:#6558c9}
h1 {font-size:44px;margin:28px 0 0;line-height:1.9}
h2 {margin:34px 0 4px;font-size:23px}
p {margin-top:5px;color:#4a5168; white-space:pre-wrap}
img {width:100%; margin:24px 0 8px}
hr {border:none;border-top:1px solid #ccc;margin:32px auto}
</style>
<article><small>MOYU　 /　 FIELD NOTES　　　　　　　　　01</small>
<h1>${guide.title}</h1><p>${guide.route}</p>
<img src="data:image/png;base64,${lake}">
${guide.days.map(([heading, text], i) => `<h2>0${i + 1}　${heading}</h2><p>${text}</p>`).join('')}
</article>
<article><small>MOYU　 /　 FIELD NOTES　　　　　　　　　02</small>
<h1>${guide.notes}</h1><p>${guide.prompt}</p>
${guide.observations.map(([heading, text]) => `<hr><h2>${heading}</h2><p>${text}</p>`).join('<br><br>')}
</article></html>`)
  const pdf = await page.pdf({ printBackground: true })
  const doc = await PDFDocument.load(pdf, { updateMetadata: false })
  if (doc.getPageCount() !== 2) throw new Error('The sample guide must fit on two pages.')
  await writeFile(chinese ? 'public/sample/guide.zh-CN.pdf' : 'public/sample/guide.pdf', pdf)
} finally {
  await browser.close()
}
