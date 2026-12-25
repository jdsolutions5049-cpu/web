const zlib = require('zlib');
const { generateXlsxBuffer } = require('./reportExportService');

const TEMPLATE_HEADERS = [
  'Full Name',
  'Email',
  'Phone',
  'Applied Role',
  'College',
  'Degree',
  'Branch',
  'Academic Year',
  'City',
  'Position Title',
  'Skills',
  'Education',
  'Experience Summary',
  'Application Source',
  'HR Remarks',
];

const HEADER_TO_FIELD = {
  'full name': 'fullName',
  fullname: 'fullName',
  name: 'fullName',
  email: 'email',
  'email address': 'email',
  phone: 'phone',
  mobile: 'phone',
  'contact number': 'phone',
  'applied role': 'appliedRole',
  role: 'appliedRole',
  college: 'college',
  degree: 'degree',
  branch: 'branch',
  'academic year': 'academicYear',
  year: 'academicYear',
  city: 'city',
  'position title': 'positionTitle',
  position: 'positionTitle',
  skills: 'skills',
  education: 'education',
  'experience summary': 'experienceSummary',
  experience: 'experienceSummary',
  'application source': 'applicationSource',
  source: 'applicationSource',
  'hr remarks': 'hrRemarks',
  remarks: 'hrRemarks',
};

const normalizeEmail = (val) => String(val || '').trim().toLowerCase();
const normalizePhone = (val) => String(val || '').replace(/\D+/g, '').slice(-10);
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

const csvEscape = (v) => {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

const generateCandidateTemplateXlsx = () => generateXlsxBuffer({
  sheetName: 'Candidates',
  headers: TEMPLATE_HEADERS,
  rows: [
    ['Example Candidate', 'example.candidate@example.com', '9876543210', 'intern', 'ABC College of Engineering', 'B.Tech', 'Computer Engineering', 'Final Year', 'Pune', 'Web Development Intern', 'JavaScript, Node.js', 'B.Tech Computer', 'Built college portal project', 'Campus Drive', 'Sample row - delete before uploading'],
  ],
});

const generateCandidateTemplateCsv = () => {
  const sample = ['Example Candidate', 'example.candidate@example.com', '9876543210', 'intern', 'ABC College of Engineering', 'B.Tech', 'Computer Engineering', 'Final Year', 'Pune', 'Web Development Intern', 'JavaScript, Node.js', 'B.Tech Computer', 'Built college portal project', 'Campus Drive', 'Sample row - delete before uploading'];
  return Buffer.from(`${TEMPLATE_HEADERS.map(csvEscape).join(',')}\r\n${sample.map(csvEscape).join(',')}\r\n`, 'utf8');
};

const parseCsvBuffer = (buffer) => {
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
};

const xmlUnescape = (s) => String(s || '')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&amp;/g, '&');

const colRefToIndex = (ref) => {
  const letters = String(ref || '').replace(/[^A-Z]/gi, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
};

const extractZipEntries = (buffer) => {
  const entries = new Map();
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid XLSX archive (missing ZIP end marker).');

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries; i += 1) {
    if (cdOffset + 46 > buffer.length || buffer.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(cdOffset + 10);
    const compSize = buffer.readUInt32LE(cdOffset + 20);
    const nameLen = buffer.readUInt16LE(cdOffset + 28);
    const extraLen = buffer.readUInt16LE(cdOffset + 30);
    const commentLen = buffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buffer.readUInt32LE(cdOffset + 42);
    const name = buffer.slice(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');

    const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compData = buffer.slice(dataStart, dataStart + compSize);

    if (method === 0) {
      entries.set(name, compData);
    } else if (method === 8) {
      entries.set(name, zlib.inflateRawSync(compData));
    }

    cdOffset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
};

const parseXlsxBuffer = (buffer) => {
  const entries = extractZipEntries(buffer);
  const sharedStrings = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    const siMatches = ssXml.match(/<si[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
      const text = tMatches.map((t) => xmlUnescape(t.replace(/<[^>]+>/g, ''))).join('');
      sharedStrings.push(text);
    }
  }

  let sheetBuf = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    for (const [k, v] of entries.entries()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(k)) {
        sheetBuf = v;
        break;
      }
    }
  }
  if (!sheetBuf) throw new Error('No worksheet found inside XLSX file.');

  const xml = sheetBuf.toString('utf8');
  const rowMatches = xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || [];
  const rows = [];

  for (const rXml of rowMatches) {
    const row = [];
    const cellRegex = /<c([^>]*)>([\s\S]*?)<\/c>/g;
    let m;
    while ((m = cellRegex.exec(rXml)) !== null) {
      const attrs = m[1];
      const inner = m[2];
      const refMatch = attrs.match(/r="([A-Z]+\d+)"/i);
      const typeMatch = attrs.match(/t="([^"]+)"/);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : row.length;
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatch = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        value = tMatch ? xmlUnescape(tMatch[1]) : '';
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const raw = vMatch ? xmlUnescape(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = Number(raw);
          value = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : '';
        } else {
          value = raw;
        }
      }
      row[colIdx] = String(value).trim();
    }
    if (row.some((c) => c !== undefined && c !== '')) {
      rows.push(row.map((c) => c ?? ''));
    }
  }
  return rows;
};

const parseUploadedSheet = (file) => {
  const ext = String(file.ext || '').toLowerCase();
  if (ext === '.csv') return parseCsvBuffer(file.buffer);
  if (ext === '.xlsx') return parseXlsxBuffer(file.buffer);
  throw new Error('Only .xlsx and .csv files are supported for bulk candidate import.');
};

const validateCandidateRows = (rawRows, existingCandidates = [], existingUsers = []) => {
  if (!rawRows || rawRows.length < 2) {
    return { validRows: [], rejectedRows: [], error: 'File must include a header row and at least one candidate row.' };
  }

  const headerRow = rawRows[0].map((h) => String(h || '').trim().toLowerCase());
  const mappedFields = headerRow.map((h) => HEADER_TO_FIELD[h] || null);
  if (!mappedFields.includes('fullName') || !mappedFields.includes('email')) {
    return { validRows: [], rejectedRows: [], error: 'Missing required header columns: "Full Name" and "Email". Please use the downloadable template.' };
  }

  const existingEmailSet = new Set();
  const existingPhoneSet = new Set();
  for (const c of existingCandidates) {
    if (c.email) existingEmailSet.add(normalizeEmail(c.email));
    if (c.phone) {
      const p = normalizePhone(c.phone);
      if (p.length >= 10) existingPhoneSet.add(p);
    }
  }
  for (const u of existingUsers) {
    if (u.email) existingEmailSet.add(normalizeEmail(u.email));
  }

  const seenEmails = new Set();
  const seenPhones = new Set();
  const validRows = [];
  const rejectedRows = [];

  for (let i = 1; i < rawRows.length; i += 1) {
    const raw = rawRows[i];
    if (!raw || !raw.some((c) => String(c || '').trim() !== '')) continue;
    const obj = {};
    mappedFields.forEach((field, idx) => {
      if (field) obj[field] = String(raw[idx] ?? '').trim();
    });

    const rowNumber = i + 1;
    const reasons = [];
    const fullName = String(obj.fullName || '').trim().slice(0, 140);
    const email = normalizeEmail(obj.email);
    const phoneRaw = String(obj.phone || '').trim().slice(0, 30);
    const phoneNorm = normalizePhone(phoneRaw);
    const roleRaw = String(obj.appliedRole || 'intern').trim().toLowerCase();
    const appliedRole = roleRaw === 'employee' ? 'employee' : (roleRaw === 'intern' || roleRaw === '' ? 'intern' : null);

    if (!fullName || fullName.length < 2) reasons.push('Full Name is required (min 2 chars)');
    if (!email || !isValidEmail(email)) reasons.push('Valid Email is required');
    if (appliedRole === null) reasons.push('Applied Role must be "intern" or "employee"');
    if (phoneRaw && phoneNorm.length < 10) reasons.push('Phone must have at least 10 digits');

    if (email && existingEmailSet.has(email)) reasons.push('Duplicate email already exists in Candidates or Users');
    if (email && seenEmails.has(email)) reasons.push('Duplicate email within uploaded file');
    if (phoneNorm.length >= 10 && existingPhoneSet.has(phoneNorm)) reasons.push('Duplicate phone already exists in Candidates');
    if (phoneNorm.length >= 10 && seenPhones.has(phoneNorm)) reasons.push('Duplicate phone within uploaded file');

    if (reasons.length) {
      rejectedRows.push({
        rowNumber,
        fullName,
        email,
        phone: phoneRaw,
        appliedRole: obj.appliedRole || '',
        reason: reasons.join('; '),
      });
    } else {
      seenEmails.add(email);
      if (phoneNorm.length >= 10) seenPhones.add(phoneNorm);
      validRows.push({
        rowNumber,
        fullName,
        email,
        phone: phoneRaw || null,
        appliedRole,
        college: String(obj.college || '').trim().slice(0, 160) || null,
        degree: String(obj.degree || '').trim().slice(0, 100) || null,
        branch: String(obj.branch || '').trim().slice(0, 120) || null,
        academicYear: String(obj.academicYear || '').trim().slice(0, 60) || null,
        city: String(obj.city || '').trim().slice(0, 100) || null,
        positionTitle: String(obj.positionTitle || '').trim().slice(0, 140) || null,
        skills: String(obj.skills || '').trim().slice(0, 1000) || null,
        education: String(obj.education || '').trim().slice(0, 200) || null,
        experienceSummary: String(obj.experienceSummary || '').trim().slice(0, 2000) || null,
        applicationSource: String(obj.applicationSource || 'Bulk Import').trim().slice(0, 100),
        hrRemarks: String(obj.hrRemarks || '').trim().slice(0, 1000) || null,
      });
    }
  }

  return { validRows, rejectedRows, error: null };
};

const generateErrorCsv = (rejectedRows = []) => {
  const headers = ['Row Number', 'Full Name', 'Email', 'Phone', 'Applied Role', 'Rejection Reason'];
  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rejectedRows) {
    lines.push([r.rowNumber, r.fullName, r.email, r.phone, r.appliedRole, r.reason].map(csvEscape).join(','));
  }
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
};

module.exports = {
  TEMPLATE_HEADERS,
  generateCandidateTemplateXlsx,
  generateCandidateTemplateCsv,
  parseUploadedSheet,
  validateCandidateRows,
  generateErrorCsv,
};
