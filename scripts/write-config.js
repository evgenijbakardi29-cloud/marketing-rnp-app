const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : '';

const config = {
  SUPABASE_URL: process.env.SUPABASE_URL || '',
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || '',
  SITE_URL: process.env.SITE_URL || vercelUrl || '',
};

const out = `window.RNP_CONFIG = ${JSON.stringify(config, null, 2)};\n`;

function copyFile(name) {
  fs.copyFileSync(path.join(root, name), path.join(dist, name));
}

function copyDir(name) {
  const src = path.join(root, name);
  const dest = path.join(dist, name);
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(path.join(name, entry.name));
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

['index.html', 'app.js', 'styles.css', 'favicon.svg'].forEach(copyFile);
['assets', 'vendor'].forEach(copyDir);

fs.writeFileSync(path.join(dist, 'config.js'), out, 'utf8');
console.log('dist generated');
