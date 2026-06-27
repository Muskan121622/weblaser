/**
 * parse_pdf_data.js
 * Walks all downloads sub-folders, reads every PDF with pdf-parse,
 * extracts key tender fields and writes pdf_extracted_data.json
 */

const fs   = require('fs');
const path = require('path');

let pdfParse;
try {
  pdfParse = require('pdf-parse');
} catch (e) {
  console.error('pdf-parse not found. Run: npm install pdf-parse');
  process.exit(1);
}

// ── helpers ───────────────────────────────────────────────────────────────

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
  // Normalise whitespace but keep newlines for pattern matching
  const t = text.replace(/\r/g, '').replace(/ {2,}/g, ' ');

  // Year and Bid Number length detection
  const yearMatch = pdfPath.match(/(\d{4})_/);
  const tenderYear = yearMatch ? parseInt(yearMatch[1], 10) : 2025;
  const bidNumLength = (tenderYear >= 2020) ? 7 : 6;

  // ── Tender ID ──────────────────────────────────────────────────────────
  const tenderId = first(t,
    /Tender\s*ID\s*[:\-]?\s*([A-Z0-9_]+)/i,
    /TenderID\s*[:\-]?\s*([A-Z0-9_]+)/i,
    /(\d{4}_[A-Z]+_\d+_\d+)/
  );

  // ── Tender Ref No ──────────────────────────────────────────────────────
  const tenderRef = first(t,
    /Tender\s*Ref\s*(?:No|Number)\s*[:\-]?\s*([^\n]+)/i
  );

  // ── Tender Title ───────────────────────────────────────────────────────
  const tenderTitle = first(t,
    /Tender\s*Title\s*[:\-]?\s*([^\n]{10,})/i,
    /Work\s*Name\s*[:\-]?\s*([^\n]{10,})/i
  );

  // ── Organisation ──────────────────────────────────────────────────────
  const organisation = first(t,
    /Organisation\s*Chain\s*[:\-]?\s*([^\n]+)/i,
    /Organization\s*Chain\s*[:\-]?\s*([^\n]+)/i
  );

  // ── Portal (derive from path) ──────────────────────────────────────────
  const portalMatch = pdfPath.match(/downloads[\\\/]([^\\\/]+)/);
  const portal = portalMatch ? portalMatch[1] : '';

  // ── Date ──────────────────────────────────────────────────────────────
  const reportDate = first(t,
    /Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4}[^\n]*)/i
  );

  // ── Financial Evaluation Bid List ─────────────────────────────────────
  // Typical pattern: serial · bid-number · bidder name · value · rank (L1/L2…)
  const finBids = [];

  // Pattern 1: lines with or without spaces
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

  // Pattern 2: fallback – scan whole doc for L1/L2 bid lines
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

  // ── Awarded Bids ──────────────────────────────────────────────────────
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

  // ── Bids List ─────────────────────────────────────────────────────────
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

        // Check if bidder name ends with a submitted date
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

  // ── Contract / AOC ────────────────────────────────────────────────────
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

  // ── Bid Opening Dates ──────────────────────────────────────────────────
  // Technical Bid Opening Date: from "Technical Bid Opening Date: dd-MMM-yyyy hh:mm AM"
  // or from "Updated On : dd-MMM-yyyy hh:mm PM" inside the Technical Bid Opening Summary block
  const techBidOpeningDate = first(t,
    /Technical\s*Bid\s*Opening\s*Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?)/i,
    /(?:Type\s*:\s*Technical[\s\S]{0,300}?Updated\s*On\s*:\s*)(\d{2}-[A-Za-z]+-\d{4}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?)/i
  );
  // Financial Bid Opening Date: from explicit label or from Finance Bid Opening Summary block
  const finBidOpeningDate = first(t,
    /Financial\s*Bid\s*Opening\s*Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?)/i,
    /Finance\s*Bid\s*Opening\s*Date\s*[:\-]?\s*(\d{2}-[A-Za-z]+-\d{4}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?)/i,
    /(?:Type\s*:\s*Finance[\s\S]{0,300}?Updated\s*On\s*:\s*)(\d{2}-[A-Za-z]+-\d{4}(?:\s+\d{1,2}:\d{2}\s*(?:AM|PM))?)/i
  );

  // ── L1 winner name ─────────────────────────────────────────────────────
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
    techBidOpeningDate: techBidOpeningDate || '',
    finBidOpeningDate: finBidOpeningDate || '',
    updatedBy,
    l1Winner,
    l1Value,
    totalBids: Math.max(finBids.length, awardedBids.length),
    pdfFile: path.basename(pdfPath)
  };
}

// ── Walk directories ──────────────────────────────────────────────────────

function walkPdfs(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkPdfs(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
      results.push(full);
    }
  }
  return results;
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main() {
  const downloadsDir = path.join(__dirname, 'downloads');
  const outFile      = path.join(__dirname, 'pdf_extracted_data.json');

  const pdfs = walkPdfs(downloadsDir);
  console.log(`Found ${pdfs.length} PDFs. Parsing…`);

  const results = [];
  let ok = 0, fail = 0;

  for (let i = 0; i < pdfs.length; i++) {
    const pdfPath = pdfs[i];
    process.stdout.write(`\r[${i+1}/${pdfs.length}] ${path.basename(pdfPath)}`.padEnd(80));
    try {
      const buf  = fs.readFileSync(pdfPath);
      const data = await pdfParse(buf, { max: 10 }); // limit to first 10 pages
      const rec  = parsePdf(data.text, pdfPath);
      rec.pdfPath = pdfPath.replace(__dirname + path.sep, '');
      results.push(rec);
      ok++;
    } catch (e) {
      fail++;
      results.push({
        tenderId: '', portal: '', pdfFile: path.basename(pdfPath),
        pdfPath: pdfPath.replace(__dirname + path.sep, ''),
        error: e.message, financialBids: [], awardedBids: []
      });
    }
  }

  console.log(`\n\nDone. OK: ${ok}  Errors: ${fail}`);
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2), 'utf8');
  console.log(`Saved → ${outFile}`);
}

main().catch(console.error);
