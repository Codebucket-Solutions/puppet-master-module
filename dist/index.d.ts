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
export type PageFunctionCall = [methodName: string] | [methodName: string, args: unknown[]];
export interface RemotePdfTaskOptions {
    /**
     * Options forwarded to the remote Puppeteer launch call.
     */
    launchOptions?: Record<string, unknown>;
    /**
     * Options applied to the remote page before rendering.
     */
    pageOptions?: Record<string, unknown>;
    /**
     * PDF generation options passed to the remote page.pdf call.
     */
    pdfOptions?: Record<string, unknown>;
    /**
     * Ordered page method calls forwarded to the remote Puppeteer page instance.
     * Example: [["waitForNetworkIdle", [{ idleTime: 500 }]], ["emulateMediaType", ["screen"]]]
     *
     * Note: the uploaded server currently executes these calls after page.pdf().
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
export declare class PuppetMaster {
    private readonly axios;
    constructor(opts: PuppetMasterClientOptions);
    /**
     * Render HTML content to a PDF via the remote Puppet Master service
     * and stream the generated file to pdfPath on the local filesystem.
     */
    pdf(opts: PdfTaskOptions): Promise<void>;
}
//# sourceMappingURL=index.d.ts.map