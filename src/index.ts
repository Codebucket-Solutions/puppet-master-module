import axios, { AxiosError, AxiosInstance, AxiosRequestConfig, AxiosResponse } from "axios";
import crypto from "crypto";
import fs from "fs";
import stream from "stream";
import util from "util";

const pipeline = util.promisify(stream.pipeline);

// ---------------------------------------------------------------------------
// Client options and errors
// ---------------------------------------------------------------------------

export interface PuppetMasterClientOptions {
    /**
     * Base URL of the Puppet Master API.
     * Example: https://your-hosted-service.example.com
     */
    baseUrl: string;
    /**
     * API key sent as the x-api-key header on every request.
     */
    apiKey: string;
    /**
     * Give up on a request after this many milliseconds. Default 180000.
     */
    timeoutMs?: number;
    /**
     * How many times to retry when the server is unreachable, overloaded (502/503)
     * or rate limiting (429). Default 2. Set 0 to disable.
     */
    retries?: number;
}

/**
 * Thrown for every failed request. `status` and `code` come from the server
 * (for example 400/"bad_request", 401/"unauthorized", 422/"render_failed",
 * 429/"rate_limited", 504/"timeout"); both are undefined when the server
 * could not be reached at all.
 */
export class PuppetMasterError extends Error {
    readonly status?: number;
    readonly code?: string;
    /** For validation errors: one message per invalid field. */
    readonly details?: unknown;

    constructor(message: string, status?: number, code?: string, details?: unknown) {
        super(message);
        this.name = "PuppetMasterError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

// ---------------------------------------------------------------------------
// v1 API: pdf()
// ---------------------------------------------------------------------------

export type PageFunctionCall =
    | [methodName: string]
    | [methodName: string, args: unknown[]];

export interface RemotePdfTaskOptions {
    /**
     * Ignored by Puppet Master v2 servers, which decide how the browser starts.
     * @deprecated
     */
    launchOptions ?: Record<string, unknown>;
    /**
     * Options applied when the HTML is loaded: `waitUntil` and `timeout`.
     */
    pageOptions ?: Record<string, unknown>;
    /**
     * PDF generation options passed to the remote page.pdf call.
     */
    pdfOptions ?: Record<string, unknown>;
    /**
     * Ordered page method calls run before the PDF is generated.
     * Example: [["waitForNetworkIdle", [{ idleTime: 500 }]], ["emulateMediaType", ["screen"]]]
     *
     * v2 servers accept: waitForNetworkIdle, waitForSelector, waitForFunction,
     * waitForTimeout, emulateMediaType, setViewport, addStyleTag, addScriptTag,
     * evaluate, click, type.
     */
    otherPageFunctions ?: PageFunctionCall[];
    /**
     * HTML content rendered by the remote service before creating the PDF.
     */
    content: string;
}

export interface PdfTaskOptions extends RemotePdfTaskOptions {
    /**
     * Absolute or relative path on the local machine where the downloaded PDF should be written.
     * This field is used only by the client and is not forwarded to the server.
     */
    pdfPath : string;
}

// ---------------------------------------------------------------------------
// v2 API: render(), screenshot(), templates, jobs
// ---------------------------------------------------------------------------

export type OutputType = "pdf" | "png" | "jpeg" | "webp";
export type WaitUntil = "load" | "domcontentloaded" | "networkidle0" | "networkidle2";
/** Pixels as a number, or a string with a unit such as "10mm", "1in", "2cm". */
export type Length = string | number;

export interface PdfOptions {
    format?: "letter" | "legal" | "tabloid" | "ledger" | "a0" | "a1" | "a2" | "a3" | "a4" | "a5" | "a6" | (string & {});
    width?: Length;
    height?: Length;
    landscape?: boolean;
    scale?: number;
    printBackground?: boolean;
    margin?: { top?: Length; right?: Length; bottom?: Length; left?: Length };
    pageRanges?: string;
    preferCSSPageSize?: boolean;
    displayHeaderFooter?: boolean;
    headerTemplate?: string;
    footerTemplate?: string;
    omitBackground?: boolean;
    tagged?: boolean;
    outline?: boolean;
    waitForFonts?: boolean;
}

export interface Viewport {
    width: number;
    height: number;
    /** Use 2 for retina-quality screenshots. */
    deviceScaleFactor?: number;
    isMobile?: boolean;
    isLandscape?: boolean;
    hasTouch?: boolean;
}

export interface PageOptions {
    /** Default: "load" for HTML, "networkidle2" for URLs. */
    waitUntil?: WaitUntil | WaitUntil[];
    timeout?: number;
    viewport?: Viewport;
    mediaType?: "screen" | "print";
    colorScheme?: "light" | "dark";
    javascript?: boolean;
    userAgent?: string;
    extraHeaders?: Record<string, string>;
    /** IANA name, for example "Asia/Kolkata". */
    timezone?: string;
    /** BCP 47 tag, for example "en-IN". */
    locale?: string;
}

/** A step run after the page loads and before it is rendered. */
export type Action =
    | { type: "waitForSelector"; selector: string; visible?: boolean; hidden?: boolean; timeout?: number }
    | { type: "waitForNetworkIdle"; idleTime?: number; concurrency?: number; timeout?: number }
    | { type: "waitForFunction"; expression: string; timeout?: number }
    | { type: "waitForFonts" }
    | { type: "wait"; ms: number }
    | { type: "evaluate"; script: string }
    | { type: "addStyle"; css: string }
    | { type: "addScript"; content: string }
    | { type: "click"; selector: string }
    | { type: "type"; selector: string; text: string }
    | { type: "scrollToBottom" }
    | { type: "emulateMedia"; mediaType: "screen" | "print" }
    | { type: "setViewport"; viewport: Viewport };

export interface ScreenshotOptions {
    /** Default true. */
    fullPage?: boolean;
    /** Capture only the first element matching this selector. */
    selector?: string;
    clip?: { x: number; y: number; width: number; height: number };
    /** 0-100, JPEG and WebP only. */
    quality?: number;
    omitBackground?: boolean;
}

/** Plain text. Tokens: {page} {pages} {date} {title} {url} */
export interface HeaderFooterBand {
    left?: string;
    center?: string;
    right?: string;
}

export interface HeaderFooterOptions {
    /** "page-numbers" prints "Page 1 of 9" centred in the footer. */
    preset?: "page-numbers" | "title-and-page-numbers" | "date-and-page-numbers";
    header?: HeaderFooterBand;
    footer?: HeaderFooterBand;
    fontSize?: number;
    /** #rrggbb */
    color?: string;
}

export interface PostProcessOptions {
    /** Stamped diagonally across every page. Latin characters only. */
    watermark?: { text: string; opacity?: number; fontSize?: number; color?: string; rotate?: number };
    /** `user` is the password needed to open the PDF. */
    password?: { user: string; owner?: string; allowPrinting?: boolean; allowCopying?: boolean; allowModifying?: boolean };
    metadata?: { title?: string; author?: string; subject?: string; keywords?: string[]; creator?: string };
}

export interface TemplateRef {
    name: string;
    /** Defaults to the latest version. */
    version?: number;
    data?: Record<string, unknown>;
}

/** One document inside a merged PDF: exactly one of html, url, template, pdfBase64. */
export interface MergePart {
    html?: string;
    url?: string;
    template?: TemplateRef;
    /** An existing PDF, base64 encoded, included as-is. */
    pdfBase64?: string;
    pdf?: PdfOptions;
}

export interface RenderOptions {
    /** Default "pdf". */
    output?: OutputType;
    page?: PageOptions;
    /** PDF output only. */
    pdf?: PdfOptions;
    /** Image output only. */
    screenshot?: ScreenshotOptions;
    actions?: Action[];
    /** PDF output only. */
    headerFooter?: HeaderFooterOptions;
    /** PDF output only. */
    postProcess?: PostProcessOptions;
    /** Reuse an identical render made within this many seconds. */
    cacheTtl?: number;
    /** File name the server suggests in Content-Disposition, without extension. */
    filename?: string;
}

/** Send exactly one of html, url, template, merge. */
export interface RenderRequest extends RenderOptions {
    html?: string;
    url?: string;
    template?: TemplateRef;
    /** PDF only: render each part and join them in order. */
    merge?: MergePart[];
}

export interface JobOptions {
    /** Called when the job completes or fails. */
    webhook?: { url: string; secret?: string };
    /** Also upload the result to the server's S3 bucket and return a signed URL. */
    upload?: boolean;
    /** Your own id, echoed back in status and webhooks. */
    reference?: string;
}

export interface JobStatus {
    id: string;
    status: "queued" | "active" | "completed" | "failed";
    output: OutputType;
    reference?: string;
    createdAt: string;
    finishedAt?: string;
    error?: string;
    result?: {
        contentType: string;
        bytes: number;
        pages?: number;
        cached: boolean;
        renderMs: number;
        blockedRequests?: string[];
        /** False once the result has expired on the server. */
        available: boolean;
        downloadPath: string;
        s3?: { bucket: string; key: string; url: string; urlExpiresAt: string };
    };
}

export interface TemplateInput {
    /** Handlebars source. */
    html: string;
    description?: string;
    /** Render options this template presets; a render request can override each. */
    defaults?: RenderOptions;
    sampleData?: Record<string, unknown>;
}

export interface Template extends TemplateInput {
    name: string;
    version: number;
    createdAt: string;
}

export interface TemplateSummary {
    name: string;
    version: number;
    description?: string;
    createdAt: string;
}

export interface WebhookPayload {
    event: "job.completed" | "job.failed";
    job: JobStatus;
}

/** A rendered file held in memory. */
export class RenderResult {
    constructor(
        /** The file's bytes. */
        readonly data: Buffer,
        readonly contentType: string,
        /** Page count, for PDFs. */
        readonly pages: number | undefined,
        /** True when the server answered from its cache. */
        readonly cached: boolean,
        /** Server-side render time in milliseconds. */
        readonly renderMs: number | undefined,
        readonly jobId: string | undefined,
        /** How many sub-requests the server's network policy refused. */
        readonly blockedRequests: number,
    ) {}

    /** "pdf", "png", "jpg" or "webp". */
    get extension(): string {
        const subtype = this.contentType.split("/")[1] ?? "bin";
        return subtype === "jpeg" ? "jpg" : subtype;
    }

    /** Write the file to a local path. */
    async save(path: string): Promise<void> {
        await fs.promises.writeFile(path, this.data);
    }

    toBase64(): string {
        return this.data.toString("base64");
    }
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function assertNonEmptyString(value: string, fieldName: string): void {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(`${fieldName} must be a non-empty string.`);
    }
}

async function streamToString(readable: NodeJS.ReadableStream): Promise<string> {
    const chunks: Buffer[] = [];

    return await new Promise((resolve, reject) => {
        readable.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        readable.on("error", reject);
        readable.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
}

/** Error bodies arrive as JSON, a Buffer or a stream depending on responseType. */
async function readErrorBody(data: unknown): Promise<{ message?: string; code?: string; details?: unknown }> {
    let text: string | undefined;
    if (typeof data === "string") {
        text = data;
    } else if (Buffer.isBuffer(data)) {
        text = data.toString("utf8");
    } else if (data instanceof ArrayBuffer) {
        text = Buffer.from(data).toString("utf8");
    } else if (data && typeof (data as NodeJS.ReadableStream).on === "function") {
        text = await streamToString(data as NodeJS.ReadableStream);
    } else if (data && typeof data === "object") {
        return data as { message?: string; code?: string; details?: unknown };
    }
    if (text === undefined) return {};
    try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === "object" ? parsed : { message: text };
    } catch {
        return { message: text || undefined };
    }
}

async function toClientError(err: unknown): Promise<Error> {
    if (!(err instanceof AxiosError)) return err instanceof Error ? err : new Error(String(err));
    if (!err.response) {
        const timedOut = err.code === "ECONNABORTED" || err.code === "ETIMEDOUT";
        return new PuppetMasterError(
            timedOut ? `Puppet Master did not answer in time (${err.message})` : `Could not reach Puppet Master: ${err.message}`,
            undefined,
            timedOut ? "client_timeout" : "unreachable",
        );
    }
    const body = await readErrorBody(err.response.data);
    return new PuppetMasterError(
        typeof body.message === "string" && body.message ? body.message : err.message,
        err.response.status,
        typeof body.code === "string" ? body.code : undefined,
        body.details,
    );
}

function createRemotePdfTask(opts: PdfTaskOptions): RemotePdfTaskOptions {
    const { pdfPath, ...task } = opts;
    return task;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class PuppetMaster {
    private readonly axios: AxiosInstance;
    private readonly retries: number;

    constructor(opts: PuppetMasterClientOptions) {
        assertNonEmptyString(opts.baseUrl, "baseUrl");

        this.retries = Math.max(0, opts.retries ?? 2);
        this.axios = axios.create({
            baseURL: opts.baseUrl.replace(/\/+$/, ""),
            timeout: opts.timeoutMs ?? 180_000,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            headers: {
                "x-api-key": opts.apiKey
            }
        });
    }

    private async request<T = unknown>(config: AxiosRequestConfig): Promise<AxiosResponse<T>> {
        for (let attempt = 0; ; attempt++) {
            try {
                return await this.axios.request<T>(config);
            } catch (err) {
                const status = err instanceof AxiosError ? err.response?.status : undefined;
                const timedOut = err instanceof AxiosError && (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT");
                // Retry only when the request was not processed: connection failures, 502/503, 429.
                const retryable =
                    err instanceof AxiosError &&
                    !timedOut &&
                    (err.response === undefined || status === 502 || status === 503 || status === 429);
                if (!retryable || attempt >= this.retries) throw await toClientError(err);
                const retryAfter = Number((err as AxiosError).response?.headers?.["retry-after"]);
                const delay = retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : 500 * 2 ** attempt;
                // Drain a streamed error body so the socket is released before retrying.
                const data = (err as AxiosError).response?.data as { destroy?: () => void } | undefined;
                if (data && typeof data.destroy === "function") data.destroy();
                await sleep(delay);
            }
        }
    }

    private async json<T>(method: string, url: string, data?: unknown): Promise<T> {
        return (await this.request<T>({ method, url, data })).data;
    }

    private async file(method: string, url: string, data?: unknown): Promise<RenderResult> {
        const response = await this.request<ArrayBuffer>({ method, url, data, responseType: "arraybuffer" });
        const header = (name: string): string | undefined => {
            const value = response.headers[name];
            return typeof value === "string" ? value : undefined;
        };
        const num = (name: string) => (header(name) !== undefined ? Number(header(name)) : undefined);
        return new RenderResult(
            Buffer.from(response.data),
            (header("content-type") ?? "application/octet-stream").split(";")[0],
            num("x-pages"),
            header("x-cache") === "HIT",
            num("x-render-ms"),
            header("x-job-id"),
            num("x-blocked-requests") ?? 0,
        );
    }

    // --- v1 --------------------------------------------------------------------

    /**
     * Render HTML content to a PDF via the remote Puppet Master service
     * and stream the generated file to pdfPath on the local filesystem.
     *
     * Works against v1 and v2 servers. For new code prefer render().
     */
    async pdf(opts: PdfTaskOptions): Promise<void> {
        assertNonEmptyString(opts.pdfPath, "pdfPath");
        assertNonEmptyString(opts.content, "content");

        const response = await this.request<NodeJS.ReadableStream>({
            method: "POST",
            url: "/pdf",
            data: { task: createRemotePdfTask(opts) },
            responseType: "stream",
        });
        await pipeline(response.data, fs.createWriteStream(opts.pdfPath));
    }

    // --- render ------------------------------------------------------------------

    /**
     * Render HTML, a URL, a stored template or a merged document and return
     * the file in memory. Needs a Puppet Master v2 server.
     *
     * const file = await client.render({ html, pdf: { format: "a4" } });
     * await file.save("./out.pdf");
     */
    async render(request: RenderRequest): Promise<RenderResult> {
        return this.file("POST", "/render", request);
    }

    /** Like render(), but output defaults to "png". */
    async screenshot(request: RenderRequest): Promise<RenderResult> {
        return this.file("POST", "/screenshot", request);
    }

    /** Render a template stored on the server with the given data. */
    async renderTemplate(
        name: string,
        data: Record<string, unknown>,
        options: RenderOptions & { version?: number } = {},
    ): Promise<RenderResult> {
        assertNonEmptyString(name, "name");
        return this.file("POST", `/render/${encodeURIComponent(name)}`, { ...options, data });
    }

    // --- async jobs ----------------------------------------------------------------

    /** Queue a render and return immediately. Collect it with waitForJob() or a webhook. */
    async createJob(request: RenderRequest & JobOptions): Promise<JobStatus> {
        return (await this.json<{ job: JobStatus }>("POST", "/jobs", request)).job;
    }

    async getJob(id: string): Promise<JobStatus> {
        return (await this.json<{ job: JobStatus }>("GET", `/jobs/${encodeURIComponent(id)}`)).job;
    }

    /**
     * Poll until the job completes. Rejects with a PuppetMasterError (code
     * "render_failed") if the job fails, or "client_timeout" if it takes too long.
     */
    async waitForJob(id: string, options: { intervalMs?: number; timeoutMs?: number } = {}): Promise<JobStatus> {
        const interval = options.intervalMs ?? 1000;
        const deadline = Date.now() + (options.timeoutMs ?? 10 * 60_000);
        for (;;) {
            const job = await this.getJob(id);
            if (job.status === "completed") return job;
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
    async downloadJob(id: string): Promise<RenderResult> {
        return this.file("GET", `/jobs/${encodeURIComponent(id)}/result`);
    }

    /** Cancel a queued job, or delete a finished job and its result. */
    async deleteJob(id: string): Promise<void> {
        await this.json("DELETE", `/jobs/${encodeURIComponent(id)}`);
    }

    // --- templates -------------------------------------------------------------------

    async listTemplates(): Promise<TemplateSummary[]> {
        return (await this.json<{ templates: TemplateSummary[] }>("GET", "/templates")).templates;
    }

    async getTemplate(name: string, version?: number): Promise<Template> {
        const query = version !== undefined ? `?version=${version}` : "";
        return (await this.json<{ template: Template }>("GET", `/templates/${encodeURIComponent(name)}${query}`)).template;
    }

    /** Store a new version of a template. Needs an admin API key. */
    async saveTemplate(name: string, template: TemplateInput): Promise<Template> {
        return (await this.json<{ template: Template }>("PUT", `/templates/${encodeURIComponent(name)}`, template)).template;
    }

    /** Delete a template and all its versions. Needs an admin API key. */
    async deleteTemplate(name: string): Promise<void> {
        await this.json("DELETE", `/templates/${encodeURIComponent(name)}`);
    }

    // --- misc --------------------------------------------------------------------------

    /** Daily usage counters of this API key, keyed by date. */
    async usage(days = 30): Promise<Record<string, Record<string, number>>> {
        return (await this.json<{ usage: Record<string, Record<string, number>> }>("GET", `/usage?days=${days}`)).usage;
    }

    /**
     * Check the X-Puppet-Master-Signature header of a webhook delivery.
     * Pass the raw request body exactly as received, not a re-serialised object.
     */
    static verifyWebhook(rawBody: string | Buffer, signatureHeader: string | undefined, secret: string): boolean {
        if (!signatureHeader) return false;
        const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
        const a = Buffer.from(signatureHeader);
        const b = Buffer.from(expected);
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
}
