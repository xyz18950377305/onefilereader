const puppeteer = require("puppeteer-core");
const path = require("path");
const fs = require("fs");

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const ROOT = path.resolve(__dirname, "..", "..");
const PAGE_URL = "file:///" + path.join(ROOT, "onefilereader.html").replace(/\\/g, "/");
const FIXTURE = path.join(__dirname, "fixtures", "test-book.fb2");

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  const mark = pass ? "PASS" : "FAIL";
  console.log(`[${mark}] ${name}${detail ? " :: " + detail : ""}`);
}

async function launch() {
  const userDataDir = path.join(__dirname, ".profile");
  return puppeteer.launch({
    executablePath: EDGE,
    headless: "new",
    userDataDir,
    protocolTimeout: 180000,
    args: [
      "--allow-file-access-from-files",
      "--font-render-hinting=none",
      "--disable-features=Translate",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
    ],
    defaultViewport: { width: 1280, height: 900 },
  });
}

function attachConsole(page, sink) {
  page.on("console", (m) => {
    const t = m.type();
    if (t === "error" || t === "warning") sink.push(`${t}: ${m.text()}`);
  });
  page.on("pageerror", (e) => sink.push(`pageerror: ${e.message}`));
}

/** 直接注入字节走 importBuffer，覆盖解析 → 激活 → 渲染 → 进度全链路 */
async function importFixture(page) {
  const xml = fs.readFileSync(FIXTURE, "utf8");
  await page.evaluate(async (text) => {
    const buf = new TextEncoder().encode(text).buffer;
    await window.app.importBuffer(buf, "test-book.fb2");
  }, xml);
}

async function waitReady(page) {
  await page.waitForFunction(() => window.app && window.app.loading === false && window.app.book.main !== "", { timeout: 30000 });
}

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  const logs = [];
  attachConsole(page, logs);

  await page.goto(PAGE_URL, { waitUntil: "networkidle2", timeout: 60000 });
  await page.waitForFunction(() => !!window.app, { timeout: 20000 });

  // 每次测试从干净状态开始，避免上一轮 localStorage 残留影响断言
  await page.evaluate(() => {
    try {
      localStorage.clear();
    } catch (e) {}
  });
  await page.reload({ waitUntil: "networkidle2", timeout: 60000 });
  await page.waitForFunction(() => !!window.app, { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 800));

  // 让 app 暴露到 window 以便断言
  await page.evaluate(() => {
    // Vue 实例已在闭包外声明为 const app，这里通过 __vue__ 兜底
    if (!window.app) {
      const el = document.querySelector("#app");
      window.app = el && el.__vue__;
    }
  });

  // ── 1. 导入书籍 ────────────────────────────────────────────
  await importFixture(page);
  await waitReady(page);
  check("导入 FB2 成功", true);

  // ── 2. 元数据 ──────────────────────────────────────────────
  const meta = await page.evaluate(() => {
    const b = window.app.book;
    return {
      title: b.title,
      authorText: b.authorText,
      translatorText: b.translatorText,
      genres: b.genres.map((g) => g.label),
      series: b.series,
      publisher: b.publisher,
      city: b.city,
      year: b.year,
      isbn: b.isbn,
      langLabel: b.langLabel,
      keywords: b.keywords,
      docId: b.docId,
      docVersion: b.docVersion,
      chapterCount: b.chapters.length,
      hasCover: !!b.cover,
      hasAnnotation: !!b.annotation,
      charCount: b.charCount,
    };
  });
  console.log("META:", JSON.stringify(meta, null, 2));

  check("书名解析", meta.title === "测试全书：进度与元数据验证", meta.title);
  check("多作者合并", meta.authorText === "列夫 尼古拉耶维奇 托尔斯泰、费奥多尔 陀思妥耶夫斯基", meta.authorText);
  check("译者解析", meta.translatorText === "草婴", meta.translatorText);
  check("体裁中文化", meta.genres.join("、") === "科幻、古典文学", meta.genres.join("、"));
  check("系列与册号", meta.series === "世界文学名著 · 第 7 册", meta.series);
  check("出版社/城市/年份", meta.publisher === "人民文学出版社" && meta.city === "北京" && meta.year === "2021", `${meta.publisher}|${meta.city}|${meta.year}`);
  check("ISBN", meta.isbn === "978-7-02-000000-0", meta.isbn);
  check("语言中文化", meta.langLabel === "俄语", meta.langLabel);
  check("关键词", meta.keywords === "测试,进度,元数据", meta.keywords);
  check("文档编号/版本", meta.docId === "test-doc-0001" && meta.docVersion === "1.3", `${meta.docId}|${meta.docVersion}`);
  check("封面解析", meta.hasCover === true);
  check("简介解析", meta.hasAnnotation === true);
  check("章节数 = 14", meta.chapterCount === 14, String(meta.chapterCount));

  // ── 3. 正文渲染 ────────────────────────────────────────────
  const render = await page.evaluate(() => {
    const page_ = document.querySelector(".page");
    return {
      marks: page_.querySelectorAll(".mark").length,
      pMarks: page_.querySelectorAll("p.mark").length,
      chapterNodes: page_.querySelectorAll("[data-chapter]").length,
      titleEls: page_.querySelectorAll(".title").length,
      bodyText: page_.textContent.length,
      notesHtml: document.querySelector(".notes .scroll").innerHTML.length,
    };
  });
  console.log("RENDER:", JSON.stringify(render));
  check("正文已渲染", render.bodyText > 5000, String(render.bodyText));
  check("段落 mark 数量（标题内 p 不重复计数）", render.pMarks === 14 * 25, String(render.pMarks));
  check("锚点数与段落数一致", render.marks === render.pMarks + 14, `marks=${render.marks} pMarks=${render.pMarks}`);
  check("章节锚点数量 = 14", render.chapterNodes === 14, String(render.chapterNodes));
  check("注释区已渲染", render.notesHtml > 50, String(render.notesHtml));

  // ── 4. 章节跳转正确性（原版索引错位 bug）────────────────────
  const chapJump = await page.evaluate(async () => {
    const out = [];
    for (const idx of [0, 3, 7, 13]) {
      window.app.goChapter(idx);
      await new Promise((r) => setTimeout(r, 260));
      const top = window.pageYOffset;
      const node = document.querySelectorAll("[data-chapter]")[idx];
      const expected = node.getBoundingClientRect().top + window.pageYOffset - 2;
      out.push({ idx, top, expected, diff: Math.abs(top - expected) });
    }
    return out;
  });
  const chapOk = chapJump.every((c) => c.diff < 6);
  check("章节跳转精确无错位", chapOk, JSON.stringify(chapJump));

  // ── 5. 进度计算与百分比 ────────────────────────────────────
  const pct = await page.evaluate(() => {
    window.scrollTo(0, 0);
    return { atTop: window.app.computePercent() };
  });
  check("顶部进度为 0", pct.atTop === 0, String(pct.atTop));

  const pctBottom = await page.evaluate(async () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 300));
    return window.app.computePercent();
  });
  check("底部进度为 100", pctBottom === 100, String(pctBottom));

  // ── 6. 核心：进度刷新稳定性（用户报告的 0.x%~1% 漂移）──────
  const drift = await page.evaluate(async () => {
    const max = () => document.documentElement.scrollHeight - window.innerHeight;
    const target = 0.5; // 全书 50% 处
    window.scrollTo(0, Math.round(max() * target));
    await new Promise((r) => setTimeout(r, 400));

    // 记录精确的锚点
    const before = {
      scrollTop: window.pageYOffset,
      percent: window.app.computePercent(),
      maxScroll: max(),
    };
    window.app.persistProgress(true);
    const saved = JSON.parse(localStorage.getItem("fb2Reader_progress"))[window.app.book.hash];
    return { before, saved };
  });
  console.log("DRIFT-BEFORE:", JSON.stringify(drift));

  // 刷新页面，验证还原精度
  const reloadCheck = async (label) => {
    await page.reload({ waitUntil: "networkidle2", timeout: 60000 });
    await page.waitForFunction(() => !!window.app, { timeout: 20000 });
    await page.evaluate(() => {
      if (!window.app) {
        const el = document.querySelector("#app");
        window.app = el && el.__vue__;
      }
    });
    await page.waitForFunction(() => window.app && window.app.loading === false, { timeout: 30000 });
    await new Promise((r) => setTimeout(r, 1500));

    return await page.evaluate(() => ({
      scrollTop: window.pageYOffset,
      percent: window.app.computePercent(),
      maxScroll: document.documentElement.scrollHeight - window.innerHeight,
    }));
  };

  const after1 = await reloadCheck(1);
  const delta1 = Math.abs(after1.percent - drift.before.percent);
  const px1 = Math.abs(after1.scrollTop - drift.before.scrollTop);
  console.log("RELOAD-1:", JSON.stringify(after1), "deltaPct=", delta1.toFixed(4), "deltaPx=", px1);
  check("刷新后进度漂移 < 0.1%", delta1 < 0.1, `Δ=${delta1.toFixed(4)}% Δpx=${px1}`);

  // 连续刷新 3 次，检查是否存在累积漂移（棘轮效应）
  const seq = [after1];
  for (let i = 2; i <= 4; i++) {
    seq.push(await reloadCheck(i));
  }
  console.log("RELOAD-SEQ:", JSON.stringify(seq, null, 2));
  const percents = seq.map((s) => s.percent);
  const spread = Math.max(...percents) - Math.min(...percents);
  check("连续 4 次刷新无累积漂移", spread < 0.1, `spread=${spread.toFixed(4)}% percents=${percents.join(",")}`);

  // ── 7. 字号切换后位置锁定（原版换字号跳章节）────────────────
  const fontShift = await page.evaluate(async () => {
    const before = { scrollTop: window.pageYOffset, percent: window.app.computePercent() };
    window.app.options.fontSize = 24;
    window.app.applyMergeDialogues && window.app.applyMergeDialogues();
    await window.app.onTypographyChange(new Event("change"));
    await new Promise((r) => setTimeout(r, 900));
    const after = { scrollTop: window.pageYOffset, percent: window.app.computePercent() };
    return { before, after };
  });
  console.log("FONT-SHIFT:", JSON.stringify(fontShift));
  check("切换字号后位置基本锁定", Math.abs(fontShift.after.percent - fontShift.before.percent) < 0.5, `Δ=${Math.abs(fontShift.after.percent - fontShift.before.percent).toFixed(3)}%`);

  // ── 8. 书签 / 摘录 ────────────────────────────────────────
  const bm = await page.evaluate(async () => {
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 200));
    const p = document.querySelectorAll("p.mark")[5];
    p.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    const after = window.app.bookmarks.length;
    const savedToLs = Object.keys(JSON.parse(localStorage.getItem("fb2Reader_bookmarks") || "{}")).length;
    return { after, savedToLs, hasChecked: p.classList.contains("checked") };
  });
  check("添加书签", bm.after === 1 && bm.hasChecked, JSON.stringify(bm));

  // ── 9. XSS 防护（审计 S-1/S-2）─────────────────────────────
  const xssBook = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description><title-info><book-title>XSS 测试</book-title><author><first-name>攻击者</first-name></author></title-info></description>
  <body><section>
    <title><p>攻击</p></title>
    <p>&lt;img/src=x/onerror=window.__XSS1=1&gt;</p>
    <p>&lt;script&gt;window.__XSS2=1&lt;/script&gt;</p>
    <p><a l:href="javascript:window.__XSS3=1">点我</a></p>
    <p><a l:href="  java&#9;script:window.__XSS4=1">混淆协议</a></p>
    <p><a l:href="data:text/html,&lt;script&gt;window.__XSS5=1&lt;/script&gt;">data协议</a></p>
    <p><image l:href="#evil"/></p>
  </section></body>
  <binary id="evil" content-type="image/svg+xml;x=&quot;&gt;&lt;script&gt;window.__XSS6=1&lt;/script&gt;">PHN2Zy8+</binary>
</FictionBook>`;
  const xssPath = path.join(__dirname, "fixtures", "xss-book.fb2");
  fs.writeFileSync(xssPath, xssBook, "utf8");

  const xssResult = await page.evaluate(async (xml) => {
    window.__XSS1 = window.__XSS2 = window.__XSS3 = 0;
    window.__XSS4 = window.__XSS5 = window.__XSS6 = 0;
    try {
      const buf = new TextEncoder().encode(xml).buffer;
      await window.app.importBuffer(buf, "xss-book.fb2");
    } catch (e) {
      return { error: e.message };
    }
    await new Promise((r) => setTimeout(r, 800));
    const page_ = document.querySelector(".page");
    return {
      XSS1: window.__XSS1 || 0,
      XSS2: window.__XSS2 || 0,
      XSS3: window.__XSS3 || 0,
      XSS4: window.__XSS4 || 0,
      XSS5: window.__XSS5 || 0,
      XSS6: window.__XSS6 || 0,
      injectedImgs: page_.querySelectorAll("img").length,
      injectedScripts: page_.querySelectorAll("script").length,
      jsHrefs: Array.from(page_.querySelectorAll("a")).filter((a) => /^\s*javascript:/i.test(a.getAttribute("href") || "")).length,
      html: page_.innerHTML.slice(0, 400),
    };
  }, xssBook);
  console.log("XSS:", JSON.stringify(xssResult, null, 2));
  const xssSafe = [1, 2, 3, 4, 5, 6].every((i) => (xssResult[`XSS${i}`] || 0) === 0);
  check("XSS 全向量均未执行", xssSafe, JSON.stringify(xssResult));
  check("无 javascript: 链接残留", (xssResult.jsHrefs || 0) === 0, String(xssResult.jsHrefs));

  // ── 10. 全中文界面检查（无英文残留）─────────────────────────
  const englishLeak = await page.evaluate(() => {
    const bad = [];
    // 允许项：法律要求的 MIT 原文、版权人、URL、字体专有名词
    const ALLOW_WORDS = new Set(
      ("Times New Roman Verdana Georgia Garamond EB Fast_Sans Fast_Serif " +
        "MIT License Copyright The above copyright notice and this permission shall be included in all " +
        "copies or substantial portions of the Software Talleyran " +
        "Permission is hereby granted free of charge to any person obtaining a copy " +
        "of software documentation files the deal in without restriction including " +
        "limitation rights use modify merge publish distribute sublicense sell permit " +
        "persons whom furnished do so subject following conditions " +
        "PROVIDED AS IS WITHOUT WARRANTY OF ANY KIND EXPRESS OR IMPLIED " +
        "INCLUDING BUT NOT LIMITED TO THE WARRANTIES MERCHANTABILITY FITNESS FOR A " +
        "PARTICULAR PURPOSE AND NONINFRINGEMENT NO EVENT SHALL AUTHORS OR " +
        "COPYRIGHT HOLDERS BE LIABLE FOR CLAIM DAMAGES OTHER LIABILITY WHETHER IN AN " +
        "ACTION CONTRACT TORT OTHERWISE ARISING FROM OUT OF CONNECTION WITH THE " +
        "SOFTWARE DEALINGS github").split(/\s+/)
    );
    const walk = document.querySelector("#app").querySelectorAll("*");
    for (const el of walk) {
      if (el.closest(".page")) continue;
      if (el.classList.contains("license-text")) continue;
      if (el.tagName === "A" && /^https?:/.test(el.textContent.trim())) continue;
      for (const node of el.childNodes) {
        if (node.nodeType !== 3) continue;
        const t = node.nodeValue.trim();
        if (!t) continue;
        const words = t.match(/[A-Za-z][A-Za-z_]{3,}/g) || [];
        const real = words.filter((w) => !ALLOW_WORDS.has(w));
        if (real.length) bad.push({ text: t.slice(0, 60), words: real.slice(0, 5), cls: el.className });
      }
    }
    return bad.slice(0, 25);
  });
  console.log("ENGLISH-LEAK:", JSON.stringify(englishLeak, null, 2));
  check("界面无英文残留", englishLeak.length === 0, `${englishLeak.length} 处`);

  // ── 11. 控制台无报错 ──────────────────────────────────────
  const realErrors = logs.filter((l) => !/favicon|net::ERR|Failed to load resource|fonts\.g|born2root|cdnjs|the server responded/i.test(l));
  console.log("CONSOLE:", JSON.stringify(realErrors.slice(0, 10), null, 2));
  check("无 JS 运行时错误", realErrors.length === 0, `${realErrors.length} 条`);

  // ── 汇总 ──────────────────────────────────────────────────
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log("\n════════════════════════════════════");
  console.log(`总计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
  if (failed.length) {
    console.log("失败项：");
    failed.forEach((f) => console.log("  ✗ " + f.name + " :: " + (f.detail || "")));
  }
  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify({ results, meta, render, drift, seq, xssResult }, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error("FATAL:", e);
  process.exit(2);
});
