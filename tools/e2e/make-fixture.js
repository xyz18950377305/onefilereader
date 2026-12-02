const fs = require("fs");
const path = require("path");

// 16x22 最小 PNG（1x1 透明）用于封面与插图
const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function chapters(n) {
  let out = "";
  for (let i = 1; i <= n; i++) {
    out += `
    <section id="ch${i}">
      <title><p>第 ${i} 章　测试章节标题</p></title>`;
    for (let p = 1; p <= 24; p++) {
      out += `
      <p>这是第 ${i} 章的第 ${p} 段正文，用于测试阅读进度的稳定性。段落的长度会刻意做得长一些，以便在字体加载完成与图片解码完成之后产生明显的行高变化与重排效果。阅读器需要在布局稳定之后再还原阅读位置，否则就会出现百分之零点几到百分之一左右的进度漂移。</p>`;
    }
    out += `
      <p>——这是一段对话，用来测试合并对话段功能。</p>
      <empty-line/>
    </section>`;
  }
  return out;
}

const fb2 = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description>
    <title-info>
      <genre>sf</genre>
      <genre>prose_classic</genre>
      <author>
        <first-name>列夫</first-name>
        <middle-name>尼古拉耶维奇</middle-name>
        <last-name>托尔斯泰</last-name>
      </author>
      <author>
        <first-name>费奥多尔</first-name>
        <last-name>陀思妥耶夫斯基</last-name>
      </author>
      <translator>
        <first-name>草婴</first-name>
      </translator>
      <book-title>测试全书：进度与元数据验证</book-title>
      <annotation>
        <p>这是一段内容简介，用于验证简介区域的渲染效果。</p>
        <p>第二段简介。</p>
      </annotation>
      <keywords>测试,进度,元数据</keywords>
      <date value="2021-05-01">2021年5月</date>
      <coverpage><image l:href="#cover.jpg"/></coverpage>
      <lang>ru</lang>
      <src-lang>ru</src-lang>
      <sequence name="世界文学名著" number="7"/>
    </title-info>
    <document-info>
      <author><nickname>测试者</nickname></author>
      <program-used>test</program-used>
      <date value="2021-06-01">2021-06-01</date>
      <id>test-doc-0001</id>
      <version>1.3</version>
    </document-info>
    <publish-info>
      <book-name>测试全书</book-name>
      <publisher>人民文学出版社</publisher>
      <city>北京</city>
      <year>2021</year>
      <isbn>978-7-02-000000-0</isbn>
    </publish-info>
  </description>
  <body>
    ${chapters(14)}
  </body>
  <body name="notes">
    <title><p>注释</p></title>
    <section id="note1"><p>这是第一条注释的正文内容。</p></section>
    <section id="note2"><p>这是第二条注释的正文内容。</p></section>
  </body>
  <binary id="cover.jpg" content-type="image/png">${PNG_B64}</binary>
</FictionBook>`;

const outDir = path.join(__dirname, "fixtures");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "test-book.fb2"), fb2, "utf8");
console.log("wrote fixtures/test-book.fb2", fb2.length, "bytes");
