# `@codebucket/puppet-master`

TypeScript client for the [Puppet Master](https://github.com/Codebucket-Solutions/puppet-master) rendering
service: turn HTML, URLs and stored templates into PDFs and images. Also ships an MCP server so AI agents can
do the same.

## Install

```bash
npm install @codebucket/puppet-master
```

Node 18 or later.

## Quick start

```ts
import { PuppetMaster } from "@codebucket/puppet-master";

const client = new PuppetMaster({
  baseUrl: process.env.PUPPET_MASTER_BASE_URL!,
  apiKey: process.env.PUPPET_MASTER_API_KEY!,
});

const file = await client.render({
  html: "<h1>Invoice</h1><p>Hello from Puppet Master.</p>",
  pdf: { format: "a4", printBackground: true },
  headerFooter: { preset: "page-numbers" },
});

await file.save("./invoice.pdf");   // or use file.data (a Buffer)
console.log(file.pages, file.renderMs);
```

CommonJS works the same way: `const { PuppetMaster } = require("@codebucket/puppet-master");`

## What you can render

```ts
// A web page
await client.render({ url: "https://example.com", pdf: { format: "a4" } });

// A screenshot (png by default; also "jpeg", "webp")
await client.screenshot({
  url: "https://example.com",
  page: { viewport: { width: 1200, height: 630, deviceScaleFactor: 2 } },
  screenshot: { fullPage: false },          // or { selector: "#chart" }
});

// A template stored on the server
await client.renderTemplate("invoice", { number: "INV-42", items: [{ name: "Widget", price: 1200 }] });

// Several documents merged into one PDF, watermarked and password-protected
await client.render({
  merge: [
    { html: "<h1>Cover</h1>" },
    { template: { name: "invoice", data: { number: "INV-42" } } },
    { url: "https://example.com/terms" },
    { pdfBase64: existingPdf.toString("base64") },
  ],
  postProcess: {
    watermark: { text: "CONFIDENTIAL" },
    password: { user: "open-sesame" },
    metadata: { title: "Order pack" },
  },
});
```

### Waiting for the page

Pages that load data or draw charts need a moment before they are rendered. Use `page.waitUntil` and `actions`:

```ts
await client.render({
  url: "https://app.example.com/report/7",
  page: { waitUntil: "networkidle0", extraHeaders: { Authorization: "Bearer ..." } },
  actions: [
    { type: "waitForSelector", selector: "#chart.ready" },
    { type: "addStyle", css: ".no-print { display: none }" },
  ],
});
```

Actions: `waitForSelector`, `waitForNetworkIdle`, `waitForFunction`, `waitForFonts`, `wait`, `evaluate`,
`addStyle`, `addScript`, `click`, `type`, `scrollToBottom`, `emulateMedia`, `setViewport`.

### Headers and footers

```ts
headerFooter: { preset: "page-numbers" }                       // "Page 1 of 9" in the footer
headerFooter: { header: { left: "ACME Ltd", right: "{date}" }, footer: { center: "{page} / {pages}" } }
```

Tokens: `{page}` `{pages}` `{date}` `{title}` `{url}`.

### Caching

`cacheTtl: 300` reuses an identical render made in the last five minutes. `file.cached` tells you which you got.

## Long renders: jobs

`render()` waits for the file. For big documents, queue a job instead:

```ts
const job = await client.createJob({
  url: "https://app.example.com/annual-report",
  webhook: { url: "https://api.example.com/hooks/pdf", secret: process.env.HOOK_SECRET },
  reference: "report-2026",
});

// Either poll...
await client.waitForJob(job.id);
const file = await client.downloadJob(job.id);

// ...or handle the webhook (use the raw body for the signature check)
if (PuppetMaster.verifyWebhook(rawBody, req.headers["x-puppet-master-signature"], process.env.HOOK_SECRET!)) {
  const { event, job } = JSON.parse(rawBody);   // "job.completed" | "job.failed"
}
```

`upload: true` also puts the file in the server's S3 bucket and returns a signed URL in `job.result.s3.url`
(when the server has a bucket configured).

## Templates

```ts
await client.saveTemplate("invoice", {              // admin key; each save is a new version
  html: "<h1>Invoice {{number}}</h1>{{#each items}}<p>{{name}}: {{formatCurrency price \"INR\"}}</p>{{/each}}",
  defaults: { pdf: { format: "a4", printBackground: true }, headerFooter: { preset: "page-numbers" } },
  sampleData: { number: "INV-1", items: [{ name: "Widget", price: 1200 }] },
});

await client.listTemplates();
await client.getTemplate("invoice");                 // or getTemplate("invoice", 2)
await client.renderTemplate("invoice", data, { version: 2 });
```

Templates are Handlebars with helpers `eq ne gt gte lt lte and or not`, `inc add multiply`, `default`,
`uppercase lowercase`, `json`, `formatNumber`, `formatCurrency`, `formatDate`.

## Errors

Every failure is a `PuppetMasterError` with the server's `status` and `code`:

```ts
import { PuppetMasterError } from "@codebucket/puppet-master";

try {
  await client.render({ html, pdf: { scale: 9 } });
} catch (err) {
  if (err instanceof PuppetMasterError) {
    err.status;   // 400
    err.code;     // "bad_request"
    err.details;  // ["pdf.scale: Too big: expected number to be <=2"]
  }
}
```

| status | code | meaning |
|---|---|---|
| 400 | `bad_request` | Invalid option; `details` names each field |
| 401 / 403 | `unauthorized` / `forbidden` | Bad key, or the key is not an admin key |
| 422 | `render_failed` | The page could not be rendered (bad URL, an action timed out, ...) |
| 429 | `rate_limited` | Retried automatically, then thrown |
| 504 | `timeout` | The render took too long; use a job |
| none | `unreachable` / `client_timeout` | The server could not be reached / did not answer in `timeoutMs` |

Connection failures, 502, 503 and 429 are retried (`retries`, default 2).

## Client options

```ts
new PuppetMaster({
  baseUrl: "https://puppet-master.example.com",
  apiKey: "pm_...",
  timeoutMs: 180_000,   // per request
  retries: 2,
});
```

## MCP server for AI agents

The package includes `puppet-master-mcp`, a stdio MCP server with five tools: `render_pdf`, `screenshot`,
`list_templates`, `get_template`, `render_template`. Files are saved on the machine the agent runs on.

```json
{
  "mcpServers": {
    "puppet-master": {
      "command": "npx",
      "args": ["-y", "-p", "@codebucket/puppet-master", "puppet-master-mcp"],
      "env": {
        "PUPPET_MASTER_BASE_URL": "https://puppet-master.example.com",
        "PUPPET_MASTER_API_KEY": "pm_..."
      }
    }
  }
}
```

## The v1 method: `pdf()`

`pdf()` is unchanged and works against both v1 and v2 servers:

```ts
await client.pdf({
  content: html,
  pageOptions: { waitUntil: "networkidle0" },
  pdfOptions: { format: "A4", printBackground: true },
  otherPageFunctions: [["waitForNetworkIdle", [{ idleTime: 500 }]]],
  pdfPath: "./invoice.pdf",
});
```

On a v2 server:

- `launchOptions` is ignored (the server decides how the browser starts).
- `otherPageFunctions` now runs **before** the PDF is made, so it finally affects the output. It accepts
  `waitForNetworkIdle`, `waitForSelector`, `waitForFunction`, `waitForTimeout`, `emulateMediaType`,
  `setViewport`, `addStyleTag`, `addScriptTag`, `evaluate`, `click`, `type`; other methods are a 400.
- The API key is checked.

`render()`, `screenshot()`, templates and jobs need a v2 server.

## Development

```bash
npm run build
npm test
```
