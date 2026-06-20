import fs from "node:fs/promises";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";

const input = path.resolve(
  "C:/Users/Gio/Videos/web or app/KamaraHouse/.codex_tmp/payroll-docx-render/KamaraHouse_Payroll_Module_Requirements_v1.0.pdf",
);
const outputDir = path.resolve(
  "C:/Users/Gio/Videos/web or app/KamaraHouse/.codex_tmp/payroll-docx-render/pages",
);
const contactDir = path.resolve(
  "C:/Users/Gio/Videos/web or app/KamaraHouse/.codex_tmp/payroll-docx-render/contact-sheets",
);

await fs.mkdir(outputDir, { recursive: true });
await fs.mkdir(contactDir, { recursive: true });

const data = new Uint8Array(await fs.readFile(input));
const pdf = await getDocument({ data, useSystemFonts: true }).promise;
const rendered = [];

for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext("2d");
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  const output = path.join(outputDir, `page-${String(pageNumber).padStart(2, "0")}.png`);
  await fs.writeFile(output, canvas.toBuffer("image/png"));
  rendered.push({ pageNumber, output, width: canvas.width, height: canvas.height });
}

const perSheet = 4;
const pageWidth = rendered[0].width;
const pageHeight = rendered[0].height;
const gutter = 28;
const labelHeight = 34;
const sheetWidth = pageWidth * 2 + gutter * 3;
const sheetHeight = (pageHeight + labelHeight) * 2 + gutter * 3;

for (let start = 0; start < rendered.length; start += perSheet) {
  const group = rendered.slice(start, start + perSheet);
  const composites = [];
  for (let index = 0; index < group.length; index += 1) {
    const row = Math.floor(index / 2);
    const col = index % 2;
    const left = gutter + col * (pageWidth + gutter);
    const top = gutter + row * (pageHeight + labelHeight + gutter);
    const labelSvg = Buffer.from(`
      <svg width="${pageWidth}" height="${labelHeight}">
        <rect width="100%" height="100%" fill="#E8EEF5"/>
        <text x="14" y="23" font-family="Arial" font-size="18" fill="#17365D">
          Page ${group[index].pageNumber}
        </text>
      </svg>
    `);
    composites.push({ input: labelSvg, left, top });
    composites.push({ input: group[index].output, left, top: top + labelHeight });
  }
  const contactOutput = path.join(
    contactDir,
    `contact-${String(start / perSheet + 1).padStart(2, "0")}.jpg`,
  );
  await sharp({
    create: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 3,
      background: "#C7CDD4",
    },
  })
    .composite(composites)
    .jpeg({ quality: 88 })
    .toFile(contactOutput);
}

console.log(
  JSON.stringify({
    pages: pdf.numPages,
    pageSize: { width: pageWidth, height: pageHeight },
    outputDir,
    contactDir,
  }),
);
