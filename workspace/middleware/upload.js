const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_RESUME_BYTES = (Number(process.env.MAX_RESUME_MB) || 5) * 1024 * 1024;
const MAX_DELIVERABLE_BYTES = (Number(process.env.MAX_DELIVERABLE_MB) || 25) * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx',
  '.png', '.jpg', '.jpeg', '.txt', '.zip',
]);
const ALLOWED_DELIVERABLE_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx',
  '.zip', '.png', '.jpg', '.jpeg', '.mp4',
]);
const ALLOWED_RESUME_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);
const ALLOWED_PROJECT_DOC_EXTENSIONS = new Set([
  '.pdf', '.ppt', '.pptx', '.doc', '.docx',
  '.xls', '.xlsx', '.csv',
  '.jpg', '.jpeg', '.png', '.webp',
]);
const ALLOWED_RESUME_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'documents');
const RESUME_DIR = path.join(__dirname, '..', 'uploads', 'resumes');
const DELIVERABLE_DIR = path.join(__dirname, '..', 'uploads', 'deliverables');
const OFFICIAL_DOC_DIR = path.join(__dirname, '..', 'uploads', 'official-docs');
const MONITORING_DIR = path.join(__dirname, '..', 'uploads', 'monitoring');
const activeDeliverableUploads = new Map();

const ensureDir = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
};

const verifyFileSignature = (ext, buffer) => {
  if (!buffer || buffer.length < 4) return false;
  if (ext === '.pdf') {
    return buffer.slice(0, 4).toString('ascii') === '%PDF';
  }
  if (ext === '.docx' || ext === '.pptx' || ext === '.xlsx' || ext === '.zip') {
    // ZIP container PK\x03\x04 (or empty zip PK\x05\x06)
    return buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05);
  }
  if (ext === '.doc' || ext === '.ppt' || ext === '.xls') {
    // OLE2 Compound Document D0 CF 11 E0
    return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  }
  if (ext === '.png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.webp') {
    return buffer.length >= 12
      && buffer.slice(0, 4).toString('ascii') === 'RIFF'
      && buffer.slice(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === '.csv') {
    // Reject binary payloads containing NUL bytes in the leading header
    const sample = buffer.slice(0, Math.min(buffer.length, 512));
    return !sample.includes(0x00);
  }
  return true;
};

const parseMultipartBuffer = (buffer, boundary) => {
  const fields = {};
  let file = null;
  const boundaryBuf = Buffer.from(`--${boundary}`);
  let start = buffer.indexOf(boundaryBuf);

  while (start !== -1) {
    start += boundaryBuf.length;
    if (buffer.slice(start, start + 2).toString() === '--') break;
    if (buffer.slice(start, start + 2).toString() === '\r\n') start += 2;

    const nextBoundary = buffer.indexOf(boundaryBuf, start);
    if (nextBoundary === -1) break;

    const part = buffer.slice(start, nextBoundary - 2);
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) {
      start = nextBoundary;
      continue;
    }

    const headerText = part.slice(0, headerEnd).toString('utf8');
    const bodyBuf = part.slice(headerEnd + 4);

    const nameMatch = headerText.match(/name="([^"]+)"/);
    const filenameMatch = headerText.match(/filename="([^"]*)"/);
    const typeMatch = headerText.match(/Content-Type:\s*([^\r\n]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (filenameMatch && filenameMatch[1]) {
        file = {
          fieldName,
          originalName: path.basename(filenameMatch[1]).replace(/[^\w.\- ()]/g, '_').slice(0, 200),
          mimeType: (typeMatch ? typeMatch[1].trim() : 'application/octet-stream').slice(0, 120),
          buffer: bodyBuf,
        };
      } else {
        fields[fieldName] = bodyBuf.toString('utf8');
      }
    }

    start = nextBoundary;
  }

  return { fields, file };
};

const createMultipartUploader = ({ targetDir, maxBytes, allowedExtensions, allowedMimes = null, checkSignature = false, optional = false, reqProp = 'uploadedDocument' }) => (req, res, next) => {
  const contentType = req.get('content-type') || '';
  if (optional && !contentType.toLowerCase().includes('multipart/form-data')) {
    return next();
  }
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    return next(Object.assign(new Error('Invalid multipart upload request.'), { status: 400 }));
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];

  const chunks = [];
  let totalBytes = 0;
  let aborted = false;

  req.on('data', (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      aborted = true;
      return next(Object.assign(new Error(`Uploaded file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`), { status: 413 }));
    }
    chunks.push(chunk);
  });

  req.on('end', () => {
    if (aborted) return;
    try {
      const fullBuffer = Buffer.concat(chunks);
      const { fields, file } = parseMultipartBuffer(fullBuffer, boundary);
      req.body = { ...req.body, ...fields };

      if (!file || !file.buffer.length) {
        if (optional) return next();
        return next(Object.assign(new Error('Please select a file to upload.'), { status: 400 }));
      }

      const ext = path.extname(file.originalName).toLowerCase();
      if (!allowedExtensions.has(ext)) {
        return next(Object.assign(new Error(`File type ${ext || 'unknown'} is not permitted.`), { status: 400 }));
      }

      if (allowedMimes && !allowedMimes.has(file.mimeType.toLowerCase())) {
        return next(Object.assign(new Error('File MIME type is not permitted.'), { status: 400 }));
      }

      if (checkSignature && !verifyFileSignature(ext, file.buffer)) {
        return next(Object.assign(new Error('File signature does not match its extension.'), { status: 400 }));
      }

      ensureDir(targetDir);
      const storageKey = `${crypto.randomUUID()}${ext}`;
      const targetPath = path.join(targetDir, storageKey);
      fs.writeFileSync(targetPath, file.buffer, { flag: 'wx' });

      req[reqProp] = {
        fileName: file.originalName,
        storageKey,
        mimeType: file.mimeType,
        fileSize: file.buffer.length,
      };
      next();
    } catch (err) {
      next(err);
    }
  });

  req.on('error', (err) => {
    if (!aborted) next(err);
  });
};

const parseMultipartMultiBuffer = (buffer, boundary) => {
  const fields = {};
  const files = [];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  let start = buffer.indexOf(boundaryBuf);

  while (start !== -1) {
    start += boundaryBuf.length;
    if (buffer.slice(start, start + 2).toString() === '--') break;
    if (buffer.slice(start, start + 2).toString() === '\r\n') start += 2;

    const nextBoundary = buffer.indexOf(boundaryBuf, start);
    if (nextBoundary === -1) break;

    const part = buffer.slice(start, nextBoundary - 2);
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) {
      start = nextBoundary;
      continue;
    }

    const headerText = part.slice(0, headerEnd).toString('utf8');
    const bodyBuf = part.slice(headerEnd + 4);

    const nameMatch = headerText.match(/name="([^"]+)"/);
    const filenameMatch = headerText.match(/filename="([^"]*)"/);
    const typeMatch = headerText.match(/Content-Type:\s*([^\r\n]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (filenameMatch && filenameMatch[1]) {
        files.push({
          fieldName,
          originalName: path.basename(filenameMatch[1]).replace(/[^\w.\- ()]/g, '_').slice(0, 200),
          mimeType: (typeMatch ? typeMatch[1].trim() : 'application/octet-stream').slice(0, 120),
          buffer: bodyBuf,
        });
      } else {
        const val = bodyBuf.toString('utf8');
        if (Object.prototype.hasOwnProperty.call(fields, fieldName)) {
          fields[fieldName] = Array.isArray(fields[fieldName]) ? [...fields[fieldName], val] : [fields[fieldName], val];
        } else {
          fields[fieldName] = val;
        }
      }
    }

    start = nextBoundary;
  }

  return { fields, files };
};

const cleanupUploadedFiles = (uploadedList = []) => {
  for (const item of uploadedList) {
    if (!item?.storageKey) continue;
    try {
      const target = path.resolve(item.targetDir || OFFICIAL_DOC_DIR, item.storageKey);
      const base = path.resolve(item.targetDir || OFFICIAL_DOC_DIR);
      if (target.startsWith(base) && fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch (_) {}
  }
};

const createMultiMultipartUploader = ({
  targetDir,
  maxFileBytes = 15 * 1024 * 1024,
  maxTotalBytes = 50 * 1024 * 1024,
  maxFiles = 10,
  allowedExtensions,
  checkSignature = true,
  optional = true,
  reqProp = 'uploadedOfficialDocs',
}) => (req, res, next) => {
  const contentType = req.get('content-type') || '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    req[reqProp] = [];
    return optional ? next() : next(Object.assign(new Error('Invalid multipart upload request.'), { status: 400 }));
  }
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    return next(Object.assign(new Error('Invalid multipart upload request.'), { status: 400 }));
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const chunks = [];
  let totalBytes = 0;
  let aborted = false;

  req.on('data', (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > maxTotalBytes) {
      aborted = true;
      return next(Object.assign(new Error(`Total upload size exceeds the ${Math.round(maxTotalBytes / (1024 * 1024))} MB limit.`), { status: 413 }));
    }
    chunks.push(chunk);
  });

  req.on('end', () => {
    if (aborted) return;
    const saved = [];
    try {
      const fullBuffer = Buffer.concat(chunks);
      const { fields, files } = parseMultipartMultiBuffer(fullBuffer, boundary);
      req.body = { ...req.body, ...fields };

      const nonEmptyFiles = files.filter((f) => f && f.buffer && f.buffer.length > 0);
      if (nonEmptyFiles.length > maxFiles) {
        return next(Object.assign(new Error(`You can upload at most ${maxFiles} files at once.`), { status: 400 }));
      }
      if (!nonEmptyFiles.length) {
        req[reqProp] = [];
        return optional ? next() : next(Object.assign(new Error('Please select at least one file to upload.'), { status: 400 }));
      }

      for (const file of nonEmptyFiles) {
        if (file.buffer.length > maxFileBytes) {
          throw Object.assign(new Error(`File "${file.originalName}" exceeds the ${Math.round(maxFileBytes / (1024 * 1024))} MB limit.`), { status: 413 });
        }
        const ext = path.extname(file.originalName).toLowerCase();
        if (!allowedExtensions.has(ext)) {
          throw Object.assign(new Error(`File type ${ext || 'unknown'} ("${file.originalName}") is not permitted.`), { status: 400 });
        }
        if (checkSignature && !verifyFileSignature(ext, file.buffer)) {
          throw Object.assign(new Error(`File signature for "${file.originalName}" does not match its extension.`), { status: 400 });
        }
      }

      ensureDir(targetDir);
      for (const file of nonEmptyFiles) {
        const ext = path.extname(file.originalName).toLowerCase();
        const storageKey = `${crypto.randomUUID()}${ext}`;
        const targetPath = path.join(targetDir, storageKey);
        fs.writeFileSync(targetPath, file.buffer, { flag: 'wx' });
        saved.push({
          fieldName: file.fieldName,
          fileName: file.originalName,
          storageKey,
          ext,
          mimeType: file.mimeType,
          fileSize: file.buffer.length,
          targetDir,
        });
      }

      req[reqProp] = saved;
      next();
    } catch (err) {
      cleanupUploadedFiles(saved);
      next(err);
    }
  });

  req.on('error', (err) => {
    if (!aborted) next(err);
  });
};

const privateDocumentUpload = createMultipartUploader({
  targetDir: UPLOAD_DIR,
  maxBytes: MAX_UPLOAD_BYTES,
  allowedExtensions: ALLOWED_EXTENSIONS,
});

const privateResumeUpload = createMultipartUploader({
  targetDir: RESUME_DIR,
  maxBytes: MAX_RESUME_BYTES,
  allowedExtensions: ALLOWED_RESUME_EXTENSIONS,
  allowedMimes: ALLOWED_RESUME_MIMES,
  checkSignature: true,
  optional: true,
  reqProp: 'uploadedResume',
});

const privateOfficialDocUpload = createMultipartUploader({
  targetDir: OFFICIAL_DOC_DIR,
  maxBytes: 15 * 1024 * 1024,
  allowedExtensions: ALLOWED_RESUME_EXTENSIONS,
  allowedMimes: ALLOWED_RESUME_MIMES,
  checkSignature: true,
  optional: false,
  reqProp: 'uploadedOfficialDoc',
});

const privateMultiOfficialDocUpload = createMultiMultipartUploader({
  targetDir: OFFICIAL_DOC_DIR,
  maxFileBytes: 15 * 1024 * 1024,
  maxTotalBytes: 50 * 1024 * 1024,
  maxFiles: 10,
  allowedExtensions: ALLOWED_PROJECT_DOC_EXTENSIONS,
  checkSignature: true,
  optional: true,
  reqProp: 'uploadedOfficialDocs',
});

const memorySheetUpload = (req, res, next) => {
  const contentType = req.get('content-type') || '';
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    return next(Object.assign(new Error('Invalid multipart upload request.'), { status: 400 }));
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const chunks = [];
  let totalBytes = 0;
  let aborted = false;
  req.on('data', (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > 5 * 1024 * 1024) {
      aborted = true;
      return next(Object.assign(new Error('Uploaded sheet exceeds the 5 MB limit.'), { status: 413 }));
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (aborted) return;
    try {
      const { fields, file } = parseMultipartBuffer(Buffer.concat(chunks), boundary);
      req.body = { ...req.body, ...fields };
      if (!file || !file.buffer.length) {
        return next(Object.assign(new Error('Please select a .xlsx or .csv file.'), { status: 400 }));
      }
      const ext = path.extname(file.originalName).toLowerCase();
      if (ext !== '.xlsx' && ext !== '.csv') {
        return next(Object.assign(new Error('Only .xlsx and .csv files are permitted.'), { status: 400 }));
      }
      if (!verifyFileSignature(ext, file.buffer)) {
        return next(Object.assign(new Error('File signature does not match its extension.'), { status: 400 }));
      }
      req.uploadedSheet = { fileName: file.originalName, ext, buffer: file.buffer, fileSize: file.buffer.length };
      next();
    } catch (err) {
      next(err);
    }
  });
  req.on('error', (err) => { if (!aborted) next(err); });
};

const streamingDeliverableUpload = (req, res, next) => {
  const contentType = req.get('content-type') || '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    return next();
  }
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    return next(Object.assign(new Error('Invalid multipart upload request.'), { status: 400 }));
  }

  const userId = req.wsUser?.id || 0;
  const activeCount = activeDeliverableUploads.get(userId) || 0;
  if (activeCount >= 2) {
    return next(Object.assign(new Error('Too many concurrent deliverable uploads. Please wait for the current upload to finish.'), { status: 429 }));
  }
  activeDeliverableUploads.set(userId, activeCount + 1);

  ensureDir(DELIVERABLE_DIR);
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const tempPath = path.join(DELIVERABLE_DIR, `.tmp-${crypto.randomUUID()}`);
  let writeStream = null;
  let totalBytes = 0;
  let fileBytes = 0;
  let aborted = false;
  let released = false;
  let fileMeta = null;
  const fields = {};
  let pending = Buffer.alloc(0);
  let state = 'SEEK_BOUNDARY'; // SEEK_BOUNDARY | IN_HEADERS | IN_TEXT | IN_FILE
  let currentField = null;
  let textChunks = [];
  let textBytes = 0;

  const releaseSlot = () => {
    if (released) return;
    released = true;
    const cur = activeDeliverableUploads.get(userId) || 1;
    if (cur <= 1) activeDeliverableUploads.delete(userId);
    else activeDeliverableUploads.set(userId, cur - 1);
  };

  const cleanupTemp = () => {
    try {
      if (writeStream) writeStream.destroy();
    } catch (_) {}
    if (fs.existsSync(tempPath)) {
      fs.unlink(tempPath, () => {});
    }
  };

  const fail = (err) => {
    if (aborted) return;
    aborted = true;
    cleanupTemp();
    releaseSlot();
    next(err);
  };

  const processPending = () => {
    while (!aborted && pending.length > 0) {
      if (state === 'SEEK_BOUNDARY') {
        const idx = pending.indexOf(boundaryBuf);
        if (idx === -1) {
          if (pending.length > boundaryBuf.length) {
            pending = pending.slice(pending.length - boundaryBuf.length);
          }
          break;
        }
        let after = idx + boundaryBuf.length;
        if (pending.length < after + 2) break;
        if (pending.slice(after, after + 2).toString() === '--') {
          pending = Buffer.alloc(0);
          break;
        }
        if (pending.slice(after, after + 2).toString() === '\r\n') after += 2;
        pending = pending.slice(after);
        state = 'IN_HEADERS';
      } else if (state === 'IN_HEADERS') {
        const headerEnd = pending.indexOf(Buffer.from('\r\n\r\n'));
        if (headerEnd === -1) {
          if (pending.length > 16 * 1024) {
            return fail(Object.assign(new Error('Multipart headers too large.'), { status: 400 }));
          }
          break;
        }
        const headerText = pending.slice(0, headerEnd).toString('utf8');
        pending = pending.slice(headerEnd + 4);
        const nameMatch = headerText.match(/name="([^"]+)"/);
        const filenameMatch = headerText.match(/filename="([^"]*)"/);
        const typeMatch = headerText.match(/Content-Type:\s*([^\r\n]+)/i);
        currentField = nameMatch ? nameMatch[1] : null;
        if (filenameMatch && filenameMatch[1]) {
          fileMeta = {
            originalName: path.basename(filenameMatch[1]).replace(/[^\w.\- ()]/g, '_').slice(0, 200),
            mimeType: (typeMatch ? typeMatch[1].trim() : 'application/octet-stream').slice(0, 120),
          };
          if (!writeStream) writeStream = fs.createWriteStream(tempPath, { flags: 'wx' });
          state = 'IN_FILE';
        } else {
          textChunks = [];
          textBytes = 0;
          state = 'IN_TEXT';
        }
      } else if (state === 'IN_TEXT') {
        const nextIdx = pending.indexOf(boundaryBuf);
        if (nextIdx === -1) {
          const keep = Math.min(pending.length, boundaryBuf.length + 2);
          const emitLen = pending.length - keep;
          if (emitLen > 0) {
            textBytes += emitLen;
            if (textBytes > 128 * 1024) return fail(Object.assign(new Error('Form field too large.'), { status: 400 }));
            textChunks.push(pending.slice(0, emitLen));
            pending = pending.slice(emitLen);
          }
          break;
        }
        const partEnd = Math.max(0, nextIdx - 2);
        textChunks.push(pending.slice(0, partEnd));
        if (currentField) fields[currentField] = Buffer.concat(textChunks).toString('utf8');
        pending = pending.slice(nextIdx);
        state = 'SEEK_BOUNDARY';
      } else if (state === 'IN_FILE') {
        const nextIdx = pending.indexOf(boundaryBuf);
        if (nextIdx === -1) {
          const keep = Math.min(pending.length, boundaryBuf.length + 2);
          const emitLen = pending.length - keep;
          if (emitLen > 0) {
            const slice = pending.slice(0, emitLen);
            fileBytes += slice.length;
            writeStream.write(slice);
            pending = pending.slice(emitLen);
          }
          break;
        }
        const partEnd = Math.max(0, nextIdx - 2);
        if (partEnd > 0) {
          const slice = pending.slice(0, partEnd);
          fileBytes += slice.length;
          writeStream.write(slice);
        }
        pending = pending.slice(nextIdx);
        state = 'SEEK_BOUNDARY';
      }
    }
  };

  req.on('data', (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_DELIVERABLE_BYTES + 128 * 1024) {
      return fail(Object.assign(new Error(`Deliverable exceeds the ${Math.round(MAX_DELIVERABLE_BYTES / (1024 * 1024))} MB limit.`), { status: 413 }));
    }
    pending = Buffer.concat([pending, chunk]);
    processPending();
  });

  req.on('end', () => {
    if (aborted) return;
    processPending();
    req.body = { ...req.body, ...fields };

    const finalize = () => {
      try {
        if (!fileMeta || fileBytes === 0) {
          cleanupTemp();
          releaseSlot();
          return next();
        }
        const ext = path.extname(fileMeta.originalName).toLowerCase();
        if (!ALLOWED_DELIVERABLE_EXTENSIONS.has(ext)) {
          return fail(Object.assign(new Error(`Deliverable file type ${ext || 'unknown'} is not permitted.`), { status: 400 }));
        }
        const fd = fs.openSync(tempPath, 'r');
        const headBuf = Buffer.alloc(8);
        const bytesRead = fs.readSync(fd, headBuf, 0, 8, 0);
        fs.closeSync(fd);
        if (!verifyFileSignature(ext, headBuf.slice(0, bytesRead))) {
          return fail(Object.assign(new Error('Deliverable file signature does not match its extension.'), { status: 400 }));
        }
        const storageKey = `${crypto.randomUUID()}${ext}`;
        const finalPath = path.join(DELIVERABLE_DIR, storageKey);
        fs.renameSync(tempPath, finalPath);
        req.uploadedDeliverable = {
          fileName: fileMeta.originalName,
          storageKey,
          mimeType: fileMeta.mimeType,
          fileSize: fileBytes,
        };
        releaseSlot();
        next();
      } catch (err) {
        fail(err);
      }
    };

    if (writeStream) {
      writeStream.end(finalize);
    } else {
      finalize();
    }
  });

  req.on('close', () => {
    if (!req.complete && !aborted) {
      cleanupTemp();
      releaseSlot();
    }
  });
  req.on('error', (err) => fail(err));
};

module.exports = {
  UPLOAD_DIR,
  RESUME_DIR,
  DELIVERABLE_DIR,
  OFFICIAL_DOC_DIR,
  MONITORING_DIR,
  privateDocumentUpload,
  privateResumeUpload,
  privateOfficialDocUpload,
  privateMultiOfficialDocUpload,
  memorySheetUpload,
  cleanupUploadedFiles,
  streamingDeliverableUpload,
  ALLOWED_PROJECT_DOC_EXTENSIONS,
};
