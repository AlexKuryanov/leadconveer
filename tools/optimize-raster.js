/* eslint-env node */
/* eslint-disable no-console */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// Config (match behavior from gulpfile)
const RAW_DIR = path.resolve(process.cwd(), 'raw', 'images');
const OUT_DIR = path.resolve(process.cwd(), 'source', 'images');
const RAW_DENSITY = 2;
const TARGET_FORMATS = [undefined, 'webp']; // undefined = keep original format

function getFileList(dir) {
  return fs.readdir(dir, { withFileTypes: true }).then((list) =>
    list
      .filter((d) => d.isFile())
      .map((d) => d.name)
      .filter((n) => /\.(png|jpe?g)$/i.test(n))
  );
}

async function ensureOut() {
  await fs.mkdir(OUT_DIR, { recursive: true });
}

function updateExt(filename, ext) {
  return filename.replace(/\.[^.]+$/, `.${ext}`);
}

async function processFile(name) {
  const srcPath = path.join(RAW_DIR, name);
  const inputBuffer = await fs.readFile(srcPath);
  const image = sharp(inputBuffer);
  const meta = await image.metadata();
  const origFormat = (meta.format || path.extname(name).slice(1)).toLowerCase();

  for (const format of TARGET_FORMATS) {
    for (let density = RAW_DENSITY; density > 0; density--) {
      const width = Math.ceil(((meta.width || 0) * density) / RAW_DENSITY);
      let outName = name;

      const suffix = `@${density}x`;
      outName = outName.replace(/\.[^.]+$/, `${suffix}$&`); // insert before extension

      // choose output format
      let targetFormat = format;
      if (!targetFormat) {
        targetFormat = origFormat;
      }

      // update filename extension if format is explicit
      if (format === 'webp') {
        outName = updateExt(outName, 'webp');
      }

      const outPath = path.join(OUT_DIR, outName);

      let pipeline = sharp(inputBuffer).rotate().resize(width);

      // apply format-specific options
      if (targetFormat === 'jpeg' || targetFormat === 'jpg') {
        pipeline = pipeline.jpeg({ progressive: true });
      } else if (targetFormat === 'png') {
        pipeline = pipeline.png();
      } else if (targetFormat === 'webp') {
        pipeline = pipeline.webp();
      } else {
        // For other formats, attempt to toFormat if available
        try {
          pipeline = pipeline.toFormat(targetFormat);
        } catch (e) {
          // ignore and write raw buffer
        }
      }

      const buf = await pipeline.toBuffer();
      await fs.writeFile(outPath, buf);
      console.log(
        `Wrote ${path.relative(process.cwd(), outPath)} (${buf.length} bytes)`
      );
    }
  }
}

async function run() {
  try {
    await ensureOut();
    const files = await getFileList(RAW_DIR);
    if (files.length === 0) {
      console.log('No raster images found in', RAW_DIR);
      return;
    }

    for (const f of files) {
      try {
        await processFile(f);
      } catch (err) {
        console.error('Failed processing', f, err);
      }
    }

    console.log('Done.');
  } catch (err) {
    console.error('Error:', err);
    process.exitCode = 1;
  }
}

run();
