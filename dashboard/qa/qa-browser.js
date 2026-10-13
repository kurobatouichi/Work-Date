const fs = require('fs');
const path = require('path');
const playwright = require('playwright');

const SYSTEM_CHROME_EXECUTABLE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HEADLESS_SHELL_DIR_PREFIX = 'chromium_headless_shell-';
const HEADLESS_SHELL_RELATIVE_PATH = path.join(
  'chrome-headless-shell-mac-arm64',
  'chrome-headless-shell',
);

function headlessShellFromPlaywrightCache() {
  const chromiumExecutable = playwright.chromium.executablePath();
  const revisionMarker = `${path.sep}chrome-mac-arm64${path.sep}`;
  const markerIndex = chromiumExecutable.indexOf(revisionMarker);
  if (markerIndex < 0) {
    throw new Error(`Cannot determine the Playwright Chromium revision from: ${chromiumExecutable}`);
  }
  const chromiumRevisionDir = chromiumExecutable.slice(0, markerIndex);
  const revision = path.basename(chromiumRevisionDir).replace(/^chromium-/, '');
  return path.join(
    path.dirname(chromiumRevisionDir),
    `${HEADLESS_SHELL_DIR_PREFIX}${revision}`,
    HEADLESS_SHELL_RELATIVE_PATH,
  );
}

function resolveQaBrowserExecutable() {
  const override = process.env.QA_BROWSER_EXECUTABLE;
  const executablePath = override ? path.resolve(override) : headlessShellFromPlaywrightCache();

  const isMacAppBundle = process.platform === 'darwin' && executablePath.includes('.app/Contents/MacOS/');
  if (executablePath === SYSTEM_CHROME_EXECUTABLE || isMacAppBundle) {
    throw new Error(
      'QA_BROWSER_EXECUTABLE cannot point to a macOS app bundle because Codex sandbox launches can create code_sign_clone files.',
    );
  }

  if (!fs.existsSync(executablePath)) {
    throw new Error(
      `Playwright headless shell is missing: ${executablePath}. Run: npx playwright install chromium-headless-shell`,
    );
  }

  return executablePath;
}

async function launch(options = {}) {
  const launchOptions = {
    ...options,
    headless: true,
    executablePath: resolveQaBrowserExecutable(),
  };
  delete launchOptions.channel;
  try {
    return await playwright.chromium.launch(launchOptions);
  } catch (error) {
    const message = String(error?.message || error);
    if (
      process.platform === 'darwin' &&
      /MachPortRendezvous|Permission denied \(1100\)|kill EPERM/.test(message)
    ) {
      throw new Error(
        'The Playwright headless shell is blocked by the Codex macOS sandbox. Run this QA command with sandbox_permissions=require_escalated; never restore a system Chrome executablePath.',
        { cause: error },
      );
    }
    throw error;
  }
}

const chromium = new Proxy(playwright.chromium, {
  get(target, property) {
    if (property === 'launch') return launch;
    const value = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});

module.exports = {
  ...playwright,
  chromium,
  resolveQaBrowserExecutable,
};
