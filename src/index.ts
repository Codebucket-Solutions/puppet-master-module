import axios, { AxiosError, AxiosInstance } from "axios";
import util from "util";
import stream from "stream";
import fs from "fs";

const pipeline = util.promisify(stream.pipeline);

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
}

export type PageFunctionCall =
    | [methodName: string]
    | [methodName: string, args: unknown[]];

export interface RemotePdfTaskOptions {
    /**
     * Options forwarded to the remote Puppeteer launch call.
     */
    launchOptions ?: Record<string, unknown>;
    /**
     * Options applied to the remote page before rendering.
     */
    pageOptions ?: Record<string, unknown>;
    /**
     * PDF generation options passed to the remote page.pdf call.
     */
    pdfOptions ?: Record<string, unknown>;
    /**
     * Ordered page method calls forwarded to the remote Puppeteer page instance.
     * Example: [["waitForNetworkIdle", [{ idleTime: 500 }]], ["emulateMediaType", ["screen"]]]
     *
     * Note: the uploaded server currently executes these calls after page.pdf().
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

async function extractAxiosErrorMessage(err: AxiosError): Promise<string> {
    const responseData = err.response?.data;

    if (!responseData) {
        return err.message;
    }

    if (typeof responseData === "string") {
        try {
            const parsed = JSON.parse(responseData) as { message?: string };
            return parsed.message ?? err.message;
        } catch {
            return responseData;
        }
    }

    if (typeof (responseData as NodeJS.ReadableStream).on === "function") {
        const text = await streamToString(responseData as NodeJS.ReadableStream);

        try {
            const parsed = JSON.parse(text) as { message?: string };
            return parsed.message ?? err.message;
        } catch {
            return text;
        }
    }

    if (typeof responseData === "object" && responseData !== null && "message" in responseData) {
        const { message } = responseData as { message?: unknown };
        if (typeof message === "string" && message.length > 0) {
            return message;
        }
    }

    return err.message;
}

function createRemotePdfTask(opts: PdfTaskOptions): RemotePdfTaskOptions {
    const { pdfPath, ...task } = opts;
    return task;
}

export class PuppetMaster {
    private readonly axios: AxiosInstance;

    constructor(opts: PuppetMasterClientOptions) {
        assertNonEmptyString(opts.baseUrl, "baseUrl");

        this.axios = axios.create({
            baseURL: opts.baseUrl,
            headers: {
                "x-api-key": opts.apiKey
            }
        });
    }

    /**
     * Render HTML content to a PDF via the remote Puppet Master service
     * and stream the generated file to pdfPath on the local filesystem.
     */
    async pdf(opts: PdfTaskOptions): Promise<void> {
        assertNonEmptyString(opts.pdfPath, "pdfPath");
        assertNonEmptyString(opts.content, "content");

        try {
            const request =  await this.axios.post("/pdf", { task: createRemotePdfTask(opts) }, {
                    responseType: "stream"
            });
            await pipeline(request.data, fs.createWriteStream(opts.pdfPath));
        } catch (err) {
            if (err instanceof AxiosError) {
                throw new Error(await extractAxiosErrorMessage(err));
            }
            throw err;
        }
    }
}
