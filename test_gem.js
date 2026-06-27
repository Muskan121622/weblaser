const puppeteer = require('puppeteer');
(async () => {
    const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.goto('https://bidplus.gem.gov.in/all-bids', { waitUntil: 'networkidle2' });
    
    // The user said: "tick bid/rq" (probably Bid/RA Status). 
    // Wait, on bidplus.gem.gov.in/all-bids, there is a radio button or checkbox?
    // Let's just search first.
    await page.type('#searchBid', 'GEM/2026/B/7320728');
    await page.focus('#searchBid');
    await page.keyboard.press('Enter');
    
    try {
        await page.waitForSelector('.card', { timeout: 30000 });
        console.log('Search returned results');
    } catch(e) {
        console.log('No .card found');
        await page.screenshot({ path: 'test_gem1.png' });
        await browser.close();
        return;
    }
    
    const resultHref = await page.evaluate(() => {
        const anchor = document.querySelector('a[href*=\"getBidResultView\"], a[href*=\"getSinglePacketResultView\"]');
        return anchor ? anchor.href : null;
    });
    console.log('Href:', resultHref);

    if (resultHref) {
        if (resultHref.includes('getBidResultView')) {
            await page.evaluate((href) => {
                const a = Array.from(document.querySelectorAll('a')).find(el => el.href === href);
                if (a) { a.target = '_self'; a.click(); }
            }, resultHref);
        } else {
            await page.goto(resultHref);
        }
        await page.waitForNavigation({ timeout: 30000, waitUntil: 'networkidle2' }).catch(() => {});
        console.log('Result URL:', page.url());
        
        const isHomepage = page.url().includes('gem.gov.in') && !page.url().includes('bidplus.gem.gov.in');
        console.log('Redirected to homepage?', isHomepage);
        
        await page.screenshot({ path: 'test_gem2.png' });
    }
    
    await browser.close();
})();
