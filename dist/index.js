"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PuppetMaster = exports.RenderResult = exports.PuppetMasterError = void 0;
const axios_1 = __importStar(require("axios"));
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const stream_1 = __importDefault(require("stream"));
const util_1 = __importDefault(require("util"));
const pipeline = util_1.default.promisify(stream_1.default.pipeline);
/**
 * Thrown for every failed request. `status` and `code` come from the server
 * (for example 400/"bad_request", 401/"unauthorized", 422/"render_failed",
 * 429/"rate_limited", 504/"timeout"); both are undefined when the server
 * could not be reached at all.
 */
class PuppetMasterError extends Error {
    constructor(message, status, code, details) {
        super(message);
        this.name = "PuppetMasterError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
exports.PuppetMasterError = PuppetMasterError;
/** A rendered file held in memory. */
class RenderResult {
    constructor(
    /** The file's bytes. */
    data, contentType, 
    /** Page count, for PDFs. */
    pages, 
    /** True when the server answered from its cache. */
    cached, 
    /** Server-side render time in milliseconds. */
    renderMs, jobId, 
    /** How many sub-requests the server's network policy refused. */
    blockedRequests) {
        this.data = data;
        this.contentType = contentType;
        this.pages = pages;
        this.cached = cached;
        this.renderMs = renderMs;
        this.jobId = jobId;
        this.blockedRequests = blockedRequests;
    }
    /** "pdf", "png", "jpg" or "webp". */
    get extension() {
        const subtype = this.contentType.split("/")[1] ?? "bin";
        return subtype === "jpeg" ? "jpg" : subtype;
    }
    /** Write the file to a local path. */
    async save(path) {
        await fs_1.default.promises.writeFile(path, this.data);
    }
    toBase64() {
        return this.data.toString("base64");
    }
}
exports.RenderResult = RenderResult;
// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------
function assertNonEmptyString(value, fieldName) {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(`${fieldName} must be a non-empty string.`);
    }
}
async function streamToString(readable) {
    const chunks = [];
    return await new Promise((resolve, reject) => {
        readable.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        readable.on("error", reject);
        readable.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
}
/** Error bodies arrive as JSON, a Buffer or a stream depending on responseType. */
async function readErrorBody(data) {
    let text;
    if (typeof data === "string") {
        text = data;
    }
    else if (Buffer.isBuffer(data)) {
        text = data.toString("utf8");
    }
    else if (data instanceof ArrayBuffer) {
        text = Buffer.from(data).toString("utf8");
    }
    else if (data && typeof data.on === "function") {
        text = await streamToString(data);
    }
    else if (data && typeof data === "object") {
        return data;
    }
    if (text === undefined)
        return {};
    try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === "object" ? parsed : { message: text };
    }
    catch {
        return { message: text || undefined };
    }
}
async function toClientError(err) {
    if (!(err instanceof axios_1.AxiosError))
        return err instanceof Error ? err : new Error(String(err));
    if (!err.response) {
        const timedOut = err.code === "ECONNABORTED" || err.code === "ETIMEDOUT";
        return new PuppetMasterError(timedOut ? `Puppet Master did not answer in time (${err.message})` : `Could not reach Puppet Master: ${err.message}`, undefined, timedOut ? "client_timeout" : "unreachable");
    }
    const body = await readErrorBody(err.response.data);
    return new PuppetMasterError(typeof body.message === "string" && body.message ? body.message : err.message, err.response.status, typeof body.code === "string" ? body.code : undefined, body.details);
}
function createRemotePdfTask(opts) {
    const { pdfPath, ...task } = opts;
    return task;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------
class PuppetMaster {
    constructor(opts) {
        assertNonEmptyString(opts.baseUrl, "baseUrl");
        this.retries = Math.max(0, opts.retries ?? 2);
        this.axios = axios_1.default.create({
            baseURL: opts.baseUrl.replace(/\/+$/, ""),
            timeout: opts.timeoutMs ?? 180000,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            headers: {
                "x-api-key": opts.apiKey
            }
        });
    }
    async request(config) {
        for (let attempt = 0;; attempt++) {
            try {
                return await this.axios.request(config);
            }
            catch (err) {
                const status = err instanceof axios_1.AxiosError ? err.response?.status : undefined;
                const timedOut = err instanceof axios_1.AxiosError && (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT");
                // Retry only when the request was not processed: connection failures, 502/503, 429.
                const retryable = err instanceof axios_1.AxiosError &&
                    !timedOut &&
                    (err.response === undefined || status === 502 || status === 503 || status === 429);
                if (!retryable || attempt >= this.retries)
                    throw await toClientError(err);
                const retryAfter = Number(err.response?.headers?.["retry-after"]);
                const delay = retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : 500 * 2 ** attempt;
                // Drain a streamed error body so the socket is released before retrying.
                const data = err.response?.data;
                if (data && typeof data.destroy === "function")
                    data.destroy();
                await sleep(delay);
            }
        }
    }
    async json(method, url, data) {
        return (await this.request({ method, url, data })).data;
    }
    async file(method, url, data) {
        const response = await this.request({ method, url, data, responseType: "arraybuffer" });
        const header = (name) => {
            const value = response.headers[name];
            return typeof value === "string" ? value : undefined;
        };
        const num = (name) => (header(name) !== undefined ? Number(header(name)) : undefined);
        return new RenderResult(Buffer.from(response.data), (header("content-type") ?? "application/octet-stream").split(";")[0], num("x-pages"), header("x-cache") === "HIT", num("x-render-ms"), header("x-job-id"), num("x-blocked-requests") ?? 0);
    }
    // --- v1 --------------------------------------------------------------------
    /**
     * Render HTML content to a PDF via the remote Puppet Master service
     * and stream the generated file to pdfPath on the local filesystem.
     *
     * Works against v1 and v2 servers. For new code prefer render().
     */
    async pdf(opts) {
        assertNonEmptyString(opts.pdfPath, "pdfPath");
        assertNonEmptyString(opts.content, "content");
        const response = await this.request({
            method: "POST",
            url: "/pdf",
            data: { task: createRemotePdfTask(opts) },
            responseType: "stream",
        });
        await pipeline(response.data, fs_1.default.createWriteStream(opts.pdfPath));
    }
    // --- render ------------------------------------------------------------------
    /**
     * Render HTML, a URL, a stored template or a merged document and return
     * the file in memory. Needs a Puppet Master v2 server.
     *
     * const file = await client.render({ html, pdf: { format: "a4" } });
     * await file.save("./out.pdf");
     */
    async render(request) {
        return this.file("POST", "/render", request);
    }
    /** Like render(), but output defaults to "png". */
    async screenshot(request) {
        return this.file("POST", "/screenshot", request);
    }
    /** Render a template stored on the server with the given data. */
    async renderTemplate(name, data, options = {}) {
        assertNonEmptyString(name, "name");
        return this.file("POST", `/render/${encodeURIComponent(name)}`, { ...options, data });
    }
    // --- async jobs ----------------------------------------------------------------
    /** Queue a render and return immediately. Collect it with waitForJob() or a webhook. */
    async createJob(request) {
        return (await this.json("POST", "/jobs", request)).job;
    }
    async getJob(id) {
        return (await this.json("GET", `/jobs/${encodeURIComponent(id)}`)).job;
    }
    /**
     * Poll until the job completes. Rejects with a PuppetMasterError (code
     * "render_failed") if the job fails, or "client_timeout" if it takes too long.
     */
    async waitForJob(id, options = {}) {
        const interval = options.intervalMs ?? 1000;
        const deadline = Date.now() + (options.timeoutMs ?? 10 * 60000);
        for (;;) {
            const job = await this.getJob(id);
            if (job.status === "completed")
                return job;
            if (job.status === "failed") {
                throw new PuppetMasterError(job.error ?? "Render failed", 422, "render_failed");
            }
            if (Date.now() + interval > deadline) {
                throw new PuppetMasterError(`Job ${id} did not finish in time`, undefined, "client_timeout");
            }
            await sleep(interval);
        }
    }
    /** Download the result of a completed job. */
    async downloadJob(id) {
        return this.file("GET", `/jobs/${encodeURIComponent(id)}/result`);
    }
    /** Cancel a queued job, or delete a finished job and its result. */
    async deleteJob(id) {
        await this.json("DELETE", `/jobs/${encodeURIComponent(id)}`);
    }
    // --- templates -------------------------------------------------------------------
    async listTemplates() {
        return (await this.json("GET", "/templates")).templates;
    }
    async getTemplate(name, version) {
        const query = version !== undefined ? `?version=${version}` : "";
        return (await this.json("GET", `/templates/${encodeURIComponent(name)}${query}`)).template;
    }
    /** Store a new version of a template. Needs an admin API key. */
    async saveTemplate(name, template) {
        return (await this.json("PUT", `/templates/${encodeURIComponent(name)}`, template)).template;
    }
    /** Delete a template and all its versions. Needs an admin API key. */
    async deleteTemplate(name) {
        await this.json("DELETE", `/templates/${encodeURIComponent(name)}`);
    }
    // --- misc --------------------------------------------------------------------------
    /** Daily usage counters of this API key, keyed by date. */
    async usage(days = 30) {
        return (await this.json("GET", `/usage?days=${days}`)).usage;
    }
    /**
     * Check the X-Puppet-Master-Signature header of a webhook delivery.
     * Pass the raw request body exactly as received, not a re-serialised object.
     */
    static verifyWebhook(rawBody, signatureHeader, secret) {
        if (!signatureHeader)
            return false;
        const expected = `sha256=${crypto_1.default.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
        const a = Buffer.from(signatureHeader);
        const b = Buffer.from(expected);
        return a.length === b.length && crypto_1.default.timingSafeEqual(a, b);
    }
}
exports.PuppetMaster = PuppetMaster;
