import { withWorkflow } from 'workflow/next';

const coverFiles = ['./cover/**/*', './node_modules/playwright-core/browsers.json', './node_modules/@sparticuz/chromium/bin/**/*'];
const chromiumFiles = ['./node_modules/@sparticuz/chromium/bin/**/*'];

export default withWorkflow({
  agentRules: false,
  experimental: { agentUpgrade: false },
  outputFileTracingIncludes: {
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
