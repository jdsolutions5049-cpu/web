const formatCertificateDate = (dateInput) => {
  if (!dateInput) return '—';
  const d = new Date(`${String(dateInput).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(dateInput);
  return d.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
};

const escapePdfText = (str) => String(str || '')
  .replace(/[^\x20-\x7E]/g, ' ')
  .replace(/\\/g, '\\\\')
  .replace(/\(/g, '\\(')
  .replace(/\)/g, '\\)');

const wrapLines = (text, maxChars = 84) => {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if ((`${current} ${w}`).length <= maxChars) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
};

const estimateTextWidth = (text, fontSize, isBold = false) => {
  const factor = isBold ? 0.54 : 0.49;
  return String(text || '').length * fontSize * factor;
};

const drawCenteredText = (cmds, { text, y, font = 'F1', size = 12, r = 0.12, g = 0.16, b = 0.22, isBold = false }) => {
  const safe = escapePdfText(text);
  const w = estimateTextWidth(safe, size, isBold);
  const x = Math.max(40, (841.89 - w) / 2);
  cmds.push(`BT /${font} ${size} Tf ${r} ${g} ${b} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${safe}) Tj ET`);
};

const drawCircle = (cmds, cx, cy, rad) => {
  const k = 0.55228475 * rad;
  cmds.push(`${(cx + rad).toFixed(2)} ${cy.toFixed(2)} m`);
  cmds.push(`${(cx + rad).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + rad).toFixed(2)} ${cx.toFixed(2)} ${(cy + rad).toFixed(2)} c`);
  cmds.push(`${(cx - k).toFixed(2)} ${(cy + rad).toFixed(2)} ${(cx - rad).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - rad).toFixed(2)} ${cy.toFixed(2)} c`);
  cmds.push(`${(cx - rad).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - rad).toFixed(2)} ${cx.toFixed(2)} ${(cy - rad).toFixed(2)} c`);
  cmds.push(`${(cx + k).toFixed(2)} ${(cy - rad).toFixed(2)} ${(cx + rad).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + rad).toFixed(2)} ${cy.toFixed(2)} c`);
};

const buildCertificateDescription = (cert) => {
  const domain = cert.domainName || 'Software & Technology';
  const position = cert.positionTitle || 'Intern';
  const start = formatCertificateDate(cert.startDate);
  const end = formatCertificateDate(cert.endDate);
  return `This is to certify that the candidate has successfully completed the ${domain} internship in the position of ${position} at Jay Dynamic Solutions Pvt. Ltd. from ${start} to ${end}, demonstrating commitment and competence throughout the program.`;
};

const generateCertificatePdfBuffer = (cert) => {
  const cmds = [];

  // White background (A4 Landscape: 841.89 x 595.28 pt)
  cmds.push('1 1 1 rg 0 0 841.89 595.28 re f');

  // Subtle central watermark (JD circular emblem)
  cmds.push('q');
  cmds.push('0.910 0.941 0.961 rg 0.910 0.941 0.961 RG');
  drawCircle(cmds, 420.95, 315, 118);
  cmds.push('f');
  cmds.push('1 1 1 rg');
  drawCircle(cmds, 420.95, 315, 92);
  cmds.push('f');
  cmds.push('BT /F2 92 Tf 0.910 0.941 0.961 rg 1 0 0 1 358 283 Tm (JD) Tj ET');
  cmds.push('Q');

  // Top-left & Top-right layered cream-gold and navy wave borders
  cmds.push('0.949 0.898 0.784 rg');
  cmds.push('0 595.28 m 0 432 l 140 508 320 538 560 546 c 710 551 795 570 841.89 595.28 c 841.89 595.28 l f');

  cmds.push('0.875 0.706 0.373 rg');
  cmds.push('0 595.28 m 0 492 l 150 532 360 548 610 554 c 735 557 805 572 841.89 595.28 c 841.89 595.28 l f');

  cmds.push('0.059 0.208 0.341 rg');
  cmds.push('0 595.28 m 0 510 l 165 544 385 556 635 560 c 750 562 812 576 841.89 595.28 c 841.89 595.28 l f');

  // Bottom layered cream-gold and navy wave borders
  cmds.push('0.949 0.898 0.784 rg');
  cmds.push('841.89 0 m 841.89 148 l 700 84 520 56 280 48 c 140 43 52 24 0 0 c 0 0 l f');

  cmds.push('0.875 0.706 0.373 rg');
  cmds.push('841.89 0 m 841.89 96 l 690 60 480 44 230 38 c 110 35 38 18 0 0 c 0 0 l f');

  cmds.push('0.059 0.208 0.341 rg');
  cmds.push('841.89 0 m 841.89 78 l 675 48 455 36 205 32 c 95 30 30 14 0 0 c 0 0 l f');

  // Top-left Certificate No. in white inside navy wave
  const certNoText = `Certificate No. : ${escapePdfText(cert.certificateNumber)}`;
  cmds.push(`BT /F1 11.5 Tf 1 1 1 rg 1 0 0 1 36 566 Tm (${certNoText}) Tj ET`);

  // Top-right Jay Dynamic circular logo + wordmark
  cmds.push('q');
  cmds.push('0.059 0.310 0.541 rg');
  drawCircle(cmds, 742, 502, 34);
  cmds.push('f');
  cmds.push('1 1 1 RG 1.8 w');
  drawCircle(cmds, 742, 502, 27);
  cmds.push('S');
  cmds.push('BT /F2 23 Tf 1 1 1 rg 1 0 0 1 726 494 Tm (JD) Tj ET');
  cmds.push('BT /F2 11 Tf 0.059 0.208 0.341 rg 1 0 0 1 688 452 Tm (JAY DYNAMIC) Tj ET');
  cmds.push('BT /F1 7.2 Tf 0.25 0.35 0.45 rg 1 0 0 1 694 441 Tm (SOLUTIONS PVT LTD) Tj ET');
  cmds.push('Q');

  // Headings
  drawCenteredText(cmds, { text: 'CERTIFICATE', y: 452, font: 'F2', size: 38, r: 0.059, g: 0.208, b: 0.341, isBold: true });
  drawCenteredText(cmds, { text: 'O F   I N T E R N S H I P   C O M P L E T I O N', y: 423, font: 'F1', size: 13.5, r: 0.11, g: 0.26, b: 0.40 });

  // Presented to + Intern Full Name + Rule
  drawCenteredText(cmds, { text: 'This certificate is proudly presented to', y: 368, font: 'F1', size: 13, r: 0.16, g: 0.22, b: 0.28 });
  drawCenteredText(cmds, { text: cert.internName || 'Intern', y: 320, font: 'F4', size: 31, r: 0.094, g: 0.259, b: 0.400, isBold: true });
  cmds.push('0.15 0.22 0.30 RG 0.9 w 92 308 m 750 308 l S');

  // Dynamic Certificate Description
  const desc = buildCertificateDescription(cert);
  const descLines = wrapLines(desc, 84);
  let descY = 274;
  for (const line of descLines.slice(0, 4)) {
    drawCenteredText(cmds, { text: line, y: descY, font: 'F1', size: 12.2, r: 0.14, g: 0.18, b: 0.24 });
    descY -= 20;
  }

  // Bottom-left: MSME emblem & wordmark
  cmds.push('q');
  cmds.push('0.78 0.58 0.22 rg');
  drawCircle(cmds, 122, 162, 13);
  cmds.push('f');
  cmds.push('BT /F2 17 Tf 0.14 0.14 0.14 rg 1 0 0 1 93 128 Tm (MSME) Tj ET');
  cmds.push('BT /F1 6.5 Tf 0.25 0.25 0.25 rg 1 0 0 1 76 118 Tm (MICRO, SMALL & MEDIUM ENTERPRISES) Tj ET');
  cmds.push('Q');

  // Bottom-center: Company Stamp (JAY DYNAMIC SOLUTIONS PVT. LTD / PUNE)
  cmds.push('q');
  cmds.push('0.055 0.184 0.353 RG 2.2 w');
  drawCircle(cmds, 421, 146, 46);
  cmds.push('S');
  cmds.push('1.1 w');
  drawCircle(cmds, 421, 146, 39);
  cmds.push('S');
  cmds.push('1 w');
  drawCircle(cmds, 421, 146, 26);
  cmds.push('S');
  cmds.push('BT /F2 6.8 Tf 0.055 0.184 0.353 rg 1 0 0 1 387 177 Tm (JAY DYNAMIC) Tj ET');
  cmds.push('BT /F2 10.5 Tf 0.055 0.184 0.353 rg 1 0 0 1 405 142 Tm (PUNE) Tj ET');
  cmds.push('BT /F2 6.5 Tf 0.055 0.184 0.353 rg 1 0 0 1 384 111 Tm (SOLUTIONS PVT LTD) Tj ET');
  cmds.push('Q');

  // Bottom-right: Director Signature + Name + Title
  cmds.push('q');
  cmds.push('0.08 0.12 0.18 RG 1.4 w');
  cmds.push('615 148 m 626 176 640 162 636 146 c 646 154 662 168 674 152 c 688 178 706 160 722 150 c 735 162 752 158 766 152 c S');
  cmds.push('Q');
  const sigName = escapePdfText(cert.signatoryName || 'Jay Deshmukh');
  const sigTitle = escapePdfText(cert.signatoryTitle || 'Director');
  cmds.push(`BT /F2 12 Tf 0.059 0.208 0.341 rg 1 0 0 1 644 128 Tm (${sigName}) Tj ET`);
  cmds.push(`BT /F1 10.5 Tf 0.20 0.26 0.32 rg 1 0 0 1 654 114 Tm (${sigTitle}) Tj ET`);

  // Bottom-right website inside navy wave
  cmds.push('q');
  cmds.push('1 1 1 RG 0.9 w');
  drawCircle(cmds, 614, 21, 7.5);
  cmds.push('S');
  cmds.push('606.5 21 m 621.5 21 l S 614 13.5 m 614 28.5 l S');
  cmds.push('BT /F1 11.5 Tf 1 1 1 rg 1 0 0 1 628 17 Tm (www.jdsolutionss.com) Tj ET');
  cmds.push('Q');

  const stream = cmds.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> >> /Contents 8 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n',
    '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n',
    `8 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
};

const getSafePdfFilename = (certificateNumber) => {
  const clean = String(certificateNumber || 'JD-INT-CERT')
    .replace(/[\/\\:*?"<>|]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${clean}.pdf`;
};

module.exports = {
  formatCertificateDate,
  buildCertificateDescription,
  generateCertificatePdfBuffer,
  getSafePdfFilename,
};
