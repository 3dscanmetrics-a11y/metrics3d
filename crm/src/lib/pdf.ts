// @ts-ignore
import PDFDocument from 'pdfkit/js/pdfkit.standalone.js';
import { PDF_LOGO as base64Logo } from './pdf-logo';
import { calculateEstimateRange, DEFAULT_PRICING, isHighPrecisionAccuracy } from './pricing';
import { resolveLeadPricingInputs } from './financials';
import {
  FNB_SWIFT_CODE,
  convertFromZar,
  convertToZar,
  formatMoney,
  formatZeroLineStatus,
  normalizeCurrency,
  normalizeExchangeRate,
} from './specialConditions';

const formatZAR = (val: number) =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(val || 0);

const pluralDays = (n: number) => (n === 1 ? '1 Day' : `${n} Days`);

export function generateQuotePDF(lead: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 40, size: 'A4', autoFirstPage: true });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk: any) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const today = new Date();
      const issueDate = today.toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
      const quoteNo = `QT-${String(lead.id || '001').slice(0, 8).toUpperCase()}`;

      // Helper function to draw top header bar on T&C pages
      const drawHeaderBar = () => {
        // Logo Graphic
        if (base64Logo) {
          doc.image(base64Logo, 40, 30, { fit: [32, 32], align: 'center', valign: 'center' });
        } else {
          doc.circle(55, 45, 14).fill('#ea580c');
          doc.rect(49, 36, 12, 16).fill('#0f172a');
          doc.circle(55, 42, 3).fill('#ffffff');
        }

        doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold').text('3D Scan Metrics Laser Scanning', 78, 33);
        doc.fillColor('#475569').fontSize(8).font('Helvetica-Oblique').text('A Freelance Geomatics ZA Company', 78, 46);
        doc.fontSize(7.5).font('Helvetica').fillColor('#64748b')
           .text('Reg: 2018/643721/07  |  isaiah@3dscanmetrics.co.za  |  www.3dscanmetrics.co.za  |  +27 82 733 6873', 78, 56);
        
        doc.moveTo(40, 68).lineTo(555, 68).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
      };

      // ==========================================
      // PAGE 1: FORMAL QUOTATION
      // ==========================================

      // Official Logo
      if (base64Logo) {
        doc.image(base64Logo, 40, 32, { fit: [50, 50], align: 'center', valign: 'center' });
      } else {
        doc.circle(65, 55, 22).fill('#ea580c');
        doc.rect(57, 42, 16, 24).fill('#0f172a');
        doc.circle(65, 50, 4).fill('#ffffff');
      }

      // Company Info (Left Header)
      doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('3D Scan Metrics Laser Scanning', 98, 38);
      doc.fillColor('#475569').fontSize(8.5).font('Helvetica-Oblique').text('A Freelance Geomatics ZA Company', 98, 53);
      doc.fontSize(8).font('Helvetica').fillColor('#64748b');
      doc.text('Reg: 2018/643721/07', 98, 65);
      doc.text('isaiah@3dscanmetrics.co.za', 98, 75);
      doc.text('www.3dscanmetrics.co.za', 98, 85);
      doc.text('Contact Person: Isaiah Mpofu', 98, 95);
      doc.text('Cell: +27 82 733 6873', 98, 105);

      const expiryDateObj = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
      const expiryDateStr = expiryDateObj.toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });

      // Quote Metadata (Right Header)
      doc.fillColor('#ea580c').fontSize(12).font('Helvetica-Bold').text('QUOTATION', 360, 32, { align: 'right' });
      doc.fillColor('#0f172a').fontSize(8.5).font('Helvetica-Bold').text(`Quote #: ${quoteNo}`, 360, 47, { align: 'right' });
      doc.fillColor('#475569').fontSize(8).font('Helvetica').text(`Issue Date: ${issueDate}`, 360, 58, { align: 'right' });
      doc.fillColor('#ea580c').fontSize(8).font('Helvetica-Bold').text(`Valid Until: ${expiryDateStr}`, 360, 68, { align: 'right' });

      doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Quote to: ', 330, 82, { continued: true });
      doc.font('Helvetica').text(lead.company || lead.name || 'Valued Client');

      doc.font('Helvetica-Bold').text('Contact Person: ', 330, 93, { continued: true });
      doc.font('Helvetica').text(lead.name || '');

      doc.font('Helvetica-Bold').text('Email: ', 330, 104, { continued: true });
      doc.font('Helvetica').text(lead.email || '');

      if (lead.phone) {
        doc.font('Helvetica-Bold').text('Cell: ', 330, 115, { continued: true });
        doc.font('Helvetica').text(lead.phone);
      }

      // Separator Line
      doc.moveTo(40, 132).lineTo(555, 132).strokeColor('#e2e8f0').lineWidth(1).stroke();

      // Resolve pricing & payload inputs using shared single-source-of-truth helper
      const resolved = resolveLeadPricingInputs(lead);
      const {
        delivList,
        customItems,
        isCustomBoq,
        complexity,
        access,
        accuracy,
        bimLevel,
        systems,
        area,
        areaUnknown,
        areaBucket,
        includeTravel,
        travelAccommodationCost,
        distanceKm,
        finalPrice,
        currency,
        exchangeRate,
        customItemsCurrency,
        firmAmountDisplay,
        specialConditions,
      } = resolved;

      // Calculate exact itemized breakdown & timeline from pricing calculator engine
      const estRange = calculateEstimateRange(DEFAULT_PRICING, {
        area,
        complexity,
        deliverables: delivList,
        access,
        accuracy,
        bimLevel,
        systems,
        areaUnknown,
        areaBucket,
        includeTravel,
        currency,
        travelAccommodationCost,
        distanceKm,
        finalPrice,
      });

      const formattedDelivs = delivList.map((d: string) => {
        if (d === 'raw') return 'Registered Point Cloud (.E57 / .RCP / .LAS)';
        if (d === 'viewer') return 'Web-Based 3D Point Cloud Viewer';
        if (d === 'cad') return '2D CAD Floor Plans (.DWG)';
        if (d === 'topo') return 'Topographical Survey / Mesh';
        if (d === 'bim') return `3D Revit Model (LOD ${bimLevel})`;
        return d;
      }).join(', ');

      const captureMethodLabel = isHighPrecisionAccuracy(String(accuracy))
        ? 'High Precision — Terrestrial TLS Only (±2mm)'
        : 'Standard — Hybrid TLS Control + SLAM Infill (±5–10mm)';

      const fieldDays = isCustomBoq
        ? Math.max(1, Number(lead.fieldDays) || estRange.fieldDays || 1)
        : Math.max(1, estRange.fieldDays || 1);
      const processDays = isCustomBoq
        ? Math.max(1, Number(lead.processDays) || estRange.processDays || 1)
        : Math.max(1, estRange.processDays || 1);
      const totalDays = Math.max(1, fieldDays + processDays);

      // Project Specifications Header (dynamic height advancement — zero overlap)
      let y = 142;
      const writeMetaRow = (label: string, value: string) => {
        const fullText = `${label} ${value}`;
        doc.fontSize(9.5).font('Helvetica-BoldOblique').fillColor('#0f172a');
        const measuredH = doc.heightOfString(fullText, { width: 515 });
        doc
          .text(`${label} `, 40, y, { width: 515, continued: true })
          .font('Helvetica-Oblique')
          .text(value);
        const renderedH = Math.max(measuredH, doc.y - y);
        y += renderedH + 4;
      };

      writeMetaRow('Project:', String(lead.project || '3D Laser Scanning & As-Built Verification'));
      writeMetaRow('Capture Method:', captureMethodLabel);
      writeMetaRow('Deliverables:', formattedDelivs || '3D Laser Scanning Data');
      writeMetaRow(
        'Timeframe:',
        `${totalDays === 1 ? '1 Business Day' : `${totalDays} Business Days`} (${pluralDays(fieldDays)} On-site, ${pluralDays(processDays)} Processing)`
      );

      // ==========================================
      // ITEMIZED SCOPE / BILL OF QUANTITIES TABLE
      // ==========================================
      y += 10;

      let displayTotal = 0;

      if (isCustomBoq) {
        const displayItems = customItems.map((item: any) => {
          const qtyRaw = item.quantity != null && item.quantity !== '' ? Number(item.quantity) : 1;
          const qty = Number.isFinite(qtyRaw) ? Math.max(0, qtyRaw) : 1;
          const rawUnit = Number(item.unitPrice ?? item.unitPriceZar ?? 0) || 0;
          const explicitTotal = item.total ?? item.totalZar;
          const rawTotal =
            explicitTotal != null && explicitTotal !== '' && Number.isFinite(Number(explicitTotal))
              ? Number(explicitTotal)
              : qty * rawUnit;
          let unitPrice = Math.round(rawUnit * 100) / 100;
          let itemTotal = Math.round(rawTotal * 100) / 100;
          if (customItemsCurrency !== currency) {
            if (customItemsCurrency === 'USD') {
              unitPrice = convertToZar(rawUnit, 'USD', exchangeRate);
              itemTotal = convertToZar(rawTotal, 'USD', exchangeRate);
            } else {
              unitPrice = convertFromZar(rawUnit, 'USD', exchangeRate);
              itemTotal = convertFromZar(rawTotal, 'USD', exchangeRate);
            }
          }
          return {
            description: String(item.description || 'Custom Scope Item'),
            quantity: qty,
            unitPrice,
            total: itemTotal,
          };
        });

        displayTotal =
          Math.round(displayItems.reduce((sum: number, it: { total: number }) => sum + it.total, 0) * 100) / 100;

        const drawCustomBoqHeader = () => {
          doc.rect(40, y, 515, 20).fill('#0f172a');
          doc.fillColor('#ffffff').fontSize(8.5).font('Helvetica-Bold');
          doc.text('Bill of Quantities / Scope Description', 48, y + 5, { width: 280 });
          doc.text('Qty', 335, y + 5, { width: 35, align: 'center' });
          doc.text(`Unit Price (${currency})`, 375, y + 5, { width: 85, align: 'right' });
          doc.text(`Amount (${currency})`, 465, y + 5, { width: 80, align: 'right' });
          y += 20;
        };

        drawCustomBoqHeader();

        displayItems.forEach((item: { description: string; quantity: number; unitPrice: number; total: number }, idx: number) => {
          const label = item.description;
          doc.fontSize(8).font('Helvetica');
          const rowHeight = Math.max(18, doc.heightOfString(label, { width: 280 }) + 6);

          if (y + rowHeight > 740) {
            doc.addPage();
            drawHeaderBar();
            y = 80;
            drawCustomBoqHeader();
          }

          const isBg = idx % 2 === 1;
          if (isBg) doc.rect(40, y, 515, rowHeight).fill('#f8fafc');

          doc.fillColor('#334155').fontSize(8).font('Helvetica');
          doc.text(label, 48, y + 3, { width: 280 });
          doc.text(String(item.quantity), 335, y + 3, { width: 35, align: 'center' });
          if (item.total === 0) {
            const zeroStatus = formatZeroLineStatus(label);
            doc.fillColor('#64748b').font('Helvetica').text('—', 375, y + 3, { width: 85, align: 'right' });
            doc.fillColor('#64748b').font('Helvetica').text(zeroStatus, 465, y + 3, { width: 80, align: 'right' });
          } else {
            doc.text(formatMoney(item.unitPrice, currency), 375, y + 3, { width: 85, align: 'right' });
            doc.fillColor('#0f172a').font('Helvetica-Bold').text(formatMoney(item.total, currency), 465, y + 3, { width: 80, align: 'right' });
          }

          y += rowHeight;
        });

      } else {
        const rawLines = estRange.breakdown.lines;
        const quoteTotalZar = resolved.finalPrice || estRange.mid;
        const sumRaw = rawLines.reduce((acc, l) => acc + (l.amount || 0), 0);

        // Proportionally scale ZAR line items so ZAR table sum matches firm quoteTotalZar down to the cent
        let lines = rawLines.map((l) => ({ ...l }));
        if (sumRaw > 0 && Math.abs(quoteTotalZar - sumRaw) > 0.01) {
          const scale = quoteTotalZar / sumRaw;
          let runningSum = 0;
          const nonZeroCount = lines.filter((l) => l.amount > 0).length;
          let processedCount = 0;

          lines = lines.map((line) => {
            if (line.amount === 0) return line;
            processedCount++;
            let scaledAmount = Math.round(line.amount * scale * 100) / 100;
            runningSum = Math.round((runningSum + scaledAmount) * 100) / 100;

            // Adjust last non-zero line for exact rounding balance
            if (processedCount === nonZeroCount) {
              const diff = Math.round((quoteTotalZar - runningSum) * 100) / 100;
              scaledAmount = Math.round((scaledAmount + diff) * 100) / 100;
            }
            return { ...line, amount: scaledAmount };
          });
        }

        // Convert to display currency and balance rounding on the last non-zero line so sum === displayTotal to the exact cent
        displayTotal =
          currency === 'USD' && firmAmountDisplay && firmAmountDisplay > 0
            ? Math.round(firmAmountDisplay * 100) / 100
            : convertFromZar(quoteTotalZar, currency, exchangeRate);

        const nonZeroDisplayCount = lines.filter((l) => l.amount > 0).length;
        let displayRunningSum = 0;
        let displayProcessed = 0;
        const displayLines = lines.map((line) => {
          if (line.amount === 0) return line;
          displayProcessed++;
          let convertedAmount = convertFromZar(line.amount, currency, exchangeRate);
          displayRunningSum = Math.round((displayRunningSum + convertedAmount) * 100) / 100;
          if (displayProcessed === nonZeroDisplayCount) {
            const diff = Math.round((displayTotal - displayRunningSum) * 100) / 100;
            convertedAmount = Math.round((convertedAmount + diff) * 100) / 100;
          }
          return { ...line, amount: convertedAmount };
        });

        const drawCalcTableHeader = () => {
          doc.rect(40, y, 515, 20).fill('#0f172a');
          doc.fillColor('#ffffff').fontSize(8.5).font('Helvetica-Bold');
          doc.text('Itemised Technical Scope Description', 48, y + 5, { width: 325 });
          doc.text('Category / Status', 375, y + 5, { width: 80, align: 'center' });
          doc.text(`Cost (${currency})`, 460, y + 5, { width: 85, align: 'right' });
          y += 20;
        };

        drawCalcTableHeader();

        // Render Itemized Rows from Calculator Breakdown
        displayLines.forEach((line, idx) => {
          doc.fontSize(8).font('Helvetica');
          const rowHeight = Math.max(18, doc.heightOfString(line.label, { width: 325 }) + 6);

          if (y + rowHeight > 740) {
            doc.addPage();
            drawHeaderBar();
            y = 80;
            drawCalcTableHeader();
          }

          const isBg = idx % 2 === 1;
          if (isBg) doc.rect(40, y, 515, rowHeight).fill('#f8fafc');

          doc.fillColor('#334155').fontSize(8).font('Helvetica');
          doc.text(line.label, 48, y + 3, { width: 325 });

          let statusText = 'Scope Item';
          const lowerLabel = line.label.toLowerCase();
          if (lowerLabel.includes('travel')) {
            statusText = 'Logistics';
          } else if (line.amount === 0) {
            statusText = lowerLabel.includes('free') ? 'Free (<=30km)' : 'Included';
          } else if (
            lowerLabel.includes('field capture') ||
            lowerLabel.includes('mobilisation') ||
            lowerLabel.includes('site access')
          ) {
            statusText = 'Fieldwork';
          } else if (
            lowerLabel.includes('registration') ||
            lowerLabel.includes('2d cad') ||
            lowerLabel.includes('bim') ||
            lowerLabel.includes('topographical') ||
            lowerLabel.includes('viewer') ||
            lowerLabel.includes('deliverable')
          ) {
            statusText = 'Deliverable';
          }

          doc.fillColor('#64748b').fontSize(7.5).text(statusText, 375, y + 3.5, { width: 80, align: 'center' });

          const costStr = line.amount === 0 ? 'Included' : formatMoney(line.amount, currency);
          doc
            .fillColor(line.amount === 0 ? '#64748b' : '#0f172a')
            .fontSize(8)
            .font(line.amount > 0 ? 'Helvetica-Bold' : 'Helvetica')
            .text(costStr, 460, y + 3, { width: 85, align: 'right' });

          y += rowHeight;
        });
      }

      // Compute dynamic height for orange Grand Total banner so long project titles never clip
      const totalBarTitle = `${lead.project || '3D Laser Scanning Project'} - Total Quote`;
      doc.fontSize(9.5).font('Helvetica-Bold');
      const totalTitleHeight = doc.heightOfString(totalBarTitle, { width: 315 });
      const totalBarHeight = Math.max(24, totalTitleHeight + 12);
      const bankingBoxHeight = currency === 'USD' ? 104 : 80;

      // Page-break guard before Grand Total bar + VAT strip + Banking Details box
      if (y + totalBarHeight + 18 + 10 + bankingBoxHeight + 15 > 785) {
        doc.addPage();
        drawHeaderBar();
        y = 80;
      }

      // GRAND TOTAL ROW
      doc.rect(40, y, 515, totalBarHeight).fill('#ea580c');
      doc.fillColor('#ffffff').fontSize(9.5).font('Helvetica-Bold');
      doc.text(totalBarTitle, 48, y + 6, { width: 315 });
      const amountTopOffset = Math.max(6, (totalBarHeight - 12) / 2);
      doc.fontSize(10).text(`Grand Total: ${formatMoney(displayTotal, currency)}`, 365, y + amountTopOffset, { width: 180, align: 'right' });
      y += totalBarHeight;

      // NON-VAT VENDOR & CURRENCY STATUS STRIP
      doc.lineWidth(0.6).rect(40, y, 515, 18).fillAndStroke('#f8fafc', '#e2e8f0');
      const vatStripLeft =
        currency === 'USD'
          ? `Non-VAT Vendor · Quoted in USD (Ref ROE: R ${exchangeRate.toFixed(2)}/USD)`
          : 'VAT Status: Non-VAT Vendor (No VAT Applicable)';
      const vatStripRight = `Total Payable (${currency}): ${formatMoney(displayTotal, currency)}`;
      doc.fillColor('#475569').fontSize(7.5).font('Helvetica')
        .text(vatStripLeft, 48, y + 5, { width: 310 });
      doc.fillColor('#0f172a').fontSize(7.5).font('Helvetica-Bold')
        .text(vatStripRight, 360, y + 5, { width: 185, align: 'right' });
      y += 18 + 10;

      // ==========================================
      // BANKING & PAYMENT DETAILS BOX
      // ==========================================
      doc.rect(40, y, 515, bankingBoxHeight).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.rect(40, y, 515, 18).fill('#f8fafc');
      
      doc.fillColor('#0f172a').fontSize(8.5).font('Helvetica-Bold').text('Payment Reference & Banking Details', 50, y + 5);
      
      let by = y + 23;
      const bankLineStep = currency === 'USD' ? 11.5 : 11.5;
      doc.fillColor('#334155').fontSize(8).font('Helvetica');
      doc.font('Helvetica-Bold').text('Payment reference: ', 50, by, { continued: true }).font('Helvetica').text(`${quoteNo} (${lead.company || lead.name || 'Client Name'})`);
      by += bankLineStep;
      doc.font('Helvetica-Bold').text('Bank: ', 50, by, { continued: true }).font('Helvetica').text(
        currency === 'USD'
          ? 'First National Bank (FNB), Johannesburg, South Africa'
          : 'First National Bank (FNB)'
      );
      by += bankLineStep;
      doc.font('Helvetica-Bold').text('Account name: ', 50, by, { continued: true }).font('Helvetica').text('Freelance Geomatics ZA (Pty) Ltd');
      by += bankLineStep;
      doc.font('Helvetica-Bold').text('Account number: ', 50, by, { continued: true }).font('Helvetica').text('62909760185');
      by += bankLineStep;
      doc.font('Helvetica-Bold').text('Branch code: ', 50, by, { continued: true }).font('Helvetica').text('250655');
      if (currency === 'USD') {
        by += bankLineStep;
        doc.font('Helvetica-Bold').text('SWIFT / BIC Code: ', 50, by, { continued: true }).font('Helvetica-Bold').fillColor('#0f172a').text(FNB_SWIFT_CODE);
        by += bankLineStep;
        doc.fillColor('#334155').font('Helvetica-Bold').text('Bank Charges: ', 50, by, { continued: true }).font('Helvetica').text("International wire / correspondent fees for Client's account");
      }

      // ==========================================
      // TERMS AND CONDITIONS (SECTIONS 1–10 + CONDITIONAL SECTION 11)
      // Dynamic pagination via ensureSpace so headings/clauses never collide or split awkwardly
      // ==========================================
      doc.addPage();
      drawHeaderBar();

      let ty = 80;
      const TC_PAGE_BOTTOM = 785;

      const ensureSpace = (minHeight: number) => {
        if (ty + minHeight > TC_PAGE_BOTTOM) {
          doc.addPage();
          drawHeaderBar();
          ty = 80;
        }
      };

      doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold').text('TERMS AND CONDITIONS OF SERVICE: 3D LASER SCANNING', 40, ty);
      ty += 14;
      doc.fillColor('#475569').fontSize(8.5).font('Helvetica-Oblique').text('Freelance Geomatics ZA (Pty) Ltd t/a 3D Scan Metrics Laser Scanning | Reg: 2018/643721/07', 40, ty);
      ty += 20;

      const writeSectionHeader = (title: string, isSpecial = false) => {
        ensureSpace(44);
        if (isSpecial) {
          doc.rect(40, ty - 1, 3, 13).fill('#ea580c');
          doc.fillColor('#ea580c').fontSize(9.5).font('Helvetica-Bold').text(title, 48, ty);
        } else {
          doc.fillColor('#0f172a').fontSize(9.5).font('Helvetica-Bold').text(title, 40, ty);
        }
        ty += 14;
      };

      const writeClause = (num: string, text: string) => {
        doc.fontSize(8).font('Helvetica');
        const measuredHeight = doc.heightOfString(text, { width: 487, lineGap: 1.8 });
        ensureSpace(measuredHeight + 8);
        doc.fillColor('#334155').fontSize(8).font('Helvetica-Bold').text(num, 40, ty, { width: 26 });
        doc.font('Helvetica').text(text, 68, ty, { width: 487, align: 'justify', lineGap: 1.8 });
        ty += Math.max(measuredHeight, doc.y - ty) + 5;
      };

      // 1. DEFINITIONS
      writeSectionHeader('1. DEFINITIONS');
      writeClause('1.1.', '"The Company" refers to Freelance Geomatics ZA (Pty) Ltd t/a 3D Scan Metrics Laser Scanning (Reg: 2018/643721/07).');
      writeClause('1.2.', '"The Client" refers to the entity requesting the Services.');
      writeClause('1.3.', '"Services" refers strictly to 3D Laser Scanning, Point Cloud Registration, Topographical Survey / Mesh Generation, 2D CAD Drafting, and 3D Revit / Plant BIM Modelling as itemised on Page 1.');
      writeClause('1.4.', 'Precedence: Where Project-Specific Special Conditions (Section 11) are included in this quotation, those Special Conditions shall prevail over these Standard Terms & Conditions to the extent of any conflict.');

      ty += 4;
      // 2. QUOTATION VALIDITY & VARIATIONS
      writeSectionHeader('2. QUOTATION VALIDITY & VARIATIONS');
      writeClause('2.1.', 'Quotations are valid for acceptance for a period of 30 days from the date of issue.');
      writeClause('2.2.', 'Pricing is based on the specific Quantity (Time/Sqm) and physical scope detailed in this quotation. Any expansion of the scan area, scope, or level of detail (LOD) requested on-site will require a formal written variation order.');

      ty += 4;
      // 3. PAYMENT TERMS & BANKING
      writeSectionHeader('3. PAYMENT TERMS & BANKING');
      writeClause('3.1.', 'Deposit: A 50% deposit is required upon quotation acceptance to secure equipment allocation and mobilise the scanning team (unless varied under Section 11).');
      writeClause('3.2.', 'Final Payment: The remaining 50% balance is strictly due prior to the release of final point cloud, CAD, or BIM deliverables.');
      writeClause('3.3.', `Banking Details: First National Bank (FNB) | Account No: 62909760185 | Branch Code: 250655 | SWIFT/BIC: ${FNB_SWIFT_CODE}.`);
      writeClause('3.4.', "Bank Charges & Currency: All international wire, SWIFT, and intermediary bank charges are for the Client's account so that the Company receives the full net invoiced amount. Freelance Geomatics ZA (Pty) Ltd is a Non-VAT Vendor.");

      ty += 4;
      // 4. SITE ACCESS, CONDITIONS & STANDBY
      writeSectionHeader('4. SITE ACCESS, CONDITIONS & STANDBY');
      writeClause('4.1.', 'Line of Sight: The Client acknowledges that 3D laser scanners operate using optical line-of-sight technology. The scanner can only capture surface data visible to the sensor lens.');
      writeClause('4.2.', 'Site Preparation: The Client must ensure the target scanning site is unobstructed (e.g. clear of parked vehicles, temporary debris, or excessive vegetation) prior to team arrival.');
      writeClause('4.3.', 'Occlusions (Data Shadows): The Company is not liable for data voids caused by immovable objects (e.g. heavy plant machinery, stacked pallets). If additional scans are required behind moved objects, additional field setups will be charged.');
      writeClause('4.4.', 'Site Stability & Vibration: Laser scanning requires stable ground conditions. Excessive environmental vibration (e.g. nearby heavy machinery or structural movement) may introduce scan noise or require re-scans charged as additional field time.');
      writeClause('4.5.', "Standby & Client-Caused Delays: Where the scanning crew is delayed on site or in-country due to access permits, mine/plant inductions, customs clearance, safety lockouts, or site unreadiness outside the Company's control, standby time shall be billed at R 18 000 / USD 1,000 per day (2-person crew) or R 9 500 / USD 550 per day (1-person crew) unless varied under Section 11.");

      ty += 4;
      // 5. DELIVERABLES, ACCURACY & ACCEPTANCE
      writeSectionHeader('5. DELIVERABLES, ACCURACY & ACCEPTANCE');
      writeClause('5.1.', 'File Formats: Final deliverables will be provided in the formats specified in the quotation (e.g. .RCP, .E57, .RVT, .DWG, .SAT).');
      writeClause('5.2.', 'File Size: 3D Point Cloud datasets are extremely large (Gigabytes to Terabytes). The Client is responsible for ensuring adequate hardware, graphics, storage, and software capabilities to process these files.');
      writeClause('5.3.', 'Accuracy: Terrestrial Laser Scanning (TLS) achieves ±2mm tolerances and Hybrid TLS + Mobile SLAM workflows achieve ±5–10mm tolerances as specified in this quotation. Final CAD/BIM models represent existing physical site conditions at the time of scanning, and the Company is not liable for subsequent site alterations.');
      writeClause('5.4.', 'Data Archiving: The Company will retain a backup of raw scan data for 6 months from project completion. Thereafter, archiving is the sole responsibility of the Client.');
      writeClause('5.5.', 'Review & Acceptance Window: The Client shall have ten (10) business days from delivery of final deliverables to report any scope discrepancies in writing. Deliverables shall be deemed accepted thereafter; modifications outside original quoted scope will be quoted as a variation.');

      ty += 4;
      // 6. STANDARD EXCLUSIONS (keep all 3 clauses together on one page — never orphan 6.3)
      ensureSpace(82);
      writeSectionHeader('6. STANDARD EXCLUSIONS');
      writeClause('6.1.', 'Unless explicitly itemised in the quote, Services exclude sub-surface GPR utility detection, structural rebar scanning, and soil investigation.');
      writeClause('6.2.', 'Services exclude destructive testing or invasive inspection (e.g. opening ceilings or drilling inspection holes).');
      writeClause('6.3.', 'Services exclude confined space scanning unless specialised safety permits, breathing apparatus, and certified harnesses are quoted.');

      ty += 4;
      // 7. INTELLECTUAL PROPERTY & DATA LICENCE
      writeSectionHeader('7. INTELLECTUAL PROPERTY & DATA LICENCE');
      writeClause('7.1.', 'All raw Point Clouds and 3D Models remain the property of the Company until full payment is received. Upon receipt of final payment, the Client is granted an irrevocable perpetual licence to use the data for the specified project.');

      ty += 4;
      // 8. CANCELLATION, RESCHEDULING & FORCE MAJEURE
      writeSectionHeader('8. CANCELLATION, RESCHEDULING & FORCE MAJEURE');
      writeClause('8.1.', 'Cancellation & Rescheduling: Rescheduling or cancellation within five (5) business days of confirmed mobilisation shall render the Client liable for all committed non-refundable travel/logistics costs plus a scheduling fee of up to 25% of the fieldwork value.');
      writeClause('8.2.', 'Force Majeure: Neither party shall be liable for delays caused by events beyond reasonable control, including customs hold-ups, border closures, industrial action, severe weather, or power failures. Confirmed standby/re-mobilisation costs remain chargeable where crew is already deployed.');

      ty += 4;
      // 9. LIMITATION OF LIABILITY
      writeSectionHeader('9. LIMITATION OF LIABILITY');
      writeClause('9.1.', "Liability Cap: The Company's total aggregate liability arising out of or in connection with the Services, whether in contract, delict, or otherwise, shall be strictly limited to the total fees actually paid by the Client under this quotation.");
      writeClause('9.2.', 'Exclusion of Consequential Loss: The Company shall under no circumstances be liable for any indirect, special, or consequential losses, including plant downtime, loss of production, loss of profit, or third-party delay claims.');

      ty += 4;
      // 10. GOVERNING LAW & JURISDICTION
      writeSectionHeader('10. GOVERNING LAW & JURISDICTION');
      writeClause('10.1.', 'This agreement shall be governed by and construed in accordance with the laws of the Republic of South Africa, and the parties consent to the jurisdiction of the courts of Gauteng (Johannesburg).');

      // 11. PROJECT-SPECIFIC SPECIAL CONDITIONS (Conditional)
      const specialClauses = specialConditions
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      if (specialClauses.length > 0) {
        ty += 6;
        writeSectionHeader('11. PROJECT-SPECIFIC SPECIAL CONDITIONS', true);
        specialClauses.forEach((clauseText, index) => {
          writeClause(`11.${index + 1}.`, clauseText);
        });
      }

      ty += 12;
      ensureSpace(125);

      // ACCEPTANCE & SIGNATURE BLOCK
      doc.rect(40, ty, 515, 114).strokeColor('#ea580c').lineWidth(1).stroke();
      doc.rect(40, ty, 515, 20).fill('#fff7ed');

      doc.fillColor('#ea580c').fontSize(9.5).font('Helvetica-Bold').text('ACCEPTANCE OF QUOTATION & TERMS', 50, ty + 5);
      
      ty += 26;
      doc.fillColor('#334155').fontSize(8.2).font('Helvetica').text(
        'I, the undersigned, hereby accept this quotation, its Standard Terms & Conditions, and any Project-Specific Special Conditions above.',
        50,
        ty,
        { width: 495 }
      );

      ty += 28;
      doc.fontSize(8.5).font('Helvetica-Bold');
      doc.text('Signed: __________________________________________', 50, ty);
      doc.text('Date: ________________________', 340, ty);

      ty += 22;
      doc.text(`For (${lead.company || lead.name || 'Client Name'}): ____________________________________________________`, 50, ty);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export function generateTaxInvoicePDF(invoice: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk: any) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      // Official Logo
      if (base64Logo) {
        doc.image(base64Logo, 40, 32, { fit: [50, 50], align: 'center', valign: 'center' });
      } else {
        doc.circle(65, 55, 22).fill('#ea580c');
      }

      // Company Info (Left Header)
      doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('3D Scan Metrics Laser Scanning', 98, 38);
      doc.fillColor('#475569').fontSize(8.5).font('Helvetica-Oblique').text('A Freelance Geomatics ZA Company', 98, 53);
      doc.fontSize(8).font('Helvetica').fillColor('#64748b');
      doc.text('Reg: 2018/643721/07', 98, 65);
      doc.text('isaiah@3dscanmetrics.co.za  |  www.3dscanmetrics.co.za', 98, 75);
      doc.text('Contact: Isaiah Mpofu  |  Cell: +27 82 733 6873', 98, 85);

      const invDate = new Date(invoice.createdAt || Date.now()).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
      
      // Dynamic Payment Terms & Due Date calculation
      const termsRaw = String(invoice.paymentTerms || invoice.payment_terms || '30 Days').trim();
      let dueDays = 30;
      if (termsRaw.toLowerCase().includes('receipt') || termsRaw.toLowerCase().includes('due on')) {
        dueDays = 0;
      } else if (termsRaw.includes('7')) {
        dueDays = 7;
      } else if (termsRaw.includes('14')) {
        dueDays = 14;
      } else if (termsRaw.includes('60')) {
        dueDays = 60;
      } else if (termsRaw.includes('30')) {
        dueDays = 30;
      }

      let formattedDueDate = '';
      if (invoice.dueDate) {
        formattedDueDate = new Date(invoice.dueDate).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
      } else {
        const createdMs = new Date(invoice.createdAt || Date.now()).getTime();
        const dueMs = createdMs + dueDays * 24 * 60 * 60 * 1000;
        formattedDueDate = new Date(dueMs).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
      }

      const cleanInvId = String(invoice.id || '001').replace(/^INV[-_]?/i, '').slice(0, 8).toUpperCase() || '001';
      const invNo = `INV-${cleanInvId}`;

      // Invoice Title & Status Stamp (Right Header)
      doc.fillColor('#ea580c').fontSize(16).font('Helvetica-Bold').text('INVOICE', 360, 36, { align: 'right' });
      doc.fillColor('#0f172a').fontSize(9).font('Helvetica-Bold').text(`Invoice #: ${invNo}`, 360, 56, { align: 'right' });
      doc.fillColor('#64748b').fontSize(8.5).font('Helvetica').text(`Issue Date: ${invDate}`, 360, 68, { align: 'right' });
      doc.fillColor('#64748b').fontSize(8.5).font('Helvetica').text(`Due Date: ${formattedDueDate}`, 360, 80, { align: 'right' });

      // Separator Line
      doc.moveTo(40, 105).lineTo(555, 105).strokeColor('#cbd5e1').lineWidth(0.5).stroke();

      // Billed To Section (Standard South African Commercial Invoice Customer Block)
      let y = 115;
      doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#0f172a').text('BILLED TO (CUSTOMER DETAILS)', 40, y);

      const clientCompany = invoice.clientCompany || (invoice.company && invoice.company !== invoice.clientName ? invoice.company : '');
      const contactPerson = invoice.contactName || invoice.name || (invoice.clientName && invoice.clientName !== clientCompany ? invoice.clientName : 'Valued Client');

      y += 14;
      if (clientCompany && clientCompany !== contactPerson) {
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Company Name: ', 40, y, { continued: true });
        doc.font('Helvetica').text(clientCompany);
        
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Attention: ', 40, y, { continued: true });
        doc.font('Helvetica').text(contactPerson);
      } else {
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Client Name: ', 40, y, { continued: true });
        doc.font('Helvetica').text(contactPerson || 'Valued Client');
      }

      // Customer Physical / Billing Address (Standard SA Requirement)
      y += 12;
      const displayAddress = invoice.clientAddress || invoice.address || '';
      doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Address: ', 40, y, { continued: true });
      doc.font('Helvetica').text(displayAddress);

      // Customer Contact Details
      const contactDetails: string[] = [];
      if (invoice.clientEmail || invoice.email) contactDetails.push(`Email: ${invoice.clientEmail || invoice.email}`);
      if (invoice.clientPhone || invoice.phone) contactDetails.push(`Cell: ${invoice.clientPhone || invoice.phone}`);
      if (contactDetails.length > 0) {
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Contact: ', 40, y, { continued: true });
        doc.font('Helvetica').text(contactDetails.join('  |  '));
      }

      const currency = normalizeCurrency(invoice.currency);
      const exchangeRate = normalizeExchangeRate(invoice.exchangeRate);

      // Customer VAT Number & Tax Registration (only render when present, never double-prefix)
      const vatVal = String(invoice.clientVat || invoice.vatNumber || invoice.taxNumber || '').trim();
      const regVal = String(invoice.clientReg || invoice.registrationNumber || '').trim();
      if (vatVal && regVal) {
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Reg No: ', 40, y, { continued: true });
        doc.font('Helvetica').text(`${regVal}  |  `, { continued: true });
        doc.font('Helvetica-Bold').text('VAT No: ', { continued: true });
        doc.font('Helvetica').text(vatVal);
      } else if (vatVal) {
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('VAT No: ', 40, y, { continued: true });
        doc.font('Helvetica').text(vatVal);
      } else if (regVal) {
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Reg No: ', 40, y, { continued: true });
        doc.font('Helvetica').text(regVal);
      }

      y += 12;
      doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Project: ', 40, y, { continued: true });
      doc.font('Helvetica-Oblique').text(invoice.project || '3D Laser Scanning Services');

      // Table Header Row
      y += 24;
      const drawInvoiceTableHeader = () => {
        doc.rect(40, y, 515, 20).fill('#0f172a');
        doc.fillColor('#ffffff').fontSize(8.5).font('Helvetica-Bold');
        doc.text('Item Description & Service Scope', 48, y + 5, { width: 280 });
        doc.text('Qty', 335, y + 5, { width: 35, align: 'center' });
        doc.text(`Unit Price (${currency})`, 375, y + 5, { width: 85, align: 'right' });
        doc.text(`Amount (${currency})`, 465, y + 5, { width: 80, align: 'right' });
        y += 20;
      };
      drawInvoiceTableHeader();

      const rawItems = Array.isArray(invoice.items) && invoice.items.length > 0 ? invoice.items : [
        { description: `3D Laser Scanning & As-Built Verification: ${invoice.project || 'Project'}`, quantity: 1, unitPriceZar: invoice.amount || 0, totalZar: invoice.amount || 0 }
      ];

      const totalZarFromItems = rawItems.reduce(
        (sum: number, it: any) => sum + Number(it.totalZar ?? it.total_zar ?? 0),
        0
      );
      const targetDisplayTotal =
        currency === 'USD'
          ? (Number(invoice.amountDisplay) > 0
              ? Math.round(Number(invoice.amountDisplay) * 100) / 100
              : convertFromZar(totalZarFromItems, 'USD', exchangeRate))
          : Math.round(totalZarFromItems * 100) / 100;

      const nonZeroItemCount = rawItems.filter((it: any) => Number(it.totalZar ?? it.total_zar ?? 0) > 0).length;
      let displayRunningSum = 0;
      let processedNonZero = 0;

      const displayItems = rawItems.map((item: any) => {
        const qty = Number(item.quantity || 1);
        const lineZar = Number(item.totalZar ?? item.total_zar ?? 0);
        const unitZar = Number(item.unitPriceZar ?? item.unit_price_zar ?? (qty > 0 ? lineZar / qty : lineZar));

        if (currency !== 'USD') {
          return {
            description: String(item.description || 'Service Line Item'),
            quantity: qty,
            unitPrice: Math.round(unitZar * 100) / 100,
            total: Math.round(lineZar * 100) / 100,
          };
        }

        if (lineZar === 0) {
          return {
            description: String(item.description || 'Service Line Item'),
            quantity: qty,
            unitPrice: 0,
            total: 0,
          };
        }

        processedNonZero++;
        let lineDisplay = convertFromZar(lineZar, 'USD', exchangeRate);
        let unitDisplay = convertFromZar(unitZar, 'USD', exchangeRate);
        displayRunningSum = Math.round((displayRunningSum + lineDisplay) * 100) / 100;

        if (processedNonZero === nonZeroItemCount) {
          const diff = Math.round((targetDisplayTotal - displayRunningSum) * 100) / 100;
          if (diff !== 0) {
            lineDisplay = Math.round((lineDisplay + diff) * 100) / 100;
            if (qty === 1) {
              unitDisplay = lineDisplay;
            }
          }
        }

        return {
          description: String(item.description || 'Service Line Item'),
          quantity: qty,
          unitPrice: unitDisplay,
          total: lineDisplay,
        };
      });

      let subtotal = 0;
      displayItems.forEach((item: { description: string; quantity: number; unitPrice: number; total: number }, idx: number) => {
        const lineTotal = item.total;
        subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

        doc.fontSize(8).font('Helvetica');
        const textHeight = Math.max(18, doc.heightOfString(item.description, { width: 280 }) + 6);
        if (y + textHeight > 740) {
          doc.addPage();
          y = 40;
          drawInvoiceTableHeader();
        }
        const isBg = idx % 2 === 1;
        if (isBg) doc.rect(40, y, 515, textHeight).fill('#f8fafc');

        doc.fillColor('#334155').fontSize(8).font('Helvetica');
        doc.text(item.description, 48, y + 3, { width: 280 });
        doc.text(String(item.quantity), 335, y + 3, { width: 35, align: 'center' });
        if (lineTotal === 0) {
          const zeroStatus = formatZeroLineStatus(item.description);
          doc.fillColor('#64748b').font('Helvetica').text('—', 375, y + 3, { width: 85, align: 'right' });
          doc.fillColor('#64748b').font('Helvetica').text(zeroStatus, 465, y + 3, { width: 80, align: 'right' });
        } else {
          doc.text(formatMoney(item.unitPrice, currency), 375, y + 3, { width: 85, align: 'right' });
          doc.fillColor('#0f172a').font('Helvetica-Bold').text(formatMoney(lineTotal, currency), 465, y + 3, { width: 80, align: 'right' });
        }

        y += textHeight;
      });

      // FINANCIAL SUMMARY & TOTALS (NON-VAT VENDOR COMPLIANT)
      const invBankingBoxHeight = currency === 'USD' ? 88 : 75;
      if (y + 115 + invBankingBoxHeight + 50 > 790) {
        doc.addPage();
        y = 40;
      }

      y += 10;
      doc.moveTo(340, y).lineTo(555, y).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
      
      y += 8;
      const totalDue = Math.round(subtotal * 100) / 100;
      const isPaid = String(invoice.status).toUpperCase() === 'PAID';
      const rawPaidZar = Number(invoice.amountPaid || invoice.amount_paid || 0);
      const amountPaid = isPaid
        ? totalDue
        : Math.min(totalDue, convertFromZar(rawPaidZar, currency, exchangeRate));
      const netBalance = Math.max(0, Math.round((totalDue - amountPaid) * 100) / 100);

      doc.fillColor('#475569').fontSize(8.5).font('Helvetica').text('Subtotal:', 340, y);
      doc.fillColor('#0f172a').font('Helvetica-Bold').text(formatMoney(totalDue, currency), 465, y, { width: 80, align: 'right' });

      y += 14;
      doc.fillColor('#475569').fontSize(8.5).font('Helvetica').text('VAT (Non-VAT Vendor):', 340, y);
      doc.fillColor('#0f172a').font('Helvetica-Bold').text(formatMoney(0, currency), 465, y, { width: 80, align: 'right' });

      if (amountPaid > 0 && !isPaid) {
        y += 14;
        doc.fillColor('#047857').fontSize(8.5).font('Helvetica').text('Less Deposit / Paid:', 340, y);
        doc.fillColor('#047857').font('Helvetica-Bold').text(`-${formatMoney(amountPaid, currency)}`, 465, y, { width: 80, align: 'right' });
      }

      y += 18;
      doc.rect(340, y, 215, 24).fill(isPaid ? '#10b981' : (amountPaid > 0 ? '#d97706' : '#ea580c'));
      doc.fillColor('#ffffff').fontSize(9.5).font('Helvetica-Bold').text(amountPaid > 0 && !isPaid ? 'Balance Due:' : 'Total Amount Due:', 345, y + 7);
      doc.text(formatMoney(isPaid ? totalDue : netBalance, currency), 445, y + 7, { width: 100, align: 'right' });

      if (currency === 'USD') {
        y += 28;
        doc.fillColor('#64748b').fontSize(7.5).font('Helvetica-Oblique').text(
          `Invoiced in USD (Ref ROE: R ${exchangeRate.toFixed(2)}/USD)`,
          340,
          y,
          { width: 215, align: 'right' }
        );
        y += 14;
      } else {
        y += 35;
      }

      // BANKING DETAILS BOX
      const bankBoxTop = y;
      doc.rect(40, bankBoxTop, 515, invBankingBoxHeight).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.rect(40, bankBoxTop, 515, 18).fill('#f8fafc');

      doc.fillColor('#0f172a').fontSize(8.5).font('Helvetica-Bold').text('Payment Terms & Banking Details', 50, bankBoxTop + 5);

      y = bankBoxTop + 24;
      doc.fillColor('#334155').fontSize(8).font('Helvetica');
      doc.font('Helvetica-Bold').text('Bank: ', 50, y, { continued: true }).font('Helvetica').text(
        currency === 'USD'
          ? 'First National Bank (FNB), Johannesburg, SA'
          : 'First National Bank (FNB)'
      );
      doc.font('Helvetica-Bold').text('Account Name: ', 280, y, { continued: true }).font('Helvetica').text('Freelance Geomatics ZA (Pty) Ltd');
      y += 12;
      doc.font('Helvetica-Bold').text('Account Number: ', 50, y, { continued: true }).font('Helvetica').text('62909760185');
      doc.font('Helvetica-Bold').text('Branch Code: ', 280, y, { continued: true }).font('Helvetica').text('250655');
      y += 12;
      doc.font('Helvetica-Bold').text('Payment Reference: ', 50, y, { continued: true }).font('Helvetica').text(`${invNo} (${clientCompany || contactPerson})`);
      if (currency === 'USD') {
        y += 12;
        doc.font('Helvetica-Bold').text('SWIFT / BIC Code: ', 50, y, { continued: true }).font('Helvetica-Bold').fillColor('#0f172a').text(FNB_SWIFT_CODE);
        doc.fillColor('#334155').font('Helvetica-Bold').text('Bank Charges: ', 280, y, { continued: true }).font('Helvetica').text("Wire fees for Client's account");
      }

      // Payment Status Banner at bottom
      y = bankBoxTop + invBankingBoxHeight + 14;
      if (isPaid) {
        doc.rect(40, y, 515, 22).fill('#10b981');
        doc.fillColor('#ffffff').fontSize(10).font('Helvetica-Bold').text('PAYMENT RECEIVED IN FULL - THANK YOU FOR YOUR BUSINESS', 40, y + 6, { align: 'center', width: 515 });
      } else if (amountPaid > 0) {
        doc.rect(40, y, 515, 22).fill('#d97706');
        doc.fillColor('#ffffff').fontSize(9.5).font('Helvetica-Bold').text(`PARTIAL PAYMENT RECEIVED (${formatMoney(amountPaid, currency)}) - OUTSTANDING BALANCE: ${formatMoney(netBalance, currency)}`, 40, y + 6, { align: 'center', width: 515 });
      } else {
        doc.rect(40, y, 515, 22).fill('#0f172a');
        let bannerText = `PAYMENT DUE WITHIN ${dueDays} DAYS OF INVOICE DATE`;
        if (dueDays === 0 || termsRaw.toLowerCase().includes('receipt') || termsRaw.toLowerCase().includes('due on')) {
          bannerText = 'PAYMENT DUE UPON RECEIPT OF INVOICE';
        } else if (termsRaw && !termsRaw.toLowerCase().includes('days') && !termsRaw.includes('30')) {
          bannerText = `PAYMENT TERMS: ${termsRaw.toUpperCase()}`;
        }
        doc.fillColor('#ffffff').fontSize(9.5).font('Helvetica-Bold').text(bannerText, 40, y + 6, { align: 'center', width: 515 });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export function generateClientStatementPDF(client: any, invoices: any[], projectScope?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk: any) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      // Official Logo
      if (base64Logo) {
        doc.image(base64Logo, 40, 32, { fit: [50, 50], align: 'center', valign: 'center' });
      } else {
        doc.circle(65, 55, 22).fill('#ea580c');
      }

      // Company Info (Left Header)
      doc.fillColor('#0f172a').fontSize(13).font('Helvetica-Bold').text('3D Scan Metrics Laser Scanning', 98, 38);
      doc.fillColor('#475569').fontSize(8.5).font('Helvetica-Oblique').text('A Freelance Geomatics ZA Company', 98, 53);
      doc.fontSize(8).font('Helvetica').fillColor('#64748b');
      doc.text('Reg: 2018/643721/07', 98, 65);
      doc.text('isaiah@3dscanmetrics.co.za  |  www.3dscanmetrics.co.za', 98, 75);
      doc.text('Contact: Isaiah Mpofu  |  Cell: +27 82 733 6873', 98, 85);

      const statementDate = new Date().toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
      const accountNo = client.accountNumber || `CLI-${String(client.id || '001').slice(0, 6).toUpperCase()}`;
      const resolvedProject = (projectScope || client.projectScope || '').trim();

      // Statement Title & Metadata (Right Header)
      doc.fillColor('#ea580c').fontSize(14).font('Helvetica-Bold').text('STATEMENT OF ACCOUNT', 300, 36, { align: 'right' });
      doc.fillColor('#0f172a').fontSize(9).font('Helvetica-Bold').text(`Account #: ${accountNo}`, 300, 56, { align: 'right' });
      doc.fillColor('#64748b').fontSize(8.5).font('Helvetica').text(`Statement Date: ${statementDate}`, 300, 68, { align: 'right' });
      if (resolvedProject) {
        doc.fillColor('#ea580c').fontSize(8.5).font('Helvetica-Bold').text(`Project: ${resolvedProject}`, 260, 81, { align: 'right', width: 295 });
      }

      // Separator Line
      doc.moveTo(40, 105).lineTo(555, 105).strokeColor('#cbd5e1').lineWidth(0.5).stroke();

      // Account Holder Info Block
      let y = 115;
      doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#0f172a').text(
        resolvedProject ? 'ACCOUNT HOLDER & PROJECT DETAILS' : 'ACCOUNT HOLDER DETAILS',
        40,
        y
      );

      const clientName = client.name || client.company || 'Valued Client';
      const company = client.company && client.company !== client.name ? client.company : '';

      y += 14;
      if (company) {
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Company Name: ', 40, y, { continued: true });
        doc.font('Helvetica').text(company);
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Attention: ', 40, y, { continued: true });
        doc.font('Helvetica').text(clientName);
      } else {
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Client Name: ', 40, y, { continued: true });
        doc.font('Helvetica').text(clientName);
      }

      if (resolvedProject) {
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Project Scope: ', 40, y, { continued: true });
        doc.fillColor('#ea580c').font('Helvetica-Bold').text(resolvedProject);
      }

      y += 12;
      const displayAddress = [client.billingStreet || client.billing_street, client.billingCity || client.billing_city, client.billingPostalCode || client.billing_postal_code].filter(Boolean).join(', ') || client.address || '';
      doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Billing Address: ', 40, y, { continued: true });
      doc.font('Helvetica').text(displayAddress || '');

      const contactDetails: string[] = [];
      if (client.email) contactDetails.push(`Email: ${client.email}`);
      if (client.phone || client.mobile) contactDetails.push(`Cell: ${client.mobile || client.phone}`);
      if (contactDetails.length > 0) {
        y += 12;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('Contact: ', 40, y, { continued: true });
        doc.font('Helvetica').text(contactDetails.join('  |  '));
      }

      y += 12;
      const vatVal = client.vatNumber || client.vat_number || client.taxNumber || client.tax_number || '';
      doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f172a').text('VAT No: ', 40, y, { continued: true });
      doc.font('Helvetica').text(vatVal || '');

      // Table Header Row
      y += 22;
      doc.rect(40, y, 515, 20).fill('#0f172a');
      doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
      doc.text('Date', 46, y + 6, { width: 52 });
      doc.text('Invoice Ref', 100, y + 6, { width: 66 });
      doc.text('Project / Description', 168, y + 6, { width: 132 });
      doc.text('Status', 302, y + 6, { width: 50, align: 'center' });
      doc.text('Billed (ZAR)', 354, y + 6, { width: 64, align: 'right' });
      doc.text('Paid (ZAR)', 420, y + 6, { width: 64, align: 'right' });
      doc.text('Balance (ZAR)', 486, y + 6, { width: 64, align: 'right' });

      y += 20;

      let totalInvoiced = 0;
      let totalPaid = 0;
      let totalOutstanding = 0;

      if (!invoices || invoices.length === 0) {
        doc.rect(40, y, 515, 24).fill('#f8fafc');
        doc.fillColor('#64748b').fontSize(8.5).font('Helvetica-Oblique');
        doc.text('No transaction records found for this project/account.', 48, y + 7);
        y += 24;
      } else {
        invoices.forEach((inv: any, idx: number) => {
          const invAmount = Number(inv.amount || 0);
          const rawStatus = String(inv.status || 'UNPAID').toUpperCase();
          const isPaidStatus = rawStatus === 'PAID';
          const rawPaid = Number(inv.amountPaid ?? inv.amount_paid ?? 0);
          const paidAmount = isPaidStatus ? invAmount : Math.min(invAmount, Math.max(0, rawPaid));
          const balAmount = Math.max(0, Math.round((invAmount - paidAmount) * 100) / 100);
          const isPaid = isPaidStatus || (invAmount > 0 && balAmount <= 0);
          const isPartial = !isPaid && paidAmount > 0;

          totalInvoiced += invAmount;
          totalPaid += paidAmount;
          totalOutstanding += balAmount;

          const invDateStr = new Date(inv.createdAt || inv.created_at || Date.now()).toLocaleDateString('en-ZA', { year: '2-digit', month: '2-digit', day: '2-digit' });
          const invRef = `INV-${String(inv.id || '').slice(0, 8).toUpperCase()}`;

          const isBg = idx % 2 === 1;
          if (isBg) doc.rect(40, y, 515, 20).fill('#f8fafc');

          doc.fillColor('#334155').fontSize(7.8).font('Helvetica');
          doc.text(invDateStr, 46, y + 5, { width: 52 });
          doc.font('Helvetica-Bold').text(invRef, 100, y + 5, { width: 66 });
          doc.font('Helvetica').text(String(inv.project || '3D Laser Scanning'), 168, y + 5, { width: 132, lineBreak: false, ellipsis: true });

          const statusLabel = isPaid ? 'PAID' : isPartial ? 'PARTIAL' : 'UNPAID';
          const statusColor = isPaid ? '#059669' : isPartial ? '#d97706' : '#dc2626';
          doc.fillColor(statusColor).font('Helvetica-Bold').text(statusLabel, 302, y + 5, { width: 50, align: 'center' });

          doc.fillColor('#0f172a').font('Helvetica').text(formatZAR(invAmount), 354, y + 5, { width: 64, align: 'right' });
          doc.fillColor(paidAmount > 0 ? '#059669' : '#64748b').font(paidAmount > 0 ? 'Helvetica-Bold' : 'Helvetica').text(formatZAR(paidAmount), 420, y + 5, { width: 64, align: 'right' });
          doc.font(balAmount > 0 ? 'Helvetica-Bold' : 'Helvetica').fillColor(balAmount > 0 ? '#b91c1c' : '#0f172a').text(formatZAR(balAmount), 486, y + 5, { width: 64, align: 'right' });

          y += 20;
        });
      }

      // FINANCIAL SUMMARY CARDS / TOTALS
      y += 12;
      doc.moveTo(40, y).lineTo(555, y).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
      y += 12;

      doc.rect(40, y, 160, 40).fill('#f8fafc').strokeColor('#e2e8f0').lineWidth(1).stroke();
      doc.fillColor('#64748b').fontSize(7.5).font('Helvetica-Bold').text('TOTAL INVOICED', 48, y + 8);
      doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold').text(formatZAR(totalInvoiced), 48, y + 20);

      doc.rect(215, y, 160, 40).fill('#ecfdf5').strokeColor('#a7f3d0').lineWidth(1).stroke();
      doc.fillColor('#047857').fontSize(7.5).font('Helvetica-Bold').text('TOTAL PAYMENTS RECEIVED', 223, y + 8);
      doc.fillColor('#065f46').fontSize(11).font('Helvetica-Bold').text(formatZAR(totalPaid), 223, y + 20);

      doc.rect(390, y, 165, 40).fill('#fff7ed').strokeColor('#fdba74').lineWidth(1).stroke();
      doc.fillColor('#c2410c').fontSize(7.5).font('Helvetica-Bold').text('NET BALANCE OUTSTANDING', 398, y + 8);
      doc.fillColor('#9a3412').fontSize(11).font('Helvetica-Bold').text(formatZAR(totalOutstanding), 398, y + 20);

      y += 54;
      // Banking Details Box
      doc.rect(40, y, 515, 70).strokeColor('#cbd5e1').lineWidth(0.8).stroke();
      doc.rect(40, y, 515, 18).fill('#0f172a');
      doc.fillColor('#ffffff').fontSize(8.5).font('Helvetica-Bold').text('Payment Instructions & Banking Details', 50, y + 5);

      y += 24;
      doc.fillColor('#334155').fontSize(8).font('Helvetica');
      doc.font('Helvetica-Bold').text('Bank: ', 50, y, { continued: true }).font('Helvetica').text('First National Bank (FNB)');
      doc.font('Helvetica-Bold').text('Account Name: ', 280, y, { continued: true }).font('Helvetica').text('Freelance Geomatics ZA (Pty) Ltd');
      y += 12;
      doc.font('Helvetica-Bold').text('Account Number: ', 50, y, { continued: true }).font('Helvetica').text('62909760185');
      doc.font('Helvetica-Bold').text('Branch Code: ', 280, y, { continued: true }).font('Helvetica').text('250655');
      y += 12;
      const payRef = resolvedProject ? `${accountNo} - ${resolvedProject}` : `${accountNo} (${clientName})`;
      doc.font('Helvetica-Bold').text('Payment Reference: ', 50, y, { continued: true }).font('Helvetica').text(payRef);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
