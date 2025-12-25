/* eslint-env node */
import { readFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import gulp from 'gulp';
import plumber from 'gulp-plumber';
import htmlmin from 'gulp-htmlmin';
import * as dartSass from 'sass';
import gulpSass from 'gulp-sass';
import postcss from 'gulp-postcss';
import postUrl from 'postcss-url';
import lightningcss from 'postcss-lightningcss';
import { createGulpEsbuild } from 'gulp-esbuild';
import browserslistToEsbuild from 'browserslist-to-esbuild';
import svgo from 'gulp-svgmin';
import { stacksvg } from 'gulp-stacksvg';
import browserSync from 'browser-sync';
const server = browserSync.create();

const { src, dest, watch, series, parallel } = gulp;
const sass = gulpSass(dartSass);
const PATH_TO_SOURCE = './source/';
const PATH_TO_DIST = './build/';
const PATH_TO_RAW = './raw/';
const PATHS_TO_STATIC = [
  `${PATH_TO_SOURCE}fonts/**/*.{woff2,woff}`,
  `${PATH_TO_SOURCE}*.ico`,
  `${PATH_TO_SOURCE}*.webmanifest`,
  `${PATH_TO_SOURCE}favicons/**/*.{png,svg}`,
  `${PATH_TO_SOURCE}vendor/**/*`,
  `${PATH_TO_SOURCE}images/**/*`,
  `!${PATH_TO_SOURCE}**/README.md`,
];
let isDevelopment = true;

export function processMarkup() {
  return src(`${PATH_TO_SOURCE}**/*.html`)
    .pipe(htmlmin({ collapseWhitespace: !isDevelopment }))
    .pipe(dest(PATH_TO_DIST))
    .pipe(server.stream());
}

export function processStyles() {
  return src(`${PATH_TO_SOURCE}styles/*.scss`, { sourcemaps: isDevelopment })
    .pipe(plumber())
    .pipe(sass().on('error', sass.logError))
    .pipe(
      postcss([
        postUrl([
          {
            filter: '**/*',
            assetsPath: '../',
          },
          {
            filter: '**/icons/**/*.svg',
            url: (asset) =>
              asset.url.replace(
                /icons\/(.+?)\.svg$/,
                (_match, p1) => `icons/stack.svg#${p1.replace(/\//g, '_')}`
              ),
            multi: true,
          },
        ]),
        lightningcss({
          lightningcssOptions: {
            minify: !isDevelopment,
          },
        }),
      ])
    )
    .pipe(dest(`${PATH_TO_DIST}styles`, { sourcemaps: isDevelopment }))
    .pipe(server.stream());
}

export function processScripts() {
  const gulpEsbuild = createGulpEsbuild({ incremental: isDevelopment });

  return src(`${PATH_TO_SOURCE}scripts/*.js`)
    .pipe(
      gulpEsbuild({
        bundle: true,
        format: 'esm',
        // splitting: true,
        platform: 'browser',
        minify: !isDevelopment,
        sourcemap: isDevelopment,
        target: browserslistToEsbuild(),
      })
    )
    .pipe(dest(`${PATH_TO_DIST}scripts`))
    .pipe(server.stream());
}

export function optimizeRaster() {
  // Run the standalone Node script that performs raster optimization with sharp.
  // Returns a Promise so Gulp knows when the task completes.
  return new Promise((resolve, reject) => {
    const node = process.execPath;
    const script = 'tools/optimize-raster.js';
    const proc = spawn(node, [script], { stdio: 'inherit' });

    proc.on('error', (_err) => reject(_err));
    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`optimize-raster exited with code ${code}`));
      }
    });
  });
}

export function optimizeVector() {
  return src([`${PATH_TO_RAW}**/*.svg`])
    .pipe(svgo())
    .pipe(dest(PATH_TO_SOURCE));
}

export function createStack() {
  return src(`${PATH_TO_SOURCE}icons/**/*.svg`)
    .pipe(stacksvg())
    .pipe(dest(`${PATH_TO_DIST}icons`));
}

export function copyStatic() {
  return src(PATHS_TO_STATIC, { base: PATH_TO_SOURCE }).pipe(
    dest(PATH_TO_DIST)
  );
}

export function startServer() {
  const serveStatic = PATHS_TO_STATIC.filter(
    (path) => !path.startsWith('!')
  ).map((path) => {
    const dir = path.replace(/(\/\*\*\/.*$)|\/$/, '');
    const route = dir.replace(PATH_TO_SOURCE, '/');

    return { route, dir };
  });

  server.init(
    {
      server: {
        baseDir: PATH_TO_DIST,
      },
      serveStatic,
      cors: true,
      notify: false,
      ui: false,
    },
    (_err, bs) => {
      bs.addMiddleware('*', (_req, res) => {
        res.write(readFileSync(`${PATH_TO_DIST}404.html`));
        res.end();
      });
    }
  );

  watch(`${PATH_TO_SOURCE}**/*.{html,njk}`, series(processMarkup));
  watch(`${PATH_TO_SOURCE}styles/**/*.scss`, series(processStyles));
  watch(`${PATH_TO_SOURCE}scripts/**/*.js`, series(processScripts));
  watch(`${PATH_TO_SOURCE}icons/**/*.svg`, series(createStack, reloadServer));
  watch(PATHS_TO_STATIC, series(reloadServer));
}

function reloadServer(done) {
  server.reload();
  done();
}

export function removeBuild(done) {
  rmSync(PATH_TO_DIST, {
    force: true,
    recursive: true,
  });
  done();
}

export function buildProd(done) {
  isDevelopment = false;
  series(
    removeBuild,
    parallel(
      processMarkup,
      processStyles,
      processScripts,
      createStack,
      copyStatic
    )
  )(done);
}

export function runDev(done) {
  series(
    removeBuild,
    parallel(processMarkup, processStyles, processScripts, createStack),
    startServer
  )(done);
}
