const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

async function debugGem() {
    console.log("Launching browser for debugging...");
    const browser = await puppeteer.launch({
        headless: false,
        userDataDir: path.join(__dirname, 'chrome_user_data_participated'),
        defaultViewport: null,
        args: ["--start-maximized"]
    });

    const page = await browser.newPage();
    await page.goto("https://fulfilment.gem.gov.in/fulfilment/home", { waitUntil: "domcontentloaded", timeout: 60000 });
    
    console.log("Please log in manually if you aren't already.");
    console.log("Press ENTER in terminal once you are on the GeM Dashboard.");
    
    process.stdin.resume();
    process.stdin.once("data", async () => {
        console.log("Navigating to List of Bids...");
        
        const bidsUrl = await page.evaluate(() => {
            const els = Array.from(document.querySelectorAll('a'));
            const listBids = els.find(el => el.innerText && el.innerText.trim().toUpperCase() === 'LIST OF BIDS');
            return listBids ? listBids.href : null;
        });

        if (bidsUrl && bidsUrl.startsWith('javascript:')) {
            await page.evaluate((url) => {
                window.open = function(u) { window.location.href = u; return window; };
                document.addEventListener('submit', function(e) {
                    if (e.target) e.target.target = '_self';
                }, true);
                eval(url.replace('javascript:', ''));
            }, bidsUrl);
            await new Promise(r => setTimeout(r, 6000));
        }

        console.log("On List of Bids. Typing GeM ID...");
        const gemId = "GEM/2026/B/7189554";
        
        await page.evaluate((id) => {
            const searchInput = document.querySelector('#searchBid') || document.querySelector('input[type="text"]');
            if (searchInput) {
                searchInput.value = '';
                searchInput.focus();
            }
        });
        await page.type('#searchBid', gemId, { delay: 50 }).catch(async () => {
            await page.type('input[type="text"]', gemId, { delay: 50 }).catch(()=>{});
        });

        console.log("ID Typed! Waiting 3 seconds for dropdown to appear naturally...");
        await new Promise(r => setTimeout(r, 3000));

        // Dump HTML
        const html = await page.content();
        fs.writeFileSync(path.join(__dirname, 'debug_page.html'), html);
        console.log("Dumped HTML to debug_page.html");

        // Save Exact Links info
        const exactLinks = await page.evaluate(() => {
            const links = Array.from(document.querySelectorAll('ul.dropdown-menu a, .dropdown-menu a, a, span, label, button, div'));
            const exact = links.filter(l => l.innerText && l.innerText.toUpperCase().includes('EXACT'));
            return exact.map(e => ({
                tagName: e.tagName,
                className: e.className,
                id: e.id,
                innerText: e.innerText.trim(),
                href: e.href || null
            }));
        });
        
        console.log("Found these elements containing EXACT:", exactLinks);
        fs.writeFileSync(path.join(__dirname, 'debug_exact_links.json'), JSON.stringify(exactLinks, null, 2));

        console.log("Done debugging! You can close the browser.");
        await browser.close();
        process.exit(0);
    });
}

debugGem();
