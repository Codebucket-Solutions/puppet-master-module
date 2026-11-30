// Tests the built client against a small fake server. Run with: npm test
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { PuppetMaster, PuppetMasterError } = require("../dist");

const PDF = Buffer.from("%PDF-1.4 fake");
let server;
let baseUrl;
/** Every request the fake server received. */
const seen = [];
/** Per-path queue of canned failures to serve before succeeding. */
const failures = {};

before(async () => {
    server = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (chunk) => (raw += chunk));
        req.on("end", () => {
            const body = raw ? JSON.parse(raw) : undefined;
            seen.push({ method: req.method, url: req.url, key: req.headers["x-api-key"], body });
            const json = (status, value, headers = {}) => {
                res.writeHead(status, { "content-type": "application/json", ...headers });
                res.end(JSON.stringify(value));
            };
            const failure = failures[req.url]?.shift();
            if (failure) return json(failure.status, failure.body ?? { message: "try later" }, failure.headers);

            if (req.method === "POST" && ["/pdf", "/render", "/screenshot", "/render/invoice"].includes(req.url)) {
                res.writeHead(200, {
                    "content-type": req.url === "/screenshot" ? "image/png" : "application/pdf",
                    "x-pages": "3",
                    "x-cache": "HIT",
                    "x-render-ms": "42",
                    "x-job-id": "job-1",
                });
                return res.end(PDF);
            }
            if (req.method === "POST" && req.url === "/jobs") return json(202, { job: { id: "j1", status: "queued" } });
            if (req.method === "GET" && req.url === "/jobs/j1") {
                const polls = seen.filter((s) => s.url === "/jobs/j1").length;
                return json(200, { job: { id: "j1", status: polls >= 3 ? "completed" : "active" } });
            }
            if (req.method === "GET" && req.url === "/jobs/bad") {
                return json(200, { job: { id: "bad", status: "failed", error: "page answered HTTP 404" } });
            }
            if (req.method === "GET" && req.url === "/templates") {
                return json(200, { templates: [{ name: "invoice", version: 2 }] });
            }
            json(404, { message: "No route", code: "not_found" });
        });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

const client = (extra = {}) => new PuppetMaster({ baseUrl: baseUrl + "/", apiKey: "k-123", ...extra });
const last = () => seen[seen.length - 1];

test("pdf() keeps the v1 contract: wraps the task, keeps pdfPath local, writes the file", async () => {
    const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pm-")), "out.pdf");
    await client().pdf({ content: "<p>x</p>", pdfPath: target, pdfOptions: { format: "A4" } });
    assert.deepEqual(last().body, { task: { content: "<p>x</p>", pdfOptions: { format: "A4" } } });
    assert.equal(last().key, "k-123");
    assert.deepEqual(fs.readFileSync(target), PDF);
    await assert.rejects(client().pdf({ content: "", pdfPath: target }), /content must be a non-empty string/);
});

test("render() returns the file with its metadata", async () => {
    const file = await client().render({ html: "<p>x</p>", pdf: { format: "a4" } });
    assert.deepEqual(last().body, { html: "<p>x</p>", pdf: { format: "a4" } });
    assert.deepEqual(file.data, PDF);
    assert.equal(file.contentType, "application/pdf");
    assert.equal(file.extension, "pdf");
    assert.equal(file.pages, 3);
    assert.equal(file.cached, true);
    assert.equal(file.renderMs, 42);
    assert.equal(file.jobId, "job-1");
    assert.equal(file.toBase64(), PDF.toString("base64"));
});

test("screenshot() and renderTemplate() hit their endpoints", async () => {
    const shot = await client().screenshot({ url: "https://example.com" });
    assert.equal(last().url, "/screenshot");
    assert.equal(shot.extension, "png");

    await client().renderTemplate("invoice", { number: 7 }, { version: 2, pdf: { landscape: true } });
    assert.equal(last().url, "/render/invoice");
    assert.deepEqual(last().body, { version: 2, pdf: { landscape: true }, data: { number: 7 } });
});

test("errors carry the server's status, code, message and details", async () => {
    failures["/render"] = [
        { status: 400, body: { message: "Invalid request: pdf.scale: too big", code: "bad_request", details: ["pdf.scale: too big"] } },
    ];
    await assert.rejects(client().render({ html: "x" }), (err) => {
        assert.ok(err instanceof PuppetMasterError);
        assert.equal(err.status, 400);
        assert.equal(err.code, "bad_request");
        assert.match(err.message, /pdf\.scale/);
        assert.deepEqual(err.details, ["pdf.scale: too big"]);
        return true;
    });

    // The streamed pdf() path decodes error bodies too.
    failures["/pdf"] = [{ status: 401, body: { message: "API key missing, wrong or expired", code: "unauthorized" } }];
    await assert.rejects(client().pdf({ content: "x", pdfPath: path.join(os.tmpdir(), "never.pdf") }), (err) => {
        assert.equal(err.status, 401);
        assert.equal(err.message, "API key missing, wrong or expired");
        return true;
    });
});

test("retries 503 and 429, but not client errors", async () => {
    failures["/render"] = [{ status: 503 }, { status: 429, headers: { "retry-after": "1" } }];
    const before = seen.length;
    const file = await client().render({ html: "x" });
    assert.equal(file.pages, 3);
    assert.equal(seen.length - before, 3, "two failures, then success");

    failures["/render"] = [{ status: 503 }, { status: 503 }];
    await assert.rejects(client({ retries: 1 }).render({ html: "x" }), (err) => err.status === 503);

    failures["/render"] = [{ status: 422, body: { message: "render failed", code: "render_failed" } }];
    const count = seen.length;
    await assert.rejects(client().render({ html: "x" }), (err) => err.code === "render_failed");
    assert.equal(seen.length - count, 1, "422 is not retried");
});

test("unreachable server gives a clear error", async () => {
    const dead = new PuppetMaster({ baseUrl: "http://127.0.0.1:9", apiKey: "k", retries: 0 });
    await assert.rejects(dead.render({ html: "x" }), (err) => {
        assert.ok(err instanceof PuppetMasterError);
        assert.equal(err.code, "unreachable");
        assert.equal(err.status, undefined);
        return true;
    });
});

test("jobs: create, wait until completed, failures reject", async () => {
    const job = await client().createJob({ html: "x", webhook: { url: "https://example.com/hook" }, reference: "r1" });
    assert.equal(job.id, "j1");
    assert.deepEqual(last().body, { html: "x", webhook: { url: "https://example.com/hook" }, reference: "r1" });

    const done = await client().waitForJob("j1", { intervalMs: 10 });
    assert.equal(done.status, "completed");

    await assert.rejects(client().waitForJob("bad", { intervalMs: 10 }), (err) => {
        assert.equal(err.code, "render_failed");
        assert.match(err.message, /HTTP 404/);
        return true;
    });
});

test("templates list and webhook signature check", async () => {
    assert.deepEqual(await client().listTemplates(), [{ name: "invoice", version: 2 }]);

    const body = JSON.stringify({ event: "job.completed", job: { id: "j1" } });
    const signature = `sha256=${crypto.createHmac("sha256", "shh").update(body).digest("hex")}`;
    assert.equal(PuppetMaster.verifyWebhook(body, signature, "shh"), true);
    assert.equal(PuppetMaster.verifyWebhook(body + " ", signature, "shh"), false);
    assert.equal(PuppetMaster.verifyWebhook(body, signature, "other"), false);
    assert.equal(PuppetMaster.verifyWebhook(body, undefined, "shh"), false);
});
