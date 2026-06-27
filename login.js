const puppeteer = require("puppeteer");








// GeM Scraper










async function scrapeGemTender(browser, page, gemId, clientName, submittedDate, sourceSheet) {
    console.log(`[GeM] Searching ${gemId}...`);
    
    let parsedData = null;
    let detailUrl = '';

    for (let attempt = 1; attempt <= 3; attempt++) {
        let resultPage = null;
        try {
            if (!gemCookiesSet) {
                console.log(`  [Attempt ${attempt}/3] Visiting gem.gov.in to set session cookies...`);
                await page.goto('https://gem.gov.in/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
                await new Promise(r => setTimeout(r, 2000));
                gemCookiesSet = true;
            } else {
                console.log(`  [Attempt ${attempt}/3] Navigating to GeM bids search page...`);
            }

            console.log('  Navigating to GeM bids search page...');
            await page.goto('https://bidplus.gem.gov.in/all-bids', { waitUntil: 'networkidle2', timeout: 60000 });
            await new Promise(r => setTimeout(r, 3000));

            // Verify we're actually on the all-bids page and not redirected
            const onSearchPage = await page.evaluate(() => !!document.querySelector('#searchBid'));
            if (!onSearchPage) {
                throw new Error('Not on GeM search page — possible redirect or block');
            }

            // Check Bid/RA Status checkbox
            await page.evaluate(() => {
                const cb = document.querySelector('#bidrastatus');
                if (cb && !cb.checked) cb.click();
            });
            await new Promise(r => setTimeout(r, 1500));

            // Select "Exact Search" from the dropdown
            console.log('  Selecting Exact Search...');
            await page.evaluate(() => {
                const btns = Array.from(document.querySelectorAll('button, a'));
                const dropdownBtn = btns.find(b => b.innerText && b.innerText.includes('Contains'));
                if (dropdownBtn) dropdownBtn.click();
            });
            await new Promise(r => setTimeout(r, 800));

            await page.evaluate(() => {
                const links = Array.from(document.querySelectorAll('ul.dropdown-menu a, .dropdown-menu a, a'));
                const exactLink = links.find(l => l.innerText && l.innerText.trim() === 'Exact Search');
                if (exactLink) exactLink.click();
            });
            await new Promise(r => setTimeout(r, 800));

            // Clear field and type the GeM ID
            console.log(`  Typing GeM ID: ${gemId}`);
            await page.evaluate(() => {
                const el = document.querySelector('#searchBid');
                if (el) el.value = '';
            });
            await page.type('#searchBid', gemId);

            console.log('  Submitting search...');
            await page.focus('#searchBid');
            await page.keyboard.press('Enter');
            await new Promise(r => setTimeout(r, 5000));

            // Check if any results appeared
            const hasResults = await page.evaluate(() => {
                const cards = document.querySelectorAll('.card, .bid_indicator, .bid-card');
                return cards.length > 0;
            });

            if (!hasResults) {
                throw new Error('No bid results found on search page for this GeM ID');
            }

            // Extract the result page URL directly from the anchor href
            const resultHref = await page.evaluate(() => {
                const cards = Array.from(document.querySelectorAll('.card, .bid_indicator, .bid-card'));
                for (const card of cards) {
                    const anchor = card.querySelector('a[href*="getSinglePacketResultView"], a[href*="bidResult"], a[href*="bid-result"]');
                    if (anchor && anchor.href) return anchor.href;
                    const btn = card.querySelector('input[type="button"][value="View BID Results"]');
                    if (btn) {
                        const parentAnchor = btn.closest('a');
                        if (parentAnchor && parentAnchor.href) return parentAnchor.href;
                    }
                }
                const allLinks = Array.from(document.querySelectorAll('a'));
                const bidLink = allLinks.find(a => a.href && (a.href.includes('getSinglePacketResultView') || a.href.includes('bidResult')));
                return bidLink ? bidLink.href : null;
            });

            // Extract basic info from the card in case we can't navigate to the details page
            const basicInfo = await page.evaluate(() => {
                const cards = Array.from(document.querySelectorAll('.card, .bid_indicator, .bid-card, .border'));
                if (cards.length === 0) return null;
                const card = cards[0];
                let status = 'GeM Tender';
                const statusEl = card.innerText.match(/Status:\s*(.+)/i);
                if (statusEl) status = statusEl[1].trim();
                let title = 'GeM Items';
                const itemEl = card.innerText.match(/Items:\s*(.+)/i);
                if (itemEl) title = itemEl[1].trim();
                let org = '';
                const deptEl = card.innerText.match(/Department Name[^:]*:\s*([^\n]+)/i);
                if (deptEl) org = deptEl[1].trim();
                return { status, title, org };
            });

            if (!resultHref) {
                // If there's no resultHref but we extracted basicInfo, we can still use it!
                if (basicInfo) {
                    console.log(`  [GeM] No result link, using basic search card info.`);
                    parsedData = {
                        title: `${basicInfo.title}\n${basicInfo.org}`.trim(),
                        statusText: basicInfo.status,
                        tablesInfo: [], id: gemId, timestamp: new Date().toISOString()
                    };
                    break;
                }
                throw new Error('Could not find View BID Results link URL');
            }
            console.log(`  Found result URL: ${resultHref}`);

            resultPage = page;

            // getBidResultView URLs require clicking from search page context (direct nav gets redirected)
            // getSinglePacketResultView works fine with direct navigation
            if (resultHref.includes('getBidResultView')) {
                console.log('  Clicking anchor (getBidResultView requires page context)...');
                await page.evaluate((href) => {
                    const a = Array.from(document.querySelectorAll('a')).find(el => el.href === href);
                    if (a) { a.target = '_self'; a.click(); } // force same-tab
                }, resultHref);
                await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 40000 }).catch(() => {});
            } else {
                // Direct navigation works for getSinglePacketResultView
                await page.setExtraHTTPHeaders({ 'Referer': 'https://bidplus.gem.gov.in/all-bids' });
                console.log('  Navigating directly to result page...');
                await page.goto(resultHref, { waitUntil: 'networkidle2', timeout: 40000 });
            }

            // Wait for any secondary redirects/navigation to settle
            await new Promise(r => setTimeout(r, 3000));
            // If page is still navigating, wait a bit more
            await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 5000 }).catch(() => {});
            await new Promise(r => setTimeout(r, 1000));

            detailUrl = resultPage.url();
            console.log('  Result page URL:', detailUrl);

            // Verify we are NOT on the homepage
            if (detailUrl.includes('gem.gov.in') && !detailUrl.includes('bidplus.gem.gov.in')) {
                if (basicInfo) {
                    console.warn(`  [GeM] Redirected to homepage, using basic info from search card.`);
                    parsedData = {
                        title: `${basicInfo.title}\n${basicInfo.org}`.trim(),
                        statusText: basicInfo.status,
                        tablesInfo: [], id: gemId, timestamp: new Date().toISOString()
                    };
                    break;
                }
                throw new Error('Redirected to main GeM homepage - session expired or login required');
            }

            console.log('  Expanding Evaluation panel...');
            const expandResult = await resultPage.evaluate(() => {
                if (document.body.innerText.includes('Popular Product Categories')) {
                    return { success: false, error: 'Redirected to homepage' };
                }

                // Force-open all collapsed panels (Bootstrap collapse)
                const collapses = Array.from(document.querySelectorAll('.collapse'));
                collapses.forEach(c => {
                    c.classList.add('in');
                    c.style.height = 'auto';
                    c.style.display = 'block';
                });

                const panels = Array.from(document.querySelectorAll('.panel-heading, .panel-title, h4, div'));
                const evalHeader = panels.find(p => {
                    const txt = p.innerText ? p.innerText.trim() : '';
                    return txt.includes('2. Evaluation') || (txt.includes('Evaluation') && p.className.includes('panel-heading'));
                });
                if (evalHeader) {
                    const anchor = evalHeader.querySelector('a') || evalHeader;
                    anchor.click();
                    return { success: true };
                }

                const collapseTwo = document.querySelector('#collapseTwo');
                if (collapseTwo) {
                    collapseTwo.classList.add('in');
                    collapseTwo.style.height = 'auto';
                    collapseTwo.style.display = 'block';
                    return { success: true };
                }

                return { success: true, note: 'No specific panel found, proceeding with all content' };
            });
            console.log('  Expand result:', expandResult);
            await new Promise(r => setTimeout(r, 3000));

            parsedData = await resultPage.evaluate(() => {
                const tables = Array.from(document.querySelectorAll('table'));
                const titleEl = document.querySelector('.bid_indicator, h4, h3, .panel-title');
                const title = titleEl ? titleEl.innerText.trim() : document.title || '';

                const tablesInfo = tables.map((t, idx) => {
                    const headers = Array.from(t.querySelectorAll('th')).map(th => th.innerText.trim());
                    const rows = Array.from(t.querySelectorAll('tr')).slice(1).map(tr => {
                        return Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
                    });
                    return { tableIndex: idx, headers, rows };
                });

                return { title, tablesInfo };
            });

            console.log(`  Parsed ${parsedData.tablesInfo.length} tables from GeM.`);
            break;
        } catch (err) {
            console.warn(`  [GeM Attempt ${attempt} Failed] Error: ${err.message}`);
            if (resultPage && resultPage !== page) await resultPage.close().catch(() => {});
            if (attempt === 3 || err.message.includes('Redirected') || err.message.includes('No bid results found')) throw err;
            await new Promise(r => setTimeout(r, 5000));
        }
    }
    
    const bidsList = [];
    const financialBids = [];
    const awardedBids = [];
    let l1Winner = '';
    let l1Value = null;
    let contractValue = null;
    let contractDate = '';
    let workCompletionDays = null;
    let statusCategory = 'AOC'; 

    parsedData.tablesInfo.forEach(table => {
        const headersLower = table.headers.map(h => h.toLowerCase());
        
        const hasStatus = headersLower.some(h => h.includes('status') || h.includes('evalution') || h.includes('evaluation'));
        const hasRankPrice = headersLower.some(h => h.includes('rank') || h.includes('price') || h.includes('value') || h.includes('quote') || h.includes('offered') || h.includes('total price'));
        const isTechnicalTable = headersLower.some(h => h.includes('bidder name') || h.includes('seller name')) && (hasStatus || !hasRankPrice);
        const isFinancialTable = hasRankPrice && !hasStatus;

        if (isTechnicalTable) {
            table.rows.forEach((row, rIdx) => {
                const nameIdx = headersLower.findIndex(h => h.includes('bidder name') || h.includes('seller name'));
                const bidNoIdx = headersLower.findIndex(h => h.includes('bid number') || h.includes('bid no'));
                const statusIdx = headersLower.findIndex(h => h.includes('status') || h.includes('evalution'));
                
                const bidderName = nameIdx !== -1 ? row[nameIdx] : (row[1] || '');
                const bidNumber = bidNoIdx !== -1 ? row[bidNoIdx] : (row[0] || '');
                const status = statusIdx !== -1 ? row[statusIdx] : 'Accepted';
                
                if (bidderName) {
                    bidsList.push({
                        sno: String(rIdx + 1),
                        bidNumber: bidNumber,
                        BidNumber: bidNumber,
                        bidderName: bidderName,
                        BidderName: bidderName,
                        submittedDate: '',
                        SubmittedDate: '',
                        status: status,
                        Status: status,
                        remarks: '',
                        Remarks: '',
                        updatedOn: '',
                        UpdatedOn: ''
                    });
                }
            });
        }

        if (isFinancialTable) {
            table.rows.forEach((row, rIdx) => {
                const nameIdx = headersLower.findIndex(h => h.includes('bidder name') || h.includes('seller name'));
                const bidNoIdx = headersLower.findIndex(h => h.includes('bid number') || h.includes('bid no'));
                const valueIdx = headersLower.findIndex(h => h.includes('value') || h.includes('price') || h.includes('quote') || h.includes('amount') || h.includes('offered'));
                const rankIdx = headersLower.findIndex(h => h.includes('rank') || h.includes('position'));
                
                const bidderName = nameIdx !== -1 ? row[nameIdx] : (row[1] || '');
                const bidNumber = bidNoIdx !== -1 ? row[bidNoIdx] : (row[0] || '');
                const valueStr = valueIdx !== -1 ? row[valueIdx] : '';
                const rank = rankIdx !== -1 ? row[rankIdx] : `L${rIdx + 1}`;
                
                const value = parseFloat(String(valueStr || '').replace(/[^0-9.]/g, '')) || 0;
                
                if (bidderName) {
                    financialBids.push({
                        sno: String(rIdx + 1),
                        bidNumber: bidNumber,
                        bidderName: bidderName,
                        value: value,
                        rank: rank
                    });

                    if (rank === 'L1') {
                        l1Winner = bidderName;
                        l1Value = value;
                        contractValue = value; 
                    }
                }
            });
        }
    });

    if (l1Winner) {
        awardedBids.push({
            sno: '1',
            bidNumber: '',
            bidderName: l1Winner,
            value: l1Value
        });
    }

    const cleanTitle = parsedData.title ? parsedData.title.split('\n')[0].replace(/GEM\/\d{4}\/[A-Z]\/\d+/i, '').trim() : (clientName || 'GeM Bid');

    return {
        scrapedRow: {
            Portal: 'gem.gov.in',
            Keyword: 'Participated',
            SubmittedDate: submittedDate || '',
            SourceSheet: sourceSheet || '',
            StatusCategory: statusCategory,
            SNo: '1',
            TenderID: gemId,
            TitleAndRefNo: `[${cleanTitle}] [${gemId}]`,
            OrganisationChain: clientName || '-',
            TenderStage: 'Bid Award',
            CleanTitle: cleanTitle,
            RefNo: gemId,
            DownloadedPDFs: ''
        },
        detailResult: {
            TenderID: gemId,
            Portal: 'gem.gov.in',
            StatusCategory: statusCategory,
            Keyword: submittedDate ? `Participated | ${submittedDate}` : 'Participated',
            OrganizationChain: clientName || '-',
            TenderTitle: cleanTitle,
            TenderRefNo: gemId,
            Stages: [{ sNo: '1', stage: 'Bid Evaluation', status: 'Awarded' }],
            StageSummaryPdfUrl: '',
            DetailPageUrl: detailUrl,
            ScrapedAt: new Date().toISOString(),
            DownloadedPDFs: []
        },
        pdfData: {
            tenderId: gemId,
            tenderRef: gemId,
            tenderTitle: cleanTitle,
            organisation: clientName || '-',
            portal: 'gem.gov.in',
            reportDate: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
            financialBids: financialBids,
            awardedBids: awardedBids,
            bids: bidsList,
            contractValue: contractValue,
            awardedCurrency: 'INR',
            contractDate: contractDate || new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
            workCompletionDays: workCompletionDays,
            updatedBy: 'Scraper',
            l1Winner: l1Winner,
            l1Value: l1Value,
            totalBids: bidsList.length,
            pdfFile: '',
            pdfPath: ''
        }
    };
}

// Main execution loop
(async () => {
    while (true) {
        console.log('\n======================================================');
        console.log('STARTING NEW PARTICIPATED TENDERS SCRAPING PASS...');
        console.log('======================================================\n');

        try {
            const xlsxPath = path.join(__dirname, 'Tender Status Sheet (1).xlsx');
            if (!fs.existsSync(xlsxPath)) {
                console.error(`Excel sheet not found at ${xlsxPath}`);
                await new Promise(r => setTimeout(r, 60000));
                continue;
            }

            const workbook = XLSX.readFile(xlsxPath);
            const targetSheets = ['LASER_Master_Tender_List', 'UIC_Master_Tender_List', 'GMD_Master_Tender_List'];
            
            const toScrape = [];
            targetSheets.forEach(sheetName => {
                const sheet = workbook.Sheets[sheetName];
                if (!sheet) return;
                const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
                rows.forEach(r => {
                    const partVal = String(r['Participated'] || r['participated'] || '').trim().toLowerCase();
                    if (partVal !== 'yes') return;
                    
                    const text = String(r['Tender No / NIT No with Date'] || '');
                    const gepnicMatch = text.match(/\b(\d{4}_[A-Z0-9]+_\d+_\d+)\b/i);
                    const gemMatch = text.match(/\b(GEM\/\d{4}\/[A-Z]\/\d+)\b/i);
                    
                    const client = String(r['Name of the Client?'] || r['Name of the Client'] || r['Client Name'] || '').trim();
                    const submittedDate = String(r['Tender Submited Date'] || '').trim();
                    const sourceSheet = sheetName.split('_')[0]; // LASER, UIC, or GMD
                    
                    if (gepnicMatch) {
                        toScrape.push({ type: 'GEPNIC', id: gepnicMatch[1], client, submittedDate, sourceSheet });
                    } else if (gemMatch) {
                        toScrape.push({ type: 'GeM', id: gemMatch[1], client, submittedDate, sourceSheet });
                    }
                });
            });

            console.log(`Found ${toScrape.length} participated tenders in Excel sheet.`);

            let scrapedTenders = readJsonFileSync(OUTPUT_JSON_PATH, []);
            let tenderDetails = readJsonFileSync(OUTPUT_DETAILS_PATH, {});
            let pdfExtractedData = readJsonFileSync(OUTPUT_PDF_JSON_PATH, []);

            const uniqueTenders = [];
            const seenIds = new Set();
            toScrape.forEach(t => {
                if (!seenIds.has(t.id)) {
                    seenIds.add(t.id);
                    uniqueTenders.push(t);
                }
            });
            console.log(`Deduplicated to ${uniqueTenders.length} unique participated tenders.`);

            // Sort by year descending to process newest first (e.g. 2026 -> 2025 -> 2024)
            uniqueTenders.sort((a,b) => {
                const yA = a.id.match(/20\d{2}/);
                const yB = b.id.match(/20\d{2}/);
                return (yB ? parseInt(yB[0]) : 0) - (yA ? parseInt(yA[0]) : 0);
            });

            // Build set of IDs already scraped as Participated (from scraped_tenders.json)
            const alreadyParticipatedIds = new Set(
                scrapedTenders
                    .filter(x => String(x.Keyword || '').toLowerCase().includes('participated'))
                    .map(x => x.TenderID)
            );

            const remainingTenders = uniqueTenders.filter(t => {
                // Skip if already saved as Participated in scraped_tenders.json
                if (alreadyParticipatedIds.has(t.id)) return false;

                // Skip if PDF extraction already has bid data for this ID
                const hasExtracted = pdfExtractedData.some(p => p.tenderId === t.id && (p.financialBids?.length > 0 || p.bids?.length > 0));
                if (hasExtracted) {
                    if (t.type === 'GEPNIC') {
                        const portal = getGepnicPortal(t.id, t.client);
                        const portalHost = new URL(portal).hostname;
                        const pdfPath = path.join(__dirname, 'downloads', portalHost, t.id, `stage_summary_${t.id}.pdf`);
                        return !fs.existsSync(pdfPath);
                    }
                    return false;
                }
                return true;
            });

            console.log(`Tenders remaining to scrape: ${remainingTenders.length}`);

            if (remainingTenders.length === 0) {
                console.log('All participated tenders are already scraped. Sleeping for 10 seconds before next check...');
                await new Promise(r => setTimeout(r, 10000));
                continue;
            }

            console.log('Launching browser for Participated Tenders scraper...');
            const chromePaths = [
                'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
                'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
            ];
            let chromePath = '';
            for (const p of chromePaths) {
                if (fs.existsSync(p)) {
                    chromePath = p;
                    break;
                }
            }

            const launchOptions = {
                headless: false,
                userDataDir: path.join(__dirname, 'chrome_user_data_participated'),
                defaultViewport: { width: 1366, height: 768 },
                protocolTimeout: 60000,
                args: [
                    '--disable-web-security',
                    '--no-sandbox',
                    '--disable-blink-features=AutomationControlled'
                ]
            };
            if (chromePath) {
                launchOptions.executablePath = chromePath;
            }

            const browser = await puppeteer.launch(launchOptions);
            const page = await browser.newPage();
            await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
            page.setDefaultNavigationTimeout(120000);
            page.setDefaultTimeout(120000);

            try {
                for (let i = 0; i < remainingTenders.length; i++) {
                    const t = remainingTenders[i];
                    console.log(`\n--- [${i+1}/${remainingTenders.length}] Processing ${t.type} ID: ${t.id} ---`);

                    try {
                        let result = null;
                        if (t.type === 'GEPNIC') {
                            result = await scrapeGepnicTender(browser, page, t.id, t.client, t.submittedDate, t.sourceSheet);
                        } else if (t.type === 'GeM') {
                            result = await scrapeGemTender(browser, page, t.id, t.client, t.submittedDate, t.sourceSheet);
                        }

                        if (result) {
                            scrapedTenders = scrapedTenders.filter(x => x.TenderID !== t.id);
                            scrapedTenders.push(result.scrapedRow);
                            writeJsonFileSync(OUTPUT_JSON_PATH, scrapedTenders);

                            const detailsKey = t.id + '_Participated';
                            tenderDetails[detailsKey] = result.detailResult;
                            writeJsonFileSync(OUTPUT_DETAILS_PATH, tenderDetails);

                            if (t.type === 'GEPNIC' && result.pdfPath) {
                                try {
                                    const buf = fs.readFileSync(result.pdfPath);
                                    const parsedPdfTextObj = await pdfParse(buf, { max: 10 });
                                    const rec = parsePdf(parsedPdfTextObj.text, result.pdfPath);
                                    rec.pdfPath = result.pdfPath.replace(__dirname + path.sep, '').replace(/\\/g, '/');
                                    
                                    pdfExtractedData = pdfExtractedData.filter(x => x.tenderId !== t.id);
                                    pdfExtractedData.push(rec);
                                    writeJsonFileSync(OUTPUT_PDF_JSON_PATH, pdfExtractedData);
                                    console.log(`    ✓ Parsed PDF and updated pdf_extracted_data.json`);
                                } catch (pdfErr) {
                                    console.error(`    ✗ PDF parsing failed: ${pdfErr.message}`);
                                }
                            } else if (t.type === 'GeM' && result.pdfData) {
                                pdfExtractedData = pdfExtractedData.filter(x => x.tenderId !== t.id);
                                pdfExtractedData.push(result.pdfData);
                                writeJsonFileSync(OUTPUT_PDF_JSON_PATH, pdfExtractedData);
                                console.log(`    ✓ Updated pdf_extracted_data.json with GeM tables`);
                            }

                            console.log(`    ✓ Successfully scraped and updated database for: ${t.id}`);
                        }

                    } catch (itemErr) {
                        console.error(`  [Item Error] Failed to process ${t.id}: ${itemErr.message}`);
                        if (itemErr.message.includes('protocol') || itemErr.message.includes('close') || itemErr.message.includes('detached') || (itemErr.message.includes('session') && !itemErr.message.includes('session expired'))) {
                            throw itemErr;
                        }
                    }

                    await new Promise(r => setTimeout(r, 3000));
                }

            } catch (fatalErr) {
                console.error(`Fatal browser error: ${fatalErr.message}. Re-creating browser on next pass...`);
            } finally {
                await browser.close().catch(() => {});
            }

            console.log('\n======================================================');
            console.log('PASS COMPLETE! Restarting immediately...');
            console.log('======================================================\n');
            gemCookiesSet = false; // Reset gem cookies state on browser restart
            await new Promise(r => setTimeout(r, 5000));

        } catch (e) {
            console.error('Error in main scraper loop:', e.message);
            await new Promise(r => setTimeout(r, 30000));
        }
    }
})();