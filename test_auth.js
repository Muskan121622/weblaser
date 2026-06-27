const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    const cookieStr = '_gid=GA1.3.172880114.1781610321; themeOption=0; _ga=GA1.3.1586068312.1781330482; TS01dc9e29=01e393167d10bf31c77fb5e27c29bd6c709d86e77d42ad2d4be176a40f91b31044f116b29cc3484635c5a7db688a335c7fbea192144c5ed9034a229b8548ab01d698912022; _ga_MMQ7TYBESB=GS2.3.s1781676157$o6$g1$t1781676818$j34$l0$h0';
    
    const cookies = cookieStr.split(';').map(pair => {
        const [name, ...rest] = pair.trim().split('=');
        return {
            name: name,
            value: rest.join('='),
            domain: '.gem.gov.in',
            path: '/'
        };
    });
    
    await page.setCookie(...cookies);
    
    console.log('Cookies injected, navigating...');
    await page.goto('https://bidplus.gem.gov.in/bidding/bid/getBidResultView/9079668', { waitUntil: 'networkidle2' });
    
    await new Promise(r => setTimeout(r, 5000));
    
    console.log('Result URL:', page.url());
    if (page.url().includes('gem.gov.in') && !page.url().includes('bidplus')) {
        console.log('FAILED! Redirected to homepage.');
    } else {
        console.log('SUCCESS! We bypassed the firewall using the cookies!');
        const text = await page.evaluate(() => document.body.innerText.substring(0, 200));
        console.log('Page start:', text);
    }
    
    await browser.close();
})();
