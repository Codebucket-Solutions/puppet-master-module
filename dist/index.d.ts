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
export declare class PuppetMasterError extends Error {
    readonly status?: number;
    readonly code?: string;
    /** For validation errors: one message per invalid field. */
    readonly details?: unknown;
    constructor(message: string, status?: number, code?: string, details?: unknown);
}
export type PageFunctionCall = [methodName: string] | [methodName: string, args: unknown[]];
export interface RemotePdfTaskOptions {
    /**
     * Ignored by Puppet Master v2 servers, which decide how the browser starts.
     * @deprecated
     */
    launchOptions?: Record<string, unknown>;
    /**
     * Options applied when the HTML is loaded: `waitUntil` and `timeout`.
     */
    pageOptions?: Record<string, unknown>;
    /**
     * PDF generation options passed to the remote page.pdf call.
     */
    pdfOptions?: Record<string, unknown>;
    /**
     * Ordered page method calls run before the PDF is generated.
     * Example: [["waitForNetworkIdle", [{ idleTime: 500 }]], ["emulateMediaType", ["screen"]]]
     *
     * v2 servers accept: waitForNetworkIdle, waitForSelector, waitForFunction,
     * waitForTimeout, emulateMediaType, setViewport, addStyleTag, addScriptTag,
     * evaluate, click, type.
     */
    otherPageFunctions?: PageFunctionCall[];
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
    pdfPath: string;
}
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
    margin?: {
        top?: Length;
        right?: Length;
        bottom?: Length;
        left?: Length;
    };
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
export type Action = {
    type: "waitForSelector";
    selector: string;
    visible?: boolean;
    hidden?: boolean;
    timeout?: number;
} | {
    type: "waitForNetworkIdle";
    idleTime?: number;
    concurrency?: number;
    timeout?: number;
} | {
    type: "waitForFunction";
    expression: string;
    timeout?: number;
} | {
    type: "waitForFonts";
} | {
    type: "wait";
    ms: number;
} | {
    type: "evaluate";
    script: string;
} | {
    type: "addStyle";
    css: string;
} | {
    type: "addScript";
    content: string;
} | {
    type: "click";
    selector: string;
} | {
    type: "type";
    selector: string;
    text: string;
} | {
    type: "scrollToBottom";
} | {
    type: "emulateMedia";
    mediaType: "screen" | "print";
} | {
    type: "setViewport";
    viewport: Viewport;
};
export interface ScreenshotOptions {
    /** Default true. */
    fullPage?: boolean;
    /** Capture only the first element matching this selector. */
    selector?: string;
    clip?: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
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
    watermark?: {
        text: string;
        opacity?: number;
        fontSize?: number;
        color?: string;
        rotate?: number;
    };
    /** `user` is the password needed to open the PDF. */
    password?: {
        user: string;
        owner?: string;
        allowPrinting?: boolean;
        allowCopying?: boolean;
        allowModifying?: boolean;
    };
    metadata?: {
        title?: string;
        author?: string;
        subject?: string;
        keywords?: string[];
        creator?: string;
    };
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
    webhook?: {
        url: string;
        secret?: string;
    };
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
        s3?: {
            bucket: string;
            key: string;
            url: string;
            urlExpiresAt: string;
        };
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
export declare class RenderResult {
    /** The file's bytes. */
    readonly data: Buffer;
    readonly contentType: string;
    /** Page count, for PDFs. */
    readonly pages: number | undefined;
    /** True when the server answered from its cache. */
    readonly cached: boolean;
    /** Server-side render time in milliseconds. */
    readonly renderMs: number | undefined;
    readonly jobId: string | undefined;
    /** How many sub-requests the server's network policy refused. */
    readonly blockedRequests: number;
    constructor(
    /** The file's bytes. */
    data: Buffer, contentType: string, 
    /** Page count, for PDFs. */
    pages: number | undefined, 
    /** True when the server answered from its cache. */
    cached: boolean, 
    /** Server-side render time in milliseconds. */
    renderMs: number | undefined, jobId: string | undefined, 
    /** How many sub-requests the server's network policy refused. */
    blockedRequests: number);
    /** "pdf", "png", "jpg" or "webp". */
    get extension(): string;
    /** Write the file to a local path. */
    save(path: string): Promise<void>;
    toBase64(): string;
}
export declare class PuppetMaster {
    private readonly axios;
    private readonly retries;
    constructor(opts: PuppetMasterClientOptions);
    private request;
    private json;
    private file;
    /**
     * Render HTML content to a PDF via the remote Puppet Master service
     * and stream the generated file to pdfPath on the local filesystem.
     *
     * Works against v1 and v2 servers. For new code prefer render().
     */
    pdf(opts: PdfTaskOptions): Promise<void>;
    /**
     * Render HTML, a URL, a stored template or a merged document and return
     * the file in memory. Needs a Puppet Master v2 server.
     *
     * const file = await client.render({ html, pdf: { format: "a4" } });
     * await file.save("./out.pdf");
     */
    render(request: RenderRequest): Promise<RenderResult>;
    /** Like render(), but output defaults to "png". */
    screenshot(request: RenderRequest): Promise<RenderResult>;
    /** Render a template stored on the server with the given data. */
    renderTemplate(name: string, data: Record<string, unknown>, options?: RenderOptions & {
        version?: number;
    }): Promise<RenderResult>;
    /** Queue a render and return immediately. Collect it with waitForJob() or a webhook. */
    createJob(request: RenderRequest & JobOptions): Promise<JobStatus>;
    getJob(id: string): Promise<JobStatus>;
    /**
     * Poll until the job completes. Rejects with a PuppetMasterError (code
     * "render_failed") if the job fails, or "client_timeout" if it takes too long.
     */
    waitForJob(id: string, options?: {
        intervalMs?: number;
        timeoutMs?: number;
    }): Promise<JobStatus>;
    /** Download the result of a completed job. */
    downloadJob(id: string): Promise<RenderResult>;
    /** Cancel a queued job, or delete a finished job and its result. */
    deleteJob(id: string): Promise<void>;
    listTemplates(): Promise<TemplateSummary[]>;
    getTemplate(name: string, version?: number): Promise<Template>;
    /** Store a new version of a template. Needs an admin API key. */
    saveTemplate(name: string, template: TemplateInput): Promise<Template>;
    /** Delete a template and all its versions. Needs an admin API key. */
    deleteTemplate(name: string): Promise<void>;
    /** Daily usage counters of this API key, keyed by date. */
    usage(days?: number): Promise<Record<string, Record<string, number>>>;
    /**
     * Check the X-Puppet-Master-Signature header of a webhook delivery.
     * Pass the raw request body exactly as received, not a re-serialised object.
     */
    static verifyWebhook(rawBody: string | Buffer, signatureHeader: string | undefined, secret: string): boolean;
}
//# sourceMappingURL=index.d.ts.map