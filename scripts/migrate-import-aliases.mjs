// @ts-check
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';

const CONFIG = {
  rootDir: process.cwd(),
  srcDirName: 'src',
  aliasPrefix: '@/',
  reportPath: '.cache/import-migration.json',
  excludedDirs: new Set([
    'node_modules',
    '.git',
    '.pnpm',
    '.cache',
    '.turbo',
    '.vite',
    '.output',
    'dist',
    'build',
    'coverage',
    'vendor',
    'fixtures',
    '__snapshots__',
  ]),
  sourceFileRegex: /\.(?:[cm]?[jt]s|[jt]sx)$/,
  ignoredFileRegex: /(?:\.d\.[cm]?ts|\.min\.[cm]?js|\.user\.js)$/,
  assetRegex: /\.(?:css|scss|sass|less|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|eot|json|wasm)$/i,
};

const IS_CI = Boolean(process.env.GITHUB_ACTIONS || process.env.CI);
const USE_COLOR =
  !process.env.NO_COLOR &&
  (Boolean(process.stdout.isTTY) || Boolean(process.env.GITHUB_ACTIONS) || Boolean(process.env.FORCE_COLOR));

const c = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  blue: USE_COLOR ? '\x1b[34m' : '',
  magenta: USE_COLOR ? '\x1b[35m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  gray: USE_COLOR ? '\x1b[90m' : '',
};

/**
 * @typedef {{ from: string, to: string, line: number }} ImportEdit
 * @typedef {{ file: string, imports: ImportEdit[] }} FileReport
 * @typedef {{
 *   file: string,
 *   line: number,
 *   column: number,
 *   specifier: string,
 *   cleanPath: string,
 *   query: string,
 *   resolvedTarget: string,
 *   reason: string,
 *   searchedLocations: string[]
 * }} UnresolvedImport
 */

function parseCliArgs(argv) {
  const args = new Set(argv);

  if (args.has('--help') || args.has('-h')) {
    console.log(`
${c.bold}${c.cyan}Usage:${c.reset} node migrate-imports.js [options]

${c.bold}Options:${c.reset}
  ${c.green}--write${c.reset}             Apply changes to files on disk (aborts on unresolved unless --allow-unresolved is set)
  ${c.green}--check${c.reset}             Exit with code 1 if any file requires migration (for CI)
  ${c.green}--allow-unresolved${c.reset}  Allow --write to proceed and --check to ignore unresolved imports
  ${c.green}--quiet${c.reset}             Suppress per-file diff output
  ${c.green}-h, --help${c.reset}          Show this help message
`);
    process.exit(0);
  }

  const write = args.has('--write');
  const check = args.has('--check');
  const quiet = args.has('--quiet');
  const allowUnresolved = args.has('--allow-unresolved');

  if (write && check) {
    throw new Error('--write and --check are mutually exclusive');
  }

  return {
    write,
    check,
    quiet,
    allowUnresolved,
    mode: write ? 'write' : check ? 'check' : 'dry-run',
  };
}

/**
 * Splits Vite/bundler query strings and hashes from an import specifier.
 * Example: "./style.css?inline" -> { cleanPath: "./style.css", query: "?inline" }
 * @param {string} specifier
 */
function splitSpecifierQuery(specifier) {
  const match = specifier.match(/^([^?#]+)([?#].*)$/);
  if (!match) {
    return { cleanPath: specifier, query: '' };
  }
  return { cleanPath: match[1], query: match[2] };
}

/**
 * Loads TypeScript compiler options from tsconfig.app.json or tsconfig.json.
 * @param {string} rootDir
 * @returns {ts.CompilerOptions}
 */
function loadCompilerOptions(rootDir) {
  /** @type {ts.CompilerOptions} */
  const defaults = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
    resolveJsonModule: true,
    allowImportingTsExtensions: true,
  };

  const configPath =
    ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.json');

  if (!configPath) return defaults;

  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) {
    const message = ts.flattenDiagnosticMessageText(config.error.messageText, '\n');
    throw new Error(`Unable to read ${path.basename(configPath)}: ${message}`);
  }

  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    path.dirname(configPath),
  );

  return { ...defaults, ...parsed.options };
}

/**
 * Checks if `target` is strictly inside `parent` directory.
 * @param {string} parent
 * @param {string} target
 */
function isInside(parent, target) {
  const relative = path.relative(parent, target);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

/**
 * Recursively yields valid source files from a directory.
 * @param {string} directory
 * @returns {Generator<string>}
 */
function* walkSourceFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });

  for (const entry of entries) {
    if (CONFIG.excludedDirs.has(entry.name) || entry.isSymbolicLink()) {
      continue;
    }

    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      yield* walkSourceFiles(absolutePath);
    } else if (
      entry.isFile() &&
      CONFIG.sourceFileRegex.test(entry.name) &&
      !CONFIG.ignoredFileRegex.test(entry.name)
    ) {
      yield absolutePath;
    }
  }
}

/**
 * Extracts the string literal node representing a module specifier from an AST node.
 * @param {ts.Node} node
 * @returns {ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | null}
 */
function extractModuleSpecifier(node) {
  /** @type {ts.Expression | undefined} */
  let candidate;

  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    candidate = node.moduleSpecifier;
  } else if (
    ts.isImportEqualsDeclaration(node) &&
    ts.isExternalModuleReference(node.moduleReference)
  ) {
    candidate = node.moduleReference.expression;
  } else if (
    ts.isImportTypeNode(node) &&
    ts.isLiteralTypeNode(node.argument)
  ) {
    candidate = node.argument.literal;
  } else if (ts.isCallExpression(node)) {
    const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
    const isRequire =
      ts.isIdentifier(node.expression) && node.expression.text === 'require';

    if (isDynamicImport || isRequire) {
      candidate = node.arguments[0];
    }
  }

  if (
    candidate &&
    (ts.isStringLiteral(candidate) || ts.isNoSubstitutionTemplateLiteral(candidate))
  ) {
    return candidate;
  }

  return null;
}

/**
 * Diagnoses why a relative import failed module resolution.
 * @param {string} cleanPath
 * @param {string} targetPath
 * @param {any} resolutionResult
 */
function diagnoseFailure(cleanPath, targetPath, resolutionResult) {
  const existsExact = fs.existsSync(targetPath);

  if (CONFIG.assetRegex.test(cleanPath)) {
    return existsExact
      ? 'Asset/style file exists on disk (handled via asset path)'
      : 'Asset/style file does not exist on disk';
  }

  if (existsExact) {
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      return 'Target is a directory without a resolvable index file';
    }
    return 'File exists on disk, but TS compilerOptions rejected the extension/module';
  }

  const failedLocations = resolutionResult?.failedLookupLocations || [];
  if (failedLocations.length > 0) {
    return 'Module not found on disk after checking standard TS extensions';
  }

  return 'Unknown module resolution failure';
}

function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const rootRealPath = fs.realpathSync(CONFIG.rootDir);
  const srcDir = path.join(rootRealPath, CONFIG.srcDirName);

  if (!fs.existsSync(srcDir)) {
    throw new Error(`Root ${CONFIG.srcDirName}/ directory not found`);
  }

  const srcRealPath = fs.realpathSync(srcDir);
  const compilerOptions = loadCompilerOptions(rootRealPath);
  const resolutionCache = ts.createModuleResolutionCache(
    rootRealPath,
    (name) => name,
    compilerOptions,
  );

  /** @type {UnresolvedImport[]} */
  const unresolved = [];
  /** @type {FileReport[]} */
  const fileReports = [];
  /** @type {{ file: string, output: string }[]} */
  const pendingWrites = [];

  let scanned = 0;
  let migratedCount = 0;

  /**
   * @param {string} specifier
   * @param {string} containingFile
   * @param {ts.SourceFile} sourceFile
   * @param {ts.Node} literalNode
   * @returns {string | null}
   */
  function migrateSpecifier(specifier, containingFile, sourceFile, literalNode) {
    // Only process relative imports
    if (!/^\.{1,2}(?:\/|$)/.test(specifier)) return null;

    // Strip Vite/bundler query strings (?inline, ?component, ?raw, ?url, etc.) for resolution
    const { cleanPath, query } = splitSpecifierQuery(specifier);

    const targetPath = path.resolve(path.dirname(containingFile), cleanPath);
    if (!isInside(srcRealPath, targetPath)) return null;

    // 1. Direct resolution for static assets / stylesheets (e.g. .css?inline, .svg?component)
    if (CONFIG.assetRegex.test(cleanPath) && fs.existsSync(targetPath)) {
      const resolvedRealPath = fs.realpathSync(targetPath);
      if (!isInside(srcRealPath, resolvedRealPath)) return null;

      const relativeToSrc = path
        .relative(srcRealPath, targetPath)
        .split(path.sep)
        .join('/');

      return `${CONFIG.aliasPrefix}${relativeToSrc}${query}`;
    }

    // 2. TypeScript module resolution (using cleanPath without query string)
    const resolution = ts.resolveModuleName(
      cleanPath,
      containingFile,
      compilerOptions,
      ts.sys,
      resolutionCache,
    );

    const resolved = resolution.resolvedModule?.resolvedFileName;

    if (!resolved) {
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(
        literalNode.getStart(sourceFile),
      );

      unresolved.push({
        file: path.relative(rootRealPath, containingFile),
        line: line + 1,
        column: character + 1,
        specifier,
        cleanPath,
        query,
        resolvedTarget: path.relative(rootRealPath, targetPath),
        reason: diagnoseFailure(cleanPath, targetPath, resolution),
        searchedLocations: (resolution.failedLookupLocations || [])
          .slice(0, 4)
          .map((loc) => path.relative(rootRealPath, loc)),
      });
      return null;
    }

    // Verify symlinks don't escape src/
    const resolvedRealPath = fs.realpathSync(resolved);
    if (!isInside(srcRealPath, resolvedRealPath)) {
      return null;
    }

    const relativeToSrc = path
      .relative(srcRealPath, targetPath)
      .split(path.sep)
      .join('/');

    return `${CONFIG.aliasPrefix}${relativeToSrc}${query}`;
  }

  for (const file of walkSourceFiles(rootRealPath)) {
    scanned++;
    const original = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);

    /** @type {{ start: number, end: number, from: string, to: string, line: number }[]} */
    const edits = [];

    /** @param {ts.Node} node */
    function visit(node) {
      const literal = extractModuleSpecifier(node);

      if (literal) {
        const replacement = migrateSpecifier(literal.text, file, sourceFile, literal);
        if (replacement && replacement !== literal.text) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(literal.getStart(sourceFile));
          edits.push({
            start: literal.getStart(sourceFile) + 1,
            end: literal.getEnd() - 1,
            from: literal.text,
            to: replacement,
            line: line + 1,
          });
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(sourceFile);

    if (edits.length === 0) continue;

    // Apply edits from bottom to top to preserve string indices
    edits.sort((a, b) => b.start - a.start);
    let output = original;
    for (const edit of edits) {
      output = output.slice(0, edit.start) + edit.to + output.slice(edit.end);
    }

    // Restore chronological order for reporting
    edits.reverse();

    migratedCount += edits.length;
    fileReports.push({
      file: path.relative(rootRealPath, file),
      imports: edits.map(({ from, to, line }) => ({ from, to, line })),
    });
    pendingWrites.push({ file, output });
  }

  const abortedWrite = cli.write && unresolved.length > 0 && !cli.allowUnresolved;

  if (cli.write && !abortedWrite) {
    for (const { file, output } of pendingWrites) {
      fs.writeFileSync(file, output, 'utf8');
    }
  }

  const report = {
    mode: abortedWrite ? 'write (aborted)' : cli.mode,
    allowUnresolved: cli.allowUnresolved,
    scanned,
    changed: fileReports.length,
    migrated: migratedCount,
    files: fileReports,
    unresolved,
  };

  const fullReportPath = path.join(rootRealPath, CONFIG.reportPath);
  fs.mkdirSync(path.dirname(fullReportPath), { recursive: true });
  fs.writeFileSync(fullReportPath, JSON.stringify(report, null, 2));

  printSummary(report, cli.quiet, abortedWrite);

  if (unresolved.length > 0 && !cli.allowUnresolved) {
    process.exitCode = 1;
  } else if (cli.check && fileReports.length > 0) {
    process.exitCode = 1;
  }
}

function divider(title = '') {
  const width = 64;
  if (!title) {
    return `${c.gray}${'─'.repeat(width)}${c.reset}`;
  }
  const label = ` ${title} `;
  const remaining = Math.max(0, width - label.length - 2);
  return `${c.gray}──${c.reset}${c.bold}${c.cyan}${label}${c.reset}${c.gray}${'─'.repeat(remaining)}${c.reset}`;
}

function printSummary(report, quiet, abortedWrite) {
  const hasUnresolved = report.unresolved.length > 0;
  const statusBadge = abortedWrite
    ? `${c.bold}${c.red}✖ ABORTED${c.reset}`
    : hasUnresolved
      ? `${c.bold}${c.yellow}⚠ COMPLETED WITH WARNINGS${c.reset}`
      : `${c.bold}${c.green}✔ OK${c.reset}`;

  console.log('');
  console.log(`${c.cyan}╭──────────────────────────────────────────────────────────────╮${c.reset}`);
  console.log(`${c.cyan}│${c.reset}  ${c.bold}IMPORT ALIAS MIGRATION${c.reset}                                      ${c.cyan}│${c.reset}`);
  console.log(`${c.cyan}╰──────────────────────────────────────────────────────────────╯${c.reset}`);
  console.log('');
  console.log(`  ${c.dim}Status${c.reset}            ${statusBadge}`);
  console.log(`  ${c.dim}Mode${c.reset}              ${c.bold}${report.mode}${c.reset}`);
  console.log(`  ${c.dim}Allow Unresolved${c.reset}  ${report.allowUnresolved ? `${c.green}true${c.reset}` : `${c.gray}false${c.reset}`}`);
  console.log(`  ${c.dim}Scanned Files${c.reset}     ${c.bold}${report.scanned}${c.reset}`);
  console.log(`  ${c.dim}Changed Files${c.reset}     ${report.changed > 0 ? `${c.yellow}${c.bold}${report.changed}${c.reset}` : `${c.green}0${c.reset}`}`);
  console.log(`  ${c.dim}Migrated Imports${c.reset}  ${report.migrated > 0 ? `${c.cyan}${c.bold}${report.migrated}${c.reset}` : `${c.gray}0${c.reset}`}`);
  console.log(`  ${c.dim}Unresolved${c.reset}        ${hasUnresolved ? `${c.red}${c.bold}${report.unresolved.length}${c.reset}` : `${c.green}0${c.reset}`}`);
  console.log('');

  if (!quiet && report.files.length > 0) {
    if (IS_CI) console.log(`::group::Migrated Files (${report.files.length})`);
    console.log(divider(`MIGRATED FILES (${report.files.length})`));

    for (const entry of report.files) {
      console.log(`\n  ${c.bold}${c.blue}📄 ${entry.file}${c.reset}`);
      for (const item of entry.imports) {
        console.log(
          `     ${c.gray}L${String(item.line).padEnd(4)}${c.reset} ${c.red}${item.from}${c.reset} ${c.gray}→${c.reset} ${c.green}${item.to}${c.reset}`,
        );
      }
    }

    console.log('');
    if (IS_CI) console.log('::endgroup::');
  }

  if (hasUnresolved) {
    const headerTitle = abortedWrite
      ? `UNRESOLVED IMPORTS — WRITE ABORTED (${report.unresolved.length})`
      : `UNRESOLVED IMPORTS — SKIPPED (${report.unresolved.length})`;

    if (IS_CI) console.log(`::group::${headerTitle}`);
    console.log(divider(headerTitle));

    for (const item of report.unresolved) {
      console.error(
        `\n  ${c.red}${c.bold}✖ ${item.file}:${item.line}:${item.column}${c.reset}`,
      );
      console.error(`    ${c.dim}Specifier :${c.reset} ${c.yellow}"${item.specifier}"${c.reset}`);
      console.error(`    ${c.dim}Target    :${c.reset} ${item.resolvedTarget}`);
      console.error(`    ${c.dim}Reason    :${c.reset} ${c.red}${item.reason}${c.reset}`);
      if (item.searchedLocations.length > 0) {
        console.error(`    ${c.dim}Tried     :${c.reset} ${c.gray}${item.searchedLocations.join(', ')}${c.reset}`);
      }

      // Emite anotação nativa no PR / Job Summary do GitHub Actions
      if (IS_CI) {
        const level = report.allowUnresolved ? 'warning' : 'error';
        console.log(
          `::${level} file=${item.file},line=${item.line},col=${item.column}::Unresolved import "${item.specifier}" — ${item.reason}`,
        );
      }
    }

    console.log('');
    if (IS_CI) console.log('::endgroup::');
  }

  console.log(divider());
  console.log(`${c.dim}Report saved to ${CONFIG.reportPath}${c.reset}\n`);
}

main();
