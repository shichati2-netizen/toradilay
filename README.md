# כתבי דעת (Kitvei Daat)

## Windows Portable

היישום נבנה כקובץ ZIP נייד ל-Windows, ללא מתקין. יש לחלץ את כל התוכן לתיקייה אחת תוך שמירה על מבנה התיקיות, ולהפעיל את `Kinyan-Daat.exe` שבשורש התיקייה.

כל גרסה נשמרת בקובץ ZIP ובתגית נפרדים; גרסאות קודמות אינן נדרסות.

## Google Sheets — קובץ אחד ושתי לשוניות פעילות

היישום משתמש באותו קובץ Google Sheets עבור שני צרכים:

- **מיפוי תמלול כתב יד** — עמודה A: `תעודת זהות`; עמודה B: `שם מלא`. זו טבלת המקור היחידה לשיוך תעודת זהות לשם ולאיתור תיקיית כתב היד.
- **קודים אישיים** — הכותרות: `שם`, `קוד מוסד`, `סיסמת מרכזייה`.

אין צורך בלשונית "רישום תלמידים" עבור תמלול כתב יד או חיפוש קוד אישי. לשונית ישנה כזו יכולה להישאר בקובץ, אך שני התהליכים אינם קוראים ממנה.

תהליך Gmail/Apps Script ממשיך לשמור קובצי Word בתיקיות Drive לפי תעודת הזהות, ומעדכן את לשונית המיפוי בפורמט `תעודת זהות | שם מלא`. כאשר לא קיימת התאמה, התוכנה מבקשת להזין שם מלא ושומרת אותו באותה לשונית. אין שימוש ב-CSV המקומי כמקור גיבוי למיפוי כתב היד.

## תצוגת PDF

תצוגת PDF מחלצת טקסט באמצעות PDF.js ומארגנת את פריטי הטקסט לפי מיקומם בעמוד, כולל סדר קריאה מימין לשמאל בעברית, איחוד שורות לפסקאות וזיהוי כותרות לפי גודל. היא משתמשת באותה טיפוגרפיה כמו תצוגת Word. קובצי PDF סרוקים ללא שכבת טקסט אינם ניתנים לחילוץ בתצוגה זו.

## נתונים מקומיים

הגדרות ויומני פעילות מקומיים נשמרים בתיקיית הנתונים הוותיקה של היישום כדי לשמר הגדרות קיימות בעקבות שינוי המיתוג.


## Original-file printing and USB copy

Printing and saving to USB always use the source file bytes downloaded from Google Drive. The HTML/text used for the in-app preview is never sent to the printer or copied to USB.

- PDF files are printed silently through SumatraPDF.
- DOC/DOCX files are printed through Microsoft Word automation.
- Native Google Docs are exported by Drive to DOCX before printing or copying.
- The print path validates the binary file signature before sending it to Windows.
