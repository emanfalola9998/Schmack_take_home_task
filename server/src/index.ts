import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import { parse } from "csv-parse/sync";
import mammoth from "mammoth";
import * as deepl from "deepl-node";
import fs from "node:fs";
import path  from "node:path";
import * as cheerio from "cheerio";

dotenv.config();

const templatePath = path.join(__dirname, "..", "..", "supporting-materials", "email-template.html");
const templateHtml = fs.readFileSync(templatePath, "utf-8");


const upload = multer({ storage: multer.memoryStorage() });
const deeplClient = new deepl.DeepLClient(process.env.DEEPL_API_KEY!);


const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const KNOWN_KEYS = new Set([
  "primary_cta", "feature_1_headline", "feature_1_copy",
  "feature_2_headline", "feature_2_copy", "footer",
]);

function parseLabeledText(rawText: string): Record<string, string> {
  const normalized = rawText.replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);

  const sections: Record<string, string[]> = { intro_copy: [] };
  let currentKey = "intro_copy";

  for (const block of blocks) {
    const lines = block.split("\n");    
    const title = transform(lines[0]);  

    if (KNOWN_KEYS.has(title)) {
      currentKey = title;
      sections[currentKey] ??= [];
      const remainder = lines.slice(1).join("\n").trim(); 
      if (remainder) sections[currentKey].push(remainder);
    } else {
      sections[currentKey] ??= [];
      sections[currentKey].push(block); 
    }
  }

  const result: Record<string, string> = {};
  for (const [key, parts] of Object.entries(sections)) {
    result[key] = parts.join("\n\n"); 
  }
  return result;
}

function transform(text: string): string {
  return text.trim().toLowerCase().replaceAll(" ", "_");
}


function parseCsv(buffer: Buffer): Record<string, string> {
  const rows = parse(buffer, {
    columns: true,
    skip_empty_lines: true,
  }) as { section: string; copy: string }[];

  const result: Record<string, string> = {};
  for (const row of rows) {
    result[row.section] = row.copy;
  }
  return result;
}


app.post("/api/parse", upload.single("file"), async (req, res) => {
  let parsed: Record<string, string> | undefined;

  if (req.file) {
    const ext = path.extname(req.file.originalname).toLowerCase();
    const buffer = req.file.buffer;

    switch (ext) {
      case ".txt":
        parsed = parseLabeledText(buffer.toString("utf-8"));
        break;
      case ".json":
        parsed = JSON.parse(buffer.toString("utf-8"));
        break;
      case ".csv":
        parsed = parseCsv(buffer)
        break;
      case ".docx": {
        const { value } = await mammoth.extractRawText({ buffer });
        parsed = parseLabeledText(value);
        break;
      }
    }
  } else if (req.body.text) {
    parsed = parseLabeledText(req.body.text);
  }

  if (!parsed) {
    return res.status(400).json({ error: "No content provided or unsupported file type" });
  }

  res.json(parsed);
});

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function unwrapTranslated(text: string): string {
  return text
    .replaceAll("<keep>", "")
    .replaceAll("</keep>", "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

const MERGE_TAG_REGEX = /\{\{[^}]+\}\}/g;
const URL_REGEX = /https?:\/\/[^\s<>"]+/g;
const EMAIL_REGEX = /[\w.-]+@[\w.-]+\.\w+/g;

function protectUntranslatable(text: string): string {
  const escaped = escapeXml(text);
  return escaped
    .replace(MERGE_TAG_REGEX, (match) => `<keep>${match}</keep>`)
    .replace(URL_REGEX, (match) => `<keep>${match}</keep>`)
    .replace(EMAIL_REGEX, (match) => `<keep>${match}</keep>`);
}

function truncateCta(text: string, maxLength: number): { text: string; truncated: boolean } {
  if (text.length <= maxLength) {
    return { text, truncated: false };
  }

  const words = text.split(" ");
  let result = "";

  for (const word of words) {
    const candidate = result ? `${result} ${word}` : word;
    if (candidate.length > maxLength) {
      break; 
    }
    result = candidate;
  }

  return { text: `${result}...`, truncated: true };
}

const TEMPLATE_MAP: Record<string, { blockId: string; tag: string }> = {
  intro_copy: { blockId: "intro-copy", tag: "p" },
  primary_cta: { blockId: "primary-cta", tag: "a" },
  feature_1_headline: { blockId: "feature-1-headline", tag: "p" },
  feature_1_copy: { blockId: "feature-1-copy", tag: "p" },
  feature_2_headline: { blockId: "feature-2-headline", tag: "p" },
  feature_2_copy: { blockId: "feature-2-copy", tag: "p" },
  footer: { blockId: "footer-legal", tag: "p" },
};

app.post("/api/translate", async (req, res) => {
  const desiredLanguage = req.body.language;
  const content = req.body.content;

  const parsedContent: Record<string, string> = {};
  for (const [key, value] of Object.entries(content)) {
    parsedContent[key] = protectUntranslatable(value as string);
  }

  const keys = Object.keys(parsedContent);
  const texts = Object.values(parsedContent);

  const results = await deeplClient.translateText(
    texts,
    "en",
    desiredLanguage as deepl.TargetLanguageCode,
    { tagHandling: "xml", ignoreTags: ["keep"] }
  );

  const translated: Record<string, string> = {};
  keys.forEach((key, i) => {
    translated[key] = unwrapTranslated(results[i].text);
  });

  const MAX_CTA_LENGTH = 20;
  const warnings: { field: string; type: string }[] = [];
  if (translated.primary_cta) {
    const { text, truncated } = truncateCta(translated.primary_cta, MAX_CTA_LENGTH);
    translated.primary_cta = text;
    if (truncated) warnings.push({ field: "primary_cta", type: "truncated" });
  }


  const $ = cheerio.load(templateHtml);
  for (const [key, value] of Object.entries(translated)) {
    const mapping = TEMPLATE_MAP[key];
    if (!mapping) continue;
    $(`[data-block-id="${mapping.blockId}"] ${mapping.tag}`).text(value);
  }

  res.json({ html: $.html(), translated, warnings });
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
