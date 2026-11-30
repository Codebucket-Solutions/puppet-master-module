#!/usr/bin/env node
"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * MCP server (stdio) that lets AI agents create PDFs and screenshots through
 * Puppet Master. Configure with PUPPET_MASTER_BASE_URL and PUPPET_MASTER_API_KEY.
 *
 * The protocol surface needed here is small (initialize, tools/list,
 * tools/call), so it is implemented directly instead of pulling in an SDK.
 */
const path_1 = __importDefault(require("path"));
const readline_1 = __importDefault(require("readline"));
const index_1 = require("./index");
const SERVER_INFO = { name: "puppet-master", version: "2.0.0" };
const DEFAULT_PROTOCOL = "2025-06-18";
const sourceProperties = {
    html: { type: "string", description: "Full HTML document to render. Give html or url, not both." },
    url: { type: "string", description: "http(s) URL of a page to render. Give html or url, not both." },
};
const outputPath = {
    type: "string",
    description: "Where to save the file on this machine. Relative paths resolve against the working directory.",
};
const TOOLS = [
    {
        name: "render_pdf",
        description: "Render HTML or a web page to a PDF file. Supports paper size, orientation, page numbers, a watermark and password protection.",
        inputSchema: {
            type: "object",
            properties: {
                ...sourceProperties,
                outputPath,
                format: { type: "string", enum: ["a3", "a4", "a5", "letter", "legal"], description: "Paper size. Default a4." },
                landscape: { type: "boolean" },
                printBackground: { type: "boolean", description: "Print background colours and images. Default true." },
                margin: { type: "string", description: 'Margin on all four sides, for example "15mm".' },
                pageNumbers: { type: "boolean", description: 'Print "Page 1 of N" in the footer.' },
                watermark: { type: "string", description: "Text stamped diagonally on every page (Latin characters)." },
                password: { type: "string", description: "Require this password to open the PDF." },
            },
            required: ["outputPath"],
        },
    },
    {
        name: "screenshot",
        description: "Capture HTML or a web page as an image (png, jpeg or webp): the full page, the viewport, or one element.",
        inputSchema: {
            type: "object",
            properties: {
                ...sourceProperties,
                outputPath,
                format: { type: "string", enum: ["png", "jpeg", "webp"], description: "Default png." },
                width: { type: "integer", description: "Viewport width in pixels. Default 1280." },
                height: { type: "integer", description: "Viewport height in pixels. Default 800." },
                scale: { type: "number", description: "Device scale factor; 2 gives retina-quality output." },
                fullPage: { type: "boolean", description: "Capture the whole scrollable page. Default true." },
                selector: { type: "string", description: "CSS selector: capture only this element." },
            },
            required: ["outputPath"],
        },
    },
    {
        name: "list_templates",
        description: "List the document templates stored on the Puppet Master server.",
        inputSchema: { type: "object", properties: {} },
    },
    {
        name: "get_template",
        description: "Show a stored template: its Handlebars source, default options and sample data. Use this to learn which data fields a template expects.",
        inputSchema: {
            type: "object",
            properties: { name: { type: "string" } },
            required: ["name"],
        },
    },
    {
        name: "render_template",
        description: "Fill a stored template with data and save the result (a PDF unless the template or format says otherwise).",
        inputSchema: {
            type: "object",
            properties: {
                name: { type: "string", description: "Template name, from list_templates." },
                data: { type: "object", description: "Values for the template's fields." },
                outputPath,
                format: { type: "string", enum: ["pdf", "png", "jpeg", "webp"] },
            },
            required: ["name", "data", "outputPath"],
        },
    },
];
function client() {
    const baseUrl = process.env.PUPPET_MASTER_BASE_URL;
    const apiKey = process.env.PUPPET_MASTER_API_KEY;
    if (!baseUrl)
        throw new Error("PUPPET_MASTER_BASE_URL is not set");
    return new index_1.PuppetMaster({ baseUrl, apiKey: apiKey ?? "" });
}
function source(args) {
    const hasHtml = typeof args.html === "string" && args.html.length > 0;
    const hasUrl = typeof args.url === "string" && args.url.length > 0;
    if (hasHtml === hasUrl)
        throw new Error("Give exactly one of html or url");
    return hasHtml ? { html: args.html } : { url: args.url };
}
async function saved(result, target) {
    if (typeof target !== "string" || !target.trim())
        throw new Error("outputPath is required");
    const resolved = path_1.default.resolve(target);
    await result.save(resolved);
    const facts = [
        `${(result.data.byteLength / 1024).toFixed(1)} KB`,
        result.pages !== undefined ? `${result.pages} page${result.pages === 1 ? "" : "s"}` : undefined,
        result.blockedRequests ? `${result.blockedRequests} sub-request(s) blocked by the server's network policy` : undefined,
    ].filter(Boolean);
    return `Saved ${result.contentType} to ${resolved} (${facts.join(", ")})`;
}
async function callTool(name, args) {
    switch (name) {
        case "render_pdf": {
            const result = await client().render({
                ...source(args),
                pdf: {
                    format: args.format ?? "a4",
                    landscape: args.landscape,
                    printBackground: args.printBackground ?? true,
                    ...(args.margin
                        ? { margin: { top: args.margin, right: args.margin, bottom: args.margin, left: args.margin } }
                        : {}),
                },
                ...(args.pageNumbers ? { headerFooter: { preset: "page-numbers" } } : {}),
                ...(args.watermark || args.password
                    ? {
                        postProcess: {
                            ...(args.watermark ? { watermark: { text: args.watermark } } : {}),
                            ...(args.password ? { password: { user: args.password } } : {}),
                        },
                    }
                    : {}),
            });
            return saved(result, args.outputPath);
        }
        case "screenshot": {
            const result = await client().screenshot({
                ...source(args),
                output: args.format ?? "png",
                page: {
                    viewport: { width: args.width ?? 1280, height: args.height ?? 800, deviceScaleFactor: args.scale },
                },
                screenshot: args.selector ? { selector: args.selector } : { fullPage: args.fullPage ?? true },
            });
            return saved(result, args.outputPath);
        }
        case "list_templates": {
            const templates = await client().listTemplates();
            if (!templates.length)
                return "No templates are stored on this server.";
            return templates
                .map((t) => `${t.name} (v${t.version})${t.description ? `: ${t.description}` : ""}`)
                .join("\n");
        }
        case "get_template":
            return JSON.stringify(await client().getTemplate(String(args.name)), null, 2);
        case "render_template": {
            const result = await client().renderTemplate(String(args.name), args.data ?? {}, args.format ? { output: args.format } : {});
            return saved(result, args.outputPath);
        }
        default:
            throw new Error(`Unknown tool: ${name}`);
    }
}
function send(message) {
    process.stdout.write(`${JSON.stringify(message)}\n`);
}
async function handle(message) {
    const { id, method, params } = message ?? {};
    const isRequest = id !== undefined && id !== null;
    try {
        switch (method) {
            case "initialize":
                return send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        protocolVersion: params?.protocolVersion ?? DEFAULT_PROTOCOL,
                        capabilities: { tools: {} },
                        serverInfo: SERVER_INFO,
                    },
                });
            case "ping":
                return send({ jsonrpc: "2.0", id, result: {} });
            case "tools/list":
                return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
            case "tools/call": {
                let text;
                let isError = false;
                try {
                    text = await callTool(params?.name, params?.arguments ?? {});
                }
                catch (err) {
                    // Tool failures go back to the model as content so it can correct itself.
                    isError = true;
                    const details = err instanceof index_1.PuppetMasterError && Array.isArray(err.details) ? `\n${err.details.join("\n")}` : "";
                    text = `Error: ${err.message}${details}`;
                }
                return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError } });
            }
            default:
                if (isRequest) {
                    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
                }
        }
    }
    catch (err) {
        if (isRequest)
            send({ jsonrpc: "2.0", id, error: { code: -32603, message: err.message } });
    }
}
const input = readline_1.default.createInterface({ input: process.stdin, crlfDelay: Infinity });
let pending = Promise.resolve();
input.on("line", (line) => {
    if (!line.trim())
        return;
    let message;
    try {
        message = JSON.parse(line);
    }
    catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        return;
    }
    // Answer in the order requests arrived.
    pending = pending.then(() => handle(message));
});
input.on("close", () => void pending.then(() => process.exit(0)));
