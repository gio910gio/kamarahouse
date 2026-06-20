import fs from "node:fs/promises";
import path from "node:path";
import { FileBlob, SpreadsheetFile } from "@oai/artifact-tool";

const inputPath = path.resolve(
  "C:/Users/Gio/Videos/web or app/KamaraHouse/ხელფასის ტაბელი - analysis-copy.xlsx",
);
const outputDir = path.resolve(
  "C:/Users/Gio/Videos/web or app/KamaraHouse/.codex-spreadsheet-analysis/output",
);

await fs.mkdir(outputDir, { recursive: true });

const input = await FileBlob.load(inputPath);
const workbook = await SpreadsheetFile.importXlsx(input);

const sheetOverview = await workbook.inspect({
  kind: "sheet",
  include: "id,name",
  maxChars: 20000,
});

const workbookOverview = await workbook.inspect({
  kind: "workbook,sheet,table,definedName,drawing",
  maxChars: 40000,
  tableMaxRows: 8,
  tableMaxCols: 12,
  tableMaxCellChars: 120,
});

const sheetReports = [];
for (const sheet of workbook.worksheets.items) {
  const used = sheet.getUsedRange();
  const address = used?.address ?? null;
  const rowCount = used?.rowCount ?? null;
  const columnCount = used?.columnCount ?? null;

  let formulaInspection = null;
  if (address) {
    formulaInspection = await workbook.inspect({
      kind: "formula",
      sheetId: sheet.name,
      range: address,
      maxChars: 120000,
      options: { maxResults: 5000 },
    });
  }

  let regionInspection = null;
  if (address) {
    regionInspection = await workbook.inspect({
      kind: "region",
      sheetId: sheet.name,
      range: address,
      maxChars: 30000,
      tableMaxRows: 35,
      tableMaxCols: 20,
      tableMaxCellChars: 140,
    });
  }

  sheetReports.push({
    name: sheet.name,
    id: sheet.id ?? null,
    visibility: sheet.visibility ?? null,
    usedRange: address,
    rowCount,
    columnCount,
    tableCount: sheet.tables?.items?.length ?? null,
    chartCount: sheet.charts?.items?.length ?? null,
    formulaInspection: formulaInspection?.ndjson ?? "",
    regionInspection: regionInspection?.ndjson ?? "",
  });
}

const errorScan = await workbook.inspect({
  kind: "match",
  searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!",
  options: { useRegex: true, maxResults: 1000 },
  summary: "formula error scan",
});

const report = {
  inputPath,
  generatedAt: new Date().toISOString(),
  sheetOverview: sheetOverview.ndjson,
  workbookOverview: workbookOverview.ndjson,
  sheets: sheetReports,
  errorScan: errorScan.ndjson,
};

await fs.writeFile(
  path.join(outputDir, "workbook-analysis.json"),
  JSON.stringify(report, null, 2),
  "utf8",
);

console.log(
  JSON.stringify(
    {
      output: path.join(outputDir, "workbook-analysis.json"),
      sheets: sheetReports.map((sheet) => ({
        name: sheet.name,
        usedRange: sheet.usedRange,
        rowCount: sheet.rowCount,
        columnCount: sheet.columnCount,
        formulaBytes: sheet.formulaInspection.length,
      })),
      errorScanBytes: report.errorScan.length,
    },
    null,
    2,
  ),
);
