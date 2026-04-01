const fs = require('fs-extra');
const path = require('path');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const cheerio = require('cheerio');
const https = require('https');
const http = require('http');

// 使用 stealth 插件绕过机器人检测
puppeteer.use(StealthPlugin());

// 配置（换项目改这里）
const config = {
  project: 'instructkr/claude-code',
   // 项目主页
  langs: ['zh'], // 语言列表, 'en'
  outDir: path.resolve(__dirname, 'zread-offline'),
  waitMs: 3000, // 增加等待时间
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
};
const baseUrl = `https://zread.ai/${config.project}`;
// 全局记录已下载资源（避免每页重复下载）
const downloadedAssets = new Set();

async function fetchPage(page, url, lang) {
  // 设置更真实的头部
  await page.setExtraHTTPHeaders({
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
    'Accept-Language': lang === 'zh' ? 'zh-CN,zh;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'DNT': '1',
    'Connection': 'keep-alive',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Cache-Control': 'max-age=0'
  });

  console.log(`Navigating to ${url} with lang ${lang}...`);
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });

  // 等待可能的 Cloudflare 挑战
  await page.waitForTimeout(config.waitMs);

  // 检查是否遇到挑战页面
  const title = await page.title();
  if (title.includes('Just a moment') || title.includes('Checking your browser')) {
    console.log('Detected Cloudflare challenge, waiting longer...');
    await page.waitForTimeout(10000); // 多等10秒
  }

  return await page.content();
}

function fixLinks(html, baseSlug, lang) {
  const projectPath = `/${config.project}`;
  html = html.replace(/<script[^>]*src="https:\/\/www\.googletagmanager\.com[^\"]*"[^>]*><\/script>/g, '');
  html = html.replace(/<script[^>]*src="https:\/\/static\.cloudflareinsights\.com[^\"]*"[^>]*><\/script>/g, '');
  html = html.replace(/<script[^>]*>[\s\S]*?googletagmanager[\s\S]*?<\/script>/g, '');

  // 1. 处理导航链接：/project/page-slug → ./page-slug.html
  html = html.replace(new RegExp(`href="${projectPath}/([^"]+)"`, 'g'), (match, slug) => {
    // 如果是根路径的 slug，转换为 HTML 文件
    if (slug && !slug.includes('/') && !slug.includes('.')) {
      return `href="./${slug}.html"`;
    }
    return match; // 其他情况保持不变
  });

  // 2. 处理主页链接：/project/ 或 /project → ./
  html = html.replace(new RegExp(`href="${projectPath}/?"`, 'g'), 'href="./"');

  // 3. 处理静态资源：/_next/static/... → ../../../_next/static/...
  html = html.replace(/href="\/(_next\/static\/[^"]+)"/g, 'href="../../../$1"');
  html = html.replace(/src="\/(_next\/static\/[^"]+)"/g, 'src="../../../$1"');

  // 4. 处理其他内部链接：/other-path → ./other-path
  html = html.replace(/href="\/([^\/][^"]*)"/g, 'href="./$1"');

  return html;
}

// 下载静态资源
async function downloadAssets(html, baseUrl, langDir) {
  const $ = cheerio.load(html);
  const assets = [];


  // 收集CSS文件
  $('link[href]').each((i, el) => {
    const href = $(el).attr('href');
    if (href && (href.includes('/_next/static/') || href.startsWith('/'))) {
      assets.push(href);
    }
  });

  // 收集JS文件
  $('script[src]').each((i, el) => {
    const src = $(el).attr('src');
    if (src && (src.includes('/_next/static/') || src.startsWith('/'))) {
      assets.push(src);
    }
  });

  // 收集图片
  $('img[src]').each((i, el) => {
    const src = $(el).attr('src');
    if (src && (src.includes('/_next/') || src.startsWith('/'))) {
      assets.push(src);
    }
  });

  // 下载资源，保留原始目录结构
  for (const asset of [...new Set(assets)]) { // 去重
    try {
      // 跳过外部跟踪和 CDN/非必要图片资源（正则更宽泛）
      if (/googletagmanager|cloudflareinsights|manifest\.webmanifest|favicon|coding-plan/.test(asset)) {
        continue;
      }

      // 全局去重逻辑（不同页面中相同的 _next/static 资源只下载一次）
      if (downloadedAssets.has(asset)) {
        continue;
      }

      const url = asset.startsWith('http') ? asset : `https://zread.ai${asset}`;
      // 剥离查询参数，保留原始目录结构
      const cleanAsset = asset.split('?')[0];

      // _next/static 资源保存到全局目录，其他资源保存到语言目录
      let localPath;
      if (cleanAsset.startsWith('/_next/static/')) {
        localPath = path.join(config.outDir, cleanAsset.replace(/^\/+/, ''));
      } else {
        localPath = path.join(langDir, cleanAsset.replace(/^\/+/, ''));
      }

      console.log(`Downloading asset: ${asset}`);
      await fs.ensureDir(path.dirname(localPath));

      await downloadFile(url, localPath);

      downloadedAssets.add(asset);
    } catch (e) {
      console.log(`Failed to download ${asset}: ${e.message}`);
    }
  }
}

// 下载文件的辅助函数
function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const file = fs.createWriteStream(dest);

    const request = protocol.get(url, (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download: ${response.statusCode}`));
        return;
      }

      response.pipe(file);

      file.on('finish', () => {
        file.close();
        resolve();
      });
    });

    request.on('error', (err) => {
      fs.unlink(dest, () => {}); // 删除失败的文件
      reject(err);
    });

    file.on('error', (err) => {
      fs.unlink(dest, () => {}); // 删除失败的文件
      reject(err);
    });

    // 设置超时
    request.setTimeout(30000, () => {
      request.destroy();
      fs.unlink(dest, () => {});
      reject(new Error('Download timeout'));
    });
  });
}

async function main() {
  const browser = await puppeteer.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--single-process', // 避免多进程检测
      '--disable-gpu'
    ]
  });

  const page = await browser.newPage();
  await page.setUserAgent(config.userAgent);

  // 设置视口大小
  await page.setViewport({ width: 1366, height: 768 });

  for (const lang of config.langs) {
    // 出口路径改成 outDir/project/lang
    const projectFolder = config.project.split(/[\/]/).join(path.sep);
    const langDir = path.join(config.outDir, projectFolder, lang);
    await fs.ensureDir(langDir);

    console.log(`Fetching ${lang} version...`);

    try {
      // 抓取主页面
      const mainHtml = await fetchPage(page, baseUrl, lang);
      const fixedMainHtml = fixLinks(mainHtml, '', lang);
      await fs.writeFile(path.join(langDir, 'index.html'), fixedMainHtml, 'utf8');

      // 下载主页面资源
      await downloadAssets(mainHtml, baseUrl, langDir);

      // 解析目录树（从 __NEXT_DATA__ 或 DOM）
      const nextData = await page.evaluate(() => window.__NEXT_DATA__);
      let pages = [];
      if (nextData?.props?.pageProps?.wiki?.pages) {
        pages = nextData.props.pageProps.wiki.pages.map(p => p.slug).filter(Boolean);
      } else {
        // 备用：从 DOM 菜单解析
        const basePath = new URL(baseUrl).pathname;
        const selectorPath = basePath.endsWith('/') ? basePath : basePath + '/'; // 确保以斜杠结尾
        const menuLinks = await page.$$eval(`a[href*="${selectorPath}"]`, links =>
          links.map(a => a.href.split('/').pop())
        );
        pages = [...new Set(menuLinks)]; // 去重
      }

      console.log(`Found ${pages.length} pages:`, pages);

      // 逐页抓取，增加随机延迟避免检测
      for (const slug of pages) {
        const url = `${baseUrl}/${slug}`;
        console.log(`Fetching ${slug}...`);
        try {
          const html = await fetchPage(page, url, lang);
          const fixedHtml = fixLinks(html, slug, lang);
          await fs.writeFile(path.join(langDir, `${slug}.html`), fixedHtml, 'utf8');

          // 下载页面资源
          await downloadAssets(html, baseUrl, langDir);

          // 随机延迟 1-3 秒
          await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000));
        } catch (e) {
          console.error(`Failed ${slug}:`, e.message);
        }
      }
    } catch (e) {
      console.error(`Failed to fetch ${lang} version:`, e.message);
    }
  }

  await browser.close();
  console.log('Done! Offline at:', config.outDir);
}

main().catch(console.error);