import type { DesktopScannerPage } from "@/lib/client/api";

export async function scanPracticePages(duplex: boolean): Promise<DesktopScannerPage[]> {
  await new Promise(resolve => setTimeout(resolve, 550));
  return Array.from({ length: duplex ? 2 : 1 }, (_, index) => {
    const canvas = document.createElement("canvas");
    canvas.width = 760;
    canvas.height = 1075;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("לא ניתן ליצור את עמוד הדוגמה.");
    context.fillStyle = "#fffcf6";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#4b3a2e";
    context.textAlign = "right";
    context.direction = "rtl";
    context.font = "bold 38px Arial";
    context.fillText("כתבי דעת", 676, 132);
    context.font = "bold 27px Arial";
    context.fillText(index ? "צד אחורי לדוגמה" : "עמוד לתרגול סריקה", 676, 192);
    context.font = "25px Arial";
    const lines = [
      "בתרגול זה אפשר לבדוק את עמודי הסריקה.",
      "לחצו על עמוד כדי לפתוח את התצוגה המוגדלת.",
      "אפשר גם לשנות את סדר העמודים, לסובב",
      "עמוד בכיוון הרצוי ולהוסיף עמודים לסריקה.",
      "",
      "מסמך זה נוצר לצורך ההדרכה בלבד.",
      "אין בו פרטי תלמיד או מסמכים של העמדה.",
    ];
    lines.forEach((line, i) => context.fillText(line, 676, 280 + i * 52));
    return { name: `דף דוגמה ${index + 1}.png`, mimeType: "image/png", base64: canvas.toDataURL("image/png").split(",")[1] };
  });
}
