import { NextRequest } from "next/server";
import PDFDocument from "pdfkit";
import SVGtoPDF from "svg-to-pdfkit";
import fs from "fs";
import path from "path";
import { PassThrough } from "stream";

export const runtime = "nodejs"; // ensure Node runtime

export async function POST(req: NextRequest) {
  try {
    const bodyText = await req.text();
    let payload: any = {};
    try { payload = JSON.parse(bodyText || "{}"); }
    catch (e) { return new Response(JSON.stringify({ error:"BAD_REQUEST", details:"Invalid JSON"}), { status:400 }); }

    const { assessments = [], estimate, city, imageBase64 } = payload;

    // Create PDF
    const doc = new PDFDocument({ autoFirstPage: false, margin: 40 });
    doc.addPage({ size: "LETTER" });

    // Brand bar
    doc.rect(0, 0, doc.page.width, 60).fill("#0f1318");
    doc.fillColor("#1d9bf0").rect(0, 58, doc.page.width, 4).fill();

    // Logo (optional)
    try {
      const logoPath = path.join(process.cwd(), "public", "logo.svg");
      if (fs.existsSync(logoPath)) {
        const svg = fs.readFileSync(logoPath, "utf8");
        SVGtoPDF(doc, svg, 40, 12, { width: 36, assumePt: true });
      }
    } catch (e) {
      // ignore logo issues
    }

    // Titles
    doc.fillColor("#a8e2ff").fontSize(20).text("Car Scratch Analyzer", 88, 18);
    doc.fillColor("#cfe9ff").fontSize(10).text("AI mechanic in your pocket", 88, 40);

    // Photo if provided
    if (typeof imageBase64 === "string" && imageBase64.startsWith("data:image")) {
      try {
        const base64 = imageBase64.split(",")[1];
        const buf = Buffer.from(base64, "base64");
        const imgY = 80, imgW = 240;
        doc.image(buf, doc.page.width - imgW - 40, imgY, { width: imgW })
           .rect(doc.page.width - imgW - 42, imgY - 2, imgW + 4, (imgW * 9) / 16 + 4)
           .strokeColor("#3bd0ff").lineWidth(1).stroke();
      } catch { /* ignore */ }
    }

    // Report meta
    doc.fillColor("#ffffff").fontSize(13).text("Vehicle Condition Report", 40, 86);
    doc.fillColor("#94a3b8").fontSize(10).text(`Region: ${city || "—"}`, 40, 104);

    // Assessments
    doc.moveDown(2);
    doc.fillColor("#cfe9ff").fontSize(12).text("Detected Issues");
    doc.moveDown(0.6);
    if (!assessments?.length) {
      doc.fillColor("#e5e7eb").text("No visible issues found.");
    } else {
      for (let i = 0; i < assessments.length; i++) {
        const a = assessments[i];
        const line = `${i + 1}. ${String(a.kind).replaceAll("_"," ")} on ${String(a.panel).replaceAll("_"," ")} — ${a.severity}`
          + (a.areaCm2 ? ` — ~${a.areaCm2} cm²` : "")
          + (a.needsReplacement ? ` — needs replacement` : "")
          + (a.notes ? ` — ${a.notes}` : "");
        doc.fillColor("#e5e7eb").text(line);
      }
    }

    // Estimate table
    doc.moveDown(1.2);
    doc.fillColor("#cfe9ff").fontSize(12).text("Estimate");
    doc.moveDown(0.4);

    const startX = 40, width = doc.page.width - 80;
    let y = doc.y;

    doc.save()
      .rect(startX, y, width, 18).fill("#0f141a")
      .rect(startX, y, width, 150).strokeColor("#3bd0ff").opacity(0.25).stroke()
      .restore();

    doc.fontSize(10).fillColor("#a8e2ff");
    const rowH = 18;
    doc.text("Item", startX + 6, y + 6);
    doc.text("Qty", startX + width * 0.56, y + 6, { width: 40, align: "right" });
    doc.text("Unit", startX + width * 0.66, y + 6, { width: 60, align: "right" });
    doc.text("Price", startX + width * 0.76, y + 6, { width: 60, align: "right" });
    doc.text("Subtotal", startX + width * 0.86, y + 6, { width: 60, align: "right" });
    y += rowH;

    doc.fillColor("#e5e7eb");
    const lines: any[] = Array.isArray(estimate?.lines) ? estimate.lines : [];
    for (const l of lines) {
      doc.text(String(l.item), startX + 6, y, { width: width * 0.52 });
      doc.text(String(l.qty), startX + width * 0.56, y, { width: 40, align: "right" });
      doc.text(String(l.unit).replace("_"," "), startX + width * 0.66, y, { width: 60, align: "right" });
      doc.text(`$${l.price}`, startX + width * 0.76, y, { width: 60, align: "right" });
      doc.text(`$${l.subtotal}`, startX + width * 0.86, y, { width: 60, align: "right" });
      y += rowH;
    }

    doc.moveTo(startX, y + 4).lineTo(startX + width, y + 4).strokeColor("#3bd0ff").opacity(0.25).stroke().opacity(1);
    doc.fontSize(12).fillColor("#a8e2ff").text("Total", startX + width * 0.74, y + 10, { width: 70, align: "right" });
    doc.fontSize(16).fillColor("#a8e2ff").text(`$${estimate?.total ?? 0} ${estimate?.currency || "USD"}`, startX + width * 0.84, y + 6, { width: 70, align: "right" });

    // Partner hook
    doc.moveDown(2);
    doc.fillColor("#94a3b8").fontSize(9)
      .text("Show this estimate at participating partner shops to access discounted rates where applicable. GPS presence at partner locations may auto-verify eligibility in future versions.");

    // Return as streaming response
    const stream = new PassThrough();
    doc.pipe(stream);
    doc.end();

    return new Response(stream as unknown as ReadableStream, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="car-estimate.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e: any) {
    console.error("PDF route error:", e);
    return new Response(JSON.stringify({ error: "PDF_FAILED", details: e?.message || String(e) }), { status: 500 });
  }
}
