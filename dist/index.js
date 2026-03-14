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
exports.PuppetMaster = void 0;
const axios_1 = __importStar(require("axios"));
const util_1 = __importDefault(require("util"));
const stream_1 = __importDefault(require("stream"));
const fs_1 = __importDefault(require("fs"));
const pipeline = util_1.default.promisify(stream_1.default.pipeline);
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
async function extractAxiosErrorMessage(err) {
    const responseData = err.response?.data;
    if (!responseData) {
        return err.message;
    }
    if (typeof responseData === "string") {
        try {
            const parsed = JSON.parse(responseData);
            return parsed.message ?? err.message;
        }
        catch {
            return responseData;
        }
    }
    if (typeof responseData.on === "function") {
        const text = await streamToString(responseData);
        try {
            const parsed = JSON.parse(text);
            return parsed.message ?? err.message;
        }
        catch {
            return text;
        }
    }
    if (typeof responseData === "object" && responseData !== null && "message" in responseData) {
        const { message } = responseData;
        if (typeof message === "string" && message.length > 0) {
            return message;
        }
    }
    return err.message;
}
function createRemotePdfTask(opts) {
    const { pdfPath, ...task } = opts;
    return task;
}
class PuppetMaster {
    constructor(opts) {
        assertNonEmptyString(opts.baseUrl, "baseUrl");
        this.axios = axios_1.default.create({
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
    async pdf(opts) {
        assertNonEmptyString(opts.pdfPath, "pdfPath");
        assertNonEmptyString(opts.content, "content");
        try {
            const request = await this.axios.post("/pdf", { task: createRemotePdfTask(opts) }, {
                responseType: "stream"
            });
            await pipeline(request.data, fs_1.default.createWriteStream(opts.pdfPath));
        }
        catch (err) {
            if (err instanceof axios_1.AxiosError) {
                throw new Error(await extractAxiosErrorMessage(err));
            }
            throw err;
        }
    }
}
exports.PuppetMaster = PuppetMaster;
