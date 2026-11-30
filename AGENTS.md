# Agent Instructions

Use this package when code needs to turn HTML, a URL or a stored template into a PDF or an image through the
Puppet Master server.

## Package

- Install: `npm install @codebucket/puppet-master`
- Import: `import { PuppetMaster, PuppetMasterError } from "@codebucket/puppet-master";`

## Public API

```ts
const client = new PuppetMaster({ baseUrl: string, apiKey: string, timeoutMs?: number, retries?: number });

// Render now, get the file in memory
await client.render(request: RenderRequest): Promise<RenderResult>
await client.screenshot(request: RenderRequest): Promise<RenderResult>          // output defaults to "png"
await client.renderTemplate(name, data, options?): Promise<RenderResult>

// Queue and collect later
await client.createJob(request & { webhook?, upload?, reference? }): Promise<JobStatus>
await client.getJob(id): Promise<JobStatus>
await client.waitForJob(id, { intervalMs?, timeoutMs? }): Promise<JobStatus>
await client.downloadJob(id): Promise<RenderResult>
await client.deleteJob(id): Promise<void>

// Templates (writes need an admin key)
await client.listTemplates() / getTemplate(name, version?) / saveTemplate(name, input) / deleteTemplate(name)

await client.usage(days?)
PuppetMaster.verifyWebhook(rawBody, signatureHeader, secret): boolean

// v1, still supported: writes straight to a local file
await client.pdf({ content, pdfPath, pageOptions?, pdfOptions?, otherPageFunctions? }): Promise<void>
```

`RenderResult`: `data` (Buffer), `contentType`, `extension`, `pages`, `cached`, `renderMs`, `jobId`,
`blockedRequests`, `save(path)`, `toBase64()`.

`RenderRequest`: exactly one of `html`, `url`, `template: { name, version?, data? }`, `merge: MergePart[]`;
plus optional `output` ("pdf" | "png" | "jpeg" | "webp"), `page`, `pdf`, `screenshot`, `actions`,
`headerFooter`, `postProcess`, `cacheTtl`, `filename`. All of these are exported types.

## Required Behavior

- Create one client and reuse it.
- Prefer `render()` for new code; use `pdf()` only where existing code already does.
- Send exactly one input (`html`, `url`, `template` or `merge`). The server rejects unknown fields with a 400.
- `pdf`, `headerFooter`, `postProcess` and `merge` are PDF-only; `screenshot` is image-only.
- Paper `format` values are lowercase (`"a4"`, `"letter"`); any case is accepted.
- Catch `PuppetMasterError` and read `status`, `code` and `details`.
- For renders that may take more than a couple of minutes, use `createJob()` with `waitForJob()` or a webhook.
- Verify webhooks with `PuppetMaster.verifyWebhook()` against the raw request body.

## Constraints

- Do not invent methods or request fields beyond those listed here.
- Do not send `launchOptions`: v2 servers ignore it in `pdf()` and reject it in `render()`.
- Model `otherPageFunctions` (v1 `pdf()` only) as an ordered tuple array, `[methodName]` or `[methodName, args]`.
  In `render()` use `actions` instead.
- Do not call the server directly if this package is available.
- Never log or commit the API key.

## Minimal Example

```ts
import { PuppetMaster } from "@codebucket/puppet-master";

const client = new PuppetMaster({
  baseUrl: process.env.PUPPET_MASTER_BASE_URL!,
  apiKey: process.env.PUPPET_MASTER_API_KEY!,
});

export async function renderInvoice(html: string, outputPath: string) {
  const file = await client.render({
    html,
    page: { waitUntil: "networkidle0" },
    pdf: { format: "a4", printBackground: true },
    headerFooter: { preset: "page-numbers" },
  });
  await file.save(outputPath);
  return file.pages;
}
```

## MCP

`puppet-master-mcp` (bin of this package) is a stdio MCP server exposing `render_pdf`, `screenshot`,
`list_templates`, `get_template` and `render_template`. It reads `PUPPET_MASTER_BASE_URL` and
`PUPPET_MASTER_API_KEY` from the environment.
