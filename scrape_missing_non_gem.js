const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const XLSX = require('./node_modules/xlsx');
const pdfParse = require('pdf-parse');
const { solveCaptcha } = require('./captcha_solver');

// Safe file reading
function readJsonFileSync(filePath, defaultVal = null) {
    try {
        if (fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, 'utf8');
            return JSON.parse(raw.replace(/^\uFEFF/, ''));
        }
    } catch (e) {
        console.error(`Error parsing JSON from ${filePath}:`, e.message);
    }
    return defaultVal;
}

function writeJsonFileSync(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

const OUTPUT_JSON_PATH     = path.join(__dirname, 'scraped_tenders.json');
const OUTPUT_DETAILS_PATH  = path.join(__dirname, 'tender_details.json');
const OUTPUT_PDF_JSON_PATH = path.join(__dirname, 'pdf_extracted_data.json');

// Map GEPNIC ID to portal
function getGepnicPortal(tenderId, clientName) {
    const id = tenderId.toUpperCase();
    const client = String(clientName || '').toUpperCase();
    
    if (id.includes('_WBSED_') || id.includes('_WBPDC_') || id.includes('_SETCL_') || client.includes('WEST BENGAL')) {
        return 'https://wbtenders.gov.in';
    }
    if (id.includes('_POWER_') && (client.includes('PUNJAB') || client.includes('PSPCL') || client.includes('PSTCL'))) {
        return 'https://eproc.punjab.gov.in';
    }
    if (id.includes('_KESCO_') || id.includes('_DVVNL_') || id.includes('_MVVNL_') || id.includes('_PVVNV_') || id.includes('_UPCLC_') || id.includes('_PTRCL_') || id.includes('_TBCSM_') || client.includes('KANPUR') || client.includes('UTTAR PRADESH') || client.includes('UPPCL') || client.includes('UPPTCL') || client.includes('MVVNL')) {
        return 'https://etender.up.nic.in';
    }
    if (id.includes('_JSEB_') || id.includes('_JUVNL_') || client.includes('JHARKHAND') || client.includes('JBVNL')) {
        return 'https://jharkhandtenders.gov.in';
    }
    if (id.includes('_AVVNL_') || id.includes('_JVVNL_') || id.includes('_JDVVN_') || id.includes('_FORES_') || id.includes('_RRVPN_') || client.includes('RAJASTHAN') || client.includes('JODHPUR') || client.includes('JAIPUR') || client.includes('AVVNL') || client.includes('JVVNL') || client.includes('JDVVNL')) {
        return 'https://eproc.rajasthan.gov.in';
    }
    if (id.includes('_AEGCL_') || client.includes('ASSAM')) {
        return 'https://assamtenders.gov.in';
    }
    if (id.includes('_HBC_') || client.includes('HARYANA') || client.includes('DHBVNL') || client.includes('UHBVNL')) {
        return 'https://etenders.hry.nic.in';
    }
    if (id.includes('_HPSEB_') || client.includes('HIMACHAL')) {
        return 'https://hptenders.gov.in';
    }
    if (id.includes('_MKVVC_') || id.includes('_PKVVC_') || id.includes('_MPPKV_') || client.includes('MADHYA PRADESH') || client.includes('MPPKVVCL') || client.includes('MPMKVVCL') || client.includes('POORV KSHETRA')) {
        return 'https://mptenders.gov.in';
    }
    if (id.includes('_PDD_') || client.includes('JAMMU') || client.includes('KASHMIR')) {
        return 'https://jktenders.gov.in';
    }
    if (id.includes('_UPCLC_') && client.includes('UTTARAKHAND')) {
        return 'https://uktenders.gov.in';
    }
    if (id.includes('_UTL_') || client.includes('ANDAMAN') || client.includes('LAKSHADWEEP')) {
        return 'https://tendersutl.gov.in/nicgep/app';
    }
    if (id.includes('_EB_') || id.includes('_TNPL_') || id.includes('_MFL_') || client.includes('TAMIL NADU') || client.includes('TAMILNADU') || client.includes('TANGEDCO') || client.includes('TNEB')) {
        return 'https://tntenders.gov.in';
    }
    if (id.includes('_BEST_') || client.includes('MAHARASHTRA') || client.includes('MSEDCL') || client.includes('BEST')) {
        return 'https://mahatenders.gov.in';
    }
    if (client.includes('TRIPURA')) {
        return 'https://tripuratenders.gov.in';
    }
    if (id.includes('_COAL_') || client.includes('COAL INDIA') || client.includes('MCL') || client.includes('SECL') || client.includes('NCL') || client.includes('BCCL') || client.includes('WCL')) {
        return 'https://coalindiatenders.nic.in';
    }
    if (id.includes('_IOCL_') || client.includes('INDIAN OIL') || client.includes('IOCL')) {
        return 'https://iocletenders.nic.in';
    }
    return 'https://etenders.gov.in';
}

// GEPNIC PDF parsing helpers
function first(text, ...patterns) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return (m[1] || m[0]).trim();
  }
  return '';
}

function allMatches(text, re) {
  const rows = [];
  let m;
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = g.exec(text)) !== null) {
    rows.push(m.slice(1).map(s => (s || '').trim()));
  }
  return rows;
}

function parsePdf(text, pdfPath) {
  const t = text.replace(/\r/g, '').replace(/ {2,}/g, ' ');
  const yearMatch = pdfPath.match(/(\d{4})_/);
  const tenderYear = yearMatch ? parseInt(yearMatch[1], 10) : 2025;
  const bidNumLength = (tenderYear >= 2020) ? 7 : 6;

  const tenderId = first(t,
    /Tender\s*ID\s*[:\-]?\s*([A-Z0-9_]+)/i,
    /TenderID\s*[:\-]?\s*([A-Z0-9_]+)/i,
    /(\d{4}_[A-Z]+_\d+_\d+)/
  );

  const tenderRef = first(t,
    /Tender\s*Ref\s*(?:No|Number)\s*[:\-]?\s*([^\n]+)/i
  );

  const tenderTitle = first(t,
    /Tender\s*Title\s*[:\-]?\s*([^\n]{10,})/i,
    /Work\s*Name\s*[:\-]?\s*([^\n]{10,})/i
  );

  const organisation = first(t,
    /Organisation\s*Chain\s*[:\-]?\s*([^\n]+)/i,
    /Organization\s*Chain\s*[:\-]?\s*([^\n]+)/i
  );

  const portalMatch = pdfPath.match(/downloads[\\\/]([^\\\/]+)/);
  const portal = portalMatch ? portalMatch[1] : '';

  const reportDate = first(t,
    /Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4}[^\n]*)/i
  );

  const finBids = [];
  const finSection = t.match(/Financial\s*Evaluation[\s\S]{0,200}?Bid\s*List([\s\S]{0,5000}?)(?:\n\s*(?:Finance\s*Evaluation\s*Summary|Awarded\s*Bids?\s*List|AOC\s*(?:\n|:)|Tender\s*Inviting|Tendering\s*Inviting|Inviting\s*Authority)|\s*$)/i);
  if (finSection) {
    const rows = allMatches(finSection[1],
      /(?:^|\n)\s*(\d{1,2})\s*(\d{6,15})\s*([A-Z0-9 &.\-\/,()\n\r]+?)\s*([\d,]+(?:\.\d+)?)[ \t]*(L-?\d*|H-?\d*|\d+)/ig
    );
    rows.forEach(r => {
      let rnk = r[4].toUpperCase().replace('-', '');
      if (/^\d+$/.test(rnk)) rnk = 'L' + parseInt(rnk, 10);
      else if (rnk === 'L01') rnk = 'L1';
      else if (rnk === 'L02') rnk = 'L2';
      else if (rnk === 'L03') rnk = 'L3';
      
      const combined = r[0] + r[1];
      const sno = combined.substring(0, combined.length - bidNumLength);
      const bidNumber = combined.substring(combined.length - bidNumLength);

      finBids.push({
        sno: sno, bidNumber: bidNumber, bidderName: r[2].replace(/[\n\r]+/g, ' ').trim(),
        value: parseFloat(r[3].replace(/,/g, '')), rank: rnk
      });
    });
  }

  if (finBids.length === 0) {
    const rows = allMatches(t,
      /(?:^|\n)\s*(\d{1,2})\s*(\d{6,15})\s*([A-Z0-9 &.\-\/,()\n\r]+?)\s*([\d,]+(?:\.\d+)?)[ \t]*(L-?\d*|H-?\d*|\d+)/ig
    );
    rows.forEach(r => {
      let rnk = r[4].toUpperCase().replace('-', '');
      if (/^\d+$/.test(rnk)) rnk = 'L' + parseInt(rnk, 10);
      else if (rnk === 'L01') rnk = 'L1';
      else if (rnk === 'L02') rnk = 'L2';
      else if (rnk === 'L03') rnk = 'L3';

      const combined = r[0] + r[1];
      const sno = combined.substring(0, combined.length - bidNumLength);
      const bidNumber = combined.substring(combined.length - bidNumLength);

      finBids.push({
        sno: sno, bidNumber: bidNumber, bidderName: r[2].replace(/[\n\r]+/g, ' ').trim(),
        value: parseFloat(r[3].replace(/,/g, '')), rank: rnk
      });
    });
  }

  const awardedBids = [];
  const awardSection = t.match(/Awarded\s*Bids?\s*List([\s\S]{0,5000}?)(?:\n\s*(?:Bid\s*Opening|Technical\s*Eval|Finance\s*Eval|Tender\s*Inviting|Tendering\s*Inviting|Inviting\s*Authority|Tender\s*Creator)|\s*$)/i);
  if (awardSection) {
    const rows = allMatches(awardSection[1],
      /(?:^|\n)\s*(\d{1,2})\s*(\d{6,15})\s*([A-Z0-9 &.\-\/,()\n\r]+?)\s*(?:INR|USD|EUR)?\s*([\d,]+\.?\d*)/ig
    );
    rows.forEach(r => {
      const combined = r[0] + r[1];
      const sno = combined.substring(0, combined.length - bidNumLength);
      const bidNumber = combined.substring(combined.length - bidNumLength);
      awardedBids.push({ 
        sno: sno, 
        bidNumber: bidNumber, 
        bidderName: r[2].replace(/[\n\r]+/g, ' ').trim(),
        value: parseFloat(r[3].replace(/,/g, '')) 
      });
    });
  }

  const bidsList = [];
  const bidsSection = t.match(/Bids\s*List([\s\S]{0,5000}?)(?:\n\s*(?:Technical\s*Bid\s*Opening|Technical\s*Evaluation|Finance\s*Bid|Finance\s*Evaluation|Awarded\s*Bids?\s*List|AOC\s*(?:\n|:)|Tender\s*Inviting|Tendering\s*Inviting|Inviting\s*Authority)|\s*$)/i);
  if (bidsSection) {
    const rawLines = bidsSection[1]
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    
    const lines = [];
    for (let i = 0; i < rawLines.length; i++) {
      let line = rawLines[i];
      if (line.endsWith('-') && i + 1 < rawLines.length && /^\d{4}$/.test(rawLines[i+1])) {
        line += rawLines[i+1];
        i++;
        if (i + 1 < rawLines.length && /^\d{2}:\d{2}\s*(?:AM|PM)?$/i.test(rawLines[i+1])) {
          line += ' ' + rawLines[i+1];
          i++;
        }
        if (i + 1 < rawLines.length && /^(AM|PM)$/i.test(rawLines[i+1])) {
          line += ' ' + rawLines[i+1];
          i++;
        }
      }
      if (i + 1 < rawLines.length && /\d{2}-[A-Za-z]+-\d{4}\s+\d{2}:\d{2}$/.test(line) && /^(AM|PM)$/i.test(rawLines[i+1])) {
        line += ' ' + rawLines[i+1];
        i++;
      }
      lines.push(line);
    }

    let currentBid = null;
    let state = 0;
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const mStart = line.match(/^(\d{7,10})(.*)$/);
      if (mStart) {
        if (currentBid) bidsList.push(currentBid);
        
        const combined = mStart[1];
        const sno = combined.substring(0, combined.length - bidNumLength);
        const bidNumber = combined.substring(combined.length - bidNumLength);
        let rest = mStart[2].trim();

        let subDate = '';
        const mDateInline = rest.match(/^(.*?)(\d{2}-[A-Za-z]+-\d{4}\s+\d{2}:\d{2}\s+(?:AM|PM))(.*)$/i);
        if (mDateInline) {
          rest = mDateInline[1].trim();
          subDate = mDateInline[2].trim();
        }

        currentBid = {
          sno: sno,
          bidNumber: bidNumber,
          BidNumber: bidNumber,
          bidderName: rest,
          BidderName: rest,
          submittedDate: subDate,
          SubmittedDate: subDate,
          status: '',
          Status: '',
          remarks: '',
          Remarks: '',
          updatedOn: '',
          UpdatedOn: ''
        };
        state = subDate ? 1 : 0;
        continue;
      }
      
      if (!currentBid) continue;
      
      const mSubmittedDate = line.match(/^(\d{2}-[A-Za-z]+-\d{4}\s+\d{2}:\d{2}\s+(?:AM|PM))$/i);
      if (mSubmittedDate) {
        currentBid.submittedDate = mSubmittedDate[1];
        currentBid.SubmittedDate = mSubmittedDate[1];
        state = 1;
        continue;
      }
      
      if (state === 0) {
        currentBid.bidderName += ' ' + line;
        currentBid.BidderName = currentBid.bidderName.trim();
      } else if (state === 1) {
        const mStatus = line.match(/^(Accepted-AOC|Rejected-AOC|Admitted-Technical|Accepted-Technical|Rejected-Technical|Admitted-Finance|Accepted-Finance|Rejected-Finance|Admitted|Rejected|Accepted)(.*)$/i);
        if (mStatus) {
          currentBid.status = mStatus[1];
          currentBid.Status = mStatus[1];
          const rest = mStatus[2].trim();
          
          const mUpdatedOn = rest.match(/^(.*?)(\d{2}-[A-Za-z]+-\d{4}\s+\d{2}:\d{2}\s+(?:AM|PM))$/i);
          if (mUpdatedOn) {
            currentBid.remarks = mUpdatedOn[1].trim();
            currentBid.Remarks = currentBid.remarks;
            currentBid.updatedOn = mUpdatedOn[2];
            currentBid.UpdatedOn = mUpdatedOn[2];
          } else {
            currentBid.remarks = rest;
            currentBid.Remarks = rest;
          }
        } else {
          const mUpdatedOn = line.match(/^(\d{2}-[A-Za-z]+-\d{4}\s+\d{2}:\d{2}\s+(?:AM|PM))$/i);
          if (mUpdatedOn) {
            currentBid.updatedOn = mUpdatedOn[1];
            currentBid.UpdatedOn = mUpdatedOn[1];
          } else {
            currentBid.remarks += (currentBid.remarks ? ' ' : '') + line;
            currentBid.Remarks = currentBid.remarks.trim();
          }
        }
      }
    }
    if (currentBid) bidsList.push(currentBid);
  }

  const contractValue = first(t,
    /Total\s*Contract\s*Value\s*[:\-]?\s*(?:INR)?\s*([\d,]+\.?\d*)/i,
    /Awarded\s*Value\s*[:\-]?\s*(?:INR)?\s*([\d,]+\.?\d*)/i
  );
  const contractDate = first(t,
    /Contract\s*Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4})/i,
    /AOC\s*Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4})/i
  );
  const workDays = first(t,
    /Work\s*Completion\s*Period[^:\n]*[:\-]?\s*(\d+)/i,
    /Completion\s*Period[^:\n]*[:\-]?\s*(\d+)/i
  );
  const updatedBy = first(t,
    /Updated\s*By\s*[:\-]?\s*([A-Z][a-zA-Z ]{2,40})/i
  );
  const awardedCurrency = first(t, /Awarded\s*Currency\s*[:\-]?\s*(INR|USD|EUR)/i) || 'INR';

  const l1 = finBids.find(b => b.rank === 'L1' || b.rank === 'H1');
  let l1Winner = l1 ? l1.bidderName : '';
  let l1Value = l1 ? l1.value : null;

  if (!l1Winner && awardedBids.length > 0) {
    l1Winner = awardedBids[0].bidderName;
    const matchedBid = finBids.find(b => b.bidNumber === awardedBids[0].bidNumber);
    l1Value = matchedBid ? matchedBid.value : (awardedBids[0].value || null);
  }

  return {
    tenderId,
    tenderRef,
    tenderTitle: tenderTitle.slice(0, 300),
    organisation: organisation.slice(0, 200),
    portal,
    reportDate,
    financialBids: finBids,
    awardedBids,
    bids: bidsList,
    contractValue: contractValue ? parseFloat(contractValue.replace(/,/g, '')) : null,
    awardedCurrency,
    contractDate,
    workCompletionDays: workDays ? parseInt(workDays) : null,
    updatedBy,
    l1Winner,
    l1Value,
    totalBids: Math.max(finBids.length, awardedBids.length),
    pdfFile: path.basename(pdfPath)
  };
}

// GEPNIC Scraper
const blockedPortals = new Set();

async function scrapeGepnicTender(browser, page, tenderId, clientName, submittedDate, sourceSheet) {
    const portal = getGepnicPortal(tenderId, clientName);
    if (blockedPortals.has(portal)) {
        throw new Error(`Portal ${portal} is globally blocked (ERR_BLOCKED_BY_CLIENT). Skipping.`);
    }
    
    console.log(`[GEPNIC] Searching ${tenderId} on portal: ${portal}`);
    
    const portalHost = new URL(portal).hostname;
    const portalFolder = path.join(__dirname, 'downloads', portalHost);
    if (!fs.existsSync(portalFolder)) fs.mkdirSync(portalFolder, { recursive: true });

    const tenderFolder = path.join(portalFolder, tenderId);
    if (!fs.existsSync(tenderFolder)) fs.mkdirSync(tenderFolder, { recursive: true });

    const pdfFilename = `stage_summary_${tenderId}.pdf`;
    const pdfPath = path.join(tenderFolder, pdfFilename);

    let portalLoaded = false;
    for (let navRetry = 0; navRetry < 3; navRetry++) {
        try {
            await page.goto(`${portal}/nicgep/app`, { waitUntil: 'domcontentloaded', timeout: 90000 });
            portalLoaded = true;
            break;
        } catch (err) {
            console.warn(`  [Nav] Attempt ${navRetry + 1} failed: ${err.message} at ${portal}`);
            if (err.message.includes('ERR_BLOCKED_BY_CLIENT') || err.message.includes('ERR_NAME_NOT_RESOLVED') || err.message.includes('ERR_CONNECTION_TIMED_OUT')) {
                blockedPortals.add(portal);
                throw new Error(`Portal ${portal} is unreachable (${err.message}). Marking as globally blocked.`);
            }
            if (navRetry === 2) throw new Error(`Failed to load GEPNIC portal ${portal}`);
            await new Promise(r => setTimeout(r, 5000));
        }
    }
    if (!portalLoaded) {
        throw new Error(`Failed to load GEPNIC portal ${portal}`);
    }

    const tendersStatusLinkId = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a'));
        const match = links.find(l => l.innerText && l.innerText.trim() === 'Tenders Status');
        if (match) {
            if (!match.id) match.id = 'temp_tenders_status_link';
            return match.id;
        }
        return null;
    });

    if (!tendersStatusLinkId) {
        throw new Error(`Tenders Status link not found on ${portal}`);
    }

    await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 60000 }),
        page.click(`#${tendersStatusLinkId}`)
    ]);

    const statusPageUrl = page.url();

    let searchSuccess = false;
    let hasResults = false;
    
    console.log(`  Searching with default status '0' (Select)...`);
    
    let consecutiveTimeouts = 0;
    const MAX_CAPTCHA_ATTEMPTS = 12;
    for (let captchaAttempt = 1; captchaAttempt <= MAX_CAPTCHA_ATTEMPTS; captchaAttempt++) {
        try {
            if (!page.url().includes('WebTenderStatusLists')) {
                await page.goto(statusPageUrl, { waitUntil: 'networkidle2', timeout: 30000 });
            }
            consecutiveTimeouts = 0; // reset on successful page interaction

            await page.evaluate(() => {
                try {
                    const clearBtn = Array.from(document.querySelectorAll('input, button')).find(el => (el.value || el.innerText || '').trim().toLowerCase() === 'clear');
                    if (clearBtn) clearBtn.click();
                } catch(e){}
            }).catch(() => {});
            await new Promise(r => setTimeout(r, 800));

            await page.evaluate(() => {
                const idInput = document.querySelector('#tenderId');
                if (idInput) idInput.value = '';
                const kwInput = document.querySelector('#KeyWord');
                if (kwInput) kwInput.value = '';
            });

            // Keep status at default '0' (Select) to search all statuses
            await page.focus('#tenderId');
            await page.type('#tenderId', tenderId, { delay: 20 });

            const solvedText = await solveCaptcha(page);
            if (!solvedText || solvedText.length !== 6) {
                console.log(`    Captcha solve failed (len=${solvedText?.length}). Refreshing...`);
                await page.click('#captcha').catch(() => {});
                await new Promise(r => setTimeout(r, 1500));
                continue;
            }

            await page.evaluate(() => {
                const inp = document.querySelector('#captchaText');
                if (inp) inp.value = '';
            });
            await page.type('#captchaText', solvedText, { delay: 20 });

            await Promise.all([
                page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {}),
                page.click('#Search')
            ]);
            await new Promise(r => setTimeout(r, 1000));

            const isEmpty = await page.evaluate(() => {
                const text = document.body.innerText.toLowerCase();
                return text.includes('no tenders found') || text.includes('no tender found') || text.includes('no records found') || text.includes('search results - nil') || text.includes('data not found') || text.includes('no data found');
            }).catch(() => false);

            if (isEmpty) {
                console.log(`  Tender ${tenderId} not found on this portal (No Tenders Found).`);
                searchSuccess = false;
                break;
            }

            hasResults = await page.evaluate(() => {
                const tables = Array.from(document.querySelectorAll('table'));
                const resTable = tables.find(t => t.innerText.includes('Tender ID') && t.innerText.includes('Title and Ref.No.'));
                if (!resTable) return false;
                const rows = Array.from(resTable.querySelectorAll('tr'));
                return rows.some(r => {
                    const cells = r.querySelectorAll('td');
                    return cells.length >= 6 && /^\d+\.?$/.test(cells[0].innerText.trim());
                });
            }).catch(() => false);

            if (hasResults) {
                console.log(`  Tender results found!`);
                searchSuccess = true;
                break;
            }

            const stillHasCaptcha = await page.evaluate(() => !!document.querySelector('#captchaText')).catch(() => false);
            if (stillHasCaptcha) {
                console.log('    Captcha rejected/incorrect. Retrying...');
                await page.click('#captcha').catch(() => {});
                await new Promise(r => setTimeout(r, 1500));
                continue;
            } else {
                console.warn('    Unexpected page state. Breaking...');
                break;
            }
        } catch (e) {
            console.warn(`    Search attempt ${captchaAttempt}/${MAX_CAPTCHA_ATTEMPTS} error: ${e.message.substring(0, 80)}`);
            // Count consecutive protocol/timeout errors - these mean the browser page is frozen
            if (e.message.includes('timed out') || e.message.includes('Protocol error') || e.message.includes('Session closed')) {
                consecutiveTimeouts++;
                if (consecutiveTimeouts >= 3) {
                    throw new Error(`Browser page frozen after ${consecutiveTimeouts} consecutive timeouts — skipping item`);
                }
                // Try to reload the status page to recover
                await page.goto(statusPageUrl, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
            }
            await new Promise(r => setTimeout(r, 2000));
        }
    }
    if (!searchSuccess && consecutiveTimeouts === 0) {
        console.warn(`[GEPNIC] Max captcha attempts (${MAX_CAPTCHA_ATTEMPTS}) reached for ${tenderId}.`);
    }

    if (!searchSuccess) {
        console.warn(`[GEPNIC] Tender ${tenderId} not found on ${portal}.`);
        return null;
    }

    const resultRow = await page.evaluate((targetId) => {
        const tables = Array.from(document.querySelectorAll('table'));
        const resTable = tables.find(t => t.innerText.includes('Tender ID') && t.innerText.includes('Title and Ref.No.'));
        if (!resTable) return null;
        const rows = Array.from(resTable.querySelectorAll('tr'));
        const dataRow = rows.find(r => {
            const cells = r.querySelectorAll('td');
            return cells.length >= 6 && cells[1].innerText.trim() === targetId;
        });
        if (!dataRow) return null;
        const cells = dataRow.querySelectorAll('td');
        const aTags = dataRow.querySelectorAll('a');
        
        let linkId = '';
        const statusLink = Array.from(aTags).find(a => a.id && a.id.includes('DirectLink'));
        if (statusLink) {
            linkId = statusLink.id;
        } else if (aTags.length > 0) {
            const lastLink = aTags[aTags.length - 1];
            if (!lastLink.id) lastLink.id = 'temp_detail_link';
            linkId = lastLink.id;
        }

        return {
            sNo: cells[0].innerText.trim().replace('.', ''),
            tenderId: cells[1].innerText.trim(),
            titleAndRef: cells[2].innerText.trim(),
            orgChain: cells[3].innerText.trim(),
            stage: cells[4].innerText.trim(),
            linkId: linkId
        };
    }, tenderId);

    if (!resultRow || !resultRow.linkId) {
        throw new Error('Result row or detail link not found');
    }

    console.log('  Navigating to details page...');
    await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle2' }),
        page.click(`#${resultRow.linkId}`)
    ]);

    const detailPageUrl = page.url();

    const detailData = await page.evaluate(() => {
        const getText = (sel) => {
            const el = document.querySelector(sel);
            return el ? el.innerText.trim() : '';
        };

        const tables = Array.from(document.querySelectorAll('table'));
        const stageTable = tables.find(t => {
            const txt = t.innerText;
            return txt.includes('Tender Stage') && (txt.includes('AOC') || txt.includes('Technical') || txt.includes('Financial') || txt.includes('Cancelled') || txt.includes('Retender'));
        });

        const rows = stageTable ? Array.from(stageTable.querySelectorAll('tr')) : [];
        const dataRows = rows.filter(r => {
            const cells = r.querySelectorAll('td');
            return cells.length >= 3 && /^\d+\.?$/.test(cells[0].innerText.trim());
        });

        const stages = dataRows.map(r => {
            const cells = r.querySelectorAll('td');
            return {
                sNo: cells[0].innerText.trim().replace('.', ''),
                stage: cells[1].innerText.trim(),
                status: cells[2].innerText.trim()
            };
        });

        let stagePdfUrl = '';
        const anchors = Array.from(document.querySelectorAll('a'));
        const pdfLink = anchors.find(a => 
            (a.innerText || '').toLowerCase().includes('click link') || 
            (a.innerText || '').toLowerCase().includes('stage summary') ||
            (a.href || '').toLowerCase().includes('directlink_0') ||
            (a.href || '').toLowerCase().includes('tenderstatusdoc')
        );
        if (pdfLink) {
            stagePdfUrl = pdfLink.href;
        }

        return {
            fields: {
                'Organization Chain': getText('#orgChain') || getText('td:nth-child(2)'),
                'Tender Title': getText('#tenderTitle') || getText('h4'),
                'Tender Ref No': getText('#tenderRefNo')
            },
            stages: stages,
            stagePdfUrl: stagePdfUrl
        };
    });

    let cleanTitle = resultRow.titleAndRef;
    let refNo = '';
    const titleMatch = resultRow.titleAndRef.match(/\[(.*?)\]/g);
    if (titleMatch && titleMatch.length >= 2) {
        cleanTitle = titleMatch[0].replace(/\[|\]/g, '').trim();
        refNo = titleMatch[1].replace(/\[|\]/g, '').trim();
    }

    const detailsResult = {
        TenderID: tenderId,
        Portal: portal,
        StatusCategory: resultRow.stage,
        Keyword: 'Participated',
        OrganizationChain: detailData.fields['Organization Chain'] || resultRow.orgChain,
        TenderTitle: detailData.fields['Tender Title'] || cleanTitle,
        TenderRefNo: detailData.fields['Tender Ref No'] || refNo,
        Stages: detailData.stages,
        StageSummaryPdfUrl: detailData.stagePdfUrl,
        DetailPageUrl: detailPageUrl,
        ScrapedAt: new Date().toISOString()
    };

    console.log('  Attempting to download stage summary PDF...');
    const client = await page.target().createCDPSession();
    await client.send('Page.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: tenderFolder
    });

    const newTabPromise = new Promise(resolve => {
        const listener = async target => {
            if (target.type() === 'page') {
                const newPage = await target.page();
                browser.off('targetcreated', listener);
                resolve(newPage);
            }
        };
        browser.on('targetcreated', listener);
        setTimeout(() => {
            browser.off('targetcreated', listener);
            resolve(null);
        }, 8000);
    });

    const clickedSummary = await page.evaluate(() => {
        const anchors = Array.from(document.querySelectorAll('a'));
        const el = anchors.find(a =>
            (a.innerText || '').toLowerCase().includes('click link') ||
            (a.innerText || '').toLowerCase().includes('stage summary') ||
            (a.href || '').toLowerCase().includes('directlink_0') ||
            (a.href || '').toLowerCase().includes('tenderstatusdoc')
        );
        if (el) {
            el.click();
            return true;
        }
        return false;
    });

    let downloadedPdfs = [];

    if (clickedSummary) {
        const popupPage = await newTabPromise;
        if (popupPage) {
            console.log('    Popup page captured. Printing PDF...');
            await popupPage.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }).catch(() => {});
            await new Promise(r => setTimeout(r, 2000));
            
            const isError = await popupPage.evaluate(() => document.body.innerText.includes('Your session in the client area has expired'));
            if (isError) {
                console.warn('    Session expired in popup');
            } else {
                try {
                    await popupPage.pdf({
                        path: pdfPath,
                        format: 'A4',
                        printBackground: true,
                        margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' }
                    });
                    console.log(`    PDF saved: ${pdfPath}`);
                    const relPath = path.relative(__dirname, pdfPath).replace(/\\/g, '/');
                    downloadedPdfs.push(relPath);
                } catch (pdfErr) {
                    console.warn(`    PDF save failed: ${pdfErr.message}`);
                }
            }
            await popupPage.close().catch(() => {});
        } else {
            console.warn('    No popup page captured');
        }
    }

    detailsResult.DownloadedPDFs = downloadedPdfs;
    await page.goto(statusPageUrl, { waitUntil: 'networkidle2' }).catch(() => {});

    return {
        scrapedRow: {
            Portal: portal,
            Keyword: 'Participated',
            SubmittedDate: submittedDate || '',
            SourceSheet: sourceSheet || '',
            StatusCategory: resultRow.stage,
            SNo: resultRow.sNo,
            TenderID: tenderId,
            TitleAndRefNo: resultRow.titleAndRef,
            OrganisationChain: resultRow.orgChain,
            TenderStage: resultRow.stage,
            CleanTitle: cleanTitle,
            RefNo: refNo,
            DownloadedPDFs: downloadedPdfs.join(', ')
        },
        detailResult: detailsResult,
        pdfPath: downloadedPdfs[0] ? pdfPath : null
    };
}

let gemCookiesSet = false;

// GeM Scraper





async function gemLogin() {
    return new Promise(async (resolve) => {
        const browser = await puppeteer.launch({
            headless: false,
            userDataDir: path.join(__dirname, 'chrome_user_data_participated'),
            defaultViewport: null,
            args: ["--start-maximized"]
        });

        const page = await browser.newPage();

        await page.goto(
            "https://fulfilment.gem.gov.in/fulfilment/home",
            {
                waitUntil: "domcontentloaded",
                timeout: 60000
            }
        );
        
        await new Promise(r => setTimeout(r, 4000));

        const isLoggedIn = await page.evaluate(() => {
            const text = document.body.innerText || '';
            return text.includes('Hello ') || 
                   text.includes('Logout') || 
                   !!document.querySelector('a[href*="logout"]');
        });

        if (isLoggedIn && !page.url().includes("sso.gem.gov.in")) {
            console.log("Already logged in! Proceeding...");
            return resolve({ browser, page });
        }

        console.log("-------------------------------------------------");
        console.log("NOT LOGGED IN. PLEASE LOG IN MANUALLY IN THE BROWSER.");
        console.log("1. Click 'Login' on the webpage.");
        console.log("2. Enter your GeM User ID, Password, and solve the CAPTCHA.");
        console.log("3. Once you are successfully on the Dashboard, come back here.");
        console.log("PRESS ENTER IN THIS TERMINAL TO CONTINUE SCRAPING.");
        console.log("-------------------------------------------------");

        process.stdin.resume();
        process.stdin.once("data", async () => {
            console.log("Logged in URL:", page.url());
            console.log("Session verified. Proceeding to scraping...");
            resolve({ browser, page });
        });
    });
}





async function scrapeGemTender(browser, dashboardPage, gemId, clientName, submittedDate, sourceSheet) {
    let pdfExtractedData = [];
    let parsedData = null;
    let detailUrl = '';
    
    console.log(`[GeM] Searching ${gemId}...`);

    for (let attempt = 1; attempt <= 3; attempt++) {
        let bidplusPage = null;
        let page = dashboardPage; // Initially use dashboard page

        try {
            if (!gemCookiesSet) {
                console.log(`  [Attempt ${attempt}/3] Setting GeM session flag...`);
                gemCookiesSet = true;
            }

            if (page.url().includes('sso.gem.gov.in') ) {
                try {
                    const client = await page.target().createCDPSession();
                    await client.send('Network.clearBrowserCookies');
                    console.log('  Cleared Chrome cookies via CDP to force fresh login.');
                } catch(e){}
                throw new Error('session expired');
            }

            if (!page.url().includes('bidplus.gem.gov.in')) {
                console.log('  Navigating to GeM fulfilment home...');
                await page.goto('https://fulfilment.gem.gov.in/fulfilment/home', { waitUntil: 'domcontentloaded', timeout: 60000 });
                
                // Wait for any SSO redirects to finish (sdauth or sso.gem)
                let currentUrl = page.url();
                let waitCount = 0;
                while ((currentUrl.includes('sdauth') || currentUrl.includes('sso.gem')) && waitCount < 10) {
                    console.log('  Waiting for SSO redirect to finish...');
                    await new Promise(r => setTimeout(r, 2000));
                    currentUrl = page.url();
                    waitCount++;
                    
                    if (waitCount === 5) {
                        console.log('  SSO stuck, attempting page reload...');
                        await page.reload({waitUntil: 'domcontentloaded'}).catch(()=>{});
                    }
                    if (waitCount === 8) {
                        console.log('  SSO still stuck, forcing navigation to dashboard...');
                        await page.goto('https://fulfilment.gem.gov.in/fulfilment/home', {waitUntil: 'domcontentloaded'}).catch(()=>{});
                    }
                }
                await new Promise(r => setTimeout(r, 3000));

                console.log('  Finding List of Bids URL...');
                const bidsUrl = await dashboardPage.evaluate(() => {
                    const els = Array.from(document.querySelectorAll('a'));
                    const participated = els.find(el => el.innerText && el.innerText.trim().toUpperCase() === 'PARTICIPATED BIDS');
                    if (participated) return participated.href;
                    const listBids = els.find(el => el.innerText && el.innerText.trim().toUpperCase() === 'LIST OF BIDS');
                    return listBids ? listBids.href : null;
                });
                
                if (bidsUrl) {
                    if (bidsUrl.startsWith('javascript:')) {
                        console.log(`  Executing javascript redirect to List of Bids (launching new tab)...`);
                        const newTargetPromise = browser.waitForTarget(target => target.opener() === dashboardPage.target(), { timeout: 15000 });
                        await dashboardPage.evaluate((url) => { eval(url.replace('javascript:', '')); }, bidsUrl);
                        const newTarget = await newTargetPromise;
                        bidplusPage = await newTarget.page();
                        page = bidplusPage; // Switch context to the new tab!
                        await new Promise(r => setTimeout(r, 6000));
                    } else if (bidsUrl !== dashboardPage.url()) {
                        console.log(`  Navigating directly to Bids portal (launching new tab)...`);
                        bidplusPage = await browser.newPage();
                        page = bidplusPage;
                        await page.goto(bidsUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
                        await new Promise(r => setTimeout(r, 4000));
                    }
                } else {
                    console.log('  WARNING: Could not find List of Bids URL in navigation. Searching page blindly...');
                }
            } else {
                console.log('  Already on bidplus portal, proceeding directly to search...');
            }

            // We'll relax the verification check just in case the ID is different on the fulfilment page
            const onSearchPage = await page.evaluate(() => {
                return !!document.querySelector('#searchBid') || !!document.querySelector('input[type="text"]');
            });
            if (!onSearchPage) {
                throw new Error('Not on GeM search page — possible redirect or block (No search input found)');
            }
            // Check Bids/RAs Already Submitted/Participated checkbox
            console.log('  Selecting Participated Bids tick...');
            await page.evaluate(() => {
                const labels = Array.from(document.querySelectorAll('label, span, div'));
                const submitLabel = labels.find(l => l.innerText && l.innerText.toUpperCase().includes('ALREADY SUBMITTED/PARTICIPATED'));
                if (submitLabel) {
                    const input = document.getElementById(submitLabel.getAttribute('for')) || submitLabel.querySelector('input');
                    if (input && !input.checked) { input.click(); }
                    else { submitLabel.click(); }
                } else {
                    // Fallback to BID/RA if participated label not found
                    const bidLabel = labels.find(l => l.innerText && (l.innerText.toUpperCase().includes('BID/RQ') || l.innerText.toUpperCase().includes('BID/RA')));
                    if (bidLabel) bidLabel.click();
                }
            });
            await new Promise(r => setTimeout(r, 1500));

            if (page.url().includes('sso.gem.gov.in') ) {
                try {
                    const client = await page.target().createCDPSession();
                    await client.send('Network.clearBrowserCookies');
                    console.log('  Cleared Chrome cookies via CDP to force fresh login.');
                } catch(e){}
                throw new Error('session expired');
            }

            console.log('  Entering GeM ID...');
            await page.evaluate(() => {
                const searchInput = document.querySelector('#searchBid') || document.querySelector('input[type="text"]');
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
            });
            const searchSelector = await page.evaluate(() => document.querySelector('#searchBid') ? '#searchBid' : 'input[type="text"]');
            await page.type(searchSelector, gemId, { delay: 50 });
            await new Promise(r => setTimeout(r, 1000));

            // Select "Exact Search"
            console.log('  Selecting Exact Search...');
            await page.evaluate(() => {
                const btns = Array.from(document.querySelectorAll('button, a'));
                const dropdownBtn = btns.find(b => b.innerText && b.innerText.includes('Contains'));
                if (dropdownBtn) {
                    dropdownBtn.click();
                } else {
                    const exact = Array.from(document.querySelectorAll('label, button, a, span')).find(b => b.innerText && b.innerText.trim().toUpperCase() === 'EXACT SEARCH');
                    if (exact) exact.click();
                }
            });
            await new Promise(r => setTimeout(r, 800));
            console.log('  Submitting Search...');
            const searchNavPromise = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(()=>{});
            await page.evaluate(() => {
                const links = Array.from(document.querySelectorAll('ul.dropdown-menu a, .dropdown-menu a, a, span, label'));
                const exactLink = links.find(l => l.innerText && l.innerText.toUpperCase().includes('EXACT'));
                if (exactLink) exactLink.click();

                const searchIcon = document.querySelector('.fa-search');
                if (searchIcon) {
                    const btn = searchIcon.closest('button') || searchIcon.closest('a');
                    if (btn) btn.click();
                }
            }).catch(e => {
                if (!e.message.includes('Execution context was destroyed') && !e.message.includes('navigating')) throw e;
            });
            await searchNavPromise;
            await new Promise(r => setTimeout(r, 6000)); // Wait for search results to load

            // Check if any results appeared (either cards or table rows)
            const hasResults = await page.evaluate((id) => {
                // If there's a block with class 'block_header', the results might be inside it
                const items = document.querySelectorAll('.card, .bid_indicator, .bid-card, .list-group-item');
                // The GeM ID might be split with spaces or just hidden inside an attribute
                return items.length > 0;
            }, gemId);

            if (!hasResults) {
                throw new Error('No bid results found on search page for this GeM ID');
            }

            // Extract the result page URL directly from the anchor href
            const resultHref = await page.evaluate((id) => {
                const links = Array.from(document.querySelectorAll('a'));
                for (const a of links) {
                    if (a.href && (a.href.includes('getSinglePacketResultView') || a.href.includes('bidResult') || a.href.includes('showbidDocument') || a.href.includes('bidDetails') || a.href.includes('view_bid_results'))) {
                        return a.href;
                    }
                }
                
                // If not found by specific href substring, find the row containing the ID and get the first action link
                const rows = Array.from(document.querySelectorAll('tr, .card, .list-group-item, .bid_indicator'));
                const row = rows.find(r => r.innerText.includes(id));
                if (row) {
                    const actionLinks = Array.from(row.querySelectorAll('a'));
                    // Prefer a link that looks like a button or says View/Details
                    const bestLink = actionLinks.find(a => a.innerText && (a.innerText.includes('View') || a.innerText.includes('Detail') || a.innerText.includes('Result'))) || actionLinks[0];
                    if (bestLink && bestLink.href) return bestLink.href;
                }
                
                return null;
            }, gemId);

            // Extract basic info from the row/card in case we can't navigate to the details page
            const basicInfo = await page.evaluate((id) => {
                const rows = Array.from(document.querySelectorAll('.card, .bid_indicator, .bid-card, .border, table tbody tr'));
                const row = rows.find(r => r.innerText.includes(id));
                if (!row) return null;
                
                let status = 'GeM Tender';
                let title = 'GeM Items';
                let org = '';
                
                // Try card format
                const statusEl = row.innerText.match(/Status:\s*(.+)/i);
                if (statusEl) status = statusEl[1].trim();
                const itemEl = row.innerText.match(/Items:\s*(.+)/i);
                if (itemEl) title = itemEl[1].trim();
                const deptEl = row.innerText.match(/Department Name[^:]*:\s*([^\n]+)/i);
                if (deptEl) org = deptEl[1].trim();
                
                // If we didn't find card format, just dump the row text
                if (title === 'GeM Items' && row.innerText.length > 20) {
                    const parts = row.innerText.split('\n').filter(p => p.trim());
                    if (parts.length > 2) title = parts[1] || parts[2];
                }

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

            detailUrl = resultHref;

            if (resultHref.includes('showbidDocument') || resultHref.toLowerCase().endsWith('.pdf')) {
                console.log('  Result is a direct PDF document. Skipping navigation and using basic info.');
                if (basicInfo) {
                    parsedData = {
                        title: `${basicInfo.title}\n${basicInfo.org}`.trim(),
                        statusText: basicInfo.status,
                        tablesInfo: [], id: gemId, timestamp: new Date().toISOString(), url: resultHref
                    };
                    if (bidplusPage) await bidplusPage.close().catch(()=>{});
                    break;
                }
            } else if (resultHref.includes('getBidResultView')) {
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
                await page.goto(resultHref, { waitUntil: 'networkidle2', timeout: 40000 }).catch(e => {
                    if (e.message.includes('ERR_ABORTED')) {
                        console.log('  Navigation aborted (likely a PDF download started). Proceeding with basic info...');
                    } else {
                        throw e;
                    }
                });
            }

            // Wait for any secondary redirects/navigation to settle
            await new Promise(r => setTimeout(r, 3000));
            // If page is still navigating, wait a bit more
            await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 5000 }).catch(() => {});
            await new Promise(r => setTimeout(r, 1000));            
            detailUrl = page.url().includes('bidplus') ? page.url() : resultHref;
            console.log('  Result page URL:', detailUrl);

            // Verify we are NOT on the homepage
            if (detailUrl.includes('gem.gov.in') && !detailUrl.includes('bidplus.gem.gov.in')) {
                throw new Error('Redirected to homepage unexpectedly');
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
            if (bidplusPage) await bidplusPage.close().catch(()=>{});
            break;
        } catch (err) {
            if (bidplusPage) await bidplusPage.close().catch(()=>{});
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
        },
        page: dashboardPage // Return the pristine dashboard tab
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
                    } else if (gemMatch) { /* Skip GeM */ }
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

            // Sort by type (GeM first) then by year descending to process newest first
            uniqueTenders.sort((a,b) => {
                if (a.type === 'GeM' && b.type !== 'GeM') return -1;
                if (a.type !== 'GeM' && b.type === 'GeM') return 1;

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

            console.log('Launching browser for Participated Tenders scraper without GeM...');
            const browser = await puppeteer.launch({ headless: false, defaultViewport: null, args: ['--start-maximized', '--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-setuid-sandbox'], userDataDir: path.join(__dirname, 'chrome_user_data_participated') });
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
                            }
                            if (t.type === 'GeM' && result.pdfData) {
                                pdfExtractedData = pdfExtractedData.filter(x => x.tenderId !== t.id);
                                pdfExtractedData.push(result.pdfData);
                                writeJsonFileSync(OUTPUT_PDF_JSON_PATH, pdfExtractedData);
                                console.log(`    ✓ Updated pdf_extracted_data.json with GeM tables`);
                            }
                            if (result.page) {
                                page = result.page;
                            }

                            console.log(`    ✓ Successfully scraped and updated database for: ${t.id}`);
                        }

                    } catch (itemErr) {
                        console.error(`  [Item Error] Failed to process ${t.id}: ${itemErr.message}`);
                        if (itemErr.message.includes('protocol') || itemErr.message.includes('close') || itemErr.message.includes('detached') || itemErr.message.includes('session expired') || itemErr.message.includes('session')) {
                            throw itemErr;
                        }
                    }

                    await new Promise(r => setTimeout(r, 3000));
                }

            } catch (fatalErr) {
                console.error(`Fatal browser error: ${fatalErr.message}. Re-creating browser on next pass...`);
                await browser.close().catch(() => {});
                if (fatalErr.message.includes('session expired')) {
                    try {
                        const fs = require('fs');
                        const path = require('path');
                        const dir = path.join(__dirname, 'chrome_user_data_participated');
                        if (fs.existsSync(dir)) {
                            fs.rmSync(dir, { recursive: true, force: true });
                            console.log('Wiped Chrome user data directory to force clean login.');
                        }
                    } catch(e) {
                        console.log('Failed to wipe directory: ' + e.message);
                    }
                }
            } finally {
                // Browser is already closed above, but we can do it again safely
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
