import { withWorkflow } from 'workflow/next';

const coverFiles = ['./cover/**/*', './node_modules/playwright-core/browsers.json', './node_modules/@sparticuz/chromium/bin/**/*'];

export default withWorkflow({
  outputFileTracingIncludes: {
    '/api/*': coverFiles,
    '/.well-known/workflow/v1/flow': coverFiles,
  },
});
