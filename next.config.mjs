import { withWorkflow } from 'workflow/next';

const playwrightManifest = ['./node_modules/playwright-core/browsers.json'];
const chromiumFiles = ['./node_modules/@sparticuz/chromium/bin/**/*'];
const coverFiles = ['./cover/**/*', ...playwrightManifest, ...chromiumFiles];

export default withWorkflow({
  agentRules: false,
  experimental: { agentUpgrade: false },
  outputFileTracingIncludes: {
    // Shared server imports can initialize Playwright even on routes without a Chromium binary.
    '/api/workspace/**': playwrightManifest,
    '/api/render-smoke': coverFiles,
    '/api/[[]...path[]]': coverFiles,
    '/api/dot/**': coverFiles,
    '/api/workspace/v1/**': coverFiles,
    '/.well-known/workflow/v1/flow': coverFiles,
  },
  // These routes enqueue work or handle authentication and files. None renders a cover.
  outputFileTracingExcludes: {
    '/api/workspace/auth/**': chromiumFiles,
    '/api/workspace/blob': chromiumFiles,
    '/api/workspace/cron': chromiumFiles,
    '/api/workspace/file/**': chromiumFiles,
    '/api/workspace/partner/**': chromiumFiles,
  },
});
