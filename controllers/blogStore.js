const fs = require('fs/promises');
const path = require('path');

const storePath = path.join(__dirname, '..', 'tmp', 'blog-posts.json');

async function read() {
  try {
    const posts = JSON.parse(await fs.readFile(storePath, 'utf8'));
    return Array.isArray(posts) ? posts : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function write(posts) {
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  const temporaryPath = `${storePath}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(posts, null, 2)}\n`, 'utf8');
  await fs.rename(temporaryPath, storePath);
}

module.exports = { read, write };
