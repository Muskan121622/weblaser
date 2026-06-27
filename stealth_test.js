const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    await page.goto('https://gem.gov.in/', { waitUntil: 'networkidle2' });
    await new Promise(r => setTimeout(r, 2000));
    
    await page.goto('https://bidplus.gem.gov.in/all-bids', { waitUntil: 'networkidle2' });
    
    await page.type('#searchBid', 'GEM/2026/B/7320728');
    await page.evaluate(() => {
        const exactLink = Array.from(document.querySelectorAll('a')).find(l => l.innerText && l.innerText.trim() === 'Exact Search');
        if (exactLink) exactLink.click();
    });
    await page.keyboard.press('Enter');
    
    await page.waitForSelector('.card', { timeout: 15000 }).catch(() => {});
    
    const resultHref = await page.evaluate(() => {
        const anchor = document.querySelector('a[href*=\"getBidResultView\"]');
        return anchor ? anchor.href : null;
    });
    console.log('Result Href:', resultHref);
    
    if (resultHref) {
        await page.evaluate((href) => {
            const a = Array.from(document.querySelectorAll('a')).find(el => el.href === href);
            if (a) { a.target = '_self'; a.click(); }
        }, resultHref);
        
        await new Promise(r => setTimeout(r, 5000));
        
        console.log('Final URL:', page.url());
        if (page.url().includes('bidplus.gem.gov.in/bidding/bid')) {
            console.log('SUCCESS! Bypassed firewall.');
        } else {
            console.log('FAILED. Still redirected to homepage.');
        }
    }
    
    await browser.close();
})();
