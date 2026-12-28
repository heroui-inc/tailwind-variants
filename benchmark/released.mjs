import {execFileSync} from "node:child_process";
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");
const cacheRoot = path.join(os.tmpdir(), "tailwind-variants-benchmark");
const safeVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** Tokens cmd.exe will not reinterpret: no spaces, quotes, or metacharacters. */
const shellSafeArgument = /^[\w@./+:-]+$/;

const readJson = (filePath) => JSON.parse(readFileSync(filePath, "utf8"));

/**
 * Unix: run `pnpm` directly.
 * Windows: `pnpm` is a `.cmd` shim. Bare name → ENOENT; naming the shim → EINVAL.
 * Join into one string and set `shell: true`. Only admit safe tokens.
 */
export const buildPnpmInvocation = (args, platform = process.platform) => {
  if (platform !== "win32") {
    return {file: "pnpm", args, useShell: false};
  }

  for (const argument of args) {
    if (!shellSafeArgument.test(argument)) {
      throw new TypeError(
        `Refusing to pass ${JSON.stringify(argument)} through the Windows shell unescaped.`,
      );
    }
  }

  return {file: `pnpm ${args.join(" ")}`, args: [], useShell: true};
};

const runPnpm = (args, options = {}) => {
  const invocation = buildPnpmInvocation(args);
  const output = execFileSync(invocation.file, invocation.args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    shell: invocation.useShell,
    ...options,
  });

  return typeof output === "string" ? output.trim() : "";
};

const validateVersion = (version, packageName) => {
  if (typeof version !== "string" || !safeVersion.test(version)) {
    throw new TypeError(`Received an invalid ${packageName} version.`);
  }

  return version;
};

const readLatestVersion = (packageName) =>
  validateVersion(JSON.parse(runPnpm(["view", packageName, "version", "--json"])), packageName);

export const resolveLatestVersions = () => ({
  released: readLatestVersion("tailwind-variants"),
  cva: readLatestVersion("class-variance-authority"),
  cn: readLatestVersion("cn"),
});

const readTailwindMergeVersion = () =>
  validateVersion(
    readJson(path.join(repoRoot, "node_modules", "tailwind-merge", "package.json")).version,
    "tailwind-merge",
  );

const installExactPackage = ({
  cacheKey,
  packageName,
  version,
  extraPackages = [],
  entryRelativePath,
}) => {
  const installDir = path.join(cacheRoot, cacheKey);
  const packageDir = path.join(installDir, "node_modules", packageName);
  const entryPath = path.join(packageDir, entryRelativePath);

  if (!existsSync(entryPath)) {
    rmSync(installDir, {force: true, recursive: true});
    mkdirSync(installDir, {recursive: true});
    writeFileSync(
      path.join(installDir, "package.json"),
      `${JSON.stringify({name: `tailwind-variants-benchmark-${packageName}`, private: true}, null, 2)}\n`,
    );
    runPnpm(
      [
        "add",
        "--ignore-workspace",
        "--ignore-scripts",
        "--save-exact",
        `${packageName}@${version}`,
        ...extraPackages,
      ],
      // The parent reads the worker report from stdout, even on a cold install.
      {cwd: installDir, stdio: ["ignore", 2, "inherit"]},
    );
  }

  const installedPackage = readJson(path.join(packageDir, "package.json"));

  if (installedPackage.version !== version) {
    throw new Error(`Expected ${packageName} ${version}, received ${installedPackage.version}.`);
  }

  return {
    entryPath,
    version,
  };
};

export const installReleasedTV = (version = readLatestVersion("tailwind-variants")) => {
  validateVersion(version, "tailwind-variants");
  const tailwindMergeVersion = readTailwindMergeVersion();
  const {entryPath, version: installedVersion} = installExactPackage({
    cacheKey: `tv-${version}-tw-merge-${tailwindMergeVersion}`,
    packageName: "tailwind-variants",
    version,
    extraPackages: [`tailwind-merge@${tailwindMergeVersion}`],
    entryRelativePath: path.join("dist", "index.js"),
  });

  return {
    distPath: entryPath,
    version: installedVersion,
  };
};

export const installLatestCVA = (version = readLatestVersion("class-variance-authority")) => {
  validateVersion(version, "class-variance-authority");
  const {entryPath, version: installedVersion} = installExactPackage({
    cacheKey: `cva-${version}`,
    packageName: "class-variance-authority",
    version,
    entryRelativePath: path.join("dist", "index.mjs"),
  });

  return {
    entryPath,
    version: installedVersion,
  };
};

// shadcn-ui/cn, the reference implementation of the vendored merge engine.
export const installLatestCn = (version = readLatestVersion("cn")) => {
  validateVersion(version, "cn");
  const {entryPath, version: installedVersion} = installExactPackage({
    cacheKey: `cn-${version}`,
    packageName: "cn",
    version,
    entryRelativePath: path.join("dist", "index.js"),
  });

  return {
    entryPath,
    version: installedVersion,
  };
};
